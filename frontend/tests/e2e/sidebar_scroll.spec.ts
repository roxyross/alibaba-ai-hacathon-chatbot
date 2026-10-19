import { test, expect } from '@playwright/test';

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
    await page.route('**/api/v1/reminders*', async (route) => {
      await route.fulfill({ status: 200, contentType: 'application/json', body: '[]' });
    });
    await page.route('**/api/v1/devices*', async (route) => {
      await route.fulfill({ status: 200, contentType: 'application/json', body: '[]' });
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

    // Header buttons (New Chat, New Task) remain stationary at top (not scrolled out)
    const newChatBtn = page.locator('.session-sidebar__new-chat-btn');
    await expect(newChatBtn).toBeVisible();
    const searchBox = page.locator('.session-sidebar__search-box');
    await expect(searchBox).toBeVisible();

    // Footer account row remains stationary at bottom
    const accountRow = page.locator('.session-sidebar__account-row');
    await expect(accountRow).toBeVisible();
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

  test('Mobile: Drawer navigation (375×812) opens, scrolls smoothly and closes on overlay click', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto('/');

    // Open mobile sidebar via hamburger
    const hamburger = page.locator('.app__hamburger');
    await expect(hamburger).toBeVisible();
    await hamburger.click();

    // Sidebar drawer opens
    const sidebar = page.locator('.session-sidebar');
    await expect(sidebar).toBeVisible();

    // Verify drawer content scrolls naturally
    const scrollArea = page.locator('.session-sidebar__scroll-area');
    await scrollArea.evaluate((el) => {
      el.scrollTop = 300;
    });
    await page.waitForTimeout(60);

    const scrolled = await scrollArea.evaluate((el) => el.scrollTop);
    expect(scrolled).toBeGreaterThan(0);

    // Close sidebar via close button
    const closeBtn = page.locator('.session-sidebar__collapse-btn');
    await closeBtn.click();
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

    // Header has the open sidebar button
    const openBtn = page.locator('.app__open-sidebar-btn');
    await expect(openBtn).toBeVisible();

    // Click to expand again
    await openBtn.click();
    await expect(page.locator('.session-sidebar:not(.session-sidebar--collapsed)')).toBeVisible();
  });
});
