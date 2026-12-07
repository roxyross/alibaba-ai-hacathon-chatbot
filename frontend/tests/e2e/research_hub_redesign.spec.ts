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

test('Deep Research renders returned report content and labels returned links without overstating verification', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.route('**/api/v1/research/deep-research', (route) => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({
      report_id: null,
      title: 'Battery storage research',
      query: 'Battery storage deployment trends',
      summary: 'Deployment is growing, with regional variation.',
      sub_queries: ['Grid storage capacity'],
      findings: [{ theme: 'Deployment', claim: 'Capacity is expanding.' }],
      sources: [{ index: 1, title: 'Energy data report', url: 'https://example.test/energy', snippet: 'Annual capacity data.' }],
      citations: ['[1]'],
      confidence: 'medium',
      depth: 'deep',
    }),
  }));

  await page.goto('/');
  await page.getByRole('button', { name: 'Autonomous Workspaces (3 items)' }).click();
  await page.getByRole('button', { name: 'Deep Research' }).first().click();
  await page.getByPlaceholder(/Enter any topic or question/).fill('Battery storage deployment trends');
  await page.getByRole('button', { name: 'Run Deep Research' }).click();

  await expect(page.getByRole('heading', { name: 'Battery storage research' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Sources (1)' })).toBeVisible();
  await expect(page.getByRole('link', { name: /Energy data report/ })).toHaveAttribute('href', 'https://example.test/energy');
  await expect(page.getByText(/Sources Verified|Verified Sources|verified citations/i)).toHaveCount(0);
  await expect(page.getByText('verified foundational knowledge baseline')).toHaveCount(0);
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: async (text: string) => { (window as Window & { __researchCopied?: string }).__researchCopied = text; } },
    });
  });
  await page.getByRole('button', { name: 'Copy' }).click();
  const copiedReport = await page.evaluate(() => (window as Window & { __researchCopied?: string }).__researchCopied ?? '');
  expect(copiedReport).toContain('## Sources');
  expect(copiedReport).not.toContain('## Verified Sources');
  await expect.poll(() => page.locator('.research-hub__report-card').evaluate((element) => getComputedStyle(element).opacity)).toBe('1');

  const reportContrast = async () => page.evaluate(() => {
    const pairs = [
      ['.research-hub__section-label', '.research-hub__subqueries-panel'],
      ['.research-hub__subquery-pill', '.research-hub__subquery-pill'],
      ['.research-hub__summary-text', '.research-hub__summary-box'],
      ['.research-hub__finding-text', '.research-hub__finding-item'],
      ['.research-hub__source-title', '.research-hub__source-card'],
    ] as const;
    return pairs.map(([textSelector, surfaceSelector]) => {
      const text = document.querySelector(textSelector);
      const surface = document.querySelector(surfaceSelector);
      if (!text || !surface) return null;
      const foreground = getComputedStyle(text).color;
      const background = getComputedStyle(surface).backgroundColor;
      return { textSelector, surfaceSelector, foreground, background };
    });
  });
  for (const pair of await reportContrast()) {
    expect(pair).not.toBeNull();
    expect(contrastRatio(pair!.foreground, pair!.background), JSON.stringify(pair)).toBeGreaterThanOrEqual(4.5);
  }
  await page.screenshot({ path: testInfo.outputPath('research-populated-report-1440-light.png'), fullPage: true });

  await page.getByRole('button', { name: 'Toggle theme' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect.poll(() => page.locator('.research-hub__source-card').evaluate((element) => getComputedStyle(element).backgroundColor)).toBe('rgb(23, 33, 33)');
  for (const pair of await reportContrast()) {
    expect(pair).not.toBeNull();
    expect(contrastRatio(pair!.foreground, pair!.background), JSON.stringify(pair)).toBeGreaterThanOrEqual(4.5);
  }
  await page.screenshot({ path: testInfo.outputPath('research-populated-report-1440-dark.png'), fullPage: true });
});

test('Deep Research reports when no source links were returned', async ({ page }) => {
  await page.route('**/api/v1/research/deep-research', (route) => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({
      report_id: null,
      title: 'Source-free report',
      query: 'Test query',
      summary: 'A response without source links.',
      sub_queries: [],
      findings: [],
      sources: [],
      citations: [],
      confidence: 'low',
      depth: 'quick',
    }),
  }));
  await page.goto('/');
  await page.getByRole('button', { name: 'Autonomous Workspaces (3 items)' }).click();
  await page.getByRole('button', { name: 'Deep Research' }).first().click();
  await page.getByPlaceholder(/Enter any topic or question/).fill('Test query');
  await page.getByRole('button', { name: 'Run Deep Research' }).click();
  await expect(page.getByText('No source links were returned for this report.')).toBeVisible();
});
