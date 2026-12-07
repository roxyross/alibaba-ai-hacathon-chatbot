import { expect, test, type Page } from '@playwright/test';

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

const navigateToVault = async (page: Page, width: number) => {
  await page.goto('/');
  if (width <= 768) await page.getByRole('button', { name: 'Toggle sidebar' }).click();
  await page.getByRole('button', { name: /^Knowledge \(/i }).click();
  await page.getByRole('button', { name: 'Knowledge Vault', exact: true }).click();
  await expect(page.getByText('Knowledge Vault', { exact: false }).first()).toBeVisible();
};

test.beforeEach(async ({ page }) => {
  await page.route('**/api/v1/**', (route) => route.fulfill({ status: 404, contentType: 'application/json', body: '{"detail":"Unavailable in this UI test."}' }));
  await page.route('**/api/v1/sessions**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '[]' }));
  await page.route('**/api/v1/ai/providers/health', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '{"providers":[]}' }));
  await page.route('**/api/v1/models**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '{"providers":[]}' }));
  await page.route('**/api/v1/auth/me', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '{"id":"vault-ui-test","email":"vault@example.test","is_active":true}' }));
  await page.route('**/api/v1/documents', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '{"documents":[]}' }));
  await page.route('**/api/v1/documents/upload', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '{"document_id":"vault-doc-1","document_name":"source-notes.txt","chunks_stored":3}' }));
  await page.route('**/api/v1/documents/query', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '{"answer":"The source notes describe the project goals.","sources":["source-notes.txt"]}' }));
  await page.route('**/api/v1/documents/*', (route) => route.request().method() === 'DELETE'
    ? route.fulfill({ status: 204, body: '' })
    : route.fallback());
  await page.addInitScript(() => {
    localStorage.setItem('roxy.access_token', 'vault-ui-test-token');
    localStorage.setItem('roxy_guest_prompt_count', '0');
    localStorage.setItem('roxy-theme', 'light');
  });
});

