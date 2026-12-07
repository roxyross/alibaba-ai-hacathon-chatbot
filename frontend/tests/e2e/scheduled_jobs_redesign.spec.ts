import { expect, test, type Page } from '@playwright/test';

const viewports = [
  { name: 'desktop-1920', width: 1920, height: 1080 },
  { name: 'desktop-1440', width: 1440, height: 900 },
  { name: 'laptop-1024', width: 1024, height: 768 },
  { name: 'tablet-768', width: 768, height: 1024 },
  { name: 'mobile-390', width: 390, height: 844 },
  { name: 'mobile-360', width: 360, height: 800 },
];

const jobs = [{
  id: 'job-1',
  name: 'Daily portfolio recap',
  description: 'Summarize portfolio changes for the morning review.',
  schedule: 'Every day at 08:00 AM',
  timezone: 'Asia/Karachi (PKT, UTC+5)',
  status: 'Active',
  next_run: '2026-11-27T03:00:00Z',
}];

const executions = [{
  id: 'execution-1',
  job_id: 'job-1',
  status: 'success',
  triggered_by: 'scheduler',
  duration_ms: 824,
  result_summary: 'Portfolio summary completed.',
  error_message: null,
  created_at: '2026-11-25T08:00:00Z',
}];

const navigateToJobs = async (page: Page, width: number) => {
  await page.goto('/');
  if (width <= 768) await page.getByRole('button', { name: 'Toggle sidebar' }).click();
  await page.getByRole('button', { name: /Productivity/ }).click();
  await page.getByRole('button', { name: 'Scheduled Jobs', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Scheduled Automation' })).toBeVisible();
  if (width <= 768) {
    await expect.poll(() => page.locator('.session-sidebar').evaluate((element) => element.getBoundingClientRect().right)).toBeLessThanOrEqual(1);
  }
};

const installApiFixtures = async (page: Page, list: unknown = { jobs: [] }) => {
  await page.route('**/api/v1/**', (route) => route.fulfill({
    status: 404,
    contentType: 'application/json',
    body: '{"detail":"Unavailable in this UI test."}',
  }));
  await page.route('**/api/v1/sessions**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '[]' }));
  await page.route('**/api/v1/ai/providers/health', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '{"providers":[]}' }));
  await page.route('**/api/v1/models**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '{"providers":[]}' }));
  await page.route('**/api/v1/auth/me', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '{"id":"jobs-ui-test","email":"jobs@example.test","is_active":true}' }));
  await page.route('**/api/v1/jobs**', async (route) => {
    const url = new URL(route.request().url());
    const method = route.request().method();
    if (url.pathname === '/api/v1/jobs' && method === 'GET') {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(list) });
    }
    if (url.pathname === '/api/v1/jobs' && method === 'POST') {
      const request = route.request().postDataJSON() as { name: string; description: string; schedule: string; timezone: string };
      return route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify({ job: {
        id: 'job-created', name: request.name, description: request.description, schedule: request.schedule,
        timezone: request.timezone, status: 'Active', next_run: '2026-11-27T03:00:00Z',
      } }) });
    }
    if (url.pathname === '/api/v1/jobs/job-1/status' && method === 'PATCH') {
      const body = route.request().postDataJSON() as { status: string };
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ job: { status: body.status } }) });
    }
    if (url.pathname === '/api/v1/jobs/job-1/run' && method === 'POST') {
      return route.fulfill({ status: 503, contentType: 'application/json', body: '{"detail":"Agent execution is unavailable in this UI test."}' });
    }
    if (url.pathname === '/api/v1/jobs/job-1/history' && method === 'GET') {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ executions }) });
    }
    if (url.pathname === '/api/v1/jobs/job-1' && method === 'DELETE') {
      return route.fulfill({ status: 200, contentType: 'application/json', body: '{"status":"success"}' });
    }
    return route.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
  });
  await page.addInitScript(() => {
    localStorage.setItem('roxy.access_token', 'jobs-ui-test-token');
    localStorage.setItem('roxy_guest_prompt_count', '0');
    localStorage.setItem('roxy-theme', 'light');
  });
};

test.beforeEach(async ({ page }) => installApiFixtures(page));

