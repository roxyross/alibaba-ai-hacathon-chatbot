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
  await page.route('**/api/v1/auth/me', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ id: 'research-ui-test', email: 'research@example.test', is_active: true }) }));
  await page.route('**/api/v1/research', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ reports: [], total: 0 }) }));
  await page.route('**/api/v1/research/deep-research', (route) => route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ detail: 'Research service unavailable in this UI test.' }) }));
  await page.addInitScript(() => {
    localStorage.setItem('roxy.access_token', 'research-ui-test-token');
    localStorage.setItem('roxy_guest_prompt_count', '0');
    localStorage.setItem('roxy-theme', 'light');
  });
});

for (const viewport of viewports) {
  test(`Deep Research controls and layout at ${viewport.name}`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await page.goto('/');
    if (viewport.width <= 768) await page.getByRole('button', { name: 'Toggle sidebar' }).click();
    await page.getByRole('button', { name: 'Autonomous Workspaces (3 items)' }).click();
    await page.getByRole('button', { name: 'Deep Research' }).first().click();
    if (viewport.width <= 768) {
      await expect(page.locator('.app__sidebar-overlay')).toHaveCount(0);
      await expect(page.locator('.session-sidebar')).toHaveCSS('transform', /matrix\(1, 0, 0, 1, -/);
    }

    await expect(page.getByRole('heading', { name: 'Autonomous Research Hub' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Saved Reports (0)' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Live URL Extractor' })).toBeVisible();
    const lightSurface = await page.locator('.research-hub__launcher-card').evaluate((element) => getComputedStyle(element).backgroundColor);
    expect(lightSurface).toBe('rgb(255, 255, 255)');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width);
    if (viewport.width <= 768) {
      const tabs = page.locator('.research-hub__tabs-bar');
      const tabBox = await tabs.getByRole('button', { name: 'Deep Research', exact: true }).boundingBox();
      const tabsBox = await tabs.boundingBox();
      expect(tabBox).not.toBeNull();
      expect(tabsBox).not.toBeNull();
      expect(tabBox!.y).toBeGreaterThanOrEqual(tabsBox!.y);
      expect(tabBox!.y + tabBox!.height).toBeLessThanOrEqual(tabsBox!.y + tabsBox!.height + 1);
      await tabs.evaluate((element) => { element.scrollLeft = element.scrollWidth; });
      const urlTab = await tabs.getByRole('button', { name: 'Live URL Extractor' }).boundingBox();
      expect(urlTab).not.toBeNull();
      expect(urlTab!.x).toBeGreaterThanOrEqual(0);
      expect(urlTab!.x + urlTab!.width).toBeLessThanOrEqual(viewport.width);
      await tabs.evaluate((element) => { element.scrollLeft = 0; });
    }
    await page.screenshot({ path: testInfo.outputPath(`research-${viewport.name}-light.png`) });

    const query = page.getByPlaceholder(/Enter any topic or question/);
    await query.fill('How are solid-state batteries progressing?');
    const launch = page.getByRole('button', { name: 'Run Deep Research' });
    const lightColors = await launch.evaluate((element) => {
      const style = getComputedStyle(element);
      return { foreground: style.color, background: style.backgroundColor };
    });
    expect(contrastRatio(lightColors.foreground, lightColors.background)).toBeGreaterThanOrEqual(4.5);
    await launch.click();
    await expect(page.getByRole('alert')).toContainText('Research service unavailable');

    await page.getByRole('button', { name: 'Saved Reports (0)' }).click();
    await expect(page.getByText('No saved research reports yet')).toBeVisible();
    await page.getByRole('button', { name: 'Live URL Extractor' }).click();
    await page.getByPlaceholder('https://example.com/article-or-report...').fill('https://example.com/article');
    await page.getByRole('button', { name: 'Extract Web Content' }).click();
    await expect(page.getByRole('alert')).toContainText('Failed to fetch URL');

    await page.getByRole('button', { name: 'Toggle theme' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await page.locator('.research-hub__tabs-bar').getByRole('button', { name: 'Deep Research', exact: true }).click();
    const darkColors = await launch.evaluate((element) => {
      const style = getComputedStyle(element);
      return { foreground: style.color, background: style.backgroundColor };
    });
    expect(contrastRatio(darkColors.foreground, darkColors.background)).toBeGreaterThanOrEqual(4.5);
    const darkSurface = await page.locator('.research-hub__launcher-card').evaluate((element) => getComputedStyle(element).backgroundColor);
    expect(darkSurface).toBe('rgb(23, 33, 33)');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width);
    await page.screenshot({ path: testInfo.outputPath(`research-${viewport.name}-dark.png`) });
  });
}
