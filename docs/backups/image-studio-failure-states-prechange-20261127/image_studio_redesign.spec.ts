import { expect, test } from '@playwright/test';

const viewports = [
  { name: 'desktop-1920', width: 1920, height: 1080 },
  { name: 'desktop-1440', width: 1440, height: 900 },
  { name: 'laptop-1024', width: 1024, height: 768 },
  { name: 'tablet-768', width: 768, height: 1024 },
  { name: 'mobile-390', width: 390, height: 844 },
  { name: 'mobile-360', width: 360, height: 800 },
];

const contrastRatio = (foreground: string, background: string) => {
  const luminance = (rgb: string) => {
    const channels = rgb.match(/[\d.]+/g)!.slice(0, 3).map(Number).map((value) => {
      const channel = value / 255;
      return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
  };
  const [lighter, darker] = [luminance(foreground), luminance(background)].sort((a, b) => b - a);
  return (lighter + 0.05) / (darker + 0.05);
};

test.beforeEach(async ({ page }) => {
  await page.route('**/api/v1/**', (route) => route.fulfill({ status: 404, contentType: 'application/json', body: '{"detail":"Unavailable in this UI test."}' }));
  await page.route('**/api/v1/sessions**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '[]' }));
  await page.route('**/api/v1/ai/providers/health', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '{"providers":[]}' }));
  await page.route('**/api/v1/models**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '{"providers":[]}' }));
  await page.route('**/api/v1/auth/me', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '{"id":"image-ui-test","email":"image@example.test","is_active":true}' }));
  await page.route('**/api/v1/images/generations', (route) => route.fulfill({ status: 503, contentType: 'application/json', body: '{"detail":"Image gallery unavailable in this UI test."}' }));
  await page.route('**/api/v1/images/uploads', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '{"uploads":[]}' }));
  await page.route('**/api/v1/media/models', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '{"models":[]}' }));
  await page.route('**/api/v1/images/enhance-prompt', (route) => route.fulfill({ status: 503, contentType: 'application/json', body: '{"detail":"Prompt service unavailable in this UI test."}' }));
  await page.route('**/api/v1/images/generate', (route) => route.fulfill({ status: 503, contentType: 'application/json', body: '{"detail":"Generation service unavailable in this UI test."}' }));
  await page.addInitScript(() => {
    localStorage.setItem('roxy.access_token', 'image-ui-test-token');
    localStorage.setItem('roxy_guest_prompt_count', '0');
    localStorage.setItem('roxy-theme', 'light');
  });
});

for (const viewport of viewports) {
  test(`Image Studio gallery and composer at ${viewport.name}`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await page.goto('/');
    if (viewport.width <= 768) await page.getByRole('button', { name: 'Toggle sidebar' }).click();
    await page.getByRole('button', { name: /Media & Workspaces/ }).click();
    await page.getByRole('button', { name: 'Image Studio', exact: true }).click();

    const studio = page.locator('.image-studio');
    await expect(page.getByRole('heading', { name: 'What should we imagine?' })).toBeVisible();
    await expect(page.getByRole('alert')).toContainText('Failed to load image generations');
    await expect(page.getByText(/gallery is clean and ready/i)).toBeVisible();
    const sizes = await studio.evaluate((root) => ({
      page: document.documentElement.scrollWidth,
      client: root.clientWidth,
      scroll: root.scrollWidth,
      prompt: (() => { const rect = root.querySelector('.image-studio__text-input')!.getBoundingClientRect(); return {left: rect.left, right: rect.right, width: rect.width, height: rect.height}; })(),
    }));
    expect(sizes.page).toBeLessThanOrEqual(viewport.width);
    expect(sizes.scroll).toBeLessThanOrEqual(sizes.client + 1);
    expect(sizes.prompt.width).toBeGreaterThan(80);
    expect(sizes.prompt.left).toBeGreaterThanOrEqual(-1);
    expect(sizes.prompt.right).toBeLessThanOrEqual(viewport.width + 1);
    const photorealistic = page.getByRole('button', { name: /Photorealistic/ });
    await expect(photorealistic).toHaveAttribute('aria-pressed', 'true');
    if (viewport.width <= 768) {
      const controls = await page.locator('.image-studio__inline-controls button, .image-studio__inline-controls select, .image-studio__plus-btn').evaluateAll((elements) => elements.map((element) => {
        const rect = element.getBoundingClientRect();
        return { left: rect.left, right: rect.right, width: rect.width, height: rect.height };
      }));
      for (const control of controls) {
        expect(control.left).toBeGreaterThanOrEqual(-1);
        expect(control.right).toBeLessThanOrEqual(viewport.width + 1);
        expect(control.width).toBeGreaterThanOrEqual(44);
        expect(control.height).toBeGreaterThanOrEqual(44);
      }
    }
    await page.screenshot({ path: testInfo.outputPath(`image-studio-${viewport.name}-light.png`) });

    await page.getByRole('button', { name: /Favorites/ }).click();
    await expect(page.getByText(/No favorite artworks yet/)).toBeVisible();
    await page.getByRole('button', { name: /Reference Uploads/ }).click();
    await expect(page.getByText(/No uploaded reference media yet/)).toBeVisible();
    await page.getByRole('button', { name: /Generations/ }).click();

    const prompt = page.getByRole('textbox', { name: 'Image prompt' });
    await prompt.fill('A quiet greenhouse in the rain');
    await page.getByRole('button', { name: /Enhance/ }).click();
    await expect(page.getByRole('status')).toContainText('Unable to enhance prompt');
    const generate = page.getByRole('button', { name: 'Generate' });
    const lightColors = await generate.evaluate((button) => {
      const style = getComputedStyle(button);
      return { foreground: style.color, background: style.backgroundColor };
    });
    expect(contrastRatio(lightColors.foreground, lightColors.background), JSON.stringify(lightColors)).toBeGreaterThanOrEqual(4.5);
    await generate.click();
    await expect(page.getByRole('status')).toContainText('Generation service unavailable');

    await page.getByTitle('Creative Model Controls').click();
    await expect(page.locator('.image-studio__popup-menu')).toBeVisible();
    await expect(page.locator('.image-studio__popup-menu select').nth(3)).toBeVisible();
    await page.getByTitle('Creative Model Controls').click();

    await page.getByRole('button', { name: 'Toggle theme' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await prompt.fill('A quiet greenhouse in the rain');
    await photorealistic.click();
    const darkColors = await generate.evaluate((button) => {
      const style = getComputedStyle(button);
      return { foreground: style.color, background: style.backgroundColor };
    });
    expect(contrastRatio(darkColors.foreground, darkColors.background), JSON.stringify(darkColors)).toBeGreaterThanOrEqual(4.5);
    await generate.click();
    await expect(page.getByRole('status')).toContainText('Generation service unavailable');
    await page.screenshot({ path: testInfo.outputPath(`image-studio-${viewport.name}-dark.png`) });
  });
}
