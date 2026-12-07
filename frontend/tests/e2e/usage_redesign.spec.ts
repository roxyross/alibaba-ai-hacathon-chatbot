import { expect, test, type Page } from '@playwright/test';

const viewports = [
  { name: 'desktop-1920', width: 1920, height: 1080 },
  { name: 'desktop-1440', width: 1440, height: 900 },
  { name: 'laptop-1024', width: 1024, height: 768 },
  { name: 'tablet-768', width: 768, height: 1024 },
  { name: 'mobile-390', width: 390, height: 844 },
  { name: 'mobile-360', width: 360, height: 800 },
];

const usageData = {
  remaining_credits: 12.5,
  used_this_month: 3.2,
  estimated_cost_usd: 1.25,
  estimated_cost_pkr: 375,
  timeline: Array.from({ length: 30 }, (_, index) => ({ tokens: 1000 + (index * 170) })),
  recent_activity: [{
    id: 'usage-1', feature: 'Chat', model: 'Configured model', tokens: 2400,
    cost_usd: 0.12, cost_pkr: 36, time: '2026-11-25T09:15:00Z',
  }],
};

const setupApis = async (page: Page) => {
  await page.route('**/api/v1/**', (route) => route.fulfill({
    status: 404, contentType: 'application/json', body: '{"detail":"Not configured in this Usage UI test."}',
  }));
  await page.route('**/api/v1/sessions**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '[]' }));
  await page.route('**/api/v1/auth/me', (route) => route.fulfill({
    status: 200, contentType: 'application/json', body: '{"id":"usage-ui-test","email":"usage@example.test","is_active":true}',
  }));
  await page.route('**/api/v1/usage/stats', (route) => route.fulfill({
    status: 200, contentType: 'application/json', body: JSON.stringify(usageData),
  }));
  await page.addInitScript(() => {
    localStorage.setItem('roxy.access_token', 'usage-ui-test-token');
    localStorage.setItem('roxy_guest_prompt_count', '0');
    localStorage.setItem('roxy-theme', 'light');
  });
};

const navigateToUsage = async (page: Page, width: number) => {
  await page.goto('/');
  if (width <= 768) await page.getByRole('button', { name: 'Toggle sidebar' }).click();
  await page.getByRole('button', { name: /Business & Account/ }).click();
  await page.getByRole('button', { name: 'Usage & Telemetry', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Token Usage & Credits' })).toBeVisible();
  if (width <= 768) {
    await expect.poll(() => page.locator('.session-sidebar').evaluate((element) => element.getBoundingClientRect().right)).toBeLessThanOrEqual(1);
  }
};

for (const viewport of viewports) {
  test(`Usage dashboard is responsive at ${viewport.name}`, async ({ page }, testInfo) => {
    await setupApis(page);
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await navigateToUsage(page, viewport.width);
    await expect(page.getByText('12.50', { exact: false }).first()).toBeVisible();
    await expect(page.locator('.activity-table__row').getByText('Chat')).toBeVisible();
    await expect(page.getByText('Configured model')).toBeVisible();
    await expect(page.getByText('~42% of monthly quota')).toHaveCount(0);
    await expect(page.getByText('Ready for all models')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Top-Up $5' })).toBeVisible();
    const pageWidth = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, viewport: innerWidth }));
    expect(pageWidth.scroll).toBeLessThanOrEqual(pageWidth.viewport);
    const interactiveBoxes = await page.locator('.usage-view button').evaluateAll((items) => items.map((item) => {
      const rect = item.getBoundingClientRect();
      return { width: rect.width, height: rect.height, right: rect.right };
    }));
    for (const box of interactiveBoxes) {
      expect(box.height).toBeGreaterThanOrEqual(44);
      expect(box.right).toBeLessThanOrEqual(viewport.width + 1);
      if (viewport.width <= 768) expect(box.width).toBeGreaterThanOrEqual(44);
    }
    await page.screenshot({ path: testInfo.outputPath(`usage-${viewport.name}-populated-light.png`) });
    await page.getByRole('button', { name: 'Toggle theme' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await page.screenshot({ path: testInfo.outputPath(`usage-${viewport.name}-populated-dark.png`) });
  });
}

test('Usage checkout failure is announced without changing wallet values', async ({ page }) => {
  await setupApis(page);
  await page.route('**/api/v1/billing/topup-checkout', (route) => route.fulfill({
    status: 503, contentType: 'application/json', body: '{"detail":"Checkout is unavailable in this UI test."}',
  }));
  await page.setViewportSize({ width: 390, height: 844 });
  await navigateToUsage(page, 390);
  await page.getByRole('button', { name: 'Top-Up $5' }).click();
  await expect(page.getByRole('alert')).toContainText('Checkout is unavailable in this UI test.');
  await expect(page.getByRole('status').filter({ hasText: /Added .* credit/ })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Top-Up $5' })).toBeEnabled();
});

test('Usage service failure does not display fabricated default wallet statistics', async ({ page }) => {
  await setupApis(page);
  await page.route('**/api/v1/usage/stats', (route) => route.fulfill({
    status: 503, contentType: 'application/json', body: '{"detail":"Usage unavailable in this UI test."}',
  }));
  await page.setViewportSize({ width: 390, height: 844 });
  await navigateToUsage(page, 390);
  await expect(page.getByRole('alert')).toContainText('status 503');
  await expect(page.getByText('Unavailable').first()).toBeVisible();
  await expect(page.getByText('$100.00')).toHaveCount(0);
  await expect(page.getByText('0.0 M Tokens')).toHaveCount(0);
  await expect(page.getByText('No trend data is available yet.')).toHaveCount(0);
});
