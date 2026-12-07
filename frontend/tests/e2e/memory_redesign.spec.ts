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
    const entryMatch = url.pathname.match(/\/memory\/entries\/([^/]+)$/);
    if (url.pathname.endsWith('/memory/entries') && request.method() === 'POST') {
      const body = request.postDataJSON() as { content: string; importance: string; tags: string[] };
      const entry = { id: `memory-${entries.length + 1}`, user_id: 'memory-test-user', content: body.content, importance: body.importance, source: 'user:explicit', tags: body.tags, is_soft_deleted: false, retrieval_count: 0 };
      entries = [...entries, entry];
      await route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify(entry) });
    } else if (url.pathname.endsWith('/memory/entries')) {
      const includeArchived = url.searchParams.get('include_soft_deleted') === 'true';
      const visibleEntries = entries.filter((entry) => includeArchived || !entry.is_soft_deleted);
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ entries: visibleEntries }) });
    } else if (entryMatch && request.method() === 'DELETE') {
      const permanent = url.searchParams.get('permanent') === 'true';
      entries = permanent
        ? entries.filter((entry) => entry.id !== entryMatch[1])
        : entries.map((entry) => entry.id === entryMatch[1] ? { ...entry, is_soft_deleted: true } : entry);
      await route.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
    } else if (url.pathname.endsWith('/restore') && request.method() === 'POST') {
      const parts = url.pathname.split('/');
      const id = parts.length >= 2 ? parts[parts.length - 2] : undefined;
      entries = entries.map((entry) => entry.id === id ? { ...entry, is_soft_deleted: false } : entry);
      await route.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
    } else if (url.pathname.endsWith('/memory/stats')) {
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ total_memories: entries.length, active_memories: entries.length, forever_memories: entries.filter((entry) => entry.importance === 'forever').length, soft_deleted_memories: 0, curator_runs_count: 0 }) });
    } else if (url.pathname.endsWith('/memory/curator/policy') && request.method() === 'GET') {
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ summarize_after_days: 30, cluster_min_size: 3, soft_delete_never_retrieved_days: 180, hard_delete_after_days: 30, notify_on_changes: true }) });
    } else if (url.pathname.endsWith('/memory/curator/reports')) {
      await route.fulfill({ status: 200, contentType: 'application/json', body: '[]' });
    } else if (url.pathname.endsWith('/memory/curator/policy') && request.method() === 'PUT') {
      await route.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
    } else if (url.pathname.endsWith('/memory/curator/run') && request.method() === 'POST') {
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ id: 'curator-run-1', status: 'completed', duration_ms: 42, entries_scanned: entries.length, summarized_count: 0, soft_deleted_count: 0, hard_deleted_count: 0, diff_summary: 'Fixture curator pass completed.' }) });
    } else if (url.pathname.endsWith('/memory/purge-all') && request.method() === 'DELETE') {
      const purgedCount = entries.length;
      entries = [];
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ purged_count: purgedCount }) });
    } else if (url.pathname.endsWith('/memory/export')) {
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ entries }) });
    } else if (url.pathname.endsWith('/memory/curator/policy')) {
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

async function createMemory(page: import('@playwright/test').Page, content: string) {
  await page.getByRole('button', { name: 'Store First Memory' }).click();
  await page.getByLabel('Memory Content / Fact *').fill(content);
  await page.getByRole('button', { name: 'Store Memory' }).click();
  await expect(page.getByText(content)).toBeVisible();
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

test('Memory archive failure rolls back; archive, restore and permanent delete use the correct actions', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openMemory(page);
  const content = 'Keep the account recovery instructions available.';
  await createMemory(page, content);

  let rejectArchive = true;
  const archiveFailure = async (route: import('@playwright/test').Route) => {
    if (route.request().method() === 'DELETE' && rejectArchive) {
      rejectArchive = false;
      await route.fulfill({ status: 503, contentType: 'application/json', body: '{"detail":"Archive unavailable"}' });
      return;
    }
    await route.fallback();
  };
  await page.route('**/api/v1/memory/entries/*', archiveFailure);
  await page.getByRole('button', { name: 'Archive' }).click();
  await expect(page.getByText(content)).toBeVisible();
  await expect(page.getByRole('status')).toContainText('Failed to archive memory');
  await page.screenshot({ path: testInfo.outputPath('memory-archive-failure-rollback.png') });
  await page.unroute('**/api/v1/memory/entries/*', archiveFailure);

  await page.getByRole('button', { name: 'Archive' }).click();
  await expect(page.getByText(content)).toHaveCount(0);
  await page.getByLabel('Include Archived').check();
  await expect(page.getByText(content)).toBeVisible();
  await expect(page.locator('#memory-panel-vault .memory-studio__badge--archived')).toHaveText('Archived');

  await page.getByRole('button', { name: 'Restore' }).click();
  await expect(page.getByRole('status')).toContainText('Memory restored to active vault');
  await expect(page.getByRole('button', { name: 'Archive' })).toBeVisible();
  await page.getByRole('button', { name: 'Archive' }).click();
  await page.getByLabel('Include Archived').check();
  await page.getByRole('button', { name: 'Delete permanently' }).click();
  await expect(page.getByText(content)).toHaveCount(0);
  await expect(page.getByRole('status')).toContainText('Memory permanently purged');
});

test('Curator policy and run report reflect server outcomes without false success', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1024, height: 768 });
  await openMemory(page);
  await page.getByRole('tab', { name: /Curator Agent & Audit/ }).click();
  await page.getByLabel('Summarize Older Entries (Days)').fill('45');
  await page.getByRole('button', { name: 'Save Policy Thresholds' }).click();
  await expect(page.getByRole('status')).toContainText('Curator policy thresholds updated');

  const curatorFailure = (route: import('@playwright/test').Route) => route.fulfill({ status: 503, contentType: 'application/json', body: '{}' });
  await page.route('**/api/v1/memory/curator/run', curatorFailure);
  await page.getByRole('button', { name: 'Run Curator Pass Now' }).click();
  await expect(page.getByRole('status')).toContainText('Curator pass failed');
  await expect(page.getByRole('button', { name: 'Run Curator Pass Now' })).toBeEnabled();
  await page.screenshot({ path: testInfo.outputPath('memory-curator-failure.png') });
  await page.unroute('**/api/v1/memory/curator/run', curatorFailure);
  await page.getByRole('button', { name: 'Run Curator Pass Now' }).click();
  await expect(page.getByRole('status')).toContainText('Curator completed: Fixture curator pass completed.');
});

