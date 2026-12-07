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
  await page.route('**/api/v1/auth/me', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ id: 'trust-test-user', email: 'trust@example.test', is_active: true }) }));
  await page.route('**/api/v1/sessions**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '[]' }));
  await page.route('**/api/v1/ai/providers/health', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ providers: [] }) }));
  await page.route('**/api/v1/models**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ providers: [] }) }));
  await page.route('**/api/v1/trust/dimensions', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: 'null' }));
  await page.route('**/api/v1/trust/events**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ items: [] }) }));
  await page.route('**/api/v1/trust/recovery-jobs', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '[]' }));
  await page.route('**/api/v1/trust/confirmations/pending', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '[]' }));
  await page.route('**/api/v1/trust/permissions', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '[]' }));
  await page.route('**/api/v1/trust/risk/matrix', (route) => route.fulfill({ status: 404, contentType: 'application/json', body: '{}' }));
  await page.route('**/api/v1/trust/dlp/rules', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '[]' }));
  await page.route('**/api/v1/security/audit/report', (route) => route.fulfill({ status: 404, contentType: 'application/json', body: '{}' }));
  await page.route('**/api/v1/production-readiness/audit', (route) => route.fulfill({ status: 404, contentType: 'application/json', body: '{}' }));
  await page.addInitScript(() => {
    localStorage.setItem('roxy.access_token', 'trust-ui-test-token');
    localStorage.setItem('roxy_guest_prompt_count', '0');
    localStorage.setItem('roxy-theme', 'light');
  });
});

async function openTrustCenter(page: import('@playwright/test').Page) {
  await page.goto('/');
  if ((page.viewportSize()?.width ?? 1280) <= 768) await page.getByRole('button', { name: 'Toggle sidebar' }).click();
  const groups = page.locator('.session-sidebar__group-header');
  for (const group of await groups.all()) {
    if (await page.locator('.session-sidebar__nav-link').filter({ hasText: 'Trust & Safety' }).count()) break;
    if ((await group.getAttribute('aria-expanded')) !== 'true') await group.click();
  }
  await page.locator('.session-sidebar__nav-link').filter({ hasText: 'Trust & Safety' }).click();
  await expect(page.getByRole('region', { name: 'Trust and Safety Center' })).toBeVisible();
  await expect(page.locator('.trust-feedback')).toHaveCount(0);
}

for (const viewport of viewports) {
  test(`Trust Center tabs, layout and themes at ${viewport.name}`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await openTrustCenter(page);
    const headings = [
      'Dynamic Multi-Dimensional Risk Matrix',
      'Algorithmic Data Loss Prevention (DLP) Protections',
      'Human-in-the-Loop Confirmation Gatekeeper',
      'Permission Transparency & Granular Policy Controls',
      'Immutable Action Audit Feed',
      'Resilient Failure Recovery & Idempotent Retries',
      'Adversarial Security Defense Suite',
      'Production Readiness & Final Exit Gate Audit',
    ];
    const tabs = page.getByRole('tab');
    await expect(tabs).toHaveCount(8);
    await expect(tabs.nth(0)).toHaveAttribute('aria-selected', 'true');
    const lightTitleColor = await page.getByRole('heading', { name: headings[0] }).evaluate((element) => getComputedStyle(element).color);
    expect(lightTitleColor).toBe('rgb(30, 41, 43)');
    await page.screenshot({ path: testInfo.outputPath(`trust-${viewport.name}-light.png`) });
    const widths = await page.evaluate(() => {
      const root = document.querySelector('.trust-center')!;
      return { document: document.documentElement.scrollWidth, rootScroll: root.scrollWidth, rootClient: root.clientWidth };
    });
    expect(widths.document, 'Trust Center document horizontal overflow').toBeLessThanOrEqual(viewport.width);
    expect(widths.rootScroll, 'Trust Center content overflow').toBeLessThanOrEqual(widths.rootClient + 1);
    const titleFit = await page.locator('.trust-header h1').evaluate((element) => element.scrollWidth <= element.clientWidth + 1);
    expect(titleFit, 'Trust Center page title must wrap within its own box').toBe(true);
    const sandbox = await page.locator('.sandbox-card').boundingBox();
    expect(sandbox).not.toBeNull();
    expect(sandbox!.x + sandbox!.width, 'Risk evaluator card must fit the viewport').toBeLessThanOrEqual(viewport.width + 1);

    await tabs.nth(0).focus();
    await page.keyboard.press('ArrowRight');
    await expect(tabs.nth(1)).toBeFocused();
    await expect(tabs.nth(1)).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByRole('heading', { name: headings[1] })).toBeVisible();
    for (let index = 2; index < headings.length; index += 1) {
      await tabs.nth(index).click();
      await expect(tabs.nth(index)).toHaveAttribute('aria-selected', 'true');
      await expect(page.getByRole('heading', { name: headings[index] })).toBeVisible();
    }
    await tabs.nth(0).click();
    await page.getByRole('button', { name: 'Toggle theme' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expect(page.getByRole('heading', { name: headings[0] })).toBeVisible();
    const darkWidths = await page.evaluate(() => {
      const root = document.querySelector('.trust-center')!;
      return { document: document.documentElement.scrollWidth, rootScroll: root.scrollWidth, rootClient: root.clientWidth };
    });
    expect(darkWidths.document, 'Dark Trust Center document horizontal overflow').toBeLessThanOrEqual(viewport.width);
    expect(darkWidths.rootScroll, 'Dark Trust Center content overflow').toBeLessThanOrEqual(darkWidths.rootClient + 1);
    await page.screenshot({ path: testInfo.outputPath(`trust-${viewport.name}-dark.png`) });
  });
}
