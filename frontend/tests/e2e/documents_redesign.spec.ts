import { expect, test } from '@playwright/test';

const viewports = [
  { name: 'desktop-1920', width: 1920, height: 1080 },
  { name: 'desktop-1440', width: 1440, height: 900 },
  { name: 'laptop-1024', width: 1024, height: 768 },
  { name: 'tablet-768', width: 768, height: 1024 },
  { name: 'mobile-390', width: 390, height: 844 },
  { name: 'mobile-360', width: 360, height: 800 },
];

const setup = async (page: import('@playwright/test').Page) => {
  await page.route('**/api/v1/**', (route) => route.fulfill({
    status: 404,
    contentType: 'application/json',
    body: '{"detail":"Mocked endpoint unavailable in this Documents UI test."}',
  }));
  await page.route('**/api/v1/sessions**', (route) => route.fulfill({
    status: 200, contentType: 'application/json', body: '[]',
  }));
  await page.route('**/api/v1/auth/me', (route) => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: '{"id":"documents-ui-test","email":"documents-ui@example.test","is_active":true}',
  }));
  await page.route('**/api/v1/documents', (route) => {
    if (route.request().method() === 'GET') {
      return route.fulfill({ status: 200, contentType: 'application/json', body: '{"documents":[]}' });
    }
    return route.fallback();
  });
  await page.addInitScript(() => {
    localStorage.setItem('roxy.access_token', 'documents-ui-test-token');
    localStorage.setItem('roxy_guest_prompt_count', '0');
    localStorage.setItem('roxy-theme', 'light');
  });
};

const navigateToDocuments = async (page: import('@playwright/test').Page, width: number) => {
  await page.goto('/');
  if (width <= 768) await page.getByRole('button', { name: 'Toggle sidebar' }).click();
  await page.getByRole('button', { name: /Knowledge/ }).click();
  await page.getByRole('button', { name: 'Documents & Vault', exact: true }).click();
  await expect(page.locator('.document-upload')).toBeVisible();
};

for (const viewport of viewports) {
  test(`Documents upload surface fits ${viewport.name} in light and dark themes`, async ({ page }, testInfo) => {
    await setup(page);
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await navigateToDocuments(page, viewport.width);
    await expect(page.getByRole('tab', { name: 'Upload' })).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByRole('button', { name: 'Click or drop files to upload' })).toBeVisible();
    const bounds = await page.locator('.document-upload').boundingBox();
    expect(bounds).not.toBeNull();
    expect(bounds!.x).toBeGreaterThanOrEqual(0);
    expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(viewport.width + 1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width);
    await page.screenshot({ path: testInfo.outputPath(`documents-${viewport.name}-upload-light.png`) });
    await page.getByRole('button', { name: 'Toggle theme' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await page.screenshot({ path: testInfo.outputPath(`documents-${viewport.name}-upload-dark.png`) });
  });
}

test('Documents library distinguishes service failure from a true empty library and retries', async ({ page }) => {
  await setup(page);
  let retryRequested = false;
  let requests = 0;
  await page.route('**/api/v1/documents', (route) => {
    if (route.request().method() !== 'GET') return route.fallback();
    requests += 1;
    return retryRequested
      ? route.fulfill({ status: 200, contentType: 'application/json', body: '{"documents":[]}' })
      : route.fulfill({ status: 503, contentType: 'application/json', body: '{"detail":"Vault service unavailable"}' });
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await navigateToDocuments(page, 390);
  await page.getByRole('tab', { name: /Library/ }).click();
  await expect(page.getByRole('alert')).toContainText(/Unable to load|Vault service unavailable/);
  retryRequested = true;
  await page.getByRole('button', { name: /Retry/ }).click();
  await expect(page.getByText('No documents uploaded yet.')).toBeVisible();
  expect(requests).toBeGreaterThanOrEqual(2);
});

test('Failed document upload keeps the selected file for a real retry', async ({ page }) => {
  await setup(page);
  let uploadAttempts = 0;
  await page.route('**/api/v1/documents/upload', async (route) => {
    uploadAttempts += 1;
    if (uploadAttempts === 1) {
      await route.fulfill({ status: 503, contentType: 'application/json', body: '{"detail":"Upload service unavailable"}' });
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 650));
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: '{"document_id":"document-1","document_name":"brief.txt","chunks_stored":1,"doc_type":"text"}',
    });
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await navigateToDocuments(page, 390);
  await page.locator('.document-upload > input[type="file"]').setInputFiles({
    name: 'brief.txt', mimeType: 'text/plain', buffer: Buffer.from('A test document for upload retry.'),
  });
  await expect(page.getByText('brief.txt', { exact: true }).first()).toBeVisible();
  await page.getByRole('button', { name: 'Upload 1 file' }).click();
  await expect(page.getByRole('alert')).toContainText('Upload service unavailable');
  await expect(page.getByText('brief.txt', { exact: true }).first()).toBeVisible();
  await page.getByRole('button', { name: 'Upload 1 file' }).click();
  await expect(page.getByRole('progressbar')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'What would you like to accomplish?' })).toBeVisible();
  expect(uploadAttempts).toBe(2);
});
