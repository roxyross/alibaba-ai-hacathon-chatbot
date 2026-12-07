import { expect, test, type Page } from '@playwright/test';

const viewports = [
  { name: 'desktop-1920', width: 1920, height: 1080 },
  { name: 'desktop-1440', width: 1440, height: 900 },
  { name: 'laptop-1024', width: 1024, height: 768 },
  { name: 'tablet-768', width: 768, height: 1024 },
  { name: 'mobile-390', width: 390, height: 844 },
  { name: 'mobile-360', width: 360, height: 800 },
];

const projects = [{
  id: 'project-1',
  name: 'Workspace planning project',
  description: 'A real server-backed project used to verify its workspace actions.',
  status: 'active',
  last_updated: 'Today',
  tasks_count: 2,
  completed_count: 1,
}];

const navigateToWorkspaceHub = async (page: Page, width: number) => {
  await page.goto('/');
  if (width <= 768) await page.getByRole('button', { name: 'Toggle sidebar' }).click();
  await page.getByRole('button', { name: /Media & Workspaces/ }).click();
  await page.getByRole('button', { name: 'Workspace Hub', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Projects & Workspace Hub' })).toBeVisible();
};

const installApiFixtures = async (page: Page, list: unknown = { projects: [] }) => {
  await page.route('**/api/v1/**', (route) => route.fulfill({
    status: 404,
    contentType: 'application/json',
    body: '{"detail":"Unavailable in this UI test."}',
  }));
  await page.route('**/api/v1/sessions**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '[]' }));
  await page.route('**/api/v1/ai/providers/health', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '{"providers":[]}' }));
  await page.route('**/api/v1/models**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '{"providers":[]}' }));
  await page.route('**/api/v1/auth/me', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '{"id":"workspace-ui-test","email":"workspace@example.test","is_active":true}' }));
  await page.route('**/api/v1/projects**', async (route) => {
    const method = route.request().method();
    const url = new URL(route.request().url());
    if (url.pathname === '/api/v1/projects' && method === 'GET') {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(list) });
    }
    if (url.pathname === '/api/v1/projects' && method === 'POST') {
      const payload = route.request().postDataJSON() as { name: string; description: string };
      return route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify({ project: {
        id: 'project-created', name: payload.name, description: payload.description, status: 'active', last_updated: 'Just now',
      } }) });
    }
    if (url.pathname === '/api/v1/projects/project-1' && method === 'GET') {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ project: {
        ...projects[0],
        tasks: [{ id: 'task-1', project_id: 'project-1', title: 'Review launch plan', status: 'todo' }],
        documents: [{ id: 'link-1', project_id: 'project-1', document_id: 'doc-1', title: 'Launch brief' }],
      } }) });
    }
    if (method === 'POST' && url.pathname.endsWith('/tasks')) {
      const payload = route.request().postDataJSON() as { title: string; status: string };
      return route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify({ task: {
        id: 'task-created', project_id: 'project-1', title: payload.title, status: payload.status,
      } }) });
    }
    if (method === 'POST' && url.pathname.endsWith('/documents')) {
      const payload = route.request().postDataJSON() as { document_id: string; title: string };
      return route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify({ document: {
        id: 'link-created', project_id: 'project-1', document_id: payload.document_id, title: payload.title,
      } }) });
    }
    return route.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
  });
  await page.addInitScript(() => {
    localStorage.setItem('roxy.access_token', 'workspace-ui-test-token');
    localStorage.setItem('roxy_guest_prompt_count', '0');
    localStorage.setItem('roxy-theme', 'light');
  });
};

test.beforeEach(async ({ page }) => installApiFixtures(page));

