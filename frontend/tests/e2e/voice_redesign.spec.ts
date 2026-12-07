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
    body: '{"detail":"Mocked endpoint unavailable in this Voice UI test."}',
  }));
  await page.route('**/api/v1/sessions**', (route) => route.fulfill({
    status: 200, contentType: 'application/json', body: '[]',
  }));
  await page.route('**/api/v1/auth/me', (route) => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: '{"id":"voice-ui-test","email":"voice-ui@example.test","is_active":true}',
  }));
  await page.route('**/api/v1/voice/recordings*', (route) => route.fulfill({
    status: 200, contentType: 'application/json', body: '{"recordings":[],"total":0}',
  }));
  await page.addInitScript(() => {
    localStorage.setItem('roxy.access_token', 'voice-ui-test-token');
    localStorage.setItem('roxy_guest_prompt_count', '0');
    localStorage.setItem('roxy-theme', 'light');
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: { getUserMedia: () => Promise.reject(new DOMException('Microphone permission denied.', 'NotAllowedError')) },
    });
  });
};

const navigateToVoice = async (page: import('@playwright/test').Page, width: number) => {
  await page.goto('/');
  if (width <= 768) await page.getByRole('button', { name: 'Toggle sidebar' }).click();
  await page.getByRole('button', { name: /Productivity/ }).click();
  await page.getByRole('button', { name: 'Voice Session', exact: true }).click();
  await expect(page.locator('.vs[aria-label="Voice session"]')).toBeVisible();
  await expect(page.getByRole('heading', { name: /Voice Session/ })).toBeVisible();
};

for (const viewport of viewports) {
  test(`Voice permission-denied state remains usable at ${viewport.name} in light and dark themes`, async ({ page }, testInfo) => {
    await setup(page);
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await navigateToVoice(page, viewport.width);
    await expect(page.getByText(/Microphone access is required/)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Tap to speak' })).toBeDisabled();
    await expect(page.getByRole('tab', { name: /Live Voice/ })).toHaveAttribute('aria-selected', 'true');
    const bounds = await page.locator('.vs[aria-label="Voice session"]').boundingBox();
    expect(bounds).not.toBeNull();
    expect(bounds!.x).toBeGreaterThanOrEqual(0);
    expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(viewport.width + 1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width);
    await page.screenshot({ path: testInfo.outputPath(`voice-${viewport.name}-permission-denied-light.png`) });
    await page.getByRole('button', { name: 'Toggle theme' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await page.screenshot({ path: testInfo.outputPath(`voice-${viewport.name}-permission-denied-dark.png`) });
  });
}

test('Voice notes library surfaces service failure and recovers on retry', async ({ page }) => {
  await setup(page);
  let attempts = 0;
  let retryRequested = false;
  await page.route('**/api/v1/voice/recordings*', (route) => {
    attempts += 1;
    if (!retryRequested) {
      return route.fulfill({ status: 503, contentType: 'application/json', body: '{"detail":"Temporarily unavailable"}' });
    }
    return route.fulfill({ status: 200, contentType: 'application/json', body: '{"recordings":[],"total":0}' });
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await navigateToVoice(page, 390);
  await page.getByRole('tab', { name: /Voice Notes/ }).click();
  await expect(page.getByRole('alert')).toContainText('Unable to connect to the voice service');
  retryRequested = true;
  await page.getByRole('button', { name: /Retry/ }).click();
  await expect(page.getByRole('heading', { name: 'No Voice Recordings Yet' })).toBeVisible();
  expect(attempts).toBeGreaterThanOrEqual(2);
});

test('Voice Session back action returns to the existing Chat view', async ({ page }) => {
  await setup(page);
  await page.setViewportSize({ width: 1024, height: 768 });
  await navigateToVoice(page, 1024);
  await page.getByRole('button', { name: /Back to Chat/ }).click();
  await expect(page.getByRole('heading', { name: 'What would you like to accomplish?' })).toBeVisible();
});

test('Voice Notes expands long transcripts and preserves notes when speech or delete services fail', async ({ page }, testInfo) => {
  await setup(page);
  const longTranscript = `${'A recorded conversation remains readable and searchable. '.repeat(7)}The final line remains available after expansion.`;
  await page.route('**/api/v1/voice/recordings*', (route) => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({
      recordings: [{
        id: 'voice-note-1', user_id: 'voice-ui-test', title: 'Project sync notes',
        transcript: longTranscript, summary: 'Decisions and next steps from the project sync.',
        language: 'en', voice_model: 'configured-default', tags: ['project'],
        created_at: '2026-11-27T10:00:00Z',
      }],
      total: 1,
    }),
  }));
  let speechRequests = 0;
  await page.route('**/api/v1/skills/text_to_speech', (route) => {
    speechRequests += 1;
    return route.fulfill({
      status: 503, contentType: 'application/json', body: JSON.stringify({ detail: 'Speech service unavailable.' }),
    });
  });
  await page.route('**/api/v1/voice/recordings/voice-note-1', (route) => route.fulfill({
    status: 503, contentType: 'application/json', body: JSON.stringify({ detail: 'Delete service unavailable.' }),
  }));
  await page.setViewportSize({ width: 390, height: 844 });
  await navigateToVoice(page, 390);
  await page.getByRole('tab', { name: /Voice Notes/ }).click();
  const note = page.locator('.vs__note-card').filter({ hasText: 'Project sync notes' });
  await expect(note).toBeVisible();
  await expect(note).not.toContainText('The final line remains available after expansion.');
  await note.getByRole('button', { name: 'Read Full Transcript' }).click();
  await expect(note).toContainText('The final line remains available after expansion.');
  await page.screenshot({ path: testInfo.outputPath('voice-note-expanded-mobile.png') });

  await page.evaluate(() => {
    let calls = 0;
    const speech = {
      cancel: () => undefined,
      resume: () => undefined,
      getVoices: () => [],
      speak: (utterance: SpeechSynthesisUtterance) => {
        calls += 1;
        utterance.onend?.(new Event('end') as SpeechSynthesisEvent);
      },
    } as unknown as SpeechSynthesis;
    Object.defineProperty(window, 'speechSynthesis', { configurable: true, value: speech });
    (window as Window & { __voiceSpeechCalls?: () => number }).__voiceSpeechCalls = () => calls;
  });
  await note.getByRole('button', { name: 'Read Summary' }).click();
  await expect.poll(() => speechRequests).toBe(1);
  await expect.poll(() => page.evaluate(() => (window as Window & { __voiceSpeechCalls?: () => number }).__voiceSpeechCalls?.() ?? 0)).toBe(1);
  await expect(note).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await page.screenshot({ path: testInfo.outputPath('voice-note-browser-speech-fallback-mobile.png') });

  await note.getByRole('button', { name: /Delete/ }).click();
  await expect(page.getByRole('alert')).toContainText('Delete service unavailable.');
  await expect(note).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('voice-note-delete-failure-rollback-mobile.png') });
});
