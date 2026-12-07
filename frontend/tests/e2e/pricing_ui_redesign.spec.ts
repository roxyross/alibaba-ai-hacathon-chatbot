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

const navigateToPricing = async (page: import('@playwright/test').Page, width: number) => {
  await page.goto('/');
  if (width <= 768) await page.getByRole('button', { name: 'Toggle sidebar' }).click();
  await page.getByRole('button', { name: /Business & Account/ }).click();
  await page.getByRole('button', { name: 'Pricing & Plans', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Choose Your Roxy-AI Plan' })).toBeVisible();
};

test.beforeEach(async ({ page }) => {
  await page.route('**/api/v1/**', (route) => route.fulfill({
    status: 404,
    contentType: 'application/json',
    body: '{"detail":"Unavailable in this Pricing UI test."}',
  }));
  await page.route('**/api/v1/sessions**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '[]' }));
  await page.route('**/api/v1/ai/providers/health', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '{"providers":[]}' }));
  await page.route('**/api/v1/models**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '{"providers":[]}' }));
  await page.route('**/api/v1/auth/me', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '{"id":"pricing-ui-test","email":"pricing@example.test","is_active":true}' }));
  await page.addInitScript(() => {
    localStorage.setItem('roxy.access_token', 'pricing-ui-test-token');
    localStorage.setItem('roxy_guest_prompt_count', '0');
    localStorage.setItem('roxy-theme', 'light');
  });
});

for (const viewport of viewports) {
  test(`Pricing plans and selectors fit ${viewport.name} in both themes`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await navigateToPricing(page, viewport.width);
    const pricing = page.locator('.pricing-page');
    await expect(pricing.getByRole('heading', { name: 'Free (BYOK)' })).toBeVisible();
    await expect(pricing.getByRole('heading', { name: 'Pro' })).toBeVisible();
    await expect(pricing.getByRole('heading', { name: 'Team / Business' })).toBeVisible();

    const inspectBounds = async () => pricing.evaluate((root) => ({
      page: document.documentElement.scrollWidth,
      viewport: window.innerWidth,
      root: root.clientWidth,
      scroll: root.scrollWidth,
      rightmostCard: Math.max(...Array.from(root.querySelectorAll('.pricing-card')).map((card) => card.getBoundingClientRect().right)),
      overflowing: Array.from(root.querySelectorAll('*')).filter((element) => {
        const rect = element.getBoundingClientRect();
        return rect.right > root.getBoundingClientRect().right + 1 || element.scrollWidth > element.clientWidth + 1;
      }).map((element) => ({
        tag: element.tagName,
        className: typeof element.className === 'string' ? element.className : '',
        right: element.getBoundingClientRect().right,
        scrollWidth: element.scrollWidth,
        clientWidth: element.clientWidth,
      })),
      controls: Array.from(root.querySelectorAll('.pricing-page__header button, .pricing-card__btn')).map((button) => {
        const rect = button.getBoundingClientRect();
        return {
          text: button.textContent?.trim(),
          className: button.className,
          left: rect.left,
          right: rect.right,
          height: rect.height,
          minHeight: getComputedStyle(button).minHeight,
        };
      }),
    }));
    const lightBounds = await inspectBounds();
    expect(lightBounds.page).toBeLessThanOrEqual(viewport.width);
    expect(lightBounds.scroll, JSON.stringify(lightBounds)).toBeLessThanOrEqual(lightBounds.root + 1);
    expect(lightBounds.rightmostCard).toBeLessThanOrEqual(viewport.width + 1);
    for (const control of lightBounds.controls) {
      expect(control.left).toBeGreaterThanOrEqual(-1);
      expect(control.right).toBeLessThanOrEqual(viewport.width + 1);
      expect(control.height, JSON.stringify(control)).toBeGreaterThanOrEqual(44);
    }

    const proPrice = pricing.locator('.pricing-card--pro .pricing-card__price');
    await pricing.getByRole('button', { name: 'USD ($)' }).click();
    await expect(proPrice).toContainText('$19');
    await pricing.getByRole('button', { name: 'PKR (Rs)' }).click();
    await expect(proPrice).toContainText('Rs 5,700');
    await pricing.getByRole('button', { name: 'Safepay' }).click();
    await expect(pricing.getByRole('button', { name: 'Safepay' })).toHaveClass(/active/);
    const proButton = pricing.getByRole('button', { name: 'Go Pro' });
    const lightCta = await proButton.evaluate((button) => {
      const style = getComputedStyle(button);
      return { foreground: style.color, background: style.backgroundColor };
    });
    expect(contrastRatio(lightCta.foreground, lightCta.background), JSON.stringify(lightCta)).toBeGreaterThanOrEqual(4.5);
    await page.screenshot({ path: testInfo.outputPath(`pricing-${viewport.name}-light.png`) });

    await page.getByRole('button', { name: 'Toggle theme' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    const darkBounds = await inspectBounds();
    expect(darkBounds.page).toBeLessThanOrEqual(viewport.width);
    expect(darkBounds.scroll).toBeLessThanOrEqual(darkBounds.root + 1);
    expect(darkBounds.rightmostCard).toBeLessThanOrEqual(viewport.width + 1);
    const darkCta = await proButton.evaluate((button) => {
      const style = getComputedStyle(button);
      return { foreground: style.color, background: style.backgroundColor };
    });
    expect(contrastRatio(darkCta.foreground, darkCta.background), JSON.stringify(darkCta)).toBeGreaterThanOrEqual(4.5);
    await page.screenshot({ path: testInfo.outputPath(`pricing-${viewport.name}-dark.png`) });
  });
}

test('Pricing does not claim Team inquiry or failed free-plan activation succeeded', async ({ page }) => {
  await page.route('**/api/v1/billing/subscribe', (route) => route.fulfill({
    status: 503,
    contentType: 'application/json',
    body: '{"detail":"Subscription service unavailable in this UI test."}',
  }));
  await page.setViewportSize({ width: 1440, height: 900 });
  await navigateToPricing(page, 1440);
  await page.getByRole('button', { name: 'Contact Sales' }).click();
  await expect(page.getByRole('alert')).toContainText('No inquiry was submitted');
  await expect(page.getByRole('status')).toHaveCount(0);
  await page.getByRole('alert').getByRole('button').click();
  await page.getByRole('button', { name: 'Start Free' }).click();
  await expect(page.getByRole('alert')).toContainText('Could not confirm the free plan with the account service.');
  await expect(page.getByRole('status')).toHaveCount(0);
});
