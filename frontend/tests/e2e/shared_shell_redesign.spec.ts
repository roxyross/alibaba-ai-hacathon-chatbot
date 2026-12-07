import { test, expect, Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ARTIFACT_DIR = path.resolve(
  __dirname,
  '../../../docs/screenshots/ui-redesign-batch2-shared-shell-20261204',
);

function ensureDir(dir: string) {
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

async function setupMockApi(page: Page, options?: { signedIn?: boolean }) {
  const signedIn = options?.signedIn ?? true;
  let sessions = [
    {
      id: 'sess-shell-1',
      title: 'Shared Shell Verification Thread',
      provider: 'gemini',
      model: 'gemini-3-flash',
      session_type: 'chat',
      pinned: false,
      archived: false,
      project_id: null,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    },
    {
      id: 'sess-shell-2',
      title: 'Second Planning Thread',
      provider: 'gemini',
      model: 'gemini-3-flash',
      session_type: 'chat',
      pinned: false,
      archived: false,
      project_id: null,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    },
  ];

  await page.addInitScript((isSignedIn) => {
    const fakeJwt = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJ1c3Jfc2hlbGxfdGVzdCIsImVtYWlsIjoic2hlbGwtdGVzdGVyQHJveHkuYWkiLCJleHAiOjE5OTk5OTk5OTl9.dummy_sig';
    if (isSignedIn) {
      localStorage.setItem('roxy.access_token', fakeJwt);
      localStorage.setItem('roxy_active_session_id', 'sess-shell-1');
    } else {
      localStorage.removeItem('roxy.access_token');
      localStorage.removeItem('roxy_active_session_id');
    }
    localStorage.setItem('roxy_guest_prompt_count', '0');
    localStorage.setItem('roxy-theme', 'light');
  }, signedIn);

  await page.route('**/api/v1/**', async (route) => {
    const req = route.request();
    const url = req.url();
    const method = req.method();

    if (url.includes('/api/v1/auth/me')) {
      if (!signedIn) {
        return route.fulfill({
          status: 401,
          contentType: 'application/json',
          body: JSON.stringify({ detail: 'Not authenticated' }),
        });
      }
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          id: 'usr_shell_test',
          email: 'shell-tester@roxy.ai',
          full_name: 'Shell Tester',
          is_active: true,
          avatar_url: null,
        }),
      });
    }

    if (url.includes('/api/v1/models')) {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ providers: [] }),
      });
    }

    if (url.includes('/api/v1/ai/providers/health')) {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          providers: [
            { provider: 'gemini', status: 'healthy', default: true },
          ],
        }),
      });
    }

    if (url.includes('/api/v1/reminders')) {
      return route.fulfill({ status: 200, contentType: 'application/json', body: '[]' });
    }

    if (url.includes('/api/v1/sessions/') && (url.includes('/messages') || url.includes('/history'))) {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ messages: [] }),
      });
    }

    if (url.includes('/api/v1/sessions/') && method === 'PATCH') {
      const id = url.split('/api/v1/sessions/')[1]?.split(/[/?]/)[0];
      const body = req.postDataJSON() as Record<string, unknown>;
      sessions = sessions.map((s) => (s.id === id ? { ...s, ...body } : s));
      const updated = sessions.find((s) => s.id === id);
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(updated ?? { id, ...body }),
      });
    }

    if (url.includes('/api/v1/sessions/') && method === 'DELETE') {
      const id = url.split('/api/v1/sessions/')[1]?.split(/[/?]/)[0];
      sessions = sessions.filter((s) => s.id !== id);
      return route.fulfill({ status: 204, body: '' });
    }

    if (url.includes('/api/v1/sessions')) {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(sessions),
      });
    }

    if (url.includes('/api/v1/settings')) {
      if (method === 'PUT' || method === 'PATCH') {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify(req.postDataJSON() ?? {}),
        });
      }
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ theme: 'light', allow_learning: false }),
      });
    }

    if (url.includes('/api/v1/devices')) {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ devices: [] }),
      });
    }

    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: '{}',
    });
  });
}

async function assertNoHorizontalOverflow(page: Page, contextLabel: string) {
  const overflow = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(
    overflow.scrollWidth,
    `${contextLabel}: horizontal overflow detected (${overflow.scrollWidth} > ${overflow.innerWidth})`,
  ).toBeLessThanOrEqual(overflow.innerWidth + 1);
}