for (const viewport of viewports) {
  test(`Workspace Hub empty state and responsive shell at ${viewport.name}`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await navigateToWorkspaceHub(page, viewport.width);
    await expect(page.getByRole('heading', { name: 'No workspace projects yet' })).toBeVisible();
    const hub = page.locator('.workspace-hub');
    const dimensions = await hub.evaluate((root) => ({
      viewport: window.innerWidth,
      pageWidth: document.documentElement.scrollWidth,
      rootWidth: root.clientWidth,
      rootScrollWidth: root.scrollWidth,
      heading: (() => { const rect = root.querySelector('.workspace-hub__title')!.getBoundingClientRect(); return { left: rect.left, right: rect.right }; })(),
      primary: (() => { const rect = root.querySelector('.workspace-hub__header > button')!.getBoundingClientRect(); return { left: rect.left, right: rect.right, width: rect.width, height: rect.height }; })(),
    }));
    expect(dimensions.pageWidth).toBeLessThanOrEqual(viewport.width);
    expect(dimensions.rootScrollWidth).toBeLessThanOrEqual(dimensions.rootWidth + 1);
    expect(dimensions.heading.left).toBeGreaterThanOrEqual(-1);
    expect(dimensions.heading.right).toBeLessThanOrEqual(viewport.width + 1);
    expect(dimensions.primary.left).toBeGreaterThanOrEqual(-1);
    expect(dimensions.primary.right).toBeLessThanOrEqual(viewport.width + 1);
    if (viewport.width <= 768) {
      expect(dimensions.primary.width).toBeGreaterThanOrEqual(44);
      expect(dimensions.primary.height).toBeGreaterThanOrEqual(44);
    }
    await page.screenshot({ path: testInfo.outputPath(`workspace-hub-${viewport.name}-empty-light.png`) });
    await page.getByRole('button', { name: 'Toggle theme' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await page.screenshot({ path: testInfo.outputPath(`workspace-hub-${viewport.name}-empty-dark.png`) });
  });
}

for (const viewport of viewports) {
  test(`Workspace Hub project card and status filter at ${viewport.name}`, async ({ page }, testInfo) => {
    const statusUpdates: Array<{ status: string }> = [];
    await page.route('**/api/v1/projects**', async (route) => {
      const url = new URL(route.request().url());
      if (route.request().method() === 'PATCH' && url.pathname === '/api/v1/projects/project-1') {
        statusUpdates.push(route.request().postDataJSON() as { status: string });
        return route.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
      }
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ projects }) });
    });
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await navigateToWorkspaceHub(page, viewport.width);
    const card = page.locator('.project-card');
    await expect(card.getByRole('heading', { name: projects[0].name })).toBeVisible();
    await expect(card.getByRole('button', { name: /Open/ })).toBeVisible();
    await expect(card.getByRole('combobox', { name: `Status for ${projects[0].name}` })).toBeVisible();
    const bounds = await card.evaluate((element) => {
      const rect = element.getBoundingClientRect();
      return { pageWidth: document.documentElement.scrollWidth, viewport: window.innerWidth, left: rect.left, right: rect.right };
    });
    expect(bounds.pageWidth).toBeLessThanOrEqual(viewport.width);
    expect(bounds.left).toBeGreaterThanOrEqual(-1);
    expect(bounds.right).toBeLessThanOrEqual(viewport.width + 1);
    await card.getByRole('combobox', { name: `Status for ${projects[0].name}` }).selectOption('completed');
    await expect.poll(() => statusUpdates).toEqual([{ status: 'completed' }]);
    if (viewport.width <= 768) {
      const controls = await card.locator('.project-card__actions button, .project-card__actions select').evaluateAll((items) => items.map((item) => {
        const rect = item.getBoundingClientRect();
        return { width: rect.width, height: rect.height };
      }));
      for (const control of controls) {
        expect(control.width).toBeGreaterThanOrEqual(44);
        expect(control.height).toBeGreaterThanOrEqual(44);
      }
    }
    await page.screenshot({ path: testInfo.outputPath(`workspace-hub-${viewport.name}-project.png`) });
    await page.getByRole('button', { name: 'Completed', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'No projects in this status' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Completed', exact: true })).toHaveAttribute('aria-pressed', 'true');
  });
}

