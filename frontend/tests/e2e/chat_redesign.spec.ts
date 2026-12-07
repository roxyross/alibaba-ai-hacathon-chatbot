import { expect, test } from '@playwright/test';

const viewports = [
  { name: 'desktop-1920', width: 1920, height: 1080 },
  { name: 'desktop-1440', width: 1440, height: 900 },
  { name: 'laptop-1024', width: 1024, height: 768 },
  { name: 'tablet-768', width: 768, height: 1024 },
  { name: 'mobile-390', width: 390, height: 844 },
  { name: 'mobile-360', width: 360, height: 800 },
];

const contrastAgainstChatSurface = (selector: string) => async (page: import('@playwright/test').Page) => page.locator(selector).first().evaluate((element) => {
  const rgb = (value: string) => {
    const hex = value.trim().match(/^#([\da-f]{3}|[\da-f]{6})$/i)?.[1];
    if (hex) {
      const expanded = hex.length === 3 ? hex.split('').map((part) => part + part).join('') : hex;
      return [0, 2, 4].map((index) => parseInt(expanded.slice(index, index + 2), 16));
    }
    return (value.match(/[\d.]+/g) || []).slice(0, 3).map(Number);
  };
  const luminance = (color: number[]) => color.map((part) => {
    const channel = part / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  }).reduce((sum, part, index) => sum + part * [0.2126, 0.7152, 0.0722][index], 0);
  const foregroundColor = getComputedStyle(element).color;
  const backgroundColor = getComputedStyle(document.documentElement).getPropertyValue('--color-bg');
  const foreground = luminance(rgb(foregroundColor));
  const background = luminance(rgb(backgroundColor));
  return { ratio: (Math.max(foreground, background) + 0.05) / (Math.min(foreground, background) + 0.05), foregroundColor, backgroundColor };
});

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
    await expect.poll(async () => (await contrastAgainstChatSurface('.chat-message--assistant .chat-message__tool-btn')(page)).ratio).toBeGreaterThanOrEqual(4.5);
    await expect.poll(async () => (await contrastAgainstChatSurface('.chat-message--assistant .chat-message__attribution-badge')(page)).ratio).toBeGreaterThanOrEqual(4.5);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width);
    await page.screenshot({ path: testInfo.outputPath(`chat-${viewport.name}-dark.png`) });
  });
}

test('Chat surfaces a stream failure and retries the last user prompt', async ({ page }, testInfo) => {
  let attempts = 0;
  await page.route('**/api/v1/runtime/chat/stream', async (route) => {
    attempts += 1;
    if (attempts === 1) {
      await route.fulfill({ status: 503, body: '{"detail":"Test runtime unavailable"}' });
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: 'text/event-stream',
      body: 'data: {"delta":"Recovered response."}\n\ndata: {"done":true,"response":"Recovered response.","agent_slug":"general_assistant","provider":"gemini","model":"mock-ui-model"}\n\n',
    });
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  const composer = page.getByRole('textbox', { name: 'Message input' });
  await composer.fill('Please retry this prompt after a temporary failure.');
  await page.getByRole('button', { name: 'Send message' }).click();
  await expect(page.getByRole('alert')).toContainText('HTTP 503');
  await expect(page.getByRole('button', { name: /Retry Turn/ })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('chat-retry-failure-visible.png') });
  await page.getByRole('button', { name: /Retry Turn/ }).click();
  await expect(page.getByText('Recovered response.')).toBeVisible();
  expect(attempts).toBe(2);
  await page.screenshot({ path: testInfo.outputPath('chat-retry-recovered.png') });
});