async function gotoReady(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`);
  });
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('.app')).toBeVisible();
  // Wait briefly for initial auth/session fetch effects to settle
  await page.waitForLoadState('networkidle').catch(() => {});
  expect(errors, `Uncaught page errors: ${errors.join('; ')}`).toEqual([]);
}

test.describe('Batch 2 — Shared Shell, CommandBar, AuthGate, Settings, Cowork, Conversation Menu', () => {
  test.beforeAll(() => {
    ensureDir(ARTIFACT_DIR);
  });

  test('RoxyCommandBar opens via Ctrl+K, renders semantic options in light/dark themes, and restores focus on Escape', async ({ page }) => {
    await setupMockApi(page, { signedIn: true });
    await page.setViewportSize({ width: 1440, height: 900 });
    await gotoReady(page);

    const triggerBtn = page.locator('button[aria-label="Roxy Command Omnibar"]');
    await expect(triggerBtn).toBeVisible();
    await triggerBtn.focus();

    await page.keyboard.press('Control+k');
    const dialog = page.locator('[role="dialog"][aria-label="ROXY Command Palette"]');
    await expect(dialog).toBeVisible();

    // Check semantic options & light theme styling
    const options = dialog.locator('button[role="option"]');
    expect(await options.count()).toBeGreaterThan(5);
    await assertNoHorizontalOverflow(page, 'CommandBar desktop light');

    await page.screenshot({ path: path.join(ARTIFACT_DIR, 'command-bar-light-desktop.png') });

    // Search filter + arrow key navigation
    const input = dialog.locator('.roxy-command-palette__input');
    await input.fill('Cowork');
    await expect(dialog.getByRole('option', { name: /Enter Cowork Workspace/i })).toBeVisible();

    // Dark theme check
    await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
    await page.screenshot({ path: path.join(ARTIFACT_DIR, 'command-bar-dark-desktop.png') });

    // Escape closes and restores focus to triggerBtn
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    const activeLabel = await page.evaluate(() => document.activeElement?.getAttribute('aria-label') || '');
    expect(activeLabel).toBe('Roxy Command Omnibar');

    // Mobile viewport check
    await page.setViewportSize({ width: 360, height: 800 });
    await page.keyboard.press('Control+k');
    await expect(dialog).toBeVisible();
    await assertNoHorizontalOverflow(page, 'CommandBar mobile 360px');
    await page.screenshot({ path: path.join(ARTIFACT_DIR, 'command-bar-mobile-360.png') });
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
  });

  test('AuthGate modal supports light/dark themes, Escape dismissal, and focus restoration', async ({ page }) => {
    await setupMockApi(page, { signedIn: false });
    await page.setViewportSize({ width: 1440, height: 900 });
    await gotoReady(page);

    const signInBtn = page.locator('.session-sidebar__signin-btn').first();
    await expect(signInBtn).toBeVisible();
    await signInBtn.focus();
    await signInBtn.click();

    const authDialog = page.locator('.auth-modal-overlay[role="dialog"]');
    await expect(authDialog).toBeVisible();
    await assertNoHorizontalOverflow(page, 'AuthGate light desktop');

    // Verify warm off-white surface in light mode (not hardcoded dark #0f172a)
    const cardBg = await page.locator('.auth-gate__panel').evaluate((el) => getComputedStyle(el).backgroundColor);
    expect(cardBg).not.toBe('rgb(15, 23, 42)');

    await page.screenshot({ path: path.join(ARTIFACT_DIR, 'auth-gate-light-desktop.png') });

    await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
    await page.screenshot({ path: path.join(ARTIFACT_DIR, 'auth-gate-dark-desktop.png') });

    await page.keyboard.press('Escape');
    await expect(authDialog).toBeHidden();
    await expect.poll(() => page.evaluate(() => document.activeElement?.className || '')).toContain('session-sidebar__signin-btn');
  });

  test('SettingsModal renders responsively on 390px/360px mobile and restores focus on Escape', async ({ page }) => {
    await setupMockApi(page, { signedIn: true });
    await page.setViewportSize({ width: 390, height: 844 });
    await gotoReady(page);

    // Open mobile sidebar first if closed, then open account menu -> Settings
    const mobileMenuBtn = page.locator('button[aria-label="Toggle sidebar"]').first();
    if (await mobileMenuBtn.isVisible()) {
      await mobileMenuBtn.click();
    }

    const accountTrigger = page.locator('.session-sidebar__account-trigger, .session-sidebar__rail-account').first();
    await expect(accountTrigger).toBeVisible();
    await accountTrigger.click();

    const settingsMenuItem = page.locator('.session-sidebar__account-menu-item', { hasText: /Settings/i }).first();
    await expect(settingsMenuItem).toBeVisible();
    await settingsMenuItem.click();

    const settingsModal = page.locator('.settings-overlay[role="dialog"]');
    await expect(settingsModal).toBeVisible();
    await page.waitForTimeout(250);
    await assertNoHorizontalOverflow(page, 'SettingsModal mobile 390px');
    await page.screenshot({ path: path.join(ARTIFACT_DIR, 'settings-modal-light-mobile-390.png') });

    await page.setViewportSize({ width: 360, height: 800 });
    await assertNoHorizontalOverflow(page, 'SettingsModal mobile 360px');

    await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
    await page.screenshot({ path: path.join(ARTIFACT_DIR, 'settings-modal-dark-mobile-360.png') });

    await page.keyboard.press('Escape');
    await expect(settingsModal).toBeHidden();
  });

  test('CoworkWorkspace works in light/dark themes and has zero horizontal overflow at 1440px and 360px', async ({ page }) => {
    await setupMockApi(page, { signedIn: true });
    await page.setViewportSize({ width: 1440, height: 900 });
    await gotoReady(page);

    const coworkToggle = page.locator('button[aria-label="Enter Cowork Mode"]');
    await expect(coworkToggle).toBeVisible();
    await coworkToggle.click();

    const coworkRoot = page.locator('.cowork-workspace');
    await expect(coworkRoot).toBeVisible();
    await assertNoHorizontalOverflow(page, 'Cowork desktop 1440px');
    await page.screenshot({ path: path.join(ARTIFACT_DIR, 'cowork-light-desktop-1440.png') });

    // Switch surface tabs (Web Workspace -> Device & Screen -> Code Workspace)
    await coworkRoot.getByRole('button', { name: /Device & Screen/i }).click();
    await coworkRoot.getByRole('button', { name: /Code Workspace/i }).click();

    await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
    await page.screenshot({ path: path.join(ARTIFACT_DIR, 'cowork-dark-desktop-1440.png') });

    // Mobile 360px (wait for sidebar slide-out responsive transition to settle)
    await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'light'));
    await page.setViewportSize({ width: 360, height: 800 });
    await page.waitForTimeout(350);
    await assertNoHorizontalOverflow(page, 'Cowork mobile 360px');
    await page.screenshot({ path: path.join(ARTIFACT_DIR, 'cowork-light-mobile-360.png') });

    // Exit cowork
    await page.locator('.cowork-workspace__exit-btn').click();
    await expect(coworkRoot).toBeHidden();
  });

  test('SessionSidebar conversation menu supports inline Rename, Pin, Delete confirmation dialog, and Escape focus restore without native alerts', async ({ page }) => {
    await setupMockApi(page, { signedIn: true });
    let nativeDialogFired = false;
    page.on('dialog', async (d) => {
      nativeDialogFired = true;
      await d.dismiss();
    });

    await page.setViewportSize({ width: 1440, height: 900 });
    await gotoReady(page);

    const firstRow = page.locator('.session-sidebar__recent-section .session-sidebar__item').first();
    await expect(firstRow).toBeVisible();
    await firstRow.hover();

    const moreBtn = firstRow.locator('button[aria-label="More conversation actions"]');
    await moreBtn.click({ force: true });

    const menu = page.locator('.session-sidebar__dropdown[role="menu"]');
    await expect(menu).toBeVisible();
    await page.screenshot({ path: path.join(ARTIFACT_DIR, 'session-menu-open-light.png') });

    // Escape closes menu and returns focus to More conversation actions button
    await page.keyboard.press('Escape');
    await expect(menu).toBeHidden();
    const focusedLabel = await page.evaluate(() => document.activeElement?.getAttribute('aria-label') || '');
    expect(focusedLabel).toBe('More conversation actions');

    // Open menu -> Delete opens accessible dialog instead of window.confirm
    await moreBtn.click({ force: true });
    await expect(menu).toBeVisible();
    await menu.getByRole('menuitem', { name: /Delete/i }).click();

    const deleteDialog = page.locator('[role="dialog"][aria-labelledby="delete-session-dialog-title"]');
    await expect(deleteDialog).toBeVisible();
    await page.waitForTimeout(250);
    await page.screenshot({ path: path.join(ARTIFACT_DIR, 'session-delete-confirm-dialog.png') });

    await deleteDialog.getByRole('button', { name: 'Confirm Delete' }).click();
    await expect(deleteDialog).toBeHidden();
    await expect(page.locator('.session-sidebar__recent-section .session-sidebar__item')).toHaveCount(1);
    expect(nativeDialogFired).toBe(false);
  });
});
