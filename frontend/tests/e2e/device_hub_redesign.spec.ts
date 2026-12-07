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
    const [red, green, blue] = rgb.match(/[\d.]+/g)!.slice(0, 3).map(Number).map((value) => {
      const channel = value / 255;
      return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
  };
  const [lighter, darker] = [luminance(foreground), luminance(background)].sort((a, b) => b - a);
  return (lighter + 0.05) / (darker + 0.05);
};

async function openDeviceHub(page: import('@playwright/test').Page, width: number) {
  await page.goto('/');
  if (width <= 768) await page.getByRole('button', { name: 'Toggle sidebar' }).click();
  await page.getByRole('button', { name: 'Autonomous Workspaces (3 items)' }).click();
  await page.getByRole('button', { name: 'Universal App Control', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Universal App Control Hub' })).toBeVisible();
}

test.beforeEach(async ({ page }) => {
  await page.route('**/api/v1/**', (route) => route.fulfill({ status: 404, contentType: 'application/json', body: '{"detail":"Unavailable in this UI test."}' }));
  await page.route('**/api/v1/sessions**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '[]' }));
  await page.route('**/api/v1/ai/providers/health', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '{"providers":[]}' }));
  await page.route('**/api/v1/models**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '{"providers":[]}' }));
  await page.route('**/api/v1/auth/me', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '{"id":"device-hub-ui-test","email":"device@example.test","is_active":true}' }));
  await page.route('**/api/v1/devices', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '[]' }));
  await page.route('**/api/v1/devices/current', (route) => route.fulfill({ status: 404, contentType: 'application/json', body: '{"detail":"No current device."}' }));
  await page.route('**/api/v1/devices/state', (route) => route.fulfill({ status: 503, contentType: 'application/json', body: '{"detail":"Telemetry unavailable in this UI test."}' }));
  await page.addInitScript(() => {
    localStorage.setItem('roxy.access_token', 'device-hub-ui-test-token');
    localStorage.setItem('roxy_guest_prompt_count', '0');
    localStorage.setItem('roxy-theme', 'light');
  });
});