test('Chat Stop action cancels an in-flight stream without showing a failure', async ({ page }) => {
  let releaseResponse: (() => void) | undefined;
  const heldResponse = new Promise<void>((resolve) => { releaseResponse = resolve; });
  await page.route('**/api/v1/runtime/chat/stream', async (route) => {
    await heldResponse;
    try {
      await route.fulfill({ status: 200, contentType: 'text/event-stream', body: 'data: {"delta":"late response"}\n\n' });
    } catch {
      // The browser has already aborted the request after the user stopped generation.
    }
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await page.getByRole('textbox', { name: 'Message input' }).fill('Stop this generation.');
  await page.getByRole('button', { name: 'Send message' }).click();
  const stopButton = page.getByRole('button', { name: 'Stop generating' });
  await expect(stopButton).toBeVisible();
  // The existing stop affordance pulses continuously; force only bypasses Playwright's stability heuristic.
  await stopButton.click({ force: true });
  await expect(stopButton).toHaveCount(0);
  await expect(page.getByRole('alert')).toHaveCount(0);
  releaseResponse?.();
});

test('Chat history search switches sessions and restores each session message history', async ({ page }) => {
  const sessions = [
    { id: 'history-alpha', title: 'Research conversation alpha', provider: 'gemini', model: 'gemini-4-argon', session_type: 'chat', created_at: '2026-11-26T10:00:00Z', updated_at: '2026-11-26T10:00:00Z', message_count: 2 },
    { id: 'history-beta', title: 'Research conversation beta', provider: 'gemini', model: 'gemini-4-argon', session_type: 'chat', created_at: '2026-11-26T11:00:00Z', updated_at: '2026-11-26T11:00:00Z', message_count: 2 },
  ];
  await page.route('**/api/v1/sessions', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(sessions) }));
  await page.route('**/api/v1/sessions/history-alpha/messages', (route) => route.fulfill({
    status: 200, contentType: 'application/json', body: JSON.stringify({ messages: [
      { id: 'alpha-user', role: 'user', content: 'Question from alpha', provider: 'gemini', model: 'gemini-4-argon', created_at: '2026-11-26T10:00:00Z' },
      { id: 'alpha-assistant', role: 'assistant', content: 'Answer from alpha', provider: 'gemini', model: 'gemini-4-argon', created_at: '2026-11-26T10:00:01Z' },
    ] }),
  }));
  await page.route('**/api/v1/sessions/history-beta/messages', (route) => route.fulfill({
    status: 200, contentType: 'application/json', body: JSON.stringify({ messages: [
      { id: 'beta-user', role: 'user', content: 'Question from beta', provider: 'gemini', model: 'gemini-4-argon', created_at: '2026-11-26T11:00:00Z' },
      { id: 'beta-assistant', role: 'assistant', content: 'Answer from beta', provider: 'gemini', model: 'gemini-4-argon', created_at: '2026-11-26T11:00:01Z' },
    ] }),
  }));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await page.getByRole('button', { name: 'Toggle sidebar' }).click();
  await page.getByRole('searchbox').fill('Research conversation alpha');
  const alpha = page.getByRole('button', { name: 'Research conversation alpha', exact: true });
  await expect(alpha).toBeVisible();
  await alpha.click();
  await expect(page.getByText('Answer from alpha')).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('roxy_active_session_id'))).toBe('history-alpha');

  await page.getByRole('button', { name: 'Toggle sidebar' }).click();
  await page.getByRole('searchbox').fill('Research conversation beta');
  await page.getByRole('button', { name: 'Research conversation beta', exact: true }).click();
  await expect(page.getByText('Answer from beta')).toBeVisible();
  await expect(page.getByText('Answer from alpha')).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem('roxy_active_session_id'))).toBe('history-beta');
  const documentSize = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, viewport: innerWidth }));
  expect(documentSize.scroll).toBeLessThanOrEqual(documentSize.viewport);
});

