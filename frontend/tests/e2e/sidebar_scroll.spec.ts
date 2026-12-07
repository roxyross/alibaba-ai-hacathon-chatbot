import { test, expect, type Locator, type Page } from '@playwright/test';

function contrastRatio(foreground: string, background: string): number {
  const luminance = (color: string) => {
    const channels = color.match(/[\d.]+/g)?.slice(0, 3).map(Number);
    if (!channels || channels.length !== 3) {
      throw new Error(`Unsupported computed color: ${color}`);
    }
    const [red, green, blue] = channels.map((channel) => {
      const normalized = channel / 255;
      return normalized <= 0.04045
        ? normalized / 12.92
        : ((normalized + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
  };

  const values = [luminance(foreground), luminance(background)].sort((a, b) => b - a);
  return (values[0] + 0.05) / (values[1] + 0.05);
}

async function expectUsableVisibleTarget(page: Page, locator: Locator) {
  await expect(locator).toBeVisible();
  const target = await locator.evaluate((element) => {
    const rect = element.getBoundingClientRect();
    const x = rect.left + rect.width / 2;
    const y = rect.top + rect.height / 2;
    const hit = document.elementFromPoint(x, y);
    return {
      left: rect.left,
      top: rect.top,
      right: rect.right,
      bottom: rect.bottom,
      width: rect.width,
      height: rect.height,
      receivesPointer: Boolean(hit && (hit === element || element.contains(hit))),
    };
  });
  const viewport = await page.evaluate(() => ({ width: innerWidth, height: innerHeight }));

  expect(target.left).toBeGreaterThanOrEqual(0);
  expect(target.top).toBeGreaterThanOrEqual(0);
  expect(target.right).toBeLessThanOrEqual(viewport.width);
  expect(target.bottom).toBeLessThanOrEqual(viewport.height);
  expect(target.width).toBeGreaterThanOrEqual(24);
  expect(target.height).toBeGreaterThanOrEqual(24);
  expect(target.receivesPointer).toBe(true);
}

// Generate 30 deterministic mock sessions spread across dates and projects
function generateMockSessions() {
  const now = Date.now();
  const sessions = [];

  // 4 Pinned sessions
  for (let i = 1; i <= 4; i++) {
    sessions.push({
      id: `sess_pinned_${i}`,
      title: `Pinned High-Priority Goal ${i}: Core Architecture`,
      created_at: new Date(now - i * 3600000).toISOString(),
      updated_at: new Date(now - i * 3600000).toISOString(),
      session_type: i % 2 === 0 ? 'task' : 'chat',
      pinned: true,
      archived: false,
      project_id: i % 2 === 0 ? 'AI Engineering' : 'Product Redesign',
      provider: 'gemini',
      model: 'gemini-4-argon',
    });
  }

  // 10 Today sessions
  for (let i = 1; i <= 10; i++) {
    sessions.push({
      id: `sess_today_${i}`,
      title: `Today Conversation #${i}: Full UX Redesign Pass`,
      created_at: new Date(now - i * 1800000).toISOString(),
      updated_at: new Date(now - i * 1800000).toISOString(),
      session_type: 'chat',
      pinned: false,
      archived: false,
      project_id: i % 3 === 0 ? 'Product Redesign' : 'Default Workspace',
      provider: 'gemini',
      model: 'gemini-4-argon',
    });
  }

  // 6 Yesterday sessions
  for (let i = 1; i <= 6; i++) {
    sessions.push({
      id: `sess_yesterday_${i}`,
      title: `Yesterday Session #${i}: Navigation Hierarchy Audit`,
      created_at: new Date(now - 86400000 - i * 1800000).toISOString(),
      updated_at: new Date(now - 86400000 - i * 1800000).toISOString(),
      session_type: i % 2 === 0 ? 'task' : 'chat',
      pinned: false,
      archived: false,
      project_id: 'AI Engineering',
      provider: 'gemini',
      model: 'gemini-4-argon',
    });
  }

  // 6 Previous 7 Days sessions
  for (let i = 1; i <= 6; i++) {
    sessions.push({
      id: `sess_prev7_${i}`,
      title: `Previous Week #${i}: Deep Research Paper Summarization`,
      created_at: new Date(now - 3 * 86400000 - i * 3600000).toISOString(),
      updated_at: new Date(now - 3 * 86400000 - i * 3600000).toISOString(),
      session_type: 'chat',
      pinned: false,
      archived: false,
      project_id: 'Deep Research',
      provider: 'grok',
      model: 'grok-2',
    });
  }

  // 4 Older sessions
  for (let i = 1; i <= 4; i++) {
    sessions.push({
      id: `sess_older_${i}`,
      title: `Legacy Archive #${i}: Personal Workspace Setup`,
      created_at: new Date(now - 14 * 86400000 - i * 3600000).toISOString(),
      updated_at: new Date(now - 14 * 86400000 - i * 3600000).toISOString(),
      session_type: 'chat',
      pinned: false,
      archived: false,
      project_id: 'Personal & Notes',
      provider: 'gemini',
      model: 'gemini-4-argon',
    });
  }

  return sessions;
}

test.describe('Sidebar Scrolling, Navigation Hierarchy and Workflow Acceptance', () => {
  const mockSessions = generateMockSessions();

  test.beforeEach(async ({ page }) => {
    // Isolate sidebar coverage from the optional backend while letting the
    // endpoint-specific fixtures below take precedence.
    await page.route('**/api/v1/**', async (route) => {
      await route.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
    });

    await page.route('**/api/v1/models', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ providers: [] }),
      });
    });

    // Intercept sessions API
    await page.route('**/api/v1/sessions**', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(mockSessions),
      });
    });

    // Intercept auth/me
    await page.route('**/api/v1/auth/me', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          id: 'usr_test_audit',
          email: 'designer@roxy.ai',
          is_active: true,
        }),
      });
    });

    // Intercept provider health
    await page.route('**/api/v1/ai/providers/health', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          providers: [
            { provider: 'gemini', status: 'healthy', default: true },
            { provider: 'grok', status: 'healthy' },
          ],
        }),
      });
    });

    // Intercept reminders and devices
    await page.route('**/api/v1/reminders/**', async (route) => {
      await route.fulfill({ status: 200, contentType: 'application/json', body: '[]' });
    });
    await page.route('**/api/v1/devices/**', async (route) => {
      await route.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
    });

    // Seed mock auth and project mapping in localStorage
    await page.addInitScript((sessions) => {
      const fakeJwt = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJ1c3JfdGVzdF9hdWRpdCIsImVtYWlsIjoiZGVzaWduZXJAcm94eS5haSIsImV4cCI6MTk5OTk5OTk5OX0.dummy_sig';
      localStorage.setItem('roxy.access_token', fakeJwt);
      localStorage.setItem('roxy_guest_prompt_count', '0');

      // Seed project mappings
      const projMap: Record<string, string> = {};
      sessions.forEach((s: any) => {
        if (s.project_id) {
          projMap[s.id] = s.project_id;
        }
      });
      localStorage.setItem('roxy_session_projects', JSON.stringify(projMap));

      // Seed pinned items list
      const pinnedList = sessions.filter((s: any) => s.pinned).map((s: any) => ({
        id: s.id,
        title: s.title,
        type: s.session_type === 'task' ? 'Task' : 'Conversation',
      }));
      localStorage.setItem('roxy_pinned_items', JSON.stringify(pinnedList));
    }, mockSessions);
  });

  test('Desktop: Sidebar content scrolls smoothly from top to bottom and back in a single container', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const pageErrors: string[] = [];
    const failedRequests: string[] = [];
    page.on('pageerror', (error) => pageErrors.push(error.message));
    page.on('requestfailed', (request) => failedRequests.push(request.url()));
    await page.goto('/');

    const scrollArea = page.locator('.session-sidebar__scroll-area');
    await expect(scrollArea).toBeVisible();

    // 1. Verify all key sections exist inside the scroll area
    const workspacesSection = scrollArea.locator('.session-sidebar__nav-section');
    await expect(workspacesSection).toBeVisible();

    const pinnedSection = scrollArea.locator('.session-sidebar__pinned-section');
    await expect(pinnedSection).toBeVisible();

    const projectsSection = scrollArea.locator('.session-sidebar__projects-section');
    await expect(projectsSection).toBeVisible();

    const recentSection = scrollArea.locator('.session-sidebar__recent-section');
    await expect(recentSection).toBeVisible();

    // 2. Initial state: top scroll position is 0
    const initialScrollTop = await scrollArea.evaluate((el) => el.scrollTop);
    expect(initialScrollTop).toBe(0);

    // 3. Scroll to the middle of the navigation content
    await scrollArea.evaluate((el) => {
      el.scrollTop = 350;
    });
    await page.waitForTimeout(100);

    const midScrollTop = await scrollArea.evaluate((el) => el.scrollTop);
    expect(midScrollTop).toBeGreaterThanOrEqual(300);

    // Ensure scrolling the sidebar did not cause the outer window or page to scroll
    const pageScrollY = await page.evaluate(() => window.scrollY);
    expect(pageScrollY).toBe(0);

    // 4. Scroll to the bottom of the navigation content
    await scrollArea.evaluate((el) => {
      el.scrollTop = el.scrollHeight;
    });
    await page.waitForTimeout(100);

    const bottomScrollTop = await scrollArea.evaluate((el) => el.scrollTop);
    expect(bottomScrollTop).toBeGreaterThan(midScrollTop);

    // Older items at the bottom are reached
    const olderItem = page.locator('.session-sidebar__item', { hasText: 'Legacy Archive #4' });
    await expect(olderItem).toBeVisible();

    // 5. Scroll back smoothly to top
    await scrollArea.evaluate((el) => {
      el.scrollTop = 0;
    });
    await page.waitForTimeout(100);

    const backToTop = await scrollArea.evaluate((el) => el.scrollTop);
    expect(backToTop).toBe(0);

    expect(pageErrors).toEqual([]);
    expect(failedRequests).toEqual([]);

    // Header buttons (New Chat, New Task) remain stationary at top (not scrolled out)
    const newChatBtn = page.locator('.session-sidebar__new-chat-btn');
    await expect(newChatBtn).toBeVisible();
    const searchBox = page.locator('.session-sidebar__search-box');
    await expect(searchBox).toBeVisible();

    // Footer controls remain stationary at the bottom, outside the scroll region.
    const footer = page.locator('.session-sidebar__footer');
    await expect(footer).toBeVisible();
    await expect(footer.getByRole('button', { name: /account menu/i })).toBeVisible();
  });

  test('Short desktop height keeps primary actions and footer controls reachable', async ({ page }, testInfo) => {
    await page.setViewportSize({ width: 1440, height: 540 });
    await page.goto('/');

    const sidebar = page.locator('.session-sidebar');
    const newChat = sidebar.locator('.session-sidebar__new-chat-btn');
    const newTask = sidebar.locator('.session-sidebar__new-task-btn');
    const footer = sidebar.locator('.session-sidebar__footer');
    await expectUsableVisibleTarget(page, newChat);
    await expectUsableVisibleTarget(page, newTask);
    await expect(footer).toBeVisible();

    const accountTrigger = footer.getByRole('button', { name: /account menu/i });
    await expectUsableVisibleTarget(page, accountTrigger);
    await accountTrigger.click();
    const accountMenu = page.getByRole('dialog', { name: 'Account menu' });
    await expect(accountMenu).toBeVisible();
    for (const name of [/Language/i, /Usage and limits/i, /Billing and subscription/i, /Upgrade plan/i]) await expect(accountMenu.getByRole('button', { name })).toBeVisible();

    const [viewportHeight, footerBox, labels] = await Promise.all([
      page.evaluate(() => window.innerHeight),
      footer.boundingBox(),
      accountMenu.locator('.session-sidebar__account-menu-item').evaluateAll((nodes) =>
        nodes.map((node) => ({ visible: getComputedStyle(node).display !== 'none' && node.getBoundingClientRect().height > 0 })),
      ),
    ]);

    expect(footerBox).not.toBeNull();
    expect(footerBox!.y + footerBox!.height).toBeLessThanOrEqual(viewportHeight);
    expect(labels.length).toBeGreaterThan(0);
    expect(labels.every((label) => label.visible)).toBe(true);
    await page.screenshot({ path: testInfo.outputPath('short-desktop-height.png') });
  });

  test('Upgrade CTA text and focus indicator meet contrast targets across themes and states', async ({ page }, testInfo) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.addInitScript(() => localStorage.setItem('roxy-theme', 'light'));
    await page.goto('/');

    const sidebar = page.getByRole('complementary', { name: 'Conversations and workspace navigation' });
    const accountTrigger = sidebar.getByRole('button', { name: /account menu/i });
    const themeToggle = page.getByRole('button', { name: 'Toggle theme' });
    const documentRoot = page.locator('html');

    for (const theme of ['light', 'dark']) {
      const activeTheme = await documentRoot.getAttribute('data-theme');
      if (activeTheme !== theme) {
        await themeToggle.click();
      }
      await expect(documentRoot).toHaveAttribute('data-theme', theme);
      await accountTrigger.click();
      const upgrade = page.getByRole('dialog', { name: 'Account menu' }).getByRole('button', { name: /upgrade plan/i });
      await page.waitForTimeout(250);
      await page.mouse.move(0, 0);
      await page.screenshot({ path: testInfo.outputPath(`expanded-${theme}.png`) });

      const defaultColors = await upgrade.evaluate((element) => {
        const style = getComputedStyle(element);
        const menuSurface = getComputedStyle(element.closest('.session-sidebar__account-menu')!).backgroundColor;
        return { foreground: style.color, background: style.backgroundColor === 'rgba(0, 0, 0, 0)' ? menuSurface : style.backgroundColor };
      });
      expect(contrastRatio(defaultColors.foreground, defaultColors.background)).toBeGreaterThanOrEqual(4.5);

      await upgrade.hover();
      const hoverColors = await upgrade.evaluate((element) => {
        const style = getComputedStyle(element);
        const menuSurface = getComputedStyle(element.closest('.session-sidebar__account-menu')!).backgroundColor;
        return { foreground: style.color, background: style.backgroundColor === 'rgba(0, 0, 0, 0)' ? menuSurface : style.backgroundColor };
      });
      expect(contrastRatio(hoverColors.foreground, hoverColors.background)).toBeGreaterThanOrEqual(4.5);

      await page.mouse.move(0, 0);
      await upgrade.focus();
      await page.keyboard.press('Tab');
      await page.keyboard.press('Shift+Tab');
      const focusColors = await upgrade.evaluate((element) => {
        const style = getComputedStyle(element);
        const sidebarStyle = getComputedStyle(document.querySelector('.session-sidebar')!);
        const menuSurface = getComputedStyle(element.closest('.session-sidebar__account-menu')!).backgroundColor;
        return {
          isFocusVisible: element.matches(':focus-visible'),
          foreground: style.color,
          background: style.backgroundColor === 'rgba(0, 0, 0, 0)' ? menuSurface : style.backgroundColor,
          outlineColor: style.outlineColor,
          outlineStyle: style.outlineStyle,
          sidebarBackground: sidebarStyle.backgroundColor,
        };
      });
      expect(contrastRatio(focusColors.foreground, focusColors.background)).toBeGreaterThanOrEqual(4.5);
      expect(focusColors.outlineStyle).toBe('solid');
      expect(
        contrastRatio(focusColors.outlineColor, focusColors.sidebarBackground),
        JSON.stringify({ theme, ...focusColors }),
      ).toBeGreaterThanOrEqual(3);
      expect(focusColors.isFocusVisible).toBe(true);
      await page.keyboard.press('Escape');
    }
  });

  test('Language, Usage, Billing and Upgrade controls invoke their existing actions', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');

    const sidebar = page.getByRole('complementary', { name: 'Conversations and workspace navigation' });
    const openAccountMenu = async () => sidebar.getByRole('button', { name: /account menu/i }).click();
    await openAccountMenu();
    await page.getByRole('dialog', { name: 'Account menu' }).getByRole('button', { name: /language/i }).click();
    await page.getByRole('dialog', { name: 'Account menu' }).locator('[data-locale="ur"]').click();
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await openAccountMenu();
    await page.getByRole('dialog', { name: 'Account menu' }).getByRole('button', { name: /language/i }).click();
    await page.getByRole('dialog', { name: 'Account menu' }).locator('[data-locale="en"]').click();
    await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
    const workspaceTitle = page.locator('.app__workspace-title-text');

    await openAccountMenu();
    await page.getByRole('dialog', { name: 'Account menu' }).getByRole('button', { name: /usage and limits/i }).click();
    await expect(workspaceTitle).toHaveText('Usage & Telemetry');
    await openAccountMenu();
    await page.getByRole('dialog', { name: 'Account menu' }).getByRole('button', { name: /billing and subscription/i }).click();
    await expect(workspaceTitle).toHaveText('Billing & Plans');
    await openAccountMenu();
    const upgrade = page.getByRole('dialog', { name: 'Account menu' }).getByRole('button', { name: /upgrade plan/i });
    const activeColors = await upgrade.evaluate((element) => {
      const style = getComputedStyle(element);
      const menuSurface = getComputedStyle(element.closest('.session-sidebar__account-menu')!).backgroundColor;
      return { foreground: style.color, background: style.backgroundColor === 'rgba(0, 0, 0, 0)' ? menuSurface : style.backgroundColor };
    });
    expect(contrastRatio(activeColors.foreground, activeColors.background)).toBeGreaterThanOrEqual(4.5);
    await upgrade.click();
    await expect(workspaceTitle).toHaveText('Pricing Plans');
  });

  test('Account menu exposes real identity, supported account limitation, settings, keyboard close and logout', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');
    const trigger = page.getByRole('button', { name: 'Account menu for designer@roxy.ai' });
    await trigger.click();
    const menu = page.getByRole('dialog', { name: 'Account menu' });
    await page.locator('.app__header').click({ position: { x: 25, y: 20 } });
    await expect(menu).toHaveCount(0);
    await trigger.click();
    await expect(menu.getByText('designer@roxy.ai')).toBeVisible();
    await menu.getByRole('button', { name: /designer@roxy\.ai/ }).click();
    await expect(menu.getByText(/Add and switch accounts are unavailable/)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(menu).toHaveCount(0);
    await expect(trigger).toBeFocused();

    await trigger.click();
    await page.getByRole('dialog', { name: 'Account menu' }).getByRole('button', { name: 'Personalization' }).click();
    await expect(page.getByRole('dialog', { name: 'Settings & Workspace Preferences' })).toBeVisible();
    await expect(page.getByRole('tab', { name: /AI Persona/ })).toHaveAttribute('aria-selected', 'true');
    await page.getByRole('button', { name: 'Close settings' }).click();

    await trigger.click();
    await page.getByRole('dialog', { name: 'Account menu' }).getByRole('button', { name: 'Log out' }).click();
    await expect.poll(() => page.evaluate(() => localStorage.getItem('roxy.access_token'))).toBeNull();
  });

  test('Account menu stays inside desktop, tablet and mobile viewports in both themes', async ({ page }, testInfo) => {
    for (const viewport of [
      { name: 'desktop', width: 1440, height: 900 },
      { name: 'collapsed-desktop', width: 1440, height: 900, collapsed: true },
      { name: 'laptop', width: 1024, height: 768 },
      { name: 'tablet', width: 768, height: 1024 },
      { name: 'mobile', width: 390, height: 844 },
    ]) {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      for (const theme of ['light', 'dark']) {
        await page.goto('/');
        await page.evaluate(({ activeTheme, collapsed }) => {
          localStorage.setItem('roxy-theme', activeTheme);
          localStorage.setItem('roxy-sidebar-collapsed', String(collapsed));
        }, { activeTheme: theme, collapsed: Boolean(viewport.collapsed) });
        await page.reload();
        await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
        if (viewport.collapsed && !(await page.locator('.session-sidebar--collapsed').count())) {
          await page.locator('.session-sidebar__collapse-btn').click();
        }
        if (viewport.width <= 768) await page.getByRole('button', { name: 'Toggle sidebar' }).click();
        const trigger = page.getByRole('button', { name: /account menu for designer@roxy.ai/i });
        await trigger.click();
        const menu = page.getByRole('dialog', { name: 'Account menu' });
        const box = await menu.boundingBox();
        expect(box).not.toBeNull();
        expect(box!.x).toBeGreaterThanOrEqual(0);
        expect(box!.y).toBeGreaterThanOrEqual(0);
        expect(box!.x + box!.width).toBeLessThanOrEqual(viewport.width);
        expect(box!.y + box!.height).toBeLessThanOrEqual(viewport.height);
        await page.screenshot({ path: testInfo.outputPath(`account-menu-${viewport.name}-${theme}.png`) });
        await page.keyboard.press('Escape');
        await expect(menu).toHaveCount(0);
      }
    }
  });

  test('Desktop: Expanding and collapsing tool groups updates layout dynamically without losing scroll stability', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');

    const scrollArea = page.locator('.session-sidebar__scroll-area');

    // Expand Autonomous Workspaces group
    const autonomousBtn = page.locator('.session-sidebar__group-header', { hasText: 'Autonomous Workspaces' });
    await expect(autonomousBtn).toBeVisible();
    await autonomousBtn.click();

    // Browser Studio should now be visible inside Autonomous Workspaces
    const browserStudioLink = page.locator('.session-sidebar__nav-link', { hasText: 'Browser Studio' });
    await expect(browserStudioLink).toBeVisible();

    // Scroll down with tool groups open
    await scrollArea.evaluate((el) => {
      el.scrollTop = 400;
    });
    await page.waitForTimeout(80);

    // Collapse the entire Workspaces & Tools section using section toggle
    const workspacesToggle = page.locator('.session-sidebar__section-toggle', { hasText: 'WORKSPACES & TOOLS' });
    await workspacesToggle.click();

    // Workspaces accordion should collapse cleanly
    const accordion = page.locator('.session-sidebar__nav-accordion');
    await expect(accordion).not.toBeVisible();

    // Re-expand Workspaces & Tools
    await workspacesToggle.click();
    await expect(page.locator('.session-sidebar__nav-accordion')).toBeVisible();
  });

  test('Projects: Interactive project filter isolates matching conversations', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');

    const scrollArea = page.locator('.session-sidebar__scroll-area');

    // Click on "AI Engineering" project filter
    const aiEngBtn = scrollArea.locator('.session-sidebar__project-filter-btn', { hasText: 'AI Engineering' });
    await expect(aiEngBtn).toBeVisible();
    await aiEngBtn.click();

    // Active filter badge is visible
    const filterBadge = scrollArea.locator('.session-sidebar__project-active-filter');
    await expect(filterBadge).toBeVisible();
    await expect(filterBadge).toContainText('AI Engineering');

    // Only AI Engineering sessions are listed
    const matchingItem = page.locator('.session-sidebar__item', { hasText: 'Yesterday Session #2' });
    await expect(matchingItem).toBeVisible();

    // Non-matching session is filtered out
    const otherItem = page.locator('.session-sidebar__item', { hasText: 'Previous Week #1' });
    await expect(otherItem).not.toBeVisible();

    // Clear filter
    const clearBtn = scrollArea.locator('.session-sidebar__project-clear-filter');
    await clearBtn.click();
    await expect(filterBadge).not.toBeVisible();

    // All sessions return
    await expect(otherItem).toBeVisible();
  });

  test('Tablet: Responsive layout (768×1024) allows full vertical scrolling', async ({ page }) => {
    await page.setViewportSize({ width: 768, height: 1024 });
    await page.goto('/');

    // On tablet portrait, sidebar is accessible via mobile hamburger or drawer
    const hamburger = page.locator('.app__hamburger');
    if (await hamburger.isVisible()) {
      await hamburger.click();
    }

    const scrollArea = page.locator('.session-sidebar__scroll-area');
    await expect(scrollArea).toBeVisible();

    // Can scroll down through conversations
    await scrollArea.evaluate((el) => {
      el.scrollTop = 250;
    });
    await page.waitForTimeout(60);

    const scrolled = await scrollArea.evaluate((el) => el.scrollTop);
    expect(scrolled).toBeGreaterThan(0);
  });

  test('Mobile: Drawer navigation (375×812) opens, scrolls smoothly and closes from its header', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto('/');

    // Open mobile sidebar via hamburger
    const hamburger = page.locator('.app__hamburger');
    await expect(hamburger).toBeVisible();
    await hamburger.click();

    // Sidebar drawer opens
    const sidebar = page.locator('.session-sidebar');
    await expect(sidebar).toBeVisible();
    await expect.poll(async () => (await sidebar.boundingBox())?.x ?? -1).toBeGreaterThanOrEqual(0);
    const mobileHasNoHorizontalOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth && document.body.scrollWidth <= window.innerWidth,
    );
    expect(mobileHasNoHorizontalOverflow).toBe(true);
    const mobileFooter = sidebar.locator('.session-sidebar__footer');
    const mobileAccount = mobileFooter.getByRole('button', { name: /account menu/i });
    await expectUsableVisibleTarget(page, mobileAccount);
    await mobileAccount.click();
    const mobileAccountMenu = page.getByRole('dialog', { name: 'Account menu' });
    for (const name of [/Language/i, /Usage and limits/i, /Billing and subscription/i, /Upgrade plan/i]) await expectUsableVisibleTarget(page, mobileAccountMenu.getByRole('button', { name }));
    await page.keyboard.press('Escape');
    await page.screenshot({ path: test.info().outputPath('mobile-drawer.png') });

    // Verify drawer content scrolls naturally
    const scrollArea = page.locator('.session-sidebar__scroll-area');
    await scrollArea.evaluate((el) => {
      el.scrollTop = 300;
    });
    await page.waitForTimeout(60);

    const scrolled = await scrollArea.evaluate((el) => el.scrollTop);
    expect(scrolled).toBeGreaterThan(0);

    // Return the drawer content to its header before closing it.
    await scrollArea.evaluate((el) => { el.scrollTop = 0; });
    await page.locator('.session-sidebar__collapse-btn').click();
    await expect(page.locator('.app--sidebar-open')).not.toBeVisible();

    await hamburger.click();
    await sidebar.locator('.session-sidebar__footer').getByRole('button', { name: /account menu/i }).click();
    await page.getByRole('dialog', { name: 'Account menu' }).getByRole('button', { name: /usage and limits/i }).click();
    await expect(page.locator('.app__workspace-title-text')).toHaveText('Usage & Telemetry');
    await expect(page.locator('.app--sidebar-open')).not.toBeVisible();
  });

  test('Collapsed Rail: Desktop sidebar collapses to icon rail and expands via open button', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');

    // Click collapse button in sidebar header
    const collapseBtn = page.locator('.session-sidebar__collapse-btn');
    await collapseBtn.click();

    // Collapsed rail is visible
    const collapsedRail = page.locator('.session-sidebar--collapsed');
    await expect(collapsedRail).toBeVisible();
    const collapsedAccount = collapsedRail.getByRole('button', { name: /account menu/i });
    await expectUsableVisibleTarget(page, collapsedAccount);
    await collapsedAccount.click();
    const collapsedMenu = page.getByRole('dialog', { name: 'Account menu' });
    await expectUsableVisibleTarget(page, collapsedMenu.getByRole('button', { name: /billing and subscription/i }));
    await page.keyboard.press('Escape');
    await expect.poll(async () => (await collapsedRail.boundingBox())?.width ?? 1000).toBeLessThanOrEqual(64);
    await page.screenshot({ path: test.info().outputPath('collapsed-desktop-rail.png') });

    // Header has the open sidebar button
    const openBtn = page.locator('.app__open-sidebar-btn');
    await expect(openBtn).toBeVisible();

    // Click to expand again
    await openBtn.click();
    await expect(page.locator('.session-sidebar:not(.session-sidebar--collapsed)')).toBeVisible();
  });
});
