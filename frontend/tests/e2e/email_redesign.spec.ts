import { expect, test, type Page } from '@playwright/test';

const viewports = [
  { name: 'desktop-1920', width: 1920, height: 1080 },
  { name: 'desktop-1440', width: 1440, height: 900 },
  { name: 'laptop-1024', width: 1024, height: 768 },
  { name: 'tablet-768', width: 768, height: 1024 },
  { name: 'mobile-390', width: 390, height: 844 },
  { name: 'mobile-360', width: 360, height: 800 },
];

const setup = async (page: Page, { drafts = [], sent = [], templates = [] }: { drafts?: unknown[]; sent?: unknown[]; templates?: unknown[] } = {}) => {
  await page.route('**/api/v1/**', (route) => route.fulfill({
    status: 404, contentType: 'application/json', body: '{"detail":"Not configured in this Email UI test."}',
  }));
  await page.route('**/api/v1/sessions**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '[]' }));
  await page.route('**/api/v1/auth/me', (route) => route.fulfill({
    status: 200, contentType: 'application/json', body: '{"id":"email-ui-test","email":"email-ui@example.test","is_active":true}',
  }));
  await page.route('**/api/v1/emails?status=draft', (route) => route.fulfill({
    status: 200, contentType: 'application/json', body: JSON.stringify({ emails: drafts }),
  }));
  await page.route('**/api/v1/emails?status=sent', (route) => route.fulfill({
    status: 200, contentType: 'application/json', body: JSON.stringify({ emails: sent }),
  }));
  await page.route('**/api/v1/emails/templates*', (route) => route.fulfill({
    status: 200, contentType: 'application/json', body: JSON.stringify({ templates }),
  }));
  await page.addInitScript(() => {
    localStorage.setItem('roxy.access_token', 'email-ui-test-token');
    localStorage.setItem('roxy_guest_prompt_count', '0');
    localStorage.setItem('roxy-theme', 'light');
  });
};

const navigateToEmail = async (page: Page, width: number) => {
  await page.goto('/');
  if (width <= 768) await page.getByRole('button', { name: 'Toggle sidebar' }).click();
  await page.getByRole('button', { name: /Productivity/ }).click();
  await page.getByRole('button', { name: 'Email Hub', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Email & Communications' })).toBeVisible();
};

for (const viewport of viewports) {
  test(`Email composer remains usable at ${viewport.name} in both themes`, async ({ page }, testInfo) => {
    await setup(page);
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await navigateToEmail(page, viewport.width);
    await expect(page.getByRole('tab', { name: /Compose/ })).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByRole('tabpanel')).toBeVisible();
    await expect(page.getByLabel('Recipient To *')).toBeVisible();
    await expect(page.getByLabel('Subject *')).toBeVisible();
    await expect(page.getByLabel('Message Body *')).toBeVisible();
    const size = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, viewport: innerWidth }));
    expect(size.scroll).toBeLessThanOrEqual(size.viewport);
    if (viewport.width <= 768) {
      const tabs = page.locator('.esp__tabs');
      const tabScroll = await tabs.evaluate((element) => ({ clientWidth: element.clientWidth, scrollWidth: element.scrollWidth, overflowX: getComputedStyle(element).overflowX }));
      expect(tabScroll.overflowX).toBe('auto');
      if (tabScroll.scrollWidth > tabScroll.clientWidth) {
        const lastTab = page.getByRole('tab', { name: 'Templates' });
        await lastTab.evaluate((element) => element.scrollIntoView({ block: 'nearest', inline: 'end' }));
        const tabRight = await lastTab.evaluate((element) => element.getBoundingClientRect().right);
        expect(tabRight).toBeLessThanOrEqual(viewport.width + 1);
      }
    }
    const controls = await page.locator('.esp button:not([role="tab"]), .esp input, .esp textarea, .esp select').evaluateAll((nodes) => nodes.map((node) => {
      const rect = node.getBoundingClientRect();
      return { width: rect.width, height: rect.height, right: rect.right };
    }));
    for (const control of controls) {
      expect(control.right).toBeLessThanOrEqual(viewport.width + 1);
      if (control.width > 0 && control.height > 0) expect(control.height).toBeGreaterThanOrEqual(40);
    }
    await page.screenshot({ path: testInfo.outputPath(`email-${viewport.name}-compose-light.png`) });
    await page.getByRole('button', { name: 'Toggle theme' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await page.screenshot({ path: testInfo.outputPath(`email-${viewport.name}-compose-dark.png`) });
  });
}

test('Email tabs expose honest empty states and keyboard navigation', async ({ page }) => {
  await setup(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await navigateToEmail(page, 1280);
  const draftsTab = page.getByRole('tab', { name: /Drafts/ });
  await draftsTab.focus();
  await expect(draftsTab).toBeFocused();
  await draftsTab.press('Enter');
  await expect(page.getByText('No saved drafts yet')).toBeVisible();
  await expect(page.getByRole('tabpanel')).toHaveAttribute('aria-labelledby', 'email-tab-drafts');
  await page.getByRole('tab', { name: /Sent Outbox/ }).click();
  await expect(page.getByText('No sent messages yet')).toBeVisible();
  await page.getByRole('tab', { name: 'Templates' }).click();
  await expect(page.getByText('No email templates available')).toBeVisible();
});

test('Email template fetch failure is shown with a working retry affordance', async ({ page }) => {
  await setup(page);
  let attempts = 0;
  await page.route('**/api/v1/emails/templates*', (route) => {
    attempts += 1;
    return route.fulfill({ status: 503, contentType: 'application/json', body: '{"detail":"Unavailable"}' });
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await navigateToEmail(page, 390);
  await page.getByRole('tab', { name: 'Templates' }).click();
  await expect(page.getByRole('alert')).toContainText('Unable to load email templates.');
  const previousAttempts = attempts;
  await page.getByRole('button', { name: 'Retry templates' }).click();
  await expect.poll(() => attempts).toBeGreaterThan(previousAttempts);
  await expect(page.getByRole('alert')).toBeVisible();
});

test('Email send confirmation requirement does not report a sent message', async ({ page }) => {
  await setup(page);
  let sendRequests = 0;
  await page.route('**/api/v1/skills/email_send', (route) => {
    sendRequests += 1;
    return route.fulfill({ status: 403, contentType: 'application/json', body: JSON.stringify({ detail: { token: 'confirm-test-token' } }) });
  });
  await page.setViewportSize({ width: 1024, height: 768 });
  await navigateToEmail(page, 1024);
  await page.getByLabel('Recipient To *').fill('recipient@example.test');
  await page.getByLabel('Subject *').fill('Confirm first');
  await page.getByLabel('Message Body *').fill('This message requires confirmation.');
  await page.getByRole('button', { name: 'Send Email' }).click();
  await expect(page.getByRole('alert')).toContainText('Confirmation required');
  await expect(page.getByRole('status').filter({ hasText: 'Email Dispatched Successfully!' })).toHaveCount(0);
  expect(sendRequests).toBe(1);
});

test('Email provider failure keeps the composed message and never reports success', async ({ page }, testInfo) => {
  await setup(page);
  let sendRequests = 0;
  await page.route('**/api/v1/skills/email_send', async (route) => {
    sendRequests += 1;
    await route.fulfill({ status: 502, contentType: 'application/json', body: JSON.stringify({ detail: 'Mail delivery service is unavailable.' }) });
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await navigateToEmail(page, 390);
  await page.getByLabel('Recipient To *').fill('recipient@example.test');
  await page.getByLabel('Subject *').fill('Keep this draft');
  await page.getByLabel('Message Body *').fill('The message must remain available for retry.');
  await page.getByRole('button', { name: 'Send Email' }).click();
  await expect(page.getByRole('alert')).toContainText('Mail delivery service is unavailable.');
  await expect(page.getByLabel('Recipient To *')).toHaveValue('recipient@example.test');
  await expect(page.getByLabel('Subject *')).toHaveValue('Keep this draft');
  await expect(page.getByLabel('Message Body *')).toHaveValue('The message must remain available for retry.');
  await expect(page.getByRole('status').filter({ hasText: 'Email Dispatched Successfully!' })).toHaveCount(0);
  expect(sendRequests).toBe(1);
  await page.screenshot({ path: testInfo.outputPath('email-send-failure-retains-composer-mobile.png') });
});

test('Email draft edit, save and delete use the existing API without sending', async ({ page }) => {
  const draft = {
    id: 'draft-1', user_id: 'email-ui-test', to: 'person@example.test',
    subject: 'Existing draft', body: 'Draft body', status: 'draft',
  };
  await setup(page, { drafts: [draft] });
  const writes: Array<{ method: string; url: string; body?: string }> = [];
  await page.route('**/api/v1/emails/draft-1', async (route) => {
    const request = route.request();
    writes.push({ method: request.method(), url: request.url(), body: request.postData() ?? undefined });
    await route.fulfill({ status: 200, contentType: 'application/json', body: '{"email":{"id":"draft-1"}}' });
  });
  await page.route('**/api/v1/emails?status=draft', (route) => route.fulfill({
    status: 200, contentType: 'application/json', body: JSON.stringify({ emails: [draft] }),
  }));
  await page.setViewportSize({ width: 390, height: 844 });
  await navigateToEmail(page, 390);

  await page.getByRole('tab', { name: /Drafts/ }).click();
  await expect(page.getByText('Existing draft')).toBeVisible();
  await page.getByRole('button', { name: 'Edit' }).click();
  await expect(page.getByLabel('Recipient To *')).toHaveValue('person@example.test');
  await page.getByLabel('Subject *').fill('Revised draft');
  await page.getByRole('button', { name: 'Save as Draft' }).click();
  await expect.poll(() => writes.some((write) => write.method === 'PATCH')).toBe(true);
  expect(JSON.parse(writes.find((write) => write.method === 'PATCH')!.body!).subject).toBe('Revised draft');
  await expect(page.getByRole('status').filter({ hasText: 'Draft updated successfully' })).toBeVisible();

  await page.getByRole('tab', { name: /Drafts/ }).click();
  await page.getByRole('button', { name: 'Delete' }).click();
  await expect.poll(() => writes.some((write) => write.method === 'DELETE')).toBe(true);
  expect(writes.some((write) => write.url.endsWith('/send'))).toBe(false);
});

test('Email populated template and outbox actions stay connected to the existing composer', async ({ page }) => {
  const template = {
    id: 'template-1', title: 'Project Update', category: 'Work',
    subject: 'Project update', body: 'Here is the latest project update.',
  };
  const sent = [{
    id: 'sent-1', user_id: 'email-ui-test', to: 'team@example.test',
    subject: 'Weekly update', body: 'The latest team update.', status: 'sent',
    message_id: 'msg-test-1', sent_at: '2026-11-27T10:00:00Z',
  }];
  await setup(page, { sent, templates: [template] });
  await page.setViewportSize({ width: 360, height: 800 });
  await navigateToEmail(page, 360);

  await page.getByRole('tab', { name: 'Templates' }).click();
  await expect(page.getByText('Project Update', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: /Use Template/ }).click();
  await expect(page.getByRole('tab', { name: /Compose/ })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByLabel('Subject *')).toHaveValue('Project update');
  await expect(page.getByLabel('Message Body *')).toHaveValue('Here is the latest project update.');

  await page.getByRole('tab', { name: /Sent Outbox/ }).click();
  await expect(page.getByText('Weekly update')).toBeVisible();
  await page.getByRole('button', { name: 'Forward' }).click();
  await expect(page.getByLabel('Recipient To *')).toHaveValue('team@example.test');
  await expect(page.getByLabel('Subject *')).toHaveValue('Fwd: Weekly update');
  await expect(page.getByLabel('Message Body *')).toContainText('The latest team update.');
});