test('Chat history error offers retry and recovers after the sessions request succeeds', async ({ page }, testInfo) => {
  let attempts = 0;
  await page.route('**/api/v1/sessions**', async (route) => {
    attempts += 1;
    // App and SessionSidebar each own a useSessions hook; fail both initial loads
    // so the visible App error state is deterministic before exercising its retry.
    if (attempts <= 2) {
      await route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ detail: 'History is temporarily unavailable' }) });
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify([{ id: 'retry-session', title: 'Recovered conversation', provider: 'gemini', model: 'gemini-4-argon', session_type: 'chat', created_at: '2026-11-26T10:00:00Z', updated_at: '2026-11-26T10:00:00Z', message_count: 1 }]),
    });
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  const historyAlert = page.getByRole('alert');
  await expect(historyAlert).toContainText('History is temporarily unavailable');
  const retry = historyAlert.getByRole('button', { name: 'Retry conversations' });
  await expect(retry).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('chat-history-retry-error.png') });
  await retry.click();
  await expect(page.getByRole('button', { name: 'Recovered conversation', exact: true })).toBeVisible();
  expect(attempts).toBeGreaterThanOrEqual(2);
  await page.screenshot({ path: testInfo.outputPath('chat-history-retry-recovered.png') });
});

test('Chat model selection is sent with the selected conversation request', async ({ page }) => {
  let requestBody: Record<string, unknown> | null = null;
  await page.route('**/api/v1/runtime/chat/stream', async (route) => {
    requestBody = route.request().postDataJSON();
    await route.fulfill({ status: 200, contentType: 'text/event-stream', body: 'data: {"done":true,"response":"Model request received.","provider":"gemini","model":"gemini-3.8-flash"}\n\n' });
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  const modelPicker = page.getByLabel('Model');
  await modelPicker.selectOption('gemini/gemini-3.8-flash');
  await expect(modelPicker).toHaveValue('gemini/gemini-3.8-flash');
  await page.getByRole('textbox', { name: 'Message input' }).fill('Use selected model');
  await page.getByRole('button', { name: 'Send message' }).click();
  await expect(page.getByText('Model request received.')).toBeVisible();
  expect(requestBody).toMatchObject({ provider: 'gemini', model: 'gemini-3.8-flash', message: 'Use selected model' });
});

test('Chat attachment can be removed or sent with the selected text file content', async ({ page }) => {
  let requestBody: Record<string, unknown> | null = null;
  await page.route('**/api/v1/runtime/chat/stream', async (route) => {
    requestBody = route.request().postDataJSON();
    await route.fulfill({ status: 200, contentType: 'text/event-stream', body: 'data: {"done":true,"response":"Attachment received by the chat request.","provider":"gemini","model":"mock-ui-model"}\n\n' });
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await page.getByRole('button', { name: 'Add options' }).click();
  await expect(page.getByRole('menu', { name: 'Add options' })).toContainText('other file types are referenced by name only');
  await page.getByRole('button', { name: 'Add options' }).click();
  const fileInput = page.locator('input[type="file"]').first();
  await fileInput.setInputFiles({ name: 'release-notes.txt', mimeType: 'text/plain', buffer: Buffer.from('The new session history filter is available.') });
  await expect(page.getByText('release-notes.txt', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Remove release-notes.txt' }).click();
  await expect(page.getByText('release-notes.txt', { exact: true })).toHaveCount(0);
  await fileInput.setInputFiles({ name: 'release-notes.txt', mimeType: 'text/plain', buffer: Buffer.from('The new session history filter is available.') });
  await page.getByRole('textbox', { name: 'Message input' }).fill('Summarize this note');
  await page.getByRole('button', { name: 'Send message' }).click();
  await expect(page.getByText('Attachment received by the chat request.')).toBeVisible();
  expect(requestBody).toMatchObject({ message: expect.stringContaining('[File: release-notes.txt]') });
  expect(requestBody).toMatchObject({ message: expect.stringContaining('The new session history filter is available.') });
});

test('Chat reports microphone permission denial and leaves manual typing available', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator.mediaDevices, 'getUserMedia', {
      configurable: true,
      value: async () => { throw new DOMException('Permission denied', 'NotAllowedError'); },
    });
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await page.getByRole('button', { name: 'Dictate with voice' }).click();
  await expect(page.getByRole('alert')).toContainText('Microphone access was denied');
  await expect(page.getByRole('textbox', { name: 'Message input' })).toBeEnabled();
});

test('New Task mode sends its coding-scoped configured task without duplicating the session', async ({ page }) => {
  const taskSession = { id: 'chat-task-handoff', title: '[Task] Verify task workspace handoff', provider: 'gemini', model: 'gemini-4-argon', session_type: 'task', created_at: '2026-11-26T10:00:00Z', updated_at: '2026-11-26T10:00:00Z', message_count: 0 };
  let sessionCreates = 0;
  await page.route('**/api/v1/sessions**', async (route) => {
    if (route.request().method() === 'POST') {
      sessionCreates += 1;
      return route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify(taskSession) });
    }
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([taskSession]) });
  });
  await page.route('**/api/v1/runtime/chat/stream', async (route) => {
    await route.fulfill({ status: 200, contentType: 'text/event-stream', body: 'data: {"delta":"Task conversation is ready."}\n\ndata: {"done":true,"response":"Task conversation is ready.","provider":"gemini","model":"gemini-4-argon"}\n\n' });
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await page.locator('.session-sidebar').getByRole('button', { name: 'New Task' }).click();
  await expect(page.getByRole('dialog', { name: 'Launch New ROXY Task' })).toBeVisible();
  await page.getByLabel('Task Title / Goal *').fill('Verify task workspace handoff');
  await page.getByLabel('Detailed Instructions & Constraints').fill('Keep this task context when opening its developer workspace.');
  const taskRequest = page.waitForRequest((request) => request.url().includes('/api/v1/runtime/chat/stream') && request.method() === 'POST');
  await page.getByRole('button', { name: 'Launch Autonomous Task' }).click();
  const postedTask = await taskRequest;
  expect(postedTask.postDataJSON()).toMatchObject({ session_id: 'chat-task-handoff', message: expect.stringContaining('Keep this task context'), agent_override: 'coding' });
  expect(sessionCreates).toBe(1);
});

for (const viewport of viewports) {
  for (const theme of ['light', 'dark'] as const) {
    test(`Existing task workspace preserves conversation at ${viewport.name} ${theme}`, async ({ page }, testInfo) => {
      const taskSession = { id: 'workspace-task-session', title: '[Task] Existing workspace context', provider: 'gemini', model: 'gemini-4-argon', session_type: 'task', created_at: '2026-11-26T10:00:00Z', updated_at: '2026-11-26T10:00:00Z', message_count: 2 };
      await page.addInitScript(() => localStorage.setItem('roxy_active_session_id', 'workspace-task-session'));
      await page.route('**/api/v1/sessions**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([taskSession]) }));
      await page.route('**/api/v1/sessions/workspace-task-session/messages', (route) => route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ messages: [
          { id: 'task-context-user', role: 'user', content: 'Keep the code review task context.', provider: 'gemini', model: 'gemini-4-argon', created_at: '2026-11-26T10:00:00Z' },
          { id: 'task-context-assistant', role: 'assistant', content: 'The task context is ready for workspace review.', provider: 'gemini', model: 'gemini-4-argon', created_at: '2026-11-26T10:00:01Z' },
        ] }),
      }));
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      await page.goto('/');
      await expect(page.getByText('Keep the code review task context.')).toBeVisible();
      if (theme === 'dark') {
        await page.getByRole('button', { name: 'Toggle theme' }).click();
        await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
      }
      const workspaceToggle = page.getByRole('button', { name: 'Toggle Developer Workspace' });
      await expect(workspaceToggle).toBeVisible();
      await workspaceToggle.click();
      const workspace = page.getByRole('complementary', { name: 'Task Developer Workspace' });
      await expect(workspace).toBeVisible();
      await expect(page.getByText('Keep the code review task context.')).toBeVisible();
      const bounds = await workspace.boundingBox();
      expect(bounds).not.toBeNull();
      expect(bounds!.x).toBeGreaterThanOrEqual(0);
      expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(viewport.width + 1);
      expect(bounds!.y).toBeGreaterThanOrEqual(0);
      expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(viewport.height + 1);
      if (viewport.width <= 480) {
        const toolbarButtons = await page.locator('.chat-window__context-actions button').evaluateAll((nodes) => nodes.map((node) => {
          const rect = node.getBoundingClientRect();
          return { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom, visible: rect.width > 0 && rect.height > 0 };
        }));
        expect(toolbarButtons.length).toBeGreaterThan(0);
        for (const button of toolbarButtons) {
          expect(button.visible).toBe(true);
          expect(button.left).toBeGreaterThanOrEqual(0);
          expect(button.right).toBeLessThanOrEqual(viewport.width + 1);
          expect(button.top).toBeGreaterThanOrEqual(0);
          expect(button.bottom).toBeLessThanOrEqual(viewport.height + 1);
        }
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width);
      await page.screenshot({ path: testInfo.outputPath(`chat-task-workspace-${viewport.name}-${theme}.png`) });
    });
  }
}

