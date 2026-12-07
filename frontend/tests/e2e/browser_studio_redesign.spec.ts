import { expect, test } from '@playwright/test';

const viewports = [
  { name: 'desktop-1920', width: 1920, height: 1080 },
  { name: 'desktop-1440', width: 1440, height: 900 },
  { name: 'laptop-1024', width: 1024, height: 768 },
  { name: 'tablet-768', width: 768, height: 1024 },
  { name: 'mobile-390', width: 390, height: 844 },
  { name: 'mobile-360', width: 360, height: 800 },
];

const contrastRatio = (foreground: string, background: string) => {
  const luminance = (rgb: string) => {
    const channels = rgb.match(/[\d.]+/g)?.slice(0, 3).map(Number) ?? [0, 0, 0];
    const linear = channels.map((value) => {
      const channel = value / 255;
      return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
  };
  const values = [luminance(foreground), luminance(background)].sort((a, b) => b - a);
  return (values[0] + 0.05) / (values[1] + 0.05);
};

test.beforeEach(async ({ page }) => {
  await page.route('**/api/v1/**', (route) => route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ detail: 'Mocked endpoint unavailable in this UI test.' }) }));
  await page.route('**/api/v1/sessions**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '[]' }));
  await page.route('**/api/v1/ai/providers/health', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ providers: [] }) }));
  await page.route('**/api/v1/models**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ providers: [] }) }));
  await page.route('**/api/v1/auth/me', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ id: 'browser-ui-test', email: 'browser@example.test', is_active: true }) }));
  await page.route('**/api/v1/browser/tasks**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ tasks: [], total: 0 }) }));
  await page.route('**/api/v1/browser/navigate', (route) => route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ detail: 'Browser runtime unavailable in this UI test.' }) }));
  await page.addInitScript(() => {
    localStorage.setItem('roxy.access_token', 'browser-ui-test-token');
    localStorage.setItem('roxy_guest_prompt_count', '0');
    localStorage.setItem('roxy-theme', 'light');
  });
});

for (const viewport of viewports) {
  test(`Browser Studio controls and layout at ${viewport.name}`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await page.goto('/');
    if (viewport.width <= 768) await page.getByRole('button', { name: 'Toggle sidebar' }).click();
    await page.getByRole('button', { name: 'Autonomous Workspaces (3 items)' }).click();
    await page.getByRole('button', { name: 'Browser Studio' }).click();

    await expect(page.getByRole('heading', { name: 'Browser Studio' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Live Inspector' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Automation Flows' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Task Logs' })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width);
    await page.screenshot({ path: testInfo.outputPath(`browser-studio-${viewport.name}-light.png`) });

    await page.getByPlaceholder(/Enter any target website URL/).fill('https://example.com');
    const inspectButton = page.getByRole('button', { name: 'Inspect Page' });
    const lightColors = await inspectButton.evaluate((element) => {
      const style = getComputedStyle(element);
      return { foreground: style.color, background: style.backgroundColor };
    });
    expect(contrastRatio(lightColors.foreground, lightColors.background)).toBeGreaterThanOrEqual(4.5);
    await page.getByRole('button', { name: 'Inspect Page' }).click();
    await expect(page.locator('.browser-studio__alert--error')).toContainText('Browser runtime unavailable');

    await page.getByRole('button', { name: 'Automation Flows' }).click();
    await expect(page.getByText('Autonomous Multi-Step Flow Runner')).toBeVisible();
    await page.getByRole('button', { name: 'Task Logs' }).click();
    await expect(page.getByText(/You have no saved browser automation tasks/)).toBeVisible();
    await page.getByRole('button', { name: 'Toggle theme' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await page.getByRole('button', { name: 'Live Inspector' }).click();
    const darkColors = await inspectButton.evaluate((element) => {
      const style = getComputedStyle(element);
      return { foreground: style.color, background: style.backgroundColor };
    });
    expect(contrastRatio(darkColors.foreground, darkColors.background)).toBeGreaterThanOrEqual(4.5);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width);
    await page.screenshot({ path: testInfo.outputPath(`browser-studio-${viewport.name}-dark.png`) });
  });
}

test('saved browser task details are keyboard accessible and restore focus on Escape', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.route('**/api/v1/browser/tasks*', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        tasks: [{
          id: 'task-1',
          user_id: 'browser-ui-test',
          title: 'Research accessible navigation',
          url: 'https://example.test/research',
          status: 'completed',
          action_type: 'extract',
          actions: [{ type: 'navigate' }],
          result_data: { data: { page_title: 'Research page' } },
          tags: ['research'],
          created_at: '2026-11-26T10:00:00Z',
        }],
        total: 1,
      }),
    }),
  );

  await page.goto('/');
  await page.getByRole('button', { name: 'Autonomous Workspaces (3 items)' }).click();
  await page.getByRole('button', { name: 'Browser Studio' }).click();
  await page.getByRole('button', { name: 'Task Logs' }).click();

  const openTask = page.getByRole('button', { name: 'View browser task Research accessible navigation' });
  await expect(openTask).toBeVisible();
  await openTask.focus();
  await page.keyboard.press('Enter');

  const dialog = page.getByRole('dialog', { name: 'Research accessible navigation' });
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText('https://example.test/research');
  await page.screenshot({ path: test.info().outputPath('browser-task-details-dialog-1440.png') });
  const lightCodeColors = await dialog.locator('.browser-studio__modal-json').evaluate((element) => {
    const style = getComputedStyle(element);
    return { foreground: style.color, background: style.backgroundColor };
  });
  expect(contrastRatio(lightCodeColors.foreground, lightCodeColors.background)).toBeGreaterThanOrEqual(4.5);
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(openTask).toBeFocused();

  await page.getByRole('button', { name: 'Toggle theme' }).click();
  await openTask.focus();
  await page.keyboard.press('Enter');
  await expect(dialog).toBeVisible();
  const darkCodeColors = await dialog.locator('.browser-studio__modal-json').evaluate((element) => {
    const style = getComputedStyle(element);
    return { foreground: style.color, background: style.backgroundColor };
  });
  expect(contrastRatio(darkCodeColors.foreground, darkCodeColors.background)).toBeGreaterThanOrEqual(4.5);
  await page.keyboard.press('Escape');
  await expect(openTask).toBeFocused();
});