test('Privacy purge requires the exact phrase and reports only a completed server response', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openMemory(page);
  await createMemory(page, 'This memory is available for the purge confirmation test.');
  await page.getByRole('tab', { name: /Privacy & GDPR Export/ }).click();
  const purge = page.getByRole('button', { name: 'Irreversibly Purge All Memories' });
  await expect(purge).toBeDisabled();
  await page.getByLabel(/Type PURGE ALL MEMORIES below to confirm/).fill('PURGE ALL MEMORY');
  await expect(purge).toBeDisabled();
  await page.getByLabel(/Type PURGE ALL MEMORIES below to confirm/).fill('PURGE ALL MEMORIES');
  await expect(purge).toBeEnabled();
  const purgeFailure = (route: import('@playwright/test').Route) => route.fulfill({ status: 503, contentType: 'application/json', body: '{}' });
  await page.route('**/api/v1/memory/purge-all', purgeFailure);
  await purge.click();
  await expect(page.getByRole('status')).toContainText('Purge failed');
  await expect(page.getByLabel(/Type PURGE ALL MEMORIES below to confirm/)).toHaveValue('PURGE ALL MEMORIES');
  await page.getByRole('tab', { name: /Semantic Memory Vault/ }).click();
  await expect(page.getByText('This memory is available for the purge confirmation test.')).toBeVisible();
  await page.getByRole('tab', { name: /Privacy & GDPR Export/ }).click();
  await page.unroute('**/api/v1/memory/purge-all', purgeFailure);
  await page.screenshot({ path: testInfo.outputPath('memory-purge-retry-ready.png') });
  await page.getByRole('button', { name: 'Irreversibly Purge All Memories' }).click();
  await expect(page.getByRole('status')).toContainText('Purged 1 memories permanently');
});
