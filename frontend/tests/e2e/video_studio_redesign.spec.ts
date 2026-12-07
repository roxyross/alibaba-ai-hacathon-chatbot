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
  await page.route('**/api/v1/**', (route) => route.fulfill({ status: 404, contentType: 'application/json', body: '{"detail":"Unavailable in this UI test."}' }));
  await page.route('**/api/v1/sessions**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '[]' }));
  await page.route('**/api/v1/ai/providers/health', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '{"providers":[]}' }));
  await page.route('**/api/v1/models**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '{"providers":[]}' }));
  await page.route('**/api/v1/auth/me', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '{"id":"video-ui-test","email":"video@example.test","is_active":true}' }));
  await page.route('**/api/v1/media/models', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '{"models":[]}' }));
  await page.route('**/api/v1/media/assets?media_type=video', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '{"assets":[]}' }));
  await page.route('**/api/v1/media/generate', (route) => route.fulfill({ status: 503, contentType: 'application/json', body: '{"detail":"Video generation unavailable in this UI test."}' }));
  await page.addInitScript(() => {
    localStorage.setItem('roxy.access_token', 'video-ui-test-token');
    localStorage.setItem('roxy_guest_prompt_count', '0');
    localStorage.setItem('roxy-theme', 'light');
  });
});

for (const viewport of viewports) {
  test(`Video Studio offline and editing workspace at ${viewport.name}`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await page.goto('/');
    if (viewport.width <= 768) await page.getByRole('button', { name: 'Toggle sidebar' }).click();
    await page.getByRole('button', { name: /Media & Workspaces/ }).click();
    await page.getByRole('button', { name: 'Video Studio', exact: true }).click();

    const studio = page.locator('.video-studio');
    await expect(page.getByText('Video Studio & Sequencer')).toBeVisible();
    await expect(page.getByRole('button', { name: /AI Generator/ })).toBeVisible();
    await expect(page.getByText('Timeline Empty or Playhead at Empty Space')).toBeVisible();
    await expect(page.getByText('Cinematic Ambient Score')).toHaveCount(0);
    await expect(page.getByText('ROXY AI Media Sequence')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Export unavailable' })).toBeDisabled();
    await expect(page.getByRole('button', { name: 'Audio unavailable' })).toBeDisabled();
    await expect(page.getByRole('button', { name: /Clip Bin/ })).toBeVisible();
    await page.getByRole('button', { name: /Clip Bin/ }).click();
    await expect(page.getByText(/No videos generated yet/)).toBeVisible();
    await page.getByRole('button', { name: /AI Generator/ }).click();
    const dimensions = await studio.evaluate((root) => ({
      pageWidth: document.documentElement.scrollWidth,
      rootWidth: root.clientWidth,
      rootScrollWidth: root.scrollWidth,
      background: getComputedStyle(root).backgroundColor,
      prompt: (() => { const rect = root.querySelector('.form-textarea')!.getBoundingClientRect(); return {left: rect.left, right: rect.right, width: rect.width}; })(),
    }));
    expect(dimensions.pageWidth).toBeLessThanOrEqual(viewport.width);
    expect(dimensions.rootScrollWidth).toBeLessThanOrEqual(dimensions.rootWidth + 1);
    expect(dimensions.prompt.left).toBeGreaterThanOrEqual(-1);
    expect(dimensions.prompt.right).toBeLessThanOrEqual(viewport.width + 1);
    const targets = await studio.locator('.side-tab-btn, .form-select, .synthesize-btn, .monitor-btn, .timeline-action-btn').evaluateAll((items) =>
      items.map((item) => {
        const rect = item.getBoundingClientRect();
        return { width: rect.width, height: rect.height };
      })
    );
    if (viewport.width <= 768) {
      for (const target of targets) {
        expect(target.width).toBeGreaterThanOrEqual(44);
        expect(target.height).toBeGreaterThanOrEqual(44);
      }
    }
    await page.screenshot({ path: testInfo.outputPath(`video-studio-${viewport.name}-light.png`) });

    await page.getByPlaceholder('Describe the video you want to create').fill('A short mountain sunrise sequence');
    const lightContrast = await page.getByRole('button', { name: /Synthesize Video Clip/ }).evaluate((button) => {
      const parse = (color: string) => color.match(/[\d.]+/g)!.slice(0, 3).map(Number);
      const linear = (value: number) => {
        const channel = value / 255;
        return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
      };
      const [r1, g1, b1] = parse(getComputedStyle(button).color).map(linear);
      const [r2, g2, b2] = parse(getComputedStyle(button).backgroundColor).map(linear);
      const first = 0.2126 * r1 + 0.7152 * g1 + 0.0722 * b1;
      const second = 0.2126 * r2 + 0.7152 * g2 + 0.0722 * b2;
      return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05);
    });
    expect(lightContrast).toBeGreaterThanOrEqual(4.5);
    await page.getByRole('button', { name: /Synthesize Video Clip/ }).click();
    await expect(page.getByRole('status')).toContainText('Video generation unavailable in this UI test.');
    await expect(page.getByText(/Processing|synthesized successfully/i)).toHaveCount(0);
    await expect(page.locator('.synthesize-btn')).toBeEnabled();
    await page.getByRole('button', { name: /Clip Bin/ }).click();
    await expect(page.getByText(/No videos generated yet/)).toBeVisible();
    await page.getByRole('button', { name: /AI Generator/ }).click();

    await page.getByRole('button', { name: 'Toggle theme' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    const darkContrast = await page.locator('.synthesize-btn').evaluate((button) => {
      const parse = (color: string) => color.match(/[\d.]+/g)!.slice(0, 3).map(Number);
      const linear = (value: number) => {
        const channel = value / 255;
        return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
      };
      const [r1, g1, b1] = parse(getComputedStyle(button).color).map(linear);
      const [r2, g2, b2] = parse(getComputedStyle(button).backgroundColor).map(linear);
      const first = 0.2126 * r1 + 0.7152 * g1 + 0.0722 * b1;
      const second = 0.2126 * r2 + 0.7152 * g2 + 0.0722 * b2;
      return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05);
    });
    expect(darkContrast).toBeGreaterThanOrEqual(4.5);
    await page.getByRole('button', { name: /Add Title/ }).click();
    await expect(page.locator('.track-clip--text .clip-title')).toHaveText('New Scene Title');
    await page.getByRole('button', { name: /Clear All/ }).click();
    await expect(page.locator('.track-clip--text .clip-title')).toHaveCount(0);
    const clearBounds = await page.getByRole('button', { name: /Clear All/ }).boundingBox();
    expect(clearBounds).not.toBeNull();
    expect(clearBounds!.x).toBeGreaterThanOrEqual(-1);
    const layout = await studio.evaluate((root) => Object.fromEntries(['.video-studio', '.video-studio__workspace', '.video-studio__main', '.timeline-container', '.timeline-toolbar', '.timeline-tools-left', '.timeline-tools-right'].map((selector) => {
      const element = root.matches(selector) ? root : root.querySelector(selector)!;
      const rect = element.getBoundingClientRect();
      const style = getComputedStyle(element);
      return [selector, { x: rect.x, width: rect.width, scrollWidth: (element as HTMLElement).scrollWidth, display: style.display, minWidth: style.minWidth, position: style.position }];
    })));
    expect(clearBounds!.x + clearBounds!.width, JSON.stringify({ viewport: viewport.width, clearBounds, layout })).toBeLessThanOrEqual(viewport.width + 1);
    if (viewport.width <= 600) {
      const toolbarAndRuler = await studio.evaluate((root) => {
        const toolbar = root.querySelector('.timeline-toolbar')!.getBoundingClientRect();
        const ruler = root.querySelector('.timeline-ruler')!.getBoundingClientRect();
        const clear = root.querySelector('.timeline-action-btn--danger')!.getBoundingClientRect();
        return { toolbarBottom: toolbar.bottom, rulerTop: ruler.top, clearTop: clear.top, clearBottom: clear.bottom };
      });
      expect(toolbarAndRuler.clearBottom, JSON.stringify(toolbarAndRuler)).toBeLessThanOrEqual(toolbarAndRuler.toolbarBottom + 1);
      expect(toolbarAndRuler.toolbarBottom, JSON.stringify(toolbarAndRuler)).toBeLessThanOrEqual(toolbarAndRuler.rulerTop + 1);
    }
    await page.screenshot({ path: testInfo.outputPath(`video-studio-${viewport.name}-dark.png`) });
  });
}