test('Chat renders long Markdown code content without page-level horizontal overflow', async ({ page }, testInfo) => {
  const longLine = 'const intentionallyLongIdentifierForResponsiveWrapping = "chat-long-content";';
  const codeSample = Array.from({ length: 160 }, (_, index) => `${longLine} // line-${index}`).join('\n');
  const content = `# Long technical answer\n\nA responsive Markdown check.\n\n| Area | State |\n| --- | --- |\n| History | Restored |\n\n- First item\n- Second item\n\n\`\`\`typescript\n${codeSample}\n\`\`\`\n\n[1]\n\n[Reference](https://example.test/reference)`;
  await page.route('**/api/v1/sessions', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([
    { id: 'long-session', title: 'Long markdown conversation', provider: 'gemini', model: 'gemini-4-argon', session_type: 'chat', created_at: '2026-11-26T10:00:00Z', updated_at: '2026-11-26T10:00:00Z', message_count: 1 },
  ]) }));
  await page.route('**/api/v1/sessions/long-session/messages', (route) => route.fulfill({
    status: 200, contentType: 'application/json', body: JSON.stringify({ messages: [
      { id: 'long-answer', role: 'assistant', content, provider: 'gemini', model: 'gemini-4-argon', created_at: '2026-11-26T10:00:01Z' },
    ] }),
  }));
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto('/');
  await page.getByRole('button', { name: 'Toggle sidebar' }).click();
  await page.getByRole('searchbox').fill('Long markdown');
  await page.getByRole('button', { name: 'Long markdown conversation', exact: true }).click();
  await expect.poll(() => page.locator('.session-sidebar').evaluate((element) => element.getBoundingClientRect().right)).toBeLessThanOrEqual(1);
  await expect(page.getByText('Long technical answer')).toBeVisible();
  await expect(page.locator('.chat-message__table')).toBeVisible();
  await expect(page.locator('.chat-message__table th').nth(0)).toHaveText('Area');
  await expect(page.locator('.chat-message__code-block')).toBeVisible();
  await expect(page.getByText('First item')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  await page.locator('.chat-window__messages').evaluate((element) => element.scrollTo({ top: 0, behavior: 'instant' }));
  await page.screenshot({ path: testInfo.outputPath('chat-long-history-mobile.png') });
  await page.locator('.chat-window__messages').evaluate((element) => element.scrollTo({ top: element.scrollHeight, behavior: 'instant' }));
  await page.screenshot({ path: testInfo.outputPath('chat-long-history-mobile-code.png') });

  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: async (value: string) => { (window as Window & { __chatClipboard?: string }).__chatClipboard = value; } },
    });
    window.speechSynthesis.speak = ((utterance: SpeechSynthesisUtterance) => {
      window.setTimeout(() => utterance.onstart?.(new Event('start') as SpeechSynthesisEvent), 0);
    }) as typeof window.speechSynthesis.speak;
    window.speechSynthesis.cancel = (() => undefined) as typeof window.speechSynthesis.cancel;
  });
  await page.getByRole('button', { name: /Show all 161 lines/ }).click();
  await expect(page.getByText(/line-159/)).toBeVisible();
  await page.getByRole('button', { name: 'Toggle word wrap' }).click();
  await expect(page.getByRole('button', { name: 'Toggle word wrap' })).toHaveText('Unwrap');
  await page.getByRole('button', { name: 'Copy code' }).click();
  await expect(page.getByRole('button', { name: 'Copy code' })).toContainText('Copied');
  expect(await page.evaluate(() => (window as Window & { __chatClipboard?: string }).__chatClipboard)).toContain('intentionallyLongIdentifierForResponsiveWrapping');
  await page.getByRole('button', { name: 'Read aloud' }).click();
  await expect(page.getByRole('button', { name: 'Stop speaking' })).toBeVisible();
  await page.getByRole('button', { name: 'Stop speaking' }).click();
  await expect(page.getByRole('button', { name: 'Read aloud' })).toBeVisible();
  await page.getByRole('button', { name: /References/ }).click();
  const references = page.getByRole('region', { name: 'Sources and references used' });
  await expect(references).toBeVisible();
  await expect(references.getByRole('link', { name: 'Reference' })).toHaveAttribute('href', 'https://example.test/reference');
});

