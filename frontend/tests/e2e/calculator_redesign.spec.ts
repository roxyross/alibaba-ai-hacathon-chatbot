import { expect, test } from '@playwright/test';

const viewportMatrix = [
  { name: 'mobile-320', width: 320, height: 568 },
  { name: 'mobile-360', width: 360, height: 800 },
  { name: 'mobile-375', width: 375, height: 812 },
  { name: 'mobile-390', width: 390, height: 844 },
  { name: 'tablet-768', width: 768, height: 1024 },
  { name: 'laptop-1024', width: 1024, height: 768 },
  { name: 'desktop-1440', width: 1440, height: 900 },
  { name: 'desktop-1920', width: 1920, height: 1080 },
];

test.beforeEach(async ({ page }) => {
  await page.route('**/api/v1/**', async (route) => {
    await route.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
  });
  await page.route('**/api/v1/sessions**', async (route) => {
    await route.fulfill({ status: 200, contentType: 'application/json', body: '[]' });
  });
  await page.route('**/api/v1/models**', async (route) => {
    await route.fulfill({ status: 200, contentType: 'application/json', body: '{"providers":[]}' });
  });
  await page.route('**/api/v1/ai/providers/health', async (route) => {
    await route.fulfill({ status: 200, contentType: 'application/json', body: '{"providers":[]}' });
  });
  await page.route('**/api/v1/devices', async (route) => {
    await route.fulfill({ status: 200, contentType: 'application/json', body: '[]' });
  });
  await page.route('**/api/v1/auth/me', async (route) => {
    await route.fulfill({ status: 200, contentType: 'application/json', body: '{"id":"user-ui-test","email":"ui-test@example.com","is_active":true}' });
  });
  await page.addInitScript(() => {
    localStorage.setItem('roxy.access_token', 'test-ui-token');
    localStorage.setItem('roxy_guest_prompt_count', '0');
  });
});

async function openCalculator(page: import('@playwright/test').Page) {
  await page.goto('/');
  if ((page.viewportSize()?.width ?? 1280) <= 768) {
    await page.getByRole('button', { name: 'Toggle sidebar' }).click();
  }
  const group = page.locator('.session-sidebar__group-header[aria-label^="Productivity"]');
  if ((await group.getAttribute('aria-expanded')) !== 'true') await group.click();
  await page.getByRole('button', { name: 'Calculator', exact: true }).click();
  await expect(page.locator('.calculator-view')).toBeVisible();
  await expect(page.locator('.app__sidebar-overlay')).toHaveCount(0);
}

for (const viewport of viewportMatrix) {
  test(`calculator is usable at ${viewport.name} in light and dark themes`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await openCalculator(page);
    await expect(page.locator('.calculator-view')).toBeVisible();
    await expect(page.getByRole('textbox', { name: 'Math expression' })).toHaveAttribute('placeholder', 'Enter expression');
    const measurements = await page.locator('.calculator-view').evaluate((root) => {
      const controls = [...root.querySelectorAll('button, input')].map((control) => {
        const rect = control.getBoundingClientRect();
        return { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom, width: rect.width, height: rect.height };
      });
      return {
        viewportWidth: window.innerWidth,
        pageWidth: document.documentElement.scrollWidth,
        rootWidth: root.getBoundingClientRect().width,
        rootScrollWidth: root.scrollWidth,
        rootClientWidth: root.clientWidth,
        controls,
      };
    });

    expect(measurements.pageWidth, `${viewport.name}: page overflow`).toBeLessThanOrEqual(viewport.width);
    expect(measurements.rootScrollWidth, `${viewport.name}: calculator overflow`).toBeLessThanOrEqual(measurements.rootClientWidth + 1);
    const headerControls = await page.locator('.app__header button').evaluateAll((controls) =>
      controls.map((control) => {
        const rect = control.getBoundingClientRect();
        return {
          left: rect.left,
          right: rect.right,
          width: rect.width,
          height: rect.height,
          label: control.getAttribute('aria-label') ?? control.getAttribute('title') ?? control.className,
        };
      }).filter((rect) => rect.width > 0 && rect.height > 0),
    );
    for (const control of headerControls) {
      expect(control.left, `${viewport.name}: header control left edge`).toBeGreaterThanOrEqual(-1);
      expect(control.right, `${viewport.name}: header control right edge`).toBeLessThanOrEqual(viewport.width + 1);
      if (viewport.width <= 768) {
        expect(control.width, `${viewport.name}: header touch width ${control.label}`).toBeGreaterThanOrEqual(44);
        expect(control.height, `${viewport.name}: header touch height`).toBeGreaterThanOrEqual(44);
      }
    }
    for (const control of measurements.controls) {
      expect(control.left, `${viewport.name}: control left edge`).toBeGreaterThanOrEqual(-1);
      expect(control.right, `${viewport.name}: control right edge`).toBeLessThanOrEqual(viewport.width + 1);
      expect(control.width, `${viewport.name}: control hit width`).toBeGreaterThanOrEqual(44);
      expect(control.height, `${viewport.name}: control hit height`).toBeGreaterThanOrEqual(44);
    }
    await page.screenshot({ path: testInfo.outputPath(`calculator-${viewport.name}-light.png`) });

    await page.getByRole('button', { name: 'Toggle theme' }).click();
    await expect(page.locator('html[data-theme="dark"]')).toBeAttached();
    const darkHeaderControls = await page.locator('.app__header button').evaluateAll((controls) =>
      controls.map((control) => {
        const rect = control.getBoundingClientRect();
        return { left: rect.left, right: rect.right, width: rect.width, height: rect.height };
      }).filter((rect) => rect.width > 0 && rect.height > 0),
    );
    for (const control of darkHeaderControls) {
      expect(control.left, `${viewport.name} dark: header control left edge`).toBeGreaterThanOrEqual(-1);
      expect(control.right, `${viewport.name} dark: header control right edge`).toBeLessThanOrEqual(viewport.width + 1);
      if (viewport.width <= 768) {
        expect(control.width, `${viewport.name} dark: header touch width`).toBeGreaterThanOrEqual(43.5);
        expect(control.height, `${viewport.name} dark: header touch height`).toBeGreaterThanOrEqual(43.5);
      }
    }
    await expect(page.locator('.calculator-view')).toBeVisible();
    const rootWidths = await page.locator('.calculator-view').evaluate((root) => ({
      page: document.documentElement.scrollWidth,
      root: root.scrollWidth,
      client: root.clientWidth,
    }));
    expect(rootWidths.page, `${viewport.name} dark: page overflow`).toBeLessThanOrEqual(viewport.width);
    expect(rootWidths.root, `${viewport.name} dark: calculator overflow`).toBeLessThanOrEqual(rootWidths.client + 1);
    await page.screenshot({ path: testInfo.outputPath(`calculator-${viewport.name}-dark.png`) });
  });
}