for (const viewport of viewports) {
  test(`Scheduled Jobs empty and loading states at ${viewport.name}`, async ({ page }, testInfo) => {
    let releaseJobs: (() => void) | undefined;
    const jobsResponseGate = new Promise<void>((resolve) => { releaseJobs = resolve; });
    await page.route('**/api/v1/jobs', async (route) => {
      await jobsResponseGate;
      return route.fulfill({ status: 200, contentType: 'application/json', body: '{"jobs":[]}' });
    });
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await navigateToJobs(page, viewport.width);
    const view = page.locator('.sched-view');
    await expect(page.getByRole('status').filter({ hasText: 'Loading scheduled jobs' })).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath(`scheduled-jobs-${viewport.name}-loading.png`) });
    releaseJobs?.();
    await expect(page.getByRole('heading', { name: 'No scheduled jobs yet' })).toBeVisible();
    await expect(page.getByText('Engine Active')).toHaveCount(0);
    const bounds = await view.evaluate((root) => ({
      viewport: window.innerWidth,
      pageWidth: document.documentElement.scrollWidth,
      rootWidth: root.clientWidth,
      rootScrollWidth: root.scrollWidth,
      title: (() => { const rect = root.querySelector('.sched-view__title')!.getBoundingClientRect(); return { left: rect.left, right: rect.right }; })(),
    }));
    expect(bounds.pageWidth).toBeLessThanOrEqual(viewport.width);
    expect(bounds.rootScrollWidth).toBeLessThanOrEqual(bounds.rootWidth + 1);
    expect(bounds.title.left).toBeGreaterThanOrEqual(-1);
    expect(bounds.title.right).toBeLessThanOrEqual(viewport.width + 1);
    if (viewport.width <= 768) {
      const targets = await view.locator('.sched-view__plus-btn, .voice-input-control__btn, .sched-view__send-btn').evaluateAll((items) => items.map((item) => {
        const rect = item.getBoundingClientRect();
        return { width: rect.width, height: rect.height };
      }));
      for (const target of targets) {
        expect(target.width).toBeGreaterThanOrEqual(44);
        expect(target.height).toBeGreaterThanOrEqual(44);
      }
    }
    await page.screenshot({ path: testInfo.outputPath(`scheduled-jobs-${viewport.name}-empty-light.png`) });
    await page.getByRole('button', { name: 'Toggle theme' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await page.screenshot({ path: testInfo.outputPath(`scheduled-jobs-${viewport.name}-empty-dark.png`) });
  });
}

for (const viewport of viewports) {
  test(`Scheduled Jobs populated row and controls at ${viewport.name}`, async ({ page }, testInfo) => {
    await page.route('**/api/v1/jobs', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ jobs }) }));
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await navigateToJobs(page, viewport.width);
    const row = page.locator('.sched-job-row');
    await expect(row.getByRole('heading', { name: jobs[0].name })).toBeVisible();
    await expect(row.getByRole('button', { name: /Run Now/ })).toBeVisible();
    await expect(row.getByRole('button', { name: /History/ })).toBeVisible();
    const bounds = await row.evaluate((element) => {
      const rect = element.getBoundingClientRect();
      return { pageWidth: document.documentElement.scrollWidth, viewport: window.innerWidth, left: rect.left, right: rect.right };
    });
    expect(bounds.pageWidth).toBeLessThanOrEqual(viewport.width);
    expect(bounds.left).toBeGreaterThanOrEqual(-1);
    expect(bounds.right).toBeLessThanOrEqual(viewport.width + 1);
    if (viewport.width <= 768) {
      const controls = await row.locator('.sched-job-row__actions button').evaluateAll((items) => items.map((item) => {
        const rect = item.getBoundingClientRect();
        return { width: rect.width, height: rect.height };
      }));
      for (const control of controls) {
        expect(control.width).toBeGreaterThanOrEqual(44);
        expect(control.height).toBeGreaterThanOrEqual(44);
      }
    }
    await page.screenshot({ path: testInfo.outputPath(`scheduled-jobs-${viewport.name}-populated-light.png`) });
    await row.getByRole('button', { name: 'Pause', exact: true }).click();
    await expect(row.getByText('Pause', { exact: true })).toBeVisible();
    await row.getByRole('button', { name: 'Resume', exact: true }).click();
    await expect(row.getByText('Active', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Toggle theme' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expect.poll(() => row.evaluate((element) => getComputedStyle(element).backgroundColor)).toBe('rgb(23, 33, 33)');
    const darkColors = await row.evaluate((element) => ({
      background: getComputedStyle(element).backgroundColor,
      title: getComputedStyle(element.querySelector('.sched-job-row__name')!).color,
      description: getComputedStyle(element.querySelector('.sched-job-row__desc')!).color,
    }));
    expect(darkColors).toEqual({
      background: 'rgb(23, 33, 33)',
      title: 'rgb(226, 232, 231)',
      description: 'rgb(179, 193, 193)',
    });
    await page.screenshot({ path: testInfo.outputPath(`scheduled-jobs-${viewport.name}-populated-dark.png`) });
  });
}

