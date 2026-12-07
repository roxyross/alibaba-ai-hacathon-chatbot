import { expect, test } from '@playwright/test';

const viewports = [
  { name: 'desktop-1920', width: 1920, height: 1080 },
  { name: 'desktop-1440', width: 1440, height: 900 },
  { name: 'laptop-1024', width: 1024, height: 768 },
  { name: 'tablet-768', width: 768, height: 1024 },
  { name: 'mobile-390', width: 390, height: 844 },
  { name: 'mobile-360', width: 360, height: 800 },
];

async function primaryActionContrast(page: import('@playwright/test').Page) {
  return page.locator('.calendar-btn-add').evaluate((button) => {
    const parse = (value: string) => value.match(/[\d.]+/g)?.slice(0, 3).map(Number) ?? [0, 0, 0];
    const luminance = (rgb: number[]) => {
      const channels = rgb.map((channel) => {
        const normalized = channel / 255;
        return normalized <= 0.04045 ? normalized / 12.92 : ((normalized + 0.055) / 1.055) ** 2.4;
      });
      return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
    };
    const foreground = luminance(parse(getComputedStyle(button).color));
    const background = luminance(parse(getComputedStyle(button).backgroundColor));
    const lighter = Math.max(foreground, background);
    const darker = Math.min(foreground, background);
    const style = getComputedStyle(button);
    return { ratio: (lighter + 0.05) / (darker + 0.05), foreground: style.color, background: style.backgroundColor, opacity: style.opacity, disabled: (button as HTMLButtonElement).disabled, hovered: button.matches(':hover'), theme: document.documentElement.dataset.theme };
  });
}

test.beforeEach(async ({ page }) => {
  await page.route('**/api/v1/**', async (route) => {
    await route.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
  });
  await page.route('**/api/v1/sessions**', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify([{ id: 'calendar-test-session', title: 'Calendar test', session_type: 'chat', pinned: false, archived: false }]),
    });
  });
  await page.route('**/api/v1/auth/me', async (route) => {
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ id: 'calendar-user', email: 'calendar@example.test', is_active: true }) });
  });
  await page.route('**/api/v1/ai/providers/health', async (route) => {
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ providers: [] }) });
  });
  await page.route('**/api/v1/models**', async (route) => {
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ providers: [] }) });
  });
  const events: Array<{ id: string; title: string; start_time: string; description?: string }> = [];
  await page.route('**/api/v1/calendar/events', async (route) => {
    if (route.request().method() === 'POST') {
      const payload = route.request().postDataJSON() as { title: string; start_time: string; description?: string };
      events.push({ id: 'created-calendar-event', ...payload });
      await route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify({ id: 'created-calendar-event', ...payload }) });
      return;
    }
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ events }) });
  });
  await page.addInitScript(() => {
    localStorage.setItem('roxy.access_token', 'calendar-ui-test-token');
    localStorage.setItem('roxy_guest_prompt_count', '0');
    localStorage.setItem('roxy-theme', 'light');
  });
});

