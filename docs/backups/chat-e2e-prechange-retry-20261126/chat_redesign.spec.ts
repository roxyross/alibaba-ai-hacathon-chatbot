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
  await page.route('**/api/v1/**', (route) => route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ detail: 'Mocked endpoint unavailable in this UI test.' }) }));
  await page.route('**/api/v1/sessions**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '[]' }));
  await page.route('**/api/v1/ai/providers/health', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ providers: [] }) }));
  await page.route('**/api/v1/models**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ providers: [] }) }));
  await page.route('**/api/v1/auth/me', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ id: 'chat-ui-test', email: 'chat@example.test', is_active: true }) }));
  await page.addInitScript(() => {
    localStorage.setItem('roxy.access_token', 'chat-ui-test-token');
    localStorage.setItem('roxy_guest_prompt_count', '0');
    localStorage.setItem('roxy-theme', 'light');
  });
});

for (const viewport of viewports) {
  test(`Chat empty state, suggested prompt and theme fit at ${viewport.name}`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await page.route('**/api/v1/runtime/chat/stream', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'text/event-stream',
        body: 'data: {"delta":"This is a verified test reply."}\n\ndata: {"done":true,"response":"This is a verified test reply.","agent_slug":"general_assistant","provider":"gemini","model":"mock-ui-model"}\n\n',
      });
    });

    await page.goto('/');
    const chat = page.locator('.chat-window');
    await expect(chat).toBeVisible();
    await expect(page.getByRole('heading', { name: 'What would you like to accomplish?' })).toBeVisible();
    const composer = page.getByRole('textbox', { name: 'Message input' });
    await expect(composer).toBeVisible();
    if (viewport.width <= 480) {
      const composerHeight = await composer.evaluate((element) => element.clientHeight);
      expect(composerHeight, 'Mobile composer must show its wrapped prompt without clipping').toBeGreaterThanOrEqual(52);
    }
    const bounds = await composer.boundingBox();
    expect(bounds).not.toBeNull();
    expect(bounds!.x).toBeGreaterThanOrEqual(0);
    expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(viewport.width + 1);
    for (const control of await page.locator('.chat-input__right > button').all()) {
      const controlBounds = await control.boundingBox();
      expect(controlBounds, 'Chat composer action should be visible').not.toBeNull();
      expect(controlBounds!.x).toBeGreaterThanOrEqual(0);
      expect(controlBounds!.x + controlBounds!.width, 'Chat composer action must remain in viewport').toBeLessThanOrEqual(viewport.width + 1);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width);
    await page.screenshot({ path: testInfo.outputPath(`chat-${viewport.name}-light.png`) });

    const suggestion = page.getByRole('button', { name: /Code & Architecture/ }).first();
    await expect(suggestion).toBeVisible();
    const request = page.waitForRequest((candidate) => candidate.url().includes('/api/v1/runtime/chat/stream') && candidate.method() === 'POST');
    await suggestion.click();
    const postedRequest = await request;
    expect(postedRequest.postDataJSON()).toMatchObject({ message: expect.stringContaining('Build a type-safe FastAPI service') });
    await expect(page.getByText('This is a verified test reply.')).toBeVisible();

    await page.getByRole('button', { name: 'Toggle theme' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width);
    await page.screenshot({ path: testInfo.outputPath(`chat-${viewport.name}-dark.png`) });
  });
}
