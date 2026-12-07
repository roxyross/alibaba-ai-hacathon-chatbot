import { expect, test, type Page } from '@playwright/test';

const viewports = [
  { name: 'desktop-1920', width: 1920, height: 1080 },
  { name: 'desktop-1440', width: 1440, height: 900 },
  { name: 'laptop-1024', width: 1024, height: 768 },
  { name: 'tablet-768', width: 768, height: 1024 },
  { name: 'mobile-390', width: 390, height: 844 },
  { name: 'mobile-360', width: 360, height: 800 },
];

const accountData = {
  accounts: [{
    account_id: 'finance-account-1', name: 'Everyday Checking', institution: 'Example Bank', mask: '4321',
    balance_usd: 1250.5, balance_pkr: 375150, budget_usd: 2000, budget_pkr: 600000, provider: 'plaid',
  }],
};
const transactionData = {
  transactions: [{
    id: 'finance-transaction-1', date: '2026-11-25', time: '09:15', description: 'Monthly software subscription',
    reason: 'Workspace tools', amount_usd: -24, amount_pkr: -7200, is_pinned: false,
  }],
};
const alertData = { alerts: [{ id: 'finance-alert-1', name: 'Dining', alert_type: 'monthly', threshold_amount: 250, enabled: true }] };

const setupFinanceApis = async (page: Page, state: 'empty' | 'populated' = 'empty') => {
  await page.route('**/api/v1/**', (route) => route.fulfill({
    status: 404,
    contentType: 'application/json',
    body: '{"detail":"Not configured in this Finance UI test."}',
  }));
  await page.route('**/api/v1/sessions**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '[]' }));
  await page.route('**/api/v1/auth/me', (route) => route.fulfill({
    status: 200, contentType: 'application/json', body: '{"id":"finance-ui-test","email":"finance@example.test","is_active":true}',
  }));
  await page.route('**/api/v1/finance/summary', (route) => route.fulfill({
    status: 200, contentType: 'application/json', body: JSON.stringify(state === 'populated' ? accountData : { accounts: [] }),
  }));
  await page.route('**/api/v1/finance/alerts**', (route) => route.fulfill({
    status: 200, contentType: 'application/json', body: JSON.stringify(state === 'populated' ? alertData : { alerts: [] }),
  }));
  await page.route('**/api/v1/finance/transactions**', (route) => route.fulfill({
    status: 200, contentType: 'application/json', body: JSON.stringify(state === 'populated' ? transactionData : { transactions: [] }),
  }));
  await page.addInitScript(() => {
    localStorage.setItem('roxy.access_token', 'finance-ui-test-token');
    localStorage.setItem('roxy_guest_prompt_count', '0');
    localStorage.setItem('roxy-theme', 'light');
  });
};

const navigateToFinance = async (page: Page, width: number) => {
  await page.goto('/');
  if (width <= 768) await page.getByRole('button', { name: 'Toggle sidebar' }).click();
  await page.getByRole('button', { name: /Business & Account/ }).click();
  await page.getByRole('button', { name: 'Finance & Banking', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Finance', level: 1 })).toBeVisible();
  if (width <= 768) {
    await expect.poll(() => page.locator('.session-sidebar').evaluate((element) => element.getBoundingClientRect().right)).toBeLessThanOrEqual(1);
  }
};

for (const viewport of viewports) {
  test(`Finance empty and loading layout at ${viewport.name}`, async ({ page }, testInfo) => {
    await setupFinanceApis(page);
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await navigateToFinance(page, viewport.width);
    await expect(page.getByRole('status').filter({ hasText: 'Loading account data' })).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'No bank accounts connected yet' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'No transactions recorded' })).toBeVisible();
    await expect(page.getByText('Finance workspace ready. Connect an account', { exact: false })).toBeVisible();
    await expect(page.getByText('Connected with Plaid and Raast', { exact: false })).toHaveCount(0);
    await expect(page.getByRole('button', { name: /Share unavailable/ })).toBeDisabled();
    const dimensions = await page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, viewport: window.innerWidth }));
    expect(dimensions.scrollWidth).toBeLessThanOrEqual(dimensions.viewport);
    await page.screenshot({ path: testInfo.outputPath(`finance-${viewport.name}-empty-light.png`) });
    await page.getByRole('button', { name: 'Toggle theme' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await page.screenshot({ path: testInfo.outputPath(`finance-${viewport.name}-empty-dark.png`) });
  });
}

