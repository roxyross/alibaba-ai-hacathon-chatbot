import { expect, test } from '@playwright/test';

const viewports = [
  { name: 'desktop-1920', width: 1920, height: 1080 },
  { name: 'desktop-1440', width: 1440, height: 900 },
  { name: 'laptop-1024', width: 1024, height: 768 },
  { name: 'tablet-768', width: 768, height: 1024 },
  { name: 'mobile-390', width: 390, height: 844 },
  { name: 'mobile-360', width: 360, height: 800 },
];

test.beforeEach(async ({ page }) => {
  await page.route('**/api/v1/**', (route) => route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ detail: 'Mocked endpoint unavailable in this UI test.' }) }));
  await page.route('**/api/v1/sessions**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '[]' }));
  await page.route('**/api/v1/ai/providers/health', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ providers: [] }) }));
  await page.route('**/api/v1/models**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ providers: [] }) }));
  await page.route('**/api/v1/auth/me', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ id: 'task-ui-test', email: 'task@example.test', is_active: true }) }));
  await page.route('**/api/v1/devices', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '[]' }));
  await page.addInitScript(() => {
    localStorage.setItem('roxy.access_token', 'task-ui-test-token');
    localStorage.setItem('roxy_guest_prompt_count', '0');
    localStorage.setItem('roxy-theme', 'light');
  });
});

for (const viewport of viewports) {
  test(`New Task dialog keyboard and responsive behavior at ${viewport.name}`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await page.goto('/');
    if (viewport.width <= 768) await page.getByRole('button', { name: 'Toggle sidebar' }).click();
    const launcher = page.locator('.session-sidebar__new-task-btn');
    await expect(launcher).toBeVisible();
    await launcher.click();

    const dialog = page.getByRole('dialog', { name: 'Launch New ROXY Task' });
    await expect(dialog).toBeVisible();
    await expect(page.locator('#task-title')).toBeFocused();
    await expect(page.getByLabel('Target Device')).toHaveValue('');
    await expect(page.getByLabel('Target Device').locator('option').first()).toHaveText('Host (default)');
    const bounds = await dialog.boundingBox();
    expect(bounds).not.toBeNull();
    expect(bounds!.x).toBeGreaterThanOrEqual(0);
    expect(bounds!.y).toBeGreaterThanOrEqual(0);
    expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(viewport.width + 1);
    expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(viewport.height + 1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width);
    await page.screenshot({ path: testInfo.outputPath(`task-${viewport.name}-light.png`) });

    await page.getByRole('button', { name: 'Full-Stack Web App Development' }).click();
    await expect(page.locator('#task-title')).toHaveValue('Full-Stack Web App Development');
    await expect(page.locator('#task-prompt')).toHaveValue(/Scaffold a modern React/);
    const autonomous = page.getByRole('radio', { name: 'Autonomous Operator' });
    const guided = page.getByRole('radio', { name: 'Supervised / Guided' });
    await autonomous.focus();
    await page.keyboard.press('ArrowDown');
    await expect(guided).toBeFocused();
    await expect(guided).toHaveAttribute('aria-checked', 'true');
    await page.keyboard.press('ArrowUp');
    await expect(autonomous).toBeFocused();
    await expect(autonomous).toHaveAttribute('aria-checked', 'true');

    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    if (viewport.width > 768) await expect(launcher).toBeFocused();
    await page.getByRole('button', { name: 'Toggle theme' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    if (viewport.width <= 768) await page.getByRole('button', { name: 'Toggle sidebar' }).click();
    await expect(launcher).toBeInViewport();
    await launcher.click();
    await expect(dialog).toBeVisible();
    const darkBounds = await dialog.boundingBox();
    expect(darkBounds).not.toBeNull();
    expect(darkBounds!.x + darkBounds!.width).toBeLessThanOrEqual(viewport.width + 1);
    expect(darkBounds!.y + darkBounds!.height).toBeLessThanOrEqual(viewport.height + 1);
    await page.screenshot({ path: testInfo.outputPath(`task-${viewport.name}-dark.png`) });
    await page.locator('.new-task-modal__backdrop').click({ position: { x: 2, y: 2 } });
    await expect(dialog).toHaveCount(0);
  });
}

async function openTaskDialog(page: import('@playwright/test').Page) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await page.locator('.session-sidebar__new-task-btn').click();
  return page.getByRole('dialog', { name: 'Launch New ROXY Task' });
}