test('Scheduled Jobs creates with the displayed fixed schedule and selected timezone, and fails honestly', async ({ page }, testInfo) => {
  let requestBody: Record<string, unknown> | undefined;
  await page.route('**/api/v1/jobs', async (route) => {
    if (route.request().method() === 'POST') {
      requestBody = route.request().postDataJSON() as Record<string, unknown>;
      return route.fulfill({ status: 503, contentType: 'application/json', body: '{"detail":"Job creation unavailable in this UI test."}' });
    }
    return route.fulfill({ status: 200, contentType: 'application/json', body: '{"jobs":[]}' });
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await navigateToJobs(page, 390);
  const prompt = page.getByRole('textbox', { name: 'Scheduled task instructions' });
  await expect(page.getByRole('log', { name: 'Scheduling conversation' })).toContainText('New tasks currently repeat daily at 8:00 AM');
  await page.getByRole('button', { name: 'Tools and actions' }).click();
  const menu = page.getByRole('dialog', { name: 'Quick actions and scheduling options' });
  await expect(menu).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('scheduled-jobs-tools-menu-mobile-390.png') });
  const menuBounds = await menu.boundingBox();
  expect(menuBounds).not.toBeNull();
  expect(menuBounds!.x).toBeGreaterThanOrEqual(0);
  expect(menuBounds!.x + menuBounds!.width).toBeLessThanOrEqual(391);
  expect(menuBounds!.y).toBeGreaterThanOrEqual(0);
  expect(menuBounds!.y + menuBounds!.height).toBeLessThanOrEqual(845);
  const menuTargets = await menu.locator('.plus-menu__item, .plus-menu__model-picker select').evaluateAll((items) => items.map((item) => {
    const rect = item.getBoundingClientRect();
    return { width: rect.width, height: rect.height };
  }));
  for (const target of menuTargets) expect(target.height).toBeGreaterThanOrEqual(44);
  await expect(menu.getByRole('button', { name: /Add files/ })).toBeDisabled();
  await expect(menu.getByRole('button', { name: /Add folder/ })).toBeDisabled();
  await menu.getByLabel('Timezone').selectOption('UTC');
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Tools and actions' })).toBeFocused();
  await prompt.fill('Run weekly planning report every Monday at 9 AM');
  await page.getByRole('button', { name: 'Send scheduled prompt' }).click();
  await expect(page.getByRole('alert')).toContainText('Job registration failed: Job creation unavailable in this UI test.');
  await expect(page.getByRole('log', { name: 'Scheduling conversation' })).not.toContainText('Scheduled task created');
  await expect.poll(() => requestBody).toMatchObject({
    schedule: 'Every day at 08:00 AM',
    timezone: 'UTC',
  });
});

test('Scheduled Jobs displays a created job only after the API confirms creation', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await navigateToJobs(page, 1440);
  await page.getByRole('textbox', { name: 'Scheduled task instructions' }).fill('Run a daily morning portfolio recap');
  await page.getByRole('button', { name: 'Send scheduled prompt' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'registered successfully on server' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Run a daily morning portfolio recap' })).toBeVisible();
  await expect(page.getByText('Every day at 08:00 AM', { exact: false })).toBeVisible();
});

test('Scheduled Jobs history dialog shows records, supports keyboard close, and restores focus', async ({ page }, testInfo) => {
  await page.route('**/api/v1/jobs', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ jobs }) }));
  await page.setViewportSize({ width: 360, height: 800 });
  await navigateToJobs(page, 360);
  const historyButton = page.getByRole('button', { name: /History/ });
  await historyButton.click();
  const dialog = page.getByRole('dialog', { name: 'Execution History' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText('Portfolio summary completed.')).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Close execution history' })).toBeFocused();
  await page.screenshot({ path: testInfo.outputPath('scheduled-jobs-history-mobile-360.png') });
  const bounds = await dialog.boundingBox();
  expect(bounds).not.toBeNull();
  expect(bounds!.x).toBeGreaterThanOrEqual(0);
  expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(361);
  expect(bounds!.y).toBeGreaterThanOrEqual(0);
  expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(801);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(historyButton).toBeFocused();
});

test('Scheduled Jobs retries load errors and does not show an empty state beside the failure', async ({ page }, testInfo) => {
  let requests = 0;
  await page.route('**/api/v1/jobs', (route) => {
    requests += 1;
    return requests <= 2
      ? route.fulfill({ status: 503, contentType: 'application/json', body: '{"detail":"Temporary scheduler outage."}' })
      : route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ jobs }) });
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await page.getByRole('button', { name: /Productivity/ }).click();
  await page.getByRole('button', { name: 'Scheduled Jobs', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('Temporary scheduler outage.');
  await expect(page.getByRole('heading', { name: 'No scheduled jobs yet' })).toHaveCount(0);
  await page.screenshot({ path: testInfo.outputPath('scheduled-jobs-load-error-desktop-1440.png') });
  await page.getByRole('button', { name: /Retry Connection/ }).click();
  await expect(page.getByRole('heading', { name: jobs[0].name })).toBeVisible();
});

test('Scheduled Jobs run failure and delete confirmation reflect the server result', async ({ page }) => {
  await page.route('**/api/v1/jobs', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ jobs }) }));
  await page.setViewportSize({ width: 1024, height: 768 });
  await navigateToJobs(page, 1024);
  const row = page.locator('.sched-job-row');
  await row.getByRole('button', { name: /Run Now/ }).click();
  await expect(page.getByRole('alert')).toContainText('Failed to run task: Agent execution is unavailable in this UI test.');
  await expect(page.getByRole('status').filter({ hasText: 'ran successfully' })).toHaveCount(0);
  page.once('dialog', (dialog) => dialog.accept());
  await row.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('Scheduled job deleted successfully.');
  await expect(row).toHaveCount(0);
});