test('conversation scroll position is restored when switching back to a session', async ({ page }, testInfo) => {
  const sessions = ['scroll-alpha', 'scroll-beta'].map((id, index) => ({
    id,
    title: `Scroll conversation ${index === 0 ? 'alpha' : 'beta'}`,
    provider: 'gemini',
    model: 'gemini-4-argon',
    session_type: 'chat',
    created_at: '2026-11-26T10:00:00Z',
    updated_at: '2026-11-26T10:00:00Z',
    message_count: 24,
  }));
  const longHistory = (prefix: string) => ({ messages: Array.from({ length: 24 }, (_, index) => ({
    id: `${prefix}-${index}`,
    role: index % 2 === 0 ? 'user' : 'assistant',
    content: `${prefix} message ${index + 1}. This paragraph adds enough content to scroll through a long conversation while preserving distinct session identity for the return-navigation check.`,
    provider: 'gemini',
    model: 'gemini-4-argon',
    created_at: `2026-11-26T10:${String(index).padStart(2, '0')}:00Z`,
  })) });
  await page.route('**/api/v1/sessions**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(sessions) }));
  await page.route('**/api/v1/sessions/scroll-alpha/messages', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(longHistory('alpha')) }));
  await page.route('**/api/v1/sessions/scroll-beta/messages', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(longHistory('beta')) }));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await page.getByRole('button', { name: 'Toggle sidebar' }).click();
  await page.getByRole('searchbox').fill('Scroll conversation alpha');
  await page.getByRole('button', { name: 'Scroll conversation alpha', exact: true }).click();
  await expect(page.getByText('alpha message 24.', { exact: false })).toBeVisible();
  const messages = page.locator('.chat-window__messages');
  await expect.poll(() => messages.evaluate((element) => element.scrollHeight > element.clientHeight)).toBe(true);
  await expect.poll(() => messages.evaluate((element) => element.scrollTop + element.clientHeight >= element.scrollHeight - 2)).toBe(true);
  await page.waitForTimeout(300);
  await messages.evaluate((element) => { element.scrollTo({ top: 420, behavior: 'instant' }); element.dispatchEvent(new Event('scroll')); });
  await expect.poll(() => messages.evaluate((element) => element.scrollTop)).toBe(420);
  await expect.poll(() => page.evaluate(() => Number(sessionStorage.getItem('roxy_chat_scroll_scroll-alpha')))).toBe(420);
  const savedPosition = await page.evaluate(() => Number(sessionStorage.getItem('roxy_chat_scroll_scroll-alpha')));
  await page.screenshot({ path: testInfo.outputPath('chat-scroll-alpha-saved-mobile.png') });

  await page.getByRole('button', { name: 'Toggle sidebar' }).click();
  await page.getByRole('searchbox').fill('Scroll conversation beta');
  await page.getByRole('button', { name: 'Scroll conversation beta', exact: true }).click();
  await expect(page.getByText('beta message 24.', { exact: false })).toBeVisible();
  await expect.poll(() => messages.evaluate((element) => element.scrollTop + element.clientHeight >= element.scrollHeight - 2)).toBe(true);
  await page.waitForTimeout(300);
  await page.getByRole('button', { name: 'Toggle sidebar' }).click();
  await page.getByRole('searchbox').fill('Scroll conversation alpha');
  await page.getByRole('button', { name: 'Scroll conversation alpha', exact: true }).click();
  await expect(page.getByText('alpha message 24.', { exact: false })).toBeVisible();
  await expect.poll(() => messages.evaluate((element) => element.scrollTop)).toBeGreaterThan(savedPosition - 3);
  await expect.poll(() => messages.evaluate((element) => element.scrollTop)).toBeLessThan(savedPosition + 3);
  await page.screenshot({ path: testInfo.outputPath('chat-scroll-alpha-restored-mobile.png') });
});

