import { expect, test, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const NEXT_BASE_URL = process.env.NEXT_TEST_URL || 'http://127.0.0.1:3005';
const ARTIFACT_DIR = path.resolve(
  __dirname,
  '../../../docs/screenshots/ui-redesign-batch5-nextjs-20261204',
);

const ALL_19_ROUTES = [
  '/',
  '/audit',
  '/billing',
  '/browser',
  '/calendar',
  '/coding',
  '/email',
  '/finance',
  '/image-studio',
  '/knowledge-vault',
  '/memory',
  '/payment-methods',
  '/pricing',
  '/research',
  '/scheduled-jobs',
  '/study',
  '/usage',
  '/voice',
  '/workspace-hub',
] as const;

const MATRIX_VIEWPORTS = [
  { name: 'desktop-1920', width: 1920, height: 1080 },
  { name: 'desktop-1440', width: 1440, height: 900 },
  { name: 'laptop-1024', width: 1024, height: 768 },
  { name: 'tablet-768', width: 768, height: 1024 },
  { name: 'mobile-390', width: 390, height: 844 },
  { name: 'mobile-360', width: 360, height: 800 },
] as const;

function ensureDir(dir: string) {
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

async function setupMockBackend(page: Page) {
  await page.route('**/api/v1/**', async (route) => {
    const url = route.request().url();
    if (url.includes('/audit/risk-check')) {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ risk_verdict: 'review', score: 50 }),
      });
    }
    if (url.includes('/audit')) {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ items: [], total_events: 0, today_events: 0, by_tier: { T3: 0 } }),
      });
    }
    if (url.includes('/billing/invoices')) {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ invoices: [] }) });
    }
    if (url.includes('/billing/payment-methods')) {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ primary: null, saved: [] }) });
    }
    if (url.includes('/finance/')) {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ accounts: [], alerts: [], transactions: [] }) });
    }
    if (url.includes('/memory/stats')) {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          total_memories: 0,
          active_memories: 0,
          forever_memories: 0,
          soft_deleted_memories: 0,
          curator_runs_count: 0,
          last_curated_at: null,
        }),
      });
    }
    if (url.includes('/memory/entries')) {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ entries: [] }) });
    }
    if (url.includes('/projects')) {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ projects: [] }) });
    }
    return route.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
  });
}

async function assertNoHorizontalOverflow(page: Page, label: string) {
  const dims = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(
    dims.scrollWidth,
    `${label}: overflow ${dims.scrollWidth} > ${dims.innerWidth}`,
  ).toBeLessThanOrEqual(dims.innerWidth + 1);
}