for (const viewport of viewports) {
  test(`Knowledge Vault empty library and chat layout at ${viewport.name}`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await navigateToVault(page, viewport.width);

    const vault = page.locator('.knowledge-vault');
    await expect(page.getByRole('heading', { name: 'Your Knowledge Vault is empty' })).toBeVisible();
    await expect(page.getByPlaceholder('Ask across all vault documents...')).toBeVisible();
    await expect(page.getByRole('button', { name: /All/ })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('button', { name: /General/ })).toHaveAttribute('aria-pressed', 'false');
    await expect(vault.locator('.folder-chip')).toHaveCount(2);
    const bounds = await vault.evaluate((root) => ({
      pageWidth: document.documentElement.scrollWidth,
      viewport: window.innerWidth,
      rootWidth: root.clientWidth,
      rootScrollWidth: root.scrollWidth,
      upload: (() => { const rect = root.querySelector('.knowledge-vault__upload-btn')!.getBoundingClientRect(); return { left: rect.left, right: rect.right, width: rect.width, height: rect.height }; })(),
      chat: (() => { const rect = root.querySelector('.knowledge-vault__chat-panel')!.getBoundingClientRect(); return { left: rect.left, right: rect.right, width: rect.width, height: rect.height }; })(),
    }));
    expect(bounds.pageWidth).toBeLessThanOrEqual(viewport.width);
    expect(bounds.rootScrollWidth).toBeLessThanOrEqual(bounds.rootWidth + 1);
    expect(bounds.upload.left).toBeGreaterThanOrEqual(-1);
    expect(bounds.upload.right).toBeLessThanOrEqual(viewport.width + 1);
    expect(bounds.chat.left).toBeGreaterThanOrEqual(-1);
    expect(bounds.chat.right).toBeLessThanOrEqual(viewport.width + 1);
    if (viewport.width <= 768) {
      expect(bounds.upload.width).toBeGreaterThanOrEqual(44);
      expect(bounds.upload.height).toBeGreaterThanOrEqual(44);
    }
    await page.screenshot({ path: testInfo.outputPath(`knowledge-vault-${viewport.name}-light.png`) });
    const uploadLight = await vault.locator('.knowledge-vault__topbar .knowledge-vault__upload-btn').evaluate((button) => {
      const style = getComputedStyle(button);
      return { foreground: style.color, background: style.backgroundColor };
    });
    expect(contrastRatio(uploadLight.foreground, uploadLight.background), JSON.stringify(uploadLight)).toBeGreaterThanOrEqual(4.5);

    await page.getByRole('button', { name: 'Toggle theme' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    const uploadDark = await vault.locator('.knowledge-vault__topbar .knowledge-vault__upload-btn').evaluate((button) => {
      const style = getComputedStyle(button);
      return { foreground: style.color, background: style.backgroundColor };
    });
    expect(contrastRatio(uploadDark.foreground, uploadDark.background), JSON.stringify(uploadDark)).toBeGreaterThanOrEqual(4.5);
    await page.screenshot({ path: testInfo.outputPath(`knowledge-vault-${viewport.name}-dark.png`) });
    const chatInput = page.getByPlaceholder('Ask across all vault documents...');
    await chatInput.scrollIntoViewIfNeeded();
    const chatInputBounds = await chatInput.boundingBox();
    expect(chatInputBounds).not.toBeNull();
    expect(chatInputBounds!.x).toBeGreaterThanOrEqual(-1);
    expect(chatInputBounds!.x + chatInputBounds!.width).toBeLessThanOrEqual(viewport.width + 1);
    expect(chatInputBounds!.y).toBeGreaterThanOrEqual(-1);
    expect(chatInputBounds!.y + chatInputBounds!.height).toBeLessThanOrEqual(viewport.height + 1);
  });
}

const longDocumentName = `Planning_${'longfilename'.repeat(10)}_Q4_2026.txt`;

for (const viewport of viewports) {
  test(`Knowledge Vault long document layout at ${viewport.name}`, async ({ page }, testInfo) => {
    await page.route('**/api/v1/documents', (route) => route.request().method() === 'GET'
      ? route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ documents: [{
          document_id: 'long-doc-1',
          document_name: longDocumentName,
          chunk_count: 24,
          last_ingested: '2026-11-11T12:00:00Z',
        }] }),
      })
      : route.fallback());
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await navigateToVault(page, viewport.width);
    const vault = page.locator('.knowledge-vault');
    const card = vault.locator('.doc-card');
    await expect(card).toBeVisible();
    await expect(card.locator('.doc-card__title')).toHaveText(longDocumentName);
    await expect(vault.getByRole('button', { name: longDocumentName, exact: true })).toBeVisible();
    const horizontalBounds = await vault.evaluate((root) => ({
      pageWidth: document.documentElement.scrollWidth,
      viewport: window.innerWidth,
      rootWidth: root.clientWidth,
      rootScrollWidth: root.scrollWidth,
      cardRight: root.querySelector('.doc-card')!.getBoundingClientRect().right,
      cardTitleRight: root.querySelector('.doc-card__select-btn')!.getBoundingClientRect().right,
    }));
    expect(horizontalBounds.pageWidth).toBeLessThanOrEqual(viewport.width);
    expect(horizontalBounds.rootScrollWidth).toBeLessThanOrEqual(horizontalBounds.rootWidth + 1);
    expect(horizontalBounds.cardRight).toBeLessThanOrEqual(viewport.width + 1);
    expect(horizontalBounds.cardTitleRight).toBeLessThanOrEqual(viewport.width + 1);
    const selectDocument = vault.locator('.doc-card__select-btn');
    await selectDocument.focus();
    await selectDocument.press('Enter');
    await expect(selectDocument).toHaveAttribute('aria-pressed', 'true');
    await expect(vault.getByRole('heading', { name: `Chat with ${longDocumentName}` })).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath(`knowledge-vault-populated-${viewport.name}-light.png`) });
    await page.getByRole('button', { name: 'Toggle theme' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await page.screenshot({ path: testInfo.outputPath(`knowledge-vault-populated-${viewport.name}-dark.png`) });
    const chatInput = vault.getByRole('textbox', { name: `Ask about ${longDocumentName}` });
    await chatInput.scrollIntoViewIfNeeded();
    await expect(chatInput).toBeVisible();
    const inputBounds = await chatInput.boundingBox();
    expect(inputBounds).not.toBeNull();
    expect(inputBounds!.x).toBeGreaterThanOrEqual(-1);
    expect(inputBounds!.x + inputBounds!.width).toBeLessThanOrEqual(viewport.width + 1);
    if (viewport.width <= 768) await page.screenshot({ path: testInfo.outputPath(`knowledge-vault-populated-${viewport.name}-chat-input.png`) });
  });
}