test('keypad computes locally and history entries can be loaded with the keyboard', async ({ page }) => {
  await openCalculator(page);
  await page.getByRole('button', { name: '1', exact: true }).click();
  await page.getByRole('button', { name: '+', exact: true }).click();
  await page.getByRole('button', { name: '2', exact: true }).click();
  await page.getByRole('button', { name: '=', exact: true }).click();
  await expect(page.locator('.calculator-val')).toHaveText('3');

  const historyItem = page.getByRole('button', { name: /Load calculation 1\+2 = 3/ });
  await expect(historyItem).toBeVisible();
  await historyItem.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('textbox', { name: 'Math expression' })).toHaveValue('1+2');
});

test('Python backend errors remain visible and do not invent a result', async ({ page }) => {
  await page.route('**/api/v1/skills/calculator', (route) => route.fulfill({
    status: 503,
    contentType: 'application/json',
    body: '{"detail":"Calculator service unavailable"}',
  }));
  await openCalculator(page);
  await page.getByRole('textbox', { name: 'Math expression' }).fill('7*8');
  await page.getByRole('button', { name: /Python Backend Skill/ }).click();
  await expect(page.getByRole('alert')).toContainText('Backend evaluation failed');
  await expect(page.locator('.calculator-val')).toHaveCount(0);
});

test('Calculator clears history and hands a real calculation back to Chat', async ({ page }) => {
  await page.route('**/api/v1/runtime/chat/stream', (route) => route.fulfill({
    status: 200,
    contentType: 'text/event-stream',
    body: 'data: {"delta":"I received the calculation."}\n\ndata: {"done":true,"response":"I received the calculation.","agent_slug":"general_assistant","provider":"gemini","model":"mock-ui-model"}\n\n',
  }));
  await openCalculator(page);
  await page.getByRole('button', { name: '1', exact: true }).click();
  await page.getByRole('button', { name: '+', exact: true }).click();
  await page.getByRole('button', { name: '2', exact: true }).click();
  await page.getByRole('button', { name: '=', exact: true }).click();
  await expect(page.locator('.calculator-val')).toHaveText('3');

  const streamRequest = page.waitForRequest((request) => request.url().includes('/api/v1/runtime/chat/stream') && request.method() === 'POST');
  await page.getByRole('button', { name: /Send to Chat/ }).click();
  const request = await streamRequest;
  expect(request.postDataJSON()).toMatchObject({ message: 'Calculate: 1+2 = 3' });
  await expect(page.getByText('Calculate: 1+2 = 3')).toBeVisible();
  await expect(page.getByText('I received the calculation.')).toBeVisible();

  await page.getByRole('button', { name: 'Calculator', exact: true }).click();
  await page.getByRole('button', { name: '1', exact: true }).click();
  await page.getByRole('button', { name: '+', exact: true }).click();
  await page.getByRole('button', { name: '2', exact: true }).click();
  await page.getByRole('button', { name: '=', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Clear History' })).toBeVisible();
  await page.getByRole('button', { name: 'Clear History' }).click();
  await expect(page.getByText('No calculation history yet')).toBeVisible();
});
