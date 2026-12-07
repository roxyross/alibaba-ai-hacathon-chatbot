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
  await page.route('**/api/v1/**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '{}' }));
  await page.route('**/api/v1/auth/me', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ id: 'control-test-user', email: 'control@example.test', is_active: true }) }));
  await page.route('**/api/v1/sessions**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '[]' }));
  await page.route('**/api/v1/ai/providers/health', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ providers: [] }) }));
  await page.route('**/api/v1/models**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ providers: [] }) }));
  await page.route('**/api/v1/diagnostics/health-center', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ overall_status: 'Degraded', total_subsystems: 2, healthy_count: 1, degraded_count: 1, unavailable_count: 0, subsystems: [
    { name: 'Chat API', category: 'Core', status: 'Healthy', description: 'The chat API is responding normally.', can_retry: false, data_safe: true },
    { name: 'External Search', category: 'Provider', status: 'Configuration Required', description: 'Search credentials are not configured for this environment.', can_retry: true, data_safe: true, explanation: { what_happened: 'The provider credentials are missing.', what_is_affected: 'External search is unavailable.', what_can_i_do: 'Configure the provider through approved settings.', is_data_safe: 'Existing local data is unaffected.', can_roxy_retry: 'Retry after configuration.' } },
  ] }) }));
  await page.route('**/api/v1/personalization/proposals**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '[]' }));
  await page.addInitScript(() => {
    localStorage.setItem('roxy.access_token', 'control-ui-test-token');
    localStorage.setItem('roxy_guest_prompt_count', '0');
    localStorage.setItem('roxy-theme', 'light');
  });
});

async function openControlCenter(page: import('@playwright/test').Page) {
  await page.goto('/');
  if ((page.viewportSize()?.width ?? 1280) <= 768) await page.getByRole('button', { name: 'Toggle sidebar' }).click();
  const groups = page.locator('.session-sidebar__group-header');
  for (const group of await groups.all()) {
    if (await page.locator('.session-sidebar__nav-link').filter({ hasText: 'Control Center' }).count()) break;
    if ((await group.getAttribute('aria-expanded')) !== 'true') await group.click();
  }
  await page.locator('.session-sidebar__nav-link').filter({ hasText: 'Control Center' }).click();
  await expect(page.getByRole('region', { name: 'Roxy Control Center' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Roxy Control Center' })).toBeVisible();
}

for (const viewport of viewports) {
  test(`Control Center health diagnostics and responsive layout at ${viewport.name}`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await openControlCenter(page);
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await expect(page.getByText('System: Degraded (1/2 Healthy)')).toBeVisible();
    const widths = await page.evaluate(() => ({ document: document.documentElement.scrollWidth, viewport: window.innerWidth, root: document.querySelector('.control-center')!.scrollWidth, client: document.querySelector('.control-center')!.clientWidth }));
    expect(widths.document, 'Control Center page overflow').toBeLessThanOrEqual(viewport.width);
    expect(widths.root, 'Control Center root overflow').toBeLessThanOrEqual(widths.client + 1);
    await page.screenshot({ path: testInfo.outputPath(`control-${viewport.name}-light.png`) });

    const subsystem = page.getByRole('button', { name: 'External Search: Configuration Required. Open diagnostics' });
    await subsystem.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('dialog', { name: 'External Search Diagnostics' })).toBeVisible();
    await expect(page.getByText('Existing local data is unaffected.')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(subsystem).toBeFocused();

    await page.getByRole('button', { name: 'Toggle theme' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    const expectedSurface = await page.evaluate(() => {
      const probe = document.createElement('div');
      probe.style.backgroundColor = getComputedStyle(document.documentElement).getPropertyValue('--color-surface');
      document.body.appendChild(probe);
      const color = getComputedStyle(probe).backgroundColor;
      probe.remove();
      return color;
    });
    await expect.poll(() => subsystem.evaluate((element) => getComputedStyle(element).backgroundColor)).toBe(expectedSurface);
    expect(await page.evaluate(() => document.documentElement.scrollWidth), 'Dark Control Center page overflow').toBeLessThanOrEqual(viewport.width);
    await page.screenshot({ path: testInfo.outputPath(`control-${viewport.name}-dark.png`) });
  });
}

test('Control Center reports unavailable health instead of implying a status', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route('**/api/v1/diagnostics/health-center', (route) => route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ detail: 'Unavailable' }) }));
  await openControlCenter(page);
  await expect(page.getByRole('alert')).toContainText('System health could not be loaded (503)');
  await expect(page.getByText('System: Degraded')).toHaveCount(0);
});
