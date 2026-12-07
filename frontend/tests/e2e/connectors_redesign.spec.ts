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
  await page.route('**/api/v1/auth/me', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ id: 'connectors-test-user', email: 'connectors@example.test', is_active: true }) }));
  await page.route('**/api/v1/sessions**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '[]' }));
  await page.route('**/api/v1/ai/providers/health', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ providers: [] }) }));
  await page.route('**/api/v1/models**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ providers: [] }) }));
  await page.route('**/api/v1/connectors/types', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([{ type: 'github', title: 'GitHub', description: 'Connect repository tools using the configured token flow.', auth_methods: ['api_key'], default_config: {}, required_credentials: ['access_token'], supported_actions: ['list_repositories'] }]) }));
  await page.route('**/api/v1/connectors', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '[]' }));
  await page.route('**/api/v1/mcp/servers', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '[]' }));
  await page.route('**/api/v1/skills/custom', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '[]' }));
  await page.addInitScript(() => {
    localStorage.setItem('roxy.access_token', 'connectors-ui-test-token');
    localStorage.setItem('roxy_guest_prompt_count', '0');
    localStorage.setItem('roxy-theme', 'light');
  });
});

async function openConnectors(page: import('@playwright/test').Page) {
  await page.goto('/');
  if ((page.viewportSize()?.width ?? 1280) <= 768) await page.getByRole('button', { name: 'Toggle sidebar' }).click();
  const groups = page.locator('.session-sidebar__group-header');
  for (const group of await groups.all()) {
    if (await page.locator('.session-sidebar__nav-link').filter({ hasText: 'Connectors Hub' }).count()) break;
    if ((await group.getAttribute('aria-expanded')) !== 'true') await group.click();
  }
  await page.locator('.session-sidebar__nav-link').filter({ hasText: 'Connectors Hub' }).click();
  await expect(page.locator('.connectors-hub')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Connectors & MCP Protocol Hub' })).toBeVisible();
}

for (const viewport of viewports) {
  test(`Connectors Hub tabs, add dialog and responsive layout at ${viewport.name}`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await openConnectors(page);
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await expect(page.getByRole('heading', { name: 'No Connectors Configured Yet' })).toBeVisible();
    const widths = await page.evaluate(() => ({ document: document.documentElement.scrollWidth, viewport: window.innerWidth, root: document.querySelector('.connectors-hub')!.scrollWidth, client: document.querySelector('.connectors-hub')!.clientWidth }));
    expect(widths.document, 'Connectors page overflow').toBeLessThanOrEqual(viewport.width);
    expect(widths.root, 'Connectors root overflow').toBeLessThanOrEqual(widths.client + 1);
    await page.screenshot({ path: testInfo.outputPath(`connectors-${viewport.name}-light.png`) });

    const addConnector = page.getByRole('button', { name: 'Add Connector' });
    await addConnector.click();
    await expect(page.getByRole('dialog', { name: 'Add New Connector' })).toBeVisible();
    const catalogButton = page.getByRole('button', { name: /GitHub/ });
    await expect(catalogButton).toBeVisible();
    await catalogButton.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByPlaceholder('Enter access_token')).toBeVisible();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(addConnector).toBeFocused();

    await page.getByRole('button', { name: /MCP Servers/ }).click();
    await expect(page.getByRole('heading', { name: 'No MCP Servers Connected' })).toBeVisible();
    await page.getByRole('button', { name: /OpenAPI \/ Swagger Import/ }).click();
    await expect(page.getByRole('heading', { name: 'Dynamic OpenAPI / Swagger Importer' })).toBeVisible();
    await page.getByRole('button', { name: /Custom Skills/ }).click();
    await expect(page.getByRole('heading', { name: 'No Custom Skills Defined' })).toBeVisible();

    await page.getByRole('button', { name: 'Toggle theme' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    expect(await page.evaluate(() => document.documentElement.scrollWidth), 'Dark connectors page overflow').toBeLessThanOrEqual(viewport.width);
    await page.screenshot({ path: testInfo.outputPath(`connectors-${viewport.name}-dark.png`) });
  });
}