test('Video Studio distinguishes an unavailable clip library from an empty one and retries', async ({ page }, testInfo) => {
  let libraryAvailable = false;
  await page.route('**/api/v1/media/assets?media_type=video', (route) => {
    if (!libraryAvailable) {
      return route.fulfill({ status: 503, contentType: 'application/json', body: '{"detail":"Library unavailable."}' });
    }
    return route.fulfill({ status: 200, contentType: 'application/json', body: '{"assets":[]}' });
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await page.getByRole('button', { name: 'Toggle sidebar' }).click();
  await page.getByRole('button', { name: /Media & Workspaces/ }).click();
  await page.getByRole('button', { name: 'Video Studio', exact: true }).click();
  await page.getByRole('button', { name: /Clip Bin/ }).click();
  await expect(page.getByRole('alert')).toContainText('Failed to load the video library');
  await expect(page.getByRole('button', { name: 'Retry loading video library' })).toBeVisible();
  await expect(page.getByText(/No videos generated yet/)).toHaveCount(0);
  await page.screenshot({ path: testInfo.outputPath('video-library-unavailable-mobile.png') });

  libraryAvailable = true;
  await page.getByRole('button', { name: 'Retry loading video library' }).click();
  await expect(page.getByText(/No videos generated yet/)).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await page.screenshot({ path: testInfo.outputPath('video-library-empty-mobile.png') });
});

test('Video Studio adds a loaded library clip to the existing video timeline', async ({ page }, testInfo) => {
  await page.route('**/api/v1/media/assets?media_type=video', (route) => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ assets: [{ id: 'asset-video-1', title: 'Mountain sunrise', url: '/fixtures/mountain.mp4', duration_seconds: 6 }] }),
  }));
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await page.getByRole('button', { name: /Media & Workspaces/ }).click();
  await page.getByRole('button', { name: 'Video Studio', exact: true }).click();
  await page.getByRole('button', { name: /Clip Bin/ }).click();
  await expect(page.getByText('Mountain sunrise', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: '+ Add to Timeline' })).toBeVisible();
  await page.getByRole('button', { name: '+ Add to Timeline' }).click();
  await expect(page.locator('.track-clip--video .clip-title')).toHaveText('Mountain sunrise');
  await expect(page.getByRole('status')).toContainText('Added "Mountain sunrise" to Video Track.');
  await page.screenshot({ path: testInfo.outputPath('video-library-clip-on-timeline-desktop.png') });
});