test('Browser Studio flow failure is retryable and a successful flow refreshes saved tasks', async ({ page }, testInfo) => {
  let executeAttempts = 0;
  let flowSucceeded = false;
  const savedTask = {
    id: 'flow-task-1',
    user_id: 'browser-ui-test',
    title: 'Weekly market extraction',
    url: 'https://example.test/market',
    status: 'completed',
    action_type: 'extract',
    actions: [{ type: 'navigate' }, { type: 'extract', extract_type: 'tables' }],
    result_data: { data: { tables: 1 } },
    tags: ['market', 'weekly'],
    created_at: '2026-11-27T10:00:00Z',
  };
  await page.route('**/api/v1/browser/tasks**', (route) => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify(flowSucceeded ? { tasks: [savedTask], total: 1 } : { tasks: [], total: 0 }),
  }));
  const executePayloads: Array<Record<string, unknown>> = [];
  await page.route('**/api/v1/browser/execute', async (route) => {
    executeAttempts += 1;
    executePayloads.push(route.request().postDataJSON() as Record<string, unknown>);
    if (executeAttempts === 1) {
      await route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ detail: 'Automation service temporarily unavailable.' }) });
      return;
    }
    flowSucceeded = true;
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ status: 'completed', extracted: { tables: 1 }, saved: true }) });
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await page.getByRole('button', { name: 'Toggle sidebar' }).click();
  await page.getByRole('button', { name: 'Autonomous Workspaces (3 items)' }).click();
  await page.getByRole('button', { name: 'Browser Studio' }).click();
  await page.getByRole('button', { name: 'Automation Flows' }).click();
  const inputs = page.locator('.browser-studio__input');
  await inputs.nth(0).fill('https://example.test/market');
  await inputs.nth(1).fill('Weekly market extraction');
  await page.locator('.browser-studio__select').selectOption('tables');
  await inputs.nth(2).fill('market, weekly');
  const runFlow = page.getByRole('button', { name: 'Execute Web Flow' });
  await runFlow.click();
  await expect(page.locator('.browser-studio__alert--error')).toContainText('temporarily unavailable');
  await expect(runFlow).toBeEnabled();
  await expect(inputs.nth(0)).toHaveValue('https://example.test/market');
  await page.screenshot({ path: testInfo.outputPath('browser-flow-retryable-error-mobile.png') });

  await runFlow.click();
  await expect(page.getByText('Pipeline COMPLETED')).toBeVisible();
  await expect(page.locator('.browser-studio__flow-json')).toContainText('"saved": true');
  await expect.poll(() => executePayloads).toHaveLength(2);
  expect(executePayloads[0]).toMatchObject({
    url: 'https://example.test/market',
    title: 'Weekly market extraction',
    save_task: true,
    tags: ['market', 'weekly'],
  });
  expect(executePayloads[0]?.actions).toEqual([
    { type: 'navigate' },
    { type: 'extract', extract_type: 'tables' },
    { type: 'wait', seconds: 0.5 },
    { type: 'screenshot' },
  ]);
  await page.screenshot({ path: testInfo.outputPath('browser-flow-success-mobile.png') });
  await page.getByRole('button', { name: 'Task Logs' }).click();
  const openTask = page.getByRole('button', { name: 'View browser task Weekly market extraction' });
  await expect(openTask).toBeVisible();
  await openTask.click();
  await expect(page.getByRole('dialog', { name: 'Weekly market extraction' })).toContainText('https://example.test/market');
});