const createdTaskSession = {
  id: 'new-task-created',
  title: '[Task] Regression task',
  provider: 'gemini',
  model: 'gemini-4-argon',
  session_type: 'task',
  created_at: '2026-11-27T12:00:00Z',
  updated_at: '2026-11-27T12:00:00Z',
  message_count: 0,
};

test('New Task waits for session creation, blocks dismissal, and starts one task stream', async ({ page }, testInfo) => {
  let releaseCreate!: () => void;
  let signalCreate!: () => void;
  const createStarted = new Promise<void>((resolve) => { signalCreate = resolve; });
  const createReleased = new Promise<void>((resolve) => { releaseCreate = resolve; });
  let createCount = 0;
  await page.route('**/api/v1/sessions**', async (route) => {
    if (route.request().method() !== 'POST') {
      await route.fulfill({ status: 200, contentType: 'application/json', body: '[]' });
      return;
    }
    createCount += 1;
    signalCreate();
    await createReleased;
    await route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify(createdTaskSession) });
  });
  await page.route('**/api/v1/runtime/chat/stream', async (route) => {
    await route.fulfill({ status: 200, contentType: 'text/event-stream', body: 'data: {"delta":"Task accepted."}\n\ndata: {"done":true,"response":"Task accepted.","agent_slug":"coding"}\n\n' });
  });

  const dialog = await openTaskDialog(page);
  await dialog.getByLabel('Task Title / Goal *').fill('Regression task');
  await dialog.getByLabel('Detailed Instructions & Constraints').fill('Verify the task session flow.');
  await dialog.getByRole('button', { name: 'Launch Autonomous Task' }).click();
  await createStarted;
  await expect(dialog.getByRole('button', { name: 'Launching...' })).toBeDisabled();
  await page.screenshot({ path: testInfo.outputPath('task-session-creating-mobile.png') });
  await page.keyboard.press('Escape');
  await expect(dialog).toBeVisible();
  await page.locator('.new-task-modal__backdrop').click({ position: { x: 2, y: 2 } });
  await expect(dialog).toBeVisible();
  const streamRequest = page.waitForRequest((request) => request.url().includes('/api/v1/runtime/chat/stream') && request.method() === 'POST');
  releaseCreate();
  await expect(dialog).toHaveCount(0);
  const streamedTask = await streamRequest;
  expect(createCount).toBe(1);
  expect(streamedTask.postDataJSON()).toMatchObject({
    session_id: 'new-task-created',
    message: expect.stringContaining('Verify the task session flow.'),
    agent_override: 'coding',
  });
});

test('New Task keeps the form open after session creation fails and allows a retry', async ({ page }, testInfo) => {
  let attempts = 0;
  await page.route('**/api/v1/sessions**', async (route) => {
    if (route.request().method() !== 'POST') {
      await route.fulfill({ status: 200, contentType: 'application/json', body: '[]' });
      return;
    }
    attempts += 1;
    if (attempts === 1) {
      await route.fulfill({ status: 503, contentType: 'application/json', body: '{"detail":"Task service unavailable"}' });
      return;
    }
    await route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify(createdTaskSession) });
  });
  await page.route('**/api/v1/runtime/chat/stream', (route) => route.fulfill({
    status: 200,
    contentType: 'text/event-stream',
    body: 'data: {"delta":"Task accepted."}\n\ndata: {"done":true,"response":"Task accepted.","agent_slug":"coding"}\n\n',
  }));
  const dialog = await openTaskDialog(page);
  await dialog.getByLabel('Task Title / Goal *').fill('Regression task');
  await dialog.getByLabel('Detailed Instructions & Constraints').fill('Preserve this text for retry.');
  await dialog.getByRole('button', { name: 'Launch Autonomous Task' }).click();
  await expect(dialog.getByRole('alert')).toContainText('503');
  await page.screenshot({ path: testInfo.outputPath('task-session-failure-mobile.png') });
  await expect(dialog.getByLabel('Task Title / Goal *')).toHaveValue('Regression task');
  await expect(dialog.getByLabel('Detailed Instructions & Constraints')).toHaveValue('Preserve this text for retry.');
  await expect(dialog.getByRole('button', { name: 'Launch Autonomous Task' })).toBeEnabled();
  const streamRequest = page.waitForRequest((request) => request.url().includes('/api/v1/runtime/chat/stream') && request.method() === 'POST');
  await dialog.getByRole('button', { name: 'Launch Autonomous Task' }).click();
  await expect(dialog).toHaveCount(0);
  const streamedTask = await streamRequest;
  expect(streamedTask.postDataJSON()).toMatchObject({ session_id: 'new-task-created', agent_override: 'coding' });
  expect(attempts).toBe(2);
});