test('model choice persists across reload and catalog errors are disclosed', async ({ page }) => {
  await page.goto('/');
  const modelPicker = page.getByRole('combobox', { name: 'Model' });
  await expect(modelPicker).toBeVisible();
  await modelPicker.selectOption('grok/grok-3');
  await expect.poll(() => page.evaluate(() => localStorage.getItem('roxy_model_selection'))).toBe('{"provider":"grok","model":"grok-3"}');
  await page.reload();
  await expect(page.getByRole('combobox', { name: 'Model' })).toHaveValue('grok/grok-3');

  await page.route('**/api/v1/models**', (route) => route.fulfill({ status: 503, contentType: 'application/json', body: '{"detail":"Model catalog unavailable"}' }));
  await page.reload();
  await expect(page.getByRole('status').filter({ hasText: 'Model catalog unavailable' })).toBeVisible();
  await expect(page.getByRole('combobox', { name: 'Model' })).toHaveValue('grok/grok-3');
});

test('Chat flyout Escape dismissal, document vault handoff, and truthful Task Scratchpad code-block handoff', async ({ page }, testInfo) => {
  await page.route('**/api/v1/sessions', (route) => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify([
      { id: 'handoff-session', title: 'Code handoff check', provider: 'gemini', model: 'gemini-4-argon', session_type: 'chat', created_at: '2026-12-04T10:00:00Z', updated_at: '2026-12-04T10:00:00Z', message_count: 1 },
    ]),
  }));
  await page.route('**/api/v1/sessions/handoff-session/messages', (route) => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({
      messages: [
        { id: 'handoff-msg', role: 'assistant', content: 'Here is a helper:\n\n```python\nprint("hello scratchpad")\n```', provider: 'gemini', model: 'gemini-4-argon', created_at: '2026-12-04T10:00:01Z' },
      ],
    }),
  }));

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');

  const addBtn = page.getByRole('button', { name: 'Add options' });
  await addBtn.click();
  await expect(page.getByRole('menu', { name: 'Add options' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menu', { name: 'Add options' })).toHaveCount(0);
  await expect(addBtn).toBeFocused();

  await page.getByRole('button', { name: 'Code handoff check', exact: true }).click();
  await expect(page.getByText('hello scratchpad')).toBeVisible();
  await page.getByRole('button', { name: 'Open in Editor' }).click();

  const workspace = page.getByRole('complementary', { name: 'Task Developer Workspace' });
  await expect(workspace).toBeVisible();
  await expect(workspace.getByText('Task Scratchpad')).toBeVisible();
  await expect(workspace.getByLabel('Code editor')).toHaveValue(/print\("hello scratchpad"\)/);
  await workspace.getByRole('tab', { name: /Preview/ }).click();
  await expect(workspace.getByText('does not run a separate dev server')).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('chat-scratchpad-handoff.png') });
});
