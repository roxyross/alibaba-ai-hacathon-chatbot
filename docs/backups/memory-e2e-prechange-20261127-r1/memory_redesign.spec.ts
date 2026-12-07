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
  let entries: Array<Record<string, unknown>> = [];
  await page.route('**/api/v1/**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '{}' }));
  await page.route('**/api/v1/auth/me', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ id: 'memory-test-user', email: 'memory@example.test', is_active: true }) }));
  await page.route('**/api/v1/sessions**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '[]' }));
  await page.route('**/api/v1/ai/providers/health', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ providers: [] }) }));
  await page.route('**/api/v1/models**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ providers: [] }) }));
  await page.route('**/api/v1/memory/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.pathname.endsWith('/memory/entries') && request.method() === 'POST') {
      const body = request.postDataJSON() as { content: string; importance: string; tags: string[] };
      entries = [{ id: 'memory-1', user_id: 'memory-test-user', content: body.content, importance: body.importance, source: 'user:explicit', tags: body.tags, is_soft_deleted: false, retrieval_count: 0 }];
      await route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify(entries[0]) });
    } else if (url.pathname.endsWith('/memory/entries')) {
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ entries }) });
    } else if (url.pathname.endsWith('/memory/stats')) {
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ total_memories: entries.length, active_memories: entries.length, forever_memories: entries.filter((entry) => entry.importance === 'forever').length, soft_deleted_memories: 0, curator_runs_count: 0 }) });
    } else if (url.pathname.endsWith('/memory/curator/policy')) {
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ summarize_after_days: 30, cluster_min_size: 3, soft_delete_never_retrieved_days: 180, hard_delete_after_days: 30, notify_on_changes: true }) });
    } else if (url.pathname.endsWith('/memory/curator/reports')) {
      await route.fulfill({ status: 200, contentType: 'application/json', body: '[]' });
    } else if (url.pathname.endsWith('/memory/curator/policy') && request.method() === 'PATCH') {
      await route.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
    } else {
      await route.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
    }
  });
  await page.addInitScript(() => {
    localStorage.setItem('roxy.access_token', 'memory-ui-test-token');
    localStorage.setItem('roxy_guest_prompt_count', '0');
    localStorage.setItem('roxy-theme', 'light');
  });
});

async function openMemory(page: import('@playwright/test').Page) {
  await page.goto('/');
  if ((page.viewportSize()?.width ?? 1280) <= 768) await page.getByRole('button', { name: 'Toggle sidebar' }).click();
  const groups = page.locator('.session-sidebar__group-header');
  for (const group of await groups.all()) {
    if (await page.locator('.session-sidebar__nav-link').filter({ hasText: 'Memory & Curator' }).count()) break;
    if ((await group.getAttribute('aria-expanded')) !== 'true') await group.click();
  }
  await page.locator('.session-sidebar__nav-link').filter({ hasText: 'Memory & Curator' }).click();
  await expect(page.locator('.memory-studio')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Semantic Memory & Curator Studio' })).toBeVisible();
}

for (const viewport of viewports) {
  test(`Memory Studio empty, create, tabs and responsive layout at ${viewport.name}`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await openMemory(page);
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await expect(page.getByRole('heading', { name: 'Your Memory Vault is empty' })).toBeVisible();
    const vaultTab = page.getByRole('tab', { name: /Semantic Memory Vault/ });
    const curatorTab = page.getByRole('tab', { name: /Curator Agent & Audit/ });
    await vaultTab.focus();
    await page.keyboard.press('ArrowRight');
    await expect(curatorTab).toHaveAttribute('aria-selected', 'true');
    await page.keyboard.press('Home');
    await expect(vaultTab).toHaveAttribute('aria-selected', 'true');
    const widths = await page.evaluate(() => ({ document: document.documentElement.scrollWidth, viewport: window.innerWidth, root: document.querySelector('.memory-studio')!.scrollWidth, client: document.querySelector('.memory-studio')!.clientWidth }));
    expect(widths.document, 'Memory Studio page overflow').toBeLessThanOrEqual(viewport.width);
    expect(widths.root, 'Memory Studio root overflow').toBeLessThanOrEqual(widths.client + 1);
    await page.screenshot({ path: testInfo.outputPath(`memory-${viewport.name}-light.png`) });

    const storeFirst = page.getByRole('button', { name: 'Store First Memory' });
    await storeFirst.click();
    await expect(page.getByRole('heading', { name: 'Store New Memory' })).toBeVisible();
    await expect(page.getByRole('dialog')).toBeVisible();
    await expect(page.getByLabel('Memory Content / Fact *')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(storeFirst).toBeFocused();
    await storeFirst.click();
    await page.getByLabel('Memory Content / Fact *').fill('I prefer accessible, concise TypeScript with descriptive names.');
    await page.getByLabel('Importance Level').selectOption('forever');
    await page.getByLabel('Tags (Comma-separated)').fill('preferences, frontend');
    await page.getByRole('button', { name: 'Store Memory' }).click();
    await expect(page.getByText('I prefer accessible, concise TypeScript with descriptive names.')).toBeVisible();
    await expect(page.getByText('Pinned as Forever')).toHaveCount(0);

    await curatorTab.click();
    await expect(page.getByText('Curator Policy & Thresholds')).toBeVisible();
    await page.getByRole('tab', { name: /Privacy & GDPR Export/ }).click();
    await expect(page.getByText('Irreversibly Purge All Memories')).toBeVisible();

    await page.getByRole('button', { name: 'Toggle theme' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expect(page.locator('.memory-studio')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth), 'Dark theme page overflow').toBeLessThanOrEqual(viewport.width);
    await page.screenshot({ path: testInfo.outputPath(`memory-${viewport.name}-dark.png`) });
  });
}
