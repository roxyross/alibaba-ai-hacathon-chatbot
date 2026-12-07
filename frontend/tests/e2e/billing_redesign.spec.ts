import { expect, test, type Page } from '@playwright/test';

const viewports = [
  { name: 'desktop-1920', width: 1920, height: 1080 },
  { name: 'desktop-1440', width: 1440, height: 900 },
  { name: 'laptop-1024', width: 1024, height: 768 },
  { name: 'tablet-768', width: 768, height: 1024 },
  { name: 'mobile-390', width: 390, height: 844 },
  { name: 'mobile-360', width: 360, height: 800 },
];

const populatedInvoice = {
  id: 'invoice-ui-2026-11', date: '2026-11-01', description: 'Pro subscription',
  amount_usd: 10, amount_pkr: 2800, status: 'Paid',
};

const setupBillingApis = async (page: Page, invoices: unknown[] = []) => {
  await page.route('**/api/v1/**', (route) => route.fulfill({
    status: 404, contentType: 'application/json', body: '{"detail":"Not configured in this Billing UI test."}',
  }));
  await page.route('**/api/v1/sessions**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '[]' }));
  await page.route('**/api/v1/auth/me', (route) => route.fulfill({
    status: 200, contentType: 'application/json', body: '{"id":"billing-ui-test","email":"billing@example.test","is_active":true}',
  }));
  await page.route('**/api/v1/billing/subscription', (route) => route.fulfill({
    status: 200, contentType: 'application/json', body: '{"plan":{"id":"free","name":"Free (BYOK)","price_usd":0,"price_pkr":0,"status":"active"}}',
  }));
  await page.route('**/api/v1/billing/payment-methods', (route) => route.fulfill({
    status: 200, contentType: 'application/json', body: '{"primary":null}',
  }));
  await page.route('**/api/v1/billing/invoices', (route) => route.fulfill({
    status: 200, contentType: 'application/json', body: JSON.stringify({ invoices }),
  }));
  await page.addInitScript(() => {
    localStorage.setItem('roxy.access_token', 'billing-ui-test-token');
    localStorage.setItem('roxy_guest_prompt_count', '0');
    localStorage.setItem('roxy-theme', 'light');
  });
};

const navigateToBilling = async (page: Page, width: number) => {
  await page.goto('/');
  if (width <= 768) await page.getByRole('button', { name: 'Toggle sidebar' }).click();
  await page.getByRole('button', { name: /Business & Account/ }).click();
  await page.getByRole('button', { name: 'Billing & Plans', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Billing & Subscriptions' })).toBeVisible();
  if (width <= 768) {
    await expect.poll(() => page.locator('.session-sidebar').evaluate((element) => element.getBoundingClientRect().right)).toBeLessThanOrEqual(1);
  }
};

for (const viewport of viewports) {
  test(`Billing empty invoices and controls fit ${viewport.name}`, async ({ page }, testInfo) => {
    await setupBillingApis(page);
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await navigateToBilling(page, viewport.width);
    await expect(page.getByRole('heading', { name: 'Free (BYOK)' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'No Invoices Yet' })).toBeVisible();
    await expect(page.getByText('No saved payment methods on file')).toBeVisible();
    const pageWidth = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, viewport: innerWidth }));
    expect(pageWidth.scroll).toBeLessThanOrEqual(pageWidth.viewport);
    const buttonBoxes = await page.locator('.billing-view button').evaluateAll((items) => items.map((item) => {
      const rect = item.getBoundingClientRect();
      return { width: rect.width, height: rect.height, right: rect.right };
    }));
    for (const box of buttonBoxes) {
      expect(box.height).toBeGreaterThanOrEqual(44);
      expect(box.right).toBeLessThanOrEqual(viewport.width + 1);
      if (viewport.width <= 768) expect(box.width).toBeGreaterThanOrEqual(44);
    }
    if (viewport.width <= 768) {
      const table = await page.locator('.billing-table').evaluate((element) => ({
        clientWidth: element.clientWidth,
        scrollWidth: element.scrollWidth,
        overflowX: getComputedStyle(element).overflowX,
      }));
      expect(table.overflowX).toBe('auto');
      expect(table.scrollWidth).toBeGreaterThanOrEqual(table.clientWidth);
    }
    await page.screenshot({ path: testInfo.outputPath(`billing-${viewport.name}-empty-light.png`) });
    await page.getByRole('button', { name: 'Toggle theme' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await page.screenshot({ path: testInfo.outputPath(`billing-${viewport.name}-empty-dark.png`) });
  });
}

for (const viewport of viewports) {
  test(`Billing populated invoice remains reachable at ${viewport.name}`, async ({ page }, testInfo) => {
    await setupBillingApis(page, [populatedInvoice]);
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await navigateToBilling(page, viewport.width);
    await expect(page.getByText('invoice-ui-2026-11')).toBeVisible();
    await expect(page.getByText('Pro subscription')).toBeVisible();
    await expect(page.getByText('Paid')).toBeVisible();
    const table = page.locator('.billing-table');
    await expect(table).toBeVisible();
    const pageWidth = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, viewport: innerWidth }));
    expect(pageWidth.scroll).toBeLessThanOrEqual(pageWidth.viewport);
    if (viewport.width <= 768) {
      const scrollState = await table.evaluate((element) => ({
        scrollWidth: element.scrollWidth,
        clientWidth: element.clientWidth,
        overflowX: getComputedStyle(element).overflowX,
      }));
      expect(scrollState.overflowX).toBe('auto');
      expect(scrollState.scrollWidth).toBeGreaterThan(scrollState.clientWidth);
    }
    await page.screenshot({ path: testInfo.outputPath(`billing-${viewport.name}-populated-light.png`) });
    await page.getByRole('button', { name: 'Toggle theme' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await page.screenshot({ path: testInfo.outputPath(`billing-${viewport.name}-populated-dark.png`) });
  });
}