for (const viewport of viewports) {
  test(`Finance populated records and responsive controls at ${viewport.name}`, async ({ page }, testInfo) => {
    await setupFinanceApis(page, 'populated');
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await navigateToFinance(page, viewport.width);
    await expect(page.getByRole('heading', { name: 'Connected Accounts', exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Connected Accounts (Plaid + Raast)' })).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'Everyday Checking' })).toBeVisible();
    await expect(page.getByText('Monthly software subscription')).toBeVisible();
    await expect(page.getByText('Dining (monthly): Threshold $250')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'No bank accounts connected yet' })).toHaveCount(0);
    const accountButtonBoxes = await page.locator('.fin-account-row button').evaluateAll((items) => items.map((item) => {
      const rect = item.getBoundingClientRect();
      return { width: rect.width, height: rect.height, right: rect.right };
    }));
    for (const box of accountButtonBoxes) {
      expect(box.width).toBeGreaterThanOrEqual(44);
      expect(box.height).toBeGreaterThanOrEqual(44);
      expect(box.right).toBeLessThanOrEqual(viewport.width + 1);
    }
    const tableScrollIsContained = await page.locator('.fin-tx-table').evaluate((element) =>
      element.scrollWidth <= element.clientWidth || getComputedStyle(element).overflowX === 'auto'
    );
    expect(tableScrollIsContained).toBe(true);
    const documentWidth = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, width: innerWidth }));
    expect(documentWidth.scroll).toBeLessThanOrEqual(documentWidth.width);
    await page.screenshot({ path: testInfo.outputPath(`finance-${viewport.name}-populated-light.png`) });
    await expect(page.getByText('••••4321')).toBeVisible();
    await expect(page.getByRole('button', { name: /Show account number/ })).toHaveCount(0);
    await page.getByRole('button', { name: 'Toggle theme' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await page.screenshot({ path: testInfo.outputPath(`finance-${viewport.name}-populated-dark.png`) });
  });
}

test('Finance action menu and bank dialog support keyboard dismissal and focus return', async ({ page }) => {
  await setupFinanceApis(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await navigateToFinance(page, 390);
  const menuTrigger = page.getByRole('button', { name: 'Finance actions' });
  await menuTrigger.click();
  await expect(page.getByRole('group', { name: 'Finance actions' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('group', { name: 'Finance actions' })).toHaveCount(0);
  await menuTrigger.click();
  await page.getByRole('group', { name: 'Finance actions' }).getByRole('button', { name: /Link Raast/ }).click();
  const dialog = page.getByRole('dialog', { name: /Link Account via Raast/ });
  await expect(dialog).toBeVisible();
  await expect(page.getByLabel('Bank Name')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(menuTrigger).toBeFocused();
});

test('Finance shows API failure honestly and retry recovers without fake account data', async ({ page }) => {
  await setupFinanceApis(page);
  let summaryCalls = 0;
  await page.route('**/api/v1/finance/summary', (route) => {
    summaryCalls += 1;
    return summaryCalls === 1
      ? route.fulfill({ status: 503, contentType: 'application/json', body: '{"detail":"Finance service unavailable in test."}' })
      : route.fulfill({ status: 200, contentType: 'application/json', body: '{"accounts":[]}' });
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await navigateToFinance(page, 390);
  await expect(page.getByRole('alert').filter({ hasText: 'Finance service unavailable in test.' })).toBeVisible();
  await page.getByRole('button', { name: /Retry Connection/ }).click();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'No bank accounts connected yet' })).toBeVisible();
  await expect(page.getByText('Loading account data')).toHaveCount(0);
});
