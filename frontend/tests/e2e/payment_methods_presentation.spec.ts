import { expect, test, type Page } from '@playwright/test';

const viewports = [
  { name: 'desktop-1920', width: 1920, height: 1080 },
  { name: 'desktop-1440', width: 1440, height: 900 },
  { name: 'laptop-1024', width: 1024, height: 768 },
  { name: 'tablet-768', width: 768, height: 1024 },
  { name: 'mobile-390', width: 390, height: 844 },
  { name: 'mobile-360', width: 360, height: 800 },
];

const setup = async (page: Page, paymentMethods: unknown) => {
  await page.route('**/api/v1/**', (route) => route.fulfill({
    status: 404, contentType: 'application/json', body: '{"detail":"Not configured in this presentation test."}',
  }));
  await page.route('**/api/v1/sessions**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '[]' }));
  await page.route('**/api/v1/auth/me', (route) => route.fulfill({
    status: 200, contentType: 'application/json', body: '{"id":"payment-ui-test","email":"payment-ui@example.test","is_active":true}',
  }));
  await page.route('**/api/v1/billing/payment-methods', (route) => route.fulfill({
    status: 200, contentType: 'application/json', body: JSON.stringify(paymentMethods),
  }));
  await page.addInitScript(() => {
    localStorage.setItem('roxy.access_token', 'payment-ui-test-token');
    localStorage.setItem('roxy_guest_prompt_count', '0');
    localStorage.setItem('roxy-theme', 'light');
  });
};

const openPaymentMethods = async (page: Page, width: number) => {
  await page.goto('/');
  if (width <= 768) await page.getByRole('button', { name: 'Toggle sidebar' }).click();
  await page.getByRole('button', { name: /Business & Account/ }).click();
  await page.getByRole('button', { name: 'Payment Methods', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Payment Methods', exact: true })).toBeVisible();
};

for (const viewport of viewports) {
  test(`Payment Methods empty state fits ${viewport.name} in light and dark themes`, async ({ page }, testInfo) => {
    await setup(page, { primary: null, saved_methods: [] });
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await openPaymentMethods(page, viewport.width);
    await expect(page.getByRole('heading', { name: 'No Saved Payment Methods' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Add New Payment Method' })).toBeVisible();

    const dimensions = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, viewport: innerWidth }));
    expect(dimensions.scroll).toBeLessThanOrEqual(dimensions.viewport);
    const controls = await page.locator('.pm-view button, .pm-view input').evaluateAll((nodes) => nodes.map((node) => {
      const rect = node.getBoundingClientRect();
      return { width: rect.width, height: rect.height, right: rect.right };
    }));
    for (const control of controls) {
      expect(control.right).toBeLessThanOrEqual(viewport.width + 1);
      if (control.width > 0) expect(control.height).toBeGreaterThanOrEqual(40);
    }
    await page.screenshot({ path: testInfo.outputPath(`payment-methods-${viewport.name}-empty-light.png`) });

    await page.getByRole('button', { name: 'Toggle theme' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await page.screenshot({ path: testInfo.outputPath(`payment-methods-${viewport.name}-empty-dark.png`) });
  });
}

for (const viewport of viewports) {
  test(`Payment Methods saved-card presentation is reachable at ${viewport.name}`, async ({ page }, testInfo) => {
    await setup(page, {
      primary: { id: 'primary-test', brand: 'Visa', last4: '4242', expiry: '12/29' },
      saved_methods: [{ id: 'secondary-test', brand: 'Mastercard', last4: '1111', expiry: '08/28' }],
    });
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await openPaymentMethods(page, viewport.width);
    await expect(page.getByText('4242', { exact: false }).first()).toBeVisible();
    await expect(page.getByText('Other Saved Methods')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Set as Primary' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Remove' })).toBeVisible();
    const dimensions = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, viewport: innerWidth }));
    expect(dimensions.scroll).toBeLessThanOrEqual(dimensions.viewport);
    await page.screenshot({ path: testInfo.outputPath(`payment-methods-${viewport.name}-saved-light.png`) });
  });
}

test('Payment Methods loading failure is announced and stays within the viewport', async ({ page }) => {
  await setup(page, null);
  await page.route('**/api/v1/billing/payment-methods', (route) => route.fulfill({ status: 503, body: '{"detail":"Unavailable"}' }));
  await page.setViewportSize({ width: 390, height: 844 });
  await openPaymentMethods(page, 390);
  await expect(page.getByRole('alert')).toContainText('Failed to load saved payment methods.');
  const dimensions = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, viewport: innerWidth }));
  expect(dimensions.scroll).toBeLessThanOrEqual(dimensions.viewport);
});
