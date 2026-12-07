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