test('Workspace Hub project details and creation preserve API-backed interactions and dialog keyboard behavior', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await installApiFixtures(page, { projects });
  await navigateToWorkspaceHub(page, 360);
  const openButton = page.getByRole('button', { name: /Open/ });
  await openButton.click();
  const dialog = page.getByRole('dialog', { name: projects[0].name });
  await expect(dialog).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('workspace-hub-project-details-mobile-360.png') });
  await expect(dialog.getByRole('button', { name: 'Close project details' })).toBeFocused();
  await expect(dialog.getByText('Review launch plan')).toBeVisible();
  await expect(dialog.getByText('Launch brief')).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Chat with Roxy about this Project' })).toBeVisible();
  await dialog.getByRole('checkbox', { name: 'Review launch plan' }).check();
  await expect(dialog.getByRole('checkbox', { name: 'Review launch plan' })).toBeChecked();
  await dialog.getByLabel('New task title').fill('Confirm release checklist');
  await dialog.getByRole('button', { name: '+ Add' }).click();
  await expect(dialog.getByText('Confirm release checklist')).toBeVisible();
  await dialog.getByLabel('Document title or reference').fill('Operations guide');
  await dialog.getByRole('button', { name: '+ Link' }).click();
  await expect(dialog.getByText('Operations guide')).toBeVisible();
  await dialog.getByRole('button', { name: 'Unlink document Launch brief' }).click();
  await expect(dialog.getByText('Launch brief')).toHaveCount(0);
  const dialogBounds = await dialog.boundingBox();
  expect(dialogBounds).not.toBeNull();
  expect(dialogBounds!.x).toBeGreaterThanOrEqual(0);
  expect(dialogBounds!.x + dialogBounds!.width).toBeLessThanOrEqual(361);
  expect(dialogBounds!.y).toBeGreaterThanOrEqual(0);
  expect(dialogBounds!.y + dialogBounds!.height).toBeLessThanOrEqual(801);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(openButton).toBeFocused();

  await page.getByRole('button', { name: '+ New Project' }).first().click();
  const createDialog = page.getByRole('dialog', { name: 'Create New Project' });
  await expect(createDialog).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('workspace-hub-create-project-mobile-360.png') });
  await expect(createDialog.getByLabel('Project Name')).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(createDialog.getByRole('button', { name: 'Create Project' })).toBeFocused();
  await createDialog.getByLabel('Project Name').fill('Quarterly planning');
  await createDialog.getByLabel('Description').fill('A real project created by the API fixture.');
  await createDialog.getByRole('button', { name: 'Create Project' }).click();
  await expect(page.getByRole('status')).toContainText('Created project "Quarterly planning".');
  await expect(page.getByRole('heading', { name: 'Quarterly planning' })).toBeVisible();
});

test('Workspace Hub distinguishes a failed load and supports retry', async ({ page }, testInfo) => {
  let requests = 0;
  await page.route('**/api/v1/projects**', (route) => {
    requests += 1;
    return requests <= 2
      ? route.fulfill({ status: 503, contentType: 'application/json', body: '{"detail":"Temporary workspace outage."}' })
      : route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ projects }) });
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await navigateToWorkspaceHub(page, 1440);
  await expect(page.getByRole('heading', { name: 'Projects could not be loaded' })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('workspace-hub-project-load-error-desktop-1440.png') });
  await page.getByRole('button', { name: /Retry Connection/ }).click();
  await expect(page.getByRole('heading', { name: projects[0].name })).toBeVisible();
});

test('Workspace Hub project detail failure is announced instead of leaving stale details', async ({ page }) => {
  await page.route('**/api/v1/projects**', async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === '/api/v1/projects/project-1' && route.request().method() === 'GET') {
      return route.fulfill({ status: 503, contentType: 'application/json', body: '{"detail":"Detail service unavailable."}' });
    }
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ projects }) });
  });
  await page.setViewportSize({ width: 1024, height: 768 });
  await navigateToWorkspaceHub(page, 1024);
  await page.getByRole('button', { name: /Open/ }).click();
  await expect(page.getByRole('alert')).toContainText('Failed to fetch full project details.');
  await expect(page.getByText('No tasks yet. Add one above!')).toBeVisible();
});