test('Knowledge Vault upload, search, grounded chat and delete use existing handlers', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await navigateToVault(page, 1440);
  await page.locator('input[type="file"]').setInputFiles({
    name: 'source-notes.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('Project goals and decisions.'),
  });
  await expect(page.getByText('Successfully indexed "source-notes.txt" into your Knowledge Vault.')).toBeVisible();
  const card = page.locator('.doc-card').filter({ hasText: 'source-notes.txt' });
  await expect(card).toBeVisible();
  await page.getByPlaceholder('Search documents or semantic contents...').fill('source-notes');
  await expect(card).toBeVisible();
  await page.getByPlaceholder('Search documents or semantic contents...').fill('no matching title');
  await expect(page.getByText('No documents match your search or filter')).toBeVisible();
  await page.getByPlaceholder('Search documents or semantic contents...').fill('');
  await page.getByRole('button', { name: 'source-notes.txt', exact: true }).click();
  await page.getByPlaceholder('Ask about source-notes.txt...').fill('What are the project goals?');
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(page.getByText('The source notes describe the project goals.')).toBeVisible();
  await expect(page.getByText('source-notes.txt', { exact: true }).last()).toBeVisible();
  page.once('dialog', (dialog) => dialog.accept());
  await page.getByRole('button', { name: 'Delete "source-notes.txt"' }).click();
  await expect(card).toHaveCount(0);
});

test('Knowledge Vault shows a recoverable document loading error', async ({ page }) => {
  let requestCount = 0;
  await page.route('**/api/v1/documents', (route) => {
    requestCount += 1;
    return route.fulfill(requestCount <= 2
      ? { status: 503, contentType: 'application/json', body: '{"detail":"Document service unavailable in this UI test."}' }
      : { status: 200, contentType: 'application/json', body: '{"documents":[]}' });
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await navigateToVault(page, 1440);
  await expect(page.getByRole('heading', { name: 'Failed to load Knowledge Vault' })).toBeVisible();
  await expect(page.getByRole('alert')).toContainText('Document service unavailable in this UI test.');
  await page.getByRole('button', { name: 'Retry Knowledge Vault connection' }).click();
  await expect(page.getByRole('heading', { name: 'Your Knowledge Vault is empty' })).toBeVisible();
  expect(requestCount).toBe(3);
});

test('Knowledge Vault query failure is announced without a success state', async ({ page }) => {
  await page.route('**/api/v1/documents/query', (route) => route.fulfill({
    status: 503,
    contentType: 'application/json',
    body: '{"detail":"Search service unavailable in this UI test."}',
  }));
  await page.setViewportSize({ width: 1440, height: 900 });
  await navigateToVault(page, 1440);
  await page.getByPlaceholder('Ask across all vault documents...').fill('What is in my vault?');
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('Query failed: Search service unavailable in this UI test.');
  await expect(page.getByText('No relevant information found in your selected documents matching this query.')).toHaveCount(0);
});