for (const viewport of viewports) {
  test(`Device Hub empty state is truthful and usable at ${viewport.name}`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await openDeviceHub(page, viewport.width);
    await expect(page.locator('.session-sidebar')).toBeHidden();
    await expect(page.locator('.app__header')).toBeHidden();
    const hubBounds = await page.locator('.device-hub').boundingBox();
    expect(hubBounds).not.toBeNull();
    expect(hubBounds!.x).toBe(0);
    expect(hubBounds!.y).toBe(0);
    expect(hubBounds!.width).toBe(viewport.width);
    expect(hubBounds!.height).toBe(viewport.height);
    await expect(page.getByRole('heading', { name: 'No devices connected' })).toBeVisible();
    await expect(page.getByText('Primary Workstation')).toHaveCount(0);
    await expect(page.getByText('ROXY-WORKSTATION')).toHaveCount(0);
    await expect(page.getByText('Status unavailable')).toBeVisible();
    await expect(page.getByText('ADB Not Installed')).toHaveCount(0);
    const tabs = page.getByRole('tablist');
    const tabsBox = await tabs.boundingBox();
    expect(tabsBox).not.toBeNull();
    expect(tabsBox!.height).toBeGreaterThanOrEqual(44);
    await tabs.getByRole('tab', { name: /Applications & Surfaces/ }).click();
    await expect(page.getByRole('button', { name: 'Scan Installed Apps' })).toBeDisabled();
    await expect(page.getByRole('button', { name: 'Workspace Embed' })).toBeDisabled();
    const finalTab = tabs.getByRole('tab', { name: /Testing Matrix/ });
    await tabs.evaluate((element) => { element.scrollLeft = element.scrollWidth; });
    await finalTab.click();
    await expect(finalTab).toHaveAttribute('aria-selected', 'true');
    await tabs.evaluate((element) => { element.scrollLeft = 0; });
    await tabs.getByRole('tab', { name: /Connected Devices/ }).click();

    const measurements = await page.locator('.device-hub').evaluate((root) => ({
      pageWidth: document.documentElement.scrollWidth,
      rootWidth: root.getBoundingClientRect().width,
      rootScrollWidth: root.scrollWidth,
      rootClientWidth: root.clientWidth,
      cta: (() => {
        const button = root.querySelector('.device-fleet__empty-state button')!;
        const rect = button.getBoundingClientRect();
        const style = getComputedStyle(button);
        return { left: rect.left, right: rect.right, width: rect.width, height: rect.height, color: style.color, background: style.backgroundColor };
      })(),
    }));
    expect(measurements.pageWidth).toBeLessThanOrEqual(viewport.width);
    expect(measurements.rootScrollWidth).toBeLessThanOrEqual(measurements.rootClientWidth + 1);
    expect(measurements.cta.left).toBeGreaterThanOrEqual(-1);
    expect(measurements.cta.right).toBeLessThanOrEqual(viewport.width + 1);
    if (viewport.width <= 768) {
      expect(measurements.cta.width).toBeGreaterThanOrEqual(44);
      expect(measurements.cta.height).toBeGreaterThanOrEqual(44);
    }
    const lightCtaColors = await page.locator('.device-fleet__empty-state button').evaluate((button) => {
      const style = getComputedStyle(button);
      return { foreground: style.color, background: style.backgroundColor };
    });
    expect(contrastRatio(lightCtaColors.foreground, lightCtaColors.background), JSON.stringify(lightCtaColors)).toBeGreaterThanOrEqual(4.5);
    await page.screenshot({ path: testInfo.outputPath(`device-hub-${viewport.name}-light.png`) });
    await page.locator('.device-fleet__empty-state').scrollIntoViewIfNeeded();
    await page.screenshot({ path: testInfo.outputPath(`device-hub-${viewport.name}-light-empty.png`) });

    await page.getByRole('button', { name: 'Toggle theme' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expect(page.getByRole('heading', { name: 'No devices connected' })).toBeVisible();
    const darkCtaColors = await page.locator('.device-fleet__empty-state button').evaluate((button) => {
      const style = getComputedStyle(button);
      return { foreground: style.color, background: style.backgroundColor };
    });
    expect(contrastRatio(darkCtaColors.foreground, darkCtaColors.background), JSON.stringify(darkCtaColors)).toBeGreaterThanOrEqual(4.5);
    await page.screenshot({ path: testInfo.outputPath(`device-hub-${viewport.name}-dark-empty.png`) });
  });
}

test('Device Hub does not invent telemetry for a registered device', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1024, height: 768 });
  await page.route('**/api/v1/devices', (route) => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify([{
      id: 'device-without-telemetry',
      user_id: 'device-hub-ui-test',
      device_name: 'Registered test device',
      device_type: 'desktop',
      os_platform: 'windows',
      os_version: 'unknown',
      architecture: 'x64',
      hostname: '',
      ip_address: '',
      status: 'offline',
      is_current_host: false,
      capabilities: [],
    }]),
  }));
  await openDeviceHub(page, 1024);
  await expect(page.getByRole('heading', { name: 'Registered test device' })).toBeVisible();
  await expect(page.locator('.device-fleet__metric-val', { hasText: 'Unavailable' })).toHaveCount(3);
  await expect(page.locator('.device-fleet__info-value', { hasText: 'Unavailable' })).toHaveCount(2);
  await expect(page.getByText('12%', { exact: true })).toHaveCount(0);
  await expect(page.getByText('38%', { exact: true })).toHaveCount(0);
  await expect(page.getByText('42 GB', { exact: true })).toHaveCount(0);
  const metricContrast = await page.locator('.device-fleet__metric-val').first().evaluate((element) => {
    const foreground = getComputedStyle(element).color;
    const background = getComputedStyle(element.closest('.device-fleet__telemetry-row')!).backgroundColor;
    return { foreground, background };
  });
  expect(contrastRatio(metricContrast.foreground, metricContrast.background), JSON.stringify(metricContrast)).toBeGreaterThanOrEqual(4.5);
  await page.screenshot({ path: testInfo.outputPath('device-hub-registered-device-without-telemetry.png') });
  await page.getByRole('button', { name: 'Toggle theme' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.waitForTimeout(250);
  const darkMetricContrast = await page.locator('.device-fleet__metric-val').first().evaluate((element) => {
    const foreground = getComputedStyle(element).color;
    const background = getComputedStyle(element.closest('.device-fleet__telemetry-row')!).backgroundColor;
    return { foreground, background };
  });
  expect(contrastRatio(darkMetricContrast.foreground, darkMetricContrast.background), JSON.stringify(darkMetricContrast)).toBeGreaterThanOrEqual(4.5);
  await page.screenshot({ path: testInfo.outputPath('device-hub-registered-device-without-telemetry-dark.png') });
});

