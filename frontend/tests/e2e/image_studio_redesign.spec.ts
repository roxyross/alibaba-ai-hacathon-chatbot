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
    await expect(page.getByText(/Generation gallery unavailable until the connection is restored/i)).toBeVisible();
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
    await expect(page.getByText(/Generation gallery unavailable until the connection is restored/i)).toBeVisible();
    await page.getByRole('button', { name: /Reference Uploads/ }).click();
    await expect(page.getByText(/No uploaded reference media yet/)).toBeVisible();
    await page.getByRole('button', { name: /Generations/ }).click();

    const prompt = page.getByRole('textbox', { name: 'Image prompt' });
    await prompt.fill('A quiet greenhouse in the rain');
    await page.getByRole('button', { name: /Enhance/ }).click();
    await expect(page.locator('.image-studio__notice--error')).toContainText('Unable to enhance prompt at this moment');
    const generate = page.getByRole('button', { name: 'Generate' });
    const lightColors = await generate.evaluate((button) => {
      const style = getComputedStyle(button);
      return { foreground: style.color, background: style.backgroundColor };
    });
    expect(contrastRatio(lightColors.foreground, lightColors.background), JSON.stringify(lightColors)).toBeGreaterThanOrEqual(4.5);
    await generate.click();
    await expect(page.locator('.image-studio__notice--error')).toContainText('Generation service unavailable');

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
    await expect(page.locator('.image-studio__notice--error')).toContainText('Generation service unavailable');
    await page.screenshot({ path: testInfo.outputPath(`image-studio-${viewport.name}-dark.png`) });
  });
}

test('Image Studio distinguishes unavailable uploads from an empty upload library and retries', async ({ page }, testInfo) => {
  let uploadsAvailable = false;
  await page.route('**/api/v1/images/uploads', (route) => {
    if (!uploadsAvailable) {
      return route.fulfill({ status: 503, contentType: 'application/json', body: '{"detail":"Reference media unavailable."}' });
    }
    return route.fulfill({ status: 200, contentType: 'application/json', body: '{"uploads":[]}' });
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await page.getByRole('button', { name: 'Toggle sidebar' }).click();
  await page.getByRole('button', { name: /Media & Workspaces/ }).click();
  await page.getByRole('button', { name: 'Image Studio', exact: true }).click();
  await page.getByRole('button', { name: /Reference Uploads/ }).click();
  await expect(page.getByRole('alert')).toContainText('Failed to load uploaded reference media');
  await expect(page.getByText(/Reference uploads unavailable until the connection is restored/i)).toBeVisible();
  await expect(page.getByText(/No uploaded reference media yet/i)).toHaveCount(0);
  await page.screenshot({ path: testInfo.outputPath('image-studio-uploads-unavailable-mobile.png') });

  uploadsAvailable = true;
  await page.getByRole('button', { name: /Retry Connection/ }).click();
  await expect(page.getByText(/No uploaded reference media yet/i)).toBeVisible();
  await expect(page.getByText(/Reference uploads unavailable until the connection is restored/i)).toHaveCount(0);
});

test('Image Studio reports upload progress and only shows upload success after the endpoint accepts the file', async ({ page }, testInfo) => {
  let uploadSucceeded = false;
  await page.route('**/api/v1/images/uploads', (route) => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ uploads: uploadSucceeded ? [{ id: 'upload-1', media_url: '/reference.png', filename: 'reference.png', media_type: 'image', created_at: '2026-11-27T00:00:00Z' }] : [] }),
  }));
  await page.route('**/reference.png', (route) => route.fulfill({
    status: 200,
    contentType: 'image/png',
    body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j7ZsAAAAASUVORK5CYII=', 'base64'),
  }));
  await page.route('**/api/v1/images/upload', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 400));
    uploadSucceeded = true;
    await route.fulfill({ status: 200, contentType: 'application/json', body: '{"status":"accepted"}' });
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await page.getByRole('button', { name: 'Toggle sidebar' }).click();
  await page.getByRole('button', { name: /Media & Workspaces/ }).click();
  await page.getByRole('button', { name: 'Image Studio', exact: true }).click();
  await page.getByRole('button', { name: /Reference Uploads/ }).click();
  const fileInput = page.locator('input[type="file"]');
  await fileInput.setInputFiles({ name: 'reference.png', mimeType: 'image/png', buffer: Buffer.from('image-fixture') });
  await expect(page.locator('.image-studio__notice--info')).toContainText('Uploading reference asset');
  await expect(page.locator('.image-studio__upload-media-btn').first()).toBeDisabled();
  await expect(page.locator('.image-studio__notice--success')).toContainText('Reference asset "reference.png" uploaded successfully.');
  await expect(page.getByText('reference.png', { exact: true })).toBeVisible();
  await expect(page.getByText(/No uploaded reference media yet/i)).toHaveCount(0);
  await page.screenshot({ path: testInfo.outputPath('image-studio-upload-success-mobile.png') });
});

test('Image Studio file upload failure keeps the library honest and exposes an announced error', async ({ page }, testInfo) => {
  await page.route('**/api/v1/images/upload', (route) => route.fulfill({
    status: 503,
    contentType: 'application/json',
    body: '{"detail":"Reference upload service unavailable."}',
  }));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await page.getByRole('button', { name: 'Toggle sidebar' }).click();
  await page.getByRole('button', { name: /Media & Workspaces/ }).click();
  await page.getByRole('button', { name: 'Image Studio', exact: true }).click();
  await page.getByRole('button', { name: /Reference Uploads/ }).click();
  await page.locator('input[type="file"]').setInputFiles({ name: 'failed.png', mimeType: 'image/png', buffer: Buffer.from('image-fixture') });
  await expect(page.locator('.image-studio__notice--error')).toContainText('Reference upload service unavailable.');
  await expect(page.getByText(/uploaded successfully/i)).toHaveCount(0);
  await expect(page.getByText(/No uploaded reference media yet/i)).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('image-studio-upload-failure-mobile.png') });
});
