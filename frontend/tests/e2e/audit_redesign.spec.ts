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
  await page.route('**/api/v1/auth/me', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ id: 'audit-test-user', email: 'audit@example.test', is_active: true }) }));
  await page.route('**/api/v1/sessions**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '[]' }));
  await page.route('**/api/v1/ai/providers/health', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ providers: [] }) }));
  await page.route('**/api/v1/models**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ providers: [] }) }));
  await page.route('**/api/v1/audit/stats', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ total_events: 0, today_events: 0, by_agent: {}, by_status: {}, by_tier: {}, avg_latency_ms: 0, retention_days: 365 }) }));
  await page.route('**/api/v1/audit/events**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ items: [] }) }));
  await page.route('**/api/v1/observability/audit/ledger**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '[]' }));
  await page.route('**/api/v1/observability/audit/verify', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ is_valid: true, total_records: 0, genesis_hash: 'test-genesis', head_hash: 'test-head', reason: 'No records yet; empty chain verified.', verified_at: new Date().toISOString() }) }));
  await page.route('**/api/v1/observability/metrics', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ total_audit_events: 0, ledger_head_hash: '', hash_chain_valid: true, active_traces_in_memory: 0, zero_leakage_redactions: { total: 0 }, actions_by_status: {}, actions_by_tier: {}, avg_action_latency_ms: 0 }) }));
  await page.route('**/api/v1/observability/traces**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '[]' }));
  await page.route('**/api/v1/audit/risk-check', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ action: 'financial_transfer', risk_verdict: 'block', approval_tier: 'T3', reason: 'High-impact transfer requires authorization.', warning_to_user: 'The action is blocked pending review.', narrower_alternative: 'Use a read-only verification first.', blast_radius: 'External financial account', is_reversible: false, blocking: true }) }));
  await page.addInitScript(() => {
    localStorage.setItem('roxy.access_token', 'audit-ui-test-token');
    localStorage.setItem('roxy_guest_prompt_count', '0');
    localStorage.setItem('roxy-theme', 'light');
  });
});

async function openAudit(page: import('@playwright/test').Page) {
  await page.goto('/');
  if ((page.viewportSize()?.width ?? 1280) <= 768) await page.getByRole('button', { name: 'Toggle sidebar' }).click();
  const groups = page.locator('.session-sidebar__group-header');
  for (const group of await groups.all()) {
    if (await page.locator('.session-sidebar__nav-link').filter({ hasText: 'Audit & Security' }).count()) break;
    if ((await group.getAttribute('aria-expanded')) !== 'true') await group.click();
  }
  await page.locator('.session-sidebar__nav-link').filter({ hasText: 'Audit & Security' }).click();
  await expect(page.locator('.audit-studio')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Audit, Security & Observability Studio' })).toBeVisible();
}

for (const viewport of viewports) {
  test(`Audit Studio empty timeline, risk evaluation and responsive layout at ${viewport.name}`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await openAudit(page);
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await expect(page.getByText('✓ Verified (SHA-256)')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'No Audit Events Found' })).toBeVisible();
    const widths = await page.evaluate(() => ({ document: document.documentElement.scrollWidth, viewport: window.innerWidth, root: document.querySelector('.audit-studio')!.scrollWidth, client: document.querySelector('.audit-studio')!.clientWidth }));
    expect(widths.document, 'Audit page overflow').toBeLessThanOrEqual(viewport.width);
    expect(widths.root, 'Audit root overflow').toBeLessThanOrEqual(widths.client + 1);
    await page.screenshot({ path: testInfo.outputPath(`audit-${viewport.name}-light.png`) });

    await page.getByRole('button', { name: /Risk Gate Simulator/ }).click();
    await page.locator('.audit-risk-gate__form .audit-studio__select').selectOption('financial_transfer');
    await page.getByRole('button', { name: /Evaluate Pre-Execution Risk/ }).click();
    await expect(page.getByText('Verdict: BLOCK (Required Tier: T3)')).toBeVisible();
    await page.getByRole('button', { name: 'Toggle theme' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    expect(await page.evaluate(() => document.documentElement.scrollWidth), 'Dark audit page overflow').toBeLessThanOrEqual(viewport.width);
    await page.screenshot({ path: testInfo.outputPath(`audit-${viewport.name}-dark.png`) });
  });
}

test('Audit timeline reports service failure, retries, filters, and expands event details', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  let firstRequest = true;
  let lastQuery = '';
  const event = {
    id: 'audit-event-1', user_id: 'audit-test-user', trace_id: 'trace-audit-1', agent_slug: 'coordinator',
    action: 'read_profile', approval_tier: 'T1', approved_by: 'system', model_used: null, provider: null,
    request_query: 'Read profile preferences', response_summary: 'Profile preferences were read.', decision: 'allow',
    latency_ms: 12, status_code: 'ok', details: { source: 'fixture' }, created_at: '2026-11-27T08:00:00Z',
  };
  await page.route('**/api/v1/audit/events**', async (route) => {
    lastQuery = new URL(route.request().url()).searchParams.get('query') ?? '';
    if (firstRequest) {
      firstRequest = false;
      await route.fulfill({ status: 503, contentType: 'application/json', body: '{}' });
      return;
    }
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ items: [event] }) });
  });
  await openAudit(page);
  await expect(page.getByRole('alert')).toContainText('Failed to load audit events (503)');
  await page.screenshot({ path: testInfo.outputPath('audit-events-load-error.png') });
  await page.getByRole('button', { name: 'Refresh' }).click();
  await expect(page.getByText('read_profile', { exact: true })).toBeVisible();
  await page.getByPlaceholder('Search action or query text...').fill('profile');
  await expect.poll(() => lastQuery).toBe('profile');
  await page.locator('.audit-card__expand-btn').click();
  await expect(page.getByText('Read profile preferences')).toBeVisible();
  await expect(page.getByText('Profile preferences were read.')).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('audit-event-expanded.png') });
});

test('Audit ledger displays an invalid hash-chain response as compromised', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1024, height: 768 });
  let invalid = false;
  await page.route('**/api/v1/observability/audit/verify', (route) => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify(invalid
      ? { is_valid: false, total_records: 2, genesis_hash: 'genesis', head_hash: 'changed-head', tampered_record_id: 'record-2', tampered_sequence: 2, reason: 'Record hash mismatch.', verified_at: new Date().toISOString() }
      : { is_valid: true, total_records: 0, genesis_hash: 'test-genesis', head_hash: 'test-head', reason: 'Empty chain fixture.', verified_at: new Date().toISOString() }),
  }));
  await openAudit(page);
  invalid = true;
  await page.getByRole('button', { name: /Immutable Ledger/ }).click();
  await expect(page.getByRole('heading', { name: 'Hash Chain Integrity: COMPROMISED' })).toBeVisible();
  await expect(page.getByText('Record hash mismatch.')).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('audit-ledger-integrity-compromised.png') });
});
