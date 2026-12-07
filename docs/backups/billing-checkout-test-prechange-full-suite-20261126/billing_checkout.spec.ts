import { test, expect } from '@playwright/test';

test.describe('Billing actions use truthful provider flows', () => {
  test.beforeEach(async ({ page }) => {
    await page.route('**/api/v1/**', async (route) => {
      await route.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
    });
    await page.route('**/api/v1/sessions**', async (route) => {
      await route.fulfill({ status: 200, contentType: 'application/json', body: '[]' });
    });
    await page.route('**/api/v1/models', async (route) => {
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ providers: [] }) });
    });
    await page.route('**/api/v1/auth/me', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ id: 'user-test', email: 'tester@example.test', is_active: true }),
      });
    });
    await page.route('**/api/v1/reminders/**', async (route) => {
      await route.fulfill({ status: 200, contentType: 'application/json', body: '[]' });
    });
    await page.route('**/api/v1/devices', async (route) => {
      await route.fulfill({ status: 200, contentType: 'application/json', body: '[]' });
    });
    await page.route('**/api/v1/devices/register', async (route) => {
      await route.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
    });
    await page.addInitScript(() => {
      localStorage.setItem(
        'roxy.access_token',
        'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJ1c2VyLXRlc3QiLCJleHAiOjE5OTk5OTk5OTl9.test-signature',
      );
      localStorage.setItem('roxy_guest_prompt_count', '0');
    });
  });

  test('Usage top-up creates and opens provider checkout without directly crediting the wallet', async ({ page }) => {
    let checkoutRequest: { url: string; body: Record<string, unknown> } | null = null;
    let directTopupRequested = false;
    await page.route('**/api/v1/billing/topup-checkout', async (route) => {
      checkoutRequest = { url: route.request().url(), body: route.request().postDataJSON() };
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ checkout_url: 'https://checkout.example.test/session/abc', provider: 'stripe' }),
      });
    });
    await page.route('**/api/v1/billing/topup', async (route) => {
      directTopupRequested = true;
      await route.fulfill({ status: 403, contentType: 'application/json', body: JSON.stringify({ detail: 'Checkout required.' }) });
    });
    await page.route('https://checkout.example.test/**', async (route) => {
      await route.fulfill({ status: 200, contentType: 'text/html', body: '<title>Mock secure checkout</title>' });
    });

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');
    const sidebar = page.getByRole('complementary', { name: 'Conversations and workspace navigation' });
    await sidebar.getByRole('button', { name: /Business & Account/ }).click();
    await sidebar.getByRole('button', { name: /usage/i }).click();
    await expect(page.locator('.app__workspace-title-text')).toHaveText('Usage & Telemetry');

    await page.getByRole('button', { name: 'Top-Up $5' }).click();
    await expect(page).toHaveURL('https://checkout.example.test/session/abc');
    expect(checkoutRequest).not.toBeNull();
    expect(checkoutRequest!.body).toMatchObject({ pack_id: 'pack_5', currency: 'USD', provider: 'stripe' });
    expect(directTopupRequested).toBe(false);
  });

  test('a paid plan with unavailable checkout reports failure instead of activating an entitlement', async ({ page }) => {
    await page.route('**/api/v1/billing/checkout', async (route) => {
      await route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ detail: 'Provider unavailable.' }) });
    });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');
    const sidebar = page.getByRole('complementary', { name: 'Conversations and workspace navigation' });
    await sidebar.getByRole('button', { name: /upgrade/i }).click();
    await page.getByRole('button', { name: 'Go Pro' }).click();
    await expect(page.getByRole('alert')).toContainText('Provider unavailable.');
    await expect(page.getByRole('status')).toHaveCount(0);
  });

  test('Team sales action makes no false submission claim', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');
    const sidebar = page.getByRole('complementary', { name: 'Conversations and workspace navigation' });
    await sidebar.getByRole('button', { name: /upgrade/i }).click();
    await page.getByRole('button', { name: 'Contact Sales' }).click();
    await expect(page.getByRole('alert')).toContainText('No inquiry was submitted');
    await expect(page.getByRole('status')).toHaveCount(0);
  });
});