test.describe('Batch 5 — Next.js Companion App (Shared Navigation + All 19 Routes)', () => {
  test.beforeAll(() => {
    ensureDir(ARTIFACT_DIR);
  });

  test('Shared Navigation avoids overflow, exposes all 19 routes, supports theme/auth dialogs, and /coding owns standalone topbar', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));
    await setupMockBackend(page);

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`${NEXT_BASE_URL}/`, { waitUntil: 'domcontentloaded' });
    await expect(page.locator('nav[aria-label="Primary application navigation"]')).toBeVisible();
    await assertNoHorizontalOverflow(page, 'Next.js nav desktop 1440');

    // Verify All Studios (19) menu includes all 19 routes + Escape returns focus
    const allStudiosBtn = page.getByRole('button', { name: /All Studios \(19\)/i });
    await allStudiosBtn.focus();
    await allStudiosBtn.click();
    const studiosMenu = page.getByRole('menu', { name: 'All 19 ROXY routes' });
    await expect(studiosMenu).toBeVisible();
    await expect(studiosMenu.locator('a[role="menuitem"]')).toHaveCount(19);
    await page.screenshot({ path: path.join(ARTIFACT_DIR, 'nextjs-nav-all-19-desktop-light.png') });
    await page.keyboard.press('Escape');
    await expect(studiosMenu).toBeHidden();
    await expect(allStudiosBtn).toBeFocused();

    // Verify Session / Sign In dialog opens cleanly (not a dead button)
    const signInBtn = page.getByRole('button', { name: 'Session & Account Access' });
    await signInBtn.click();
    const authDialog = page.getByRole('dialog');
    await expect(authDialog).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(authDialog).toBeHidden();

    // Verify / chat does NOT fake an assistant response when unauthenticated
    const input = page.getByLabel('Message ROXY');
    await input.fill('Hello Roxy');
    await page.getByRole('button', { name: 'Send', exact: true }).click();
    await expect(page.getByText(/Sign in via the header Session dialog/i)).toBeVisible();
    await expect(page.getByText(/All systems are operational across the AI Gateway/i)).toHaveCount(0);

    // Navigate to /coding -> global nav hides, standalone Code Studio topbar owns Back to Roxy & theme toggle
    await page.goto(`${NEXT_BASE_URL}/coding`, { waitUntil: 'domcontentloaded' });
    await expect(page.locator('nav[aria-label="Primary application navigation"]')).toHaveCount(0);
    await expect(page.getByRole('link', { name: /Back to Roxy/i })).toBeVisible();
    await page.screenshot({ path: path.join(ARTIFACT_DIR, 'nextjs-coding-desktop-light.png') });
    await page.getByRole('button', { name: 'Toggle theme' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await page.screenshot({ path: path.join(ARTIFACT_DIR, 'nextjs-coding-desktop-dark.png') });

    // Mobile drawer test at 360x800
    await page.getByRole('button', { name: 'Toggle theme' }).click();
    await page.setViewportSize({ width: 360, height: 800 });
    await page.getByRole('link', { name: /Back to Roxy/i }).click();
    await expect(page).toHaveURL(`${NEXT_BASE_URL}/`);
    await assertNoHorizontalOverflow(page, 'Next.js root mobile 360');
    const mobileMenuBtn = page.getByRole('button', { name: 'Toggle navigation menu' });
    await mobileMenuBtn.click();
    const drawer = page.getByRole('dialog', { name: 'Navigation menu across all 19 routes' });
    await expect(drawer).toBeVisible();
    await page.screenshot({ path: path.join(ARTIFACT_DIR, 'nextjs-mobile-360-drawer.png') });
    await page.keyboard.press('Escape');
    await expect(drawer).toBeHidden();

    expect(errors).toEqual([]);
  });

  test('All 19 Next.js routes render cleanly across light/dark themes and desktop/mobile without overflow or runtime errors', async ({ page }) => {
    test.setTimeout(180_000);
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(`${page.url()}: ${err.message}`));
    await setupMockBackend(page);

    for (const routePath of ALL_19_ROUTES) {
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.goto(`${NEXT_BASE_URL}${routePath}`, { waitUntil: 'load' });
      await expect(page.locator('main').first()).toBeVisible();
      await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
      await assertNoHorizontalOverflow(page, `${routePath} 1440 light`);

      if (routePath === '/' || routePath === '/audit' || routePath === '/memory' || routePath === '/workspace-hub' || routePath === '/pricing') {
        const slug = routePath === '/' ? 'root' : routePath.slice(1);
        await page.screenshot({ path: path.join(ARTIFACT_DIR, `nextjs-${slug}-1440-light.png`) });
      }

      const themeToggle = page.getByRole('button', { name: 'Toggle theme' });
      await expect(async () => {
        await themeToggle.click();
        await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark', { timeout: 1000 });
      }).toPass({ timeout: 6000 });
      await assertNoHorizontalOverflow(page, `${routePath} 1440 dark`);

      if (routePath === '/audit' || routePath === '/memory') {
        await page.screenshot({ path: path.join(ARTIFACT_DIR, `nextjs-${routePath.slice(1)}-1440-dark.png`) });
      }

      await themeToggle.click();
      await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
      await page.setViewportSize({ width: 360, height: 800 });
      await assertNoHorizontalOverflow(page, `${routePath} 360 light`);

      if (routePath === '/' || routePath === '/workspace-hub' || routePath === '/scheduled-jobs') {
        const slug = routePath === '/' ? 'root' : routePath.slice(1);
        await page.screenshot({ path: path.join(ARTIFACT_DIR, `nextjs-${slug}-360-light.png`) });
      }

      if (routePath === '/scheduled-jobs') {
        await expect(page.getByText('No scheduled jobs configured')).toBeVisible();
      }
      if (routePath === '/voice') {
        await expect(page.getByText(/I have updated your agenda/i)).toHaveCount(0);
      }
    }

    expect(errors).toEqual([]);
  });

  test('Flagship Next.js routes pass full 6-viewport responsive matrix without overflow', async ({ page }) => {
    test.setTimeout(180_000);
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(`${page.url()}: ${err.message}`));
    await setupMockBackend(page);

    for (const vp of MATRIX_VIEWPORTS) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      for (const routePath of ['/', '/coding', '/audit', '/workspace-hub', '/pricing']) {
        await page.goto(`${NEXT_BASE_URL}${routePath}`, { waitUntil: 'domcontentloaded' });
        await assertNoHorizontalOverflow(page, `Matrix ${routePath} @ ${vp.name}`);
      }
    }

    expect(errors).toEqual([]);
  });
});