async function openCalendar(page: import('@playwright/test').Page) {
  await page.goto('/');
  if ((page.viewportSize()?.width ?? 1280) <= 768) {
    await page.getByRole('button', { name: 'Toggle sidebar' }).click();
  }
  const group = page.locator('.session-sidebar__group-header[aria-label^="Productivity"]');
  if ((await group.getAttribute('aria-expanded')) !== 'true') await group.click();
  await page.locator('.session-sidebar__nav-link').filter({ hasText: 'Calendar' }).click();
  await expect(page.locator('.calendar-view')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Calendar & Schedule' })).toBeVisible();
}

for (const viewport of viewports) {
  test(`calendar layout and event creation at ${viewport.name} in both themes`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await openCalendar(page);
    await expect(page.getByText('No events scheduled')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Previous month' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Next month' })).toBeVisible();
    const lightContrast = await primaryActionContrast(page);
    expect(lightContrast.ratio, `light primary button contrast ${JSON.stringify(lightContrast)}`).toBeGreaterThanOrEqual(4.5);

    const bounds = await page.locator('.calendar-view').evaluate((root) => {
      const rect = root.getBoundingClientRect();
      return {
        pageWidth: document.documentElement.scrollWidth,
        rootWidth: root.scrollWidth,
        rootClientWidth: root.clientWidth,
        left: rect.left,
        right: rect.right,
        viewportWidth: window.innerWidth,
        overflowingChildren: [...root.querySelectorAll('*')].map((el) => {
          const box = el.getBoundingClientRect();
          const style = getComputedStyle(el);
          return { tag: el.tagName, className: (el as HTMLElement).className, left: box.left, right: box.right, width: box.width, scrollWidth: (el as HTMLElement).scrollWidth, clientWidth: (el as HTMLElement).clientWidth, minWidth: style.minWidth };
        }).filter((box) => box.right > rect.right + 1 || box.scrollWidth > box.clientWidth + 1).slice(0, 12),
        buttons: [...root.querySelectorAll('button, input[type="file"]')].map((el) => {
          const box = el.getBoundingClientRect();
          return { left: box.left, right: box.right, width: box.width, height: box.height, name: el.getAttribute('aria-label') || el.textContent?.trim() || el.className };
        }).filter((box) => box.width > 0 && box.height > 0),
      };
    });
    expect(bounds.pageWidth, 'calendar page horizontal overflow').toBeLessThanOrEqual(viewport.width);
    expect(bounds.rootWidth, `calendar horizontal overflow: ${JSON.stringify(bounds.overflowingChildren)}`).toBeLessThanOrEqual(bounds.rootClientWidth + 1);
    expect(bounds.left).toBeGreaterThanOrEqual(-1);
    expect(bounds.right).toBeLessThanOrEqual(viewport.width + 1);
    for (const button of bounds.buttons) {
      expect(button.left, `${button.name} left edge`).toBeGreaterThanOrEqual(-1);
      expect(button.right, `${button.name} right edge`).toBeLessThanOrEqual(viewport.width + 1);
    }
    const toolbarButtons = page.locator('.calendar-header__actions button, .calendar-header__actions label, .calendar-nav-btn');
    for (const button of await toolbarButtons.all()) {
      await expect(button).toBeVisible();
      const box = await button.boundingBox();
      expect(box, 'visible calendar control has a bounding box').not.toBeNull();
      if (viewport.width <= 768 && box) {
        expect(box.height, 'calendar touch control height').toBeGreaterThanOrEqual(40);
      }
    }
    if (viewport.width <= 390) {
      const agenda = page.locator('.calendar-agenda');
      await agenda.scrollIntoViewIfNeeded();
      await expect(agenda).toBeInViewport();
      const agendaBounds = await agenda.boundingBox();
      expect(agendaBounds).not.toBeNull();
      if (agendaBounds) {
        expect(agendaBounds.x).toBeGreaterThanOrEqual(-1);
        expect(agendaBounds.x + agendaBounds.width).toBeLessThanOrEqual(viewport.width + 1);
      }
      await page.screenshot({ path: testInfo.outputPath(`calendar-${viewport.name}-agenda-light.png`) });
      await page.locator('.calendar-view').evaluate((root) => { root.scrollTop = 0; });
    }
    await page.screenshot({ path: testInfo.outputPath(`calendar-${viewport.name}-light.png`), fullPage: false });

    const addEventButton = page.getByRole('button', { name: 'Add Event', exact: false }).first();
    await addEventButton.click();
    const modal = page.locator('.calendar-modal');
    await expect(modal).toBeVisible();
    await expect(modal.getByLabel('Event Title *')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(page.locator('.calendar-modal-overlay')).toHaveCount(0);
    await expect(addEventButton).toBeFocused();
    await addEventButton.click();
    await expect(modal).toBeVisible();
    const modalBounds = await modal.boundingBox();
    expect(modalBounds).not.toBeNull();
    if (modalBounds) {
      expect(modalBounds.x).toBeGreaterThanOrEqual(-1);
      expect(modalBounds.x + modalBounds.width).toBeLessThanOrEqual(viewport.width + 1);
      expect(modalBounds.y).toBeGreaterThanOrEqual(-1);
      expect(modalBounds.y + modalBounds.height).toBeLessThanOrEqual(viewport.height + 1);
    }
    await modal.getByLabel('Event Title *').fill('Design review with a deliberately long calendar event title');
    await modal.getByRole('button', { name: 'Save Event' }).click();
    await expect(page.locator('.calendar-modal-overlay')).toHaveCount(0);
    await expect(page.locator('.calendar-event-title')).toHaveText('Design review with a deliberately long calendar event title');

    await page.getByRole('button', { name: 'Toggle theme' }).click();
    await expect(page.locator('html[data-theme="dark"]')).toBeAttached();
    const darkContrast = await primaryActionContrast(page);
    expect(darkContrast.ratio, `dark primary button contrast ${JSON.stringify(darkContrast)}`).toBeGreaterThanOrEqual(4.5);
    await expect(page.locator('.calendar-view')).toBeVisible();
    const darkOverflow = await page.evaluate(() => document.documentElement.scrollWidth);
    expect(darkOverflow, 'dark theme page horizontal overflow').toBeLessThanOrEqual(viewport.width);
    await page.screenshot({ path: testInfo.outputPath(`calendar-${viewport.name}-dark.png`), fullPage: false });
  });
}