test('device enrollment never displays a sample pairing token as real', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openDeviceHub(page, 390);
  await page.getByRole('button', { name: 'Enroll Device' }).last().click();
  await expect(page.getByRole('dialog', { name: 'Enroll New ROXY Device' })).toBeVisible();
  await expect(page.getByPlaceholder('Generate a pairing token to continue')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Copy' })).toBeDisabled();
  await expect(page.getByText(/pairing token is required/i)).toBeVisible();
  await expect(page.getByText(/roxy_enroll_demo|roxy_enroll_token/)).toHaveCount(0);
  await page.screenshot({ path: testInfo.outputPath('device-hub-enrollment-without-issued-token.png') });
});

test('Device Hub distinguishes service failure from an empty fleet and retries the list request', async ({ page }, testInfo) => {
  let failList = true;
  await page.route('**/api/v1/devices', (route) => {
    if (failList) {
      return route.fulfill({ status: 503, contentType: 'application/json', body: '{"detail":"Device service unavailable."}' });
    }
    return route.fulfill({ status: 200, contentType: 'application/json', body: '[]' });
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await openDeviceHub(page, 390);

  const loadError = page.getByRole('alert', { name: 'Devices could not be loaded' });
  await expect(loadError).toContainText('Device service unavailable.');
  await expect(page.getByRole('heading', { name: 'No devices connected' })).toHaveCount(0);
  const errorToast = page.locator('.device-hub__toast--error');
  await expect(errorToast).toBeVisible();
  await expect.poll(() => errorToast.evaluate((element) => getComputedStyle(element).opacity)).toBe('1');
  const lightToastColors = await errorToast.evaluate((element) => {
    const style = getComputedStyle(element);
    return { foreground: style.color, background: style.backgroundColor };
  });
  expect(contrastRatio(lightToastColors.foreground, lightToastColors.background), JSON.stringify(lightToastColors)).toBeGreaterThanOrEqual(4.5);
  await page.screenshot({ path: testInfo.outputPath('device-hub-list-error-mobile-390.png'), fullPage: true });

  await page.getByRole('button', { name: 'Toggle theme' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.getByRole('button', { name: 'Retry' }).click();
  await expect(errorToast).toBeVisible();
  await expect.poll(() => errorToast.evaluate((element) => getComputedStyle(element).opacity)).toBe('1');
  const darkToastColors = await errorToast.evaluate((element) => {
    const style = getComputedStyle(element);
    return { foreground: style.color, background: style.backgroundColor };
  });
  expect(contrastRatio(darkToastColors.foreground, darkToastColors.background), JSON.stringify(darkToastColors)).toBeGreaterThanOrEqual(4.5);
  await page.screenshot({ path: testInfo.outputPath('device-hub-list-error-mobile-390-dark.png'), fullPage: true });

  failList = false;
  await page.getByRole('button', { name: 'Retry' }).click();
  await expect(page.getByRole('heading', { name: 'No devices connected' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Devices could not be loaded' })).toHaveCount(0);
  await page.screenshot({ path: testInfo.outputPath('device-hub-list-recovered-mobile-390.png') });
});

test('Device Hub Back to Roxy restores the main application shell', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openDeviceHub(page, 1440);
  await expect(page.locator('.session-sidebar')).toBeHidden();
  await page.getByTitle('Back to Roxy').click();
  await expect(page.locator('.session-sidebar')).toBeVisible();
  await expect(page.locator('.app__header')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'What would you like to accomplish?' })).toBeVisible();
});
