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
  await page.route('**/api/v1/**', (route) => route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ detail: 'Mocked endpoint unavailable in this UI test.' }) }));
  await page.route('**/api/v1/sessions**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '[]' }));
  await page.route('**/api/v1/ai/providers/health', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ providers: [] }) }));
  await page.route('**/api/v1/models**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ providers: [] }) }));
  await page.route('**/api/v1/auth/me', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ id: 'ide-ui-test', email: 'ide@example.test', is_active: true }) }));
  await page.route('**/api/v1/coding/workspace/tree**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ tree: { name: 'ROXY Workspace', path: '.', is_directory: true, children: [{ name: 'README.md', path: 'README.md', is_directory: false }] } }) }));
  await page.route('**/api/v1/coding/git/status**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ branch: 'design/roxy-ui-ux-redesign', staged: [], unstaged: [], untracked: [], clean: true }) }));
  await page.route('**/api/v1/coding/workspace/file**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ content: '# ROXY workspace\n\nSample workspace README for layout verification.' }) }));
  await page.addInitScript(() => {
    localStorage.setItem('roxy.access_token', 'ide-ui-test-token');
    localStorage.setItem('roxy_guest_prompt_count', '0');
    localStorage.setItem('roxy-theme', 'light');
  });
});

for (const viewport of viewports) {
  test(`Code Studio route renders and remains in bounds at ${viewport.name}`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await page.goto('/code-studio');
    await expect(page.getByText('Code Studio', { exact: true }).first()).toBeVisible();
    const ide = page.locator('.code-studio-root');
    await expect(page.locator('.session-sidebar')).toBeHidden();
    await expect(page.locator('.app__header')).toBeHidden();
    const ideBounds = await ide.boundingBox();
    expect(ideBounds).not.toBeNull();
    expect(ideBounds!.x).toBe(0);
    expect(ideBounds!.y).toBe(0);
    expect(ideBounds!.width).toBe(viewport.width);
    expect(ideBounds!.height).toBe(viewport.height);
    const agentToggle = page.getByRole('button', { name: 'ROXY Agent' });
    if (viewport.width <= 768) {
      await expect(page.locator('.ide-agent-panel')).toBeHidden();
      const mobileAgent = page.getByRole('button', { name: 'Agent', exact: true });
      await page.getByRole('button', { name: 'Files', exact: true }).click();
      await expect(page.locator('.ide-sidebar')).toBeVisible();
      await expect(page.locator('.ide-editor-container')).toBeHidden();
      await page.getByRole('button', { name: 'Editor', exact: true }).click();
      await expect(page.locator('.ide-sidebar')).toBeHidden();
      await mobileAgent.click();
      await expect(page.locator('.ide-agent-panel')).toBeVisible();
      await page.screenshot({ path: testInfo.outputPath(`code-studio-${viewport.name}-agent.png`) });
      await page.getByRole('button', { name: 'Editor', exact: true }).click();
      await expect(page.locator('.ide-editor-container')).toBeVisible();
      await expect(page.locator('.ide-agent-panel')).toBeHidden();
      await expect(page.getByRole('textbox', { name: 'Editor' }).or(page.locator('.code-textarea'))).toBeVisible();
      await page.getByRole('button', { name: 'Terminal', exact: true }).click();
      await expect(page.locator('.ide-bottom-panel')).toBeVisible();
      await page.getByRole('button', { name: 'Editor', exact: true }).click();
      await expect(page.locator('.ide-bottom-panel')).toBeHidden();
    } else {
      await expect(agentToggle).toBeVisible();
      await agentToggle.click();
      await expect(page.locator('.ide-agent-panel')).toBeHidden();
      await agentToggle.click();
      await expect(page.locator('.ide-agent-panel')).toBeVisible();
    }
    await expect(page.locator('.editor-tab .tab-title').first()).toHaveText('README.md');
    await expect(page.locator('.editor-tab')).toHaveCount(1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width);
    await page.screenshot({ path: testInfo.outputPath(`code-studio-${viewport.name}-light.png`) });

    // Toggle standalone workspace theme via Code Studio topbar control.
    await page.getByRole('button', { name: 'Toggle theme' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expect(page.locator('.code-studio-root')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width);
    await page.screenshot({ path: testInfo.outputPath(`code-studio-${viewport.name}-dark.png`) });
  });
}

test('Code Studio Back to Roxy restores the main application shell', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/code-studio');
  await expect(page.locator('.session-sidebar')).toBeHidden();
  await page.getByTitle('Back to Roxy').click();
  await expect(page.locator('.session-sidebar')).toBeVisible();
  await expect(page.locator('.app__header')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'What would you like to accomplish?' })).toBeVisible();
});

test('Code Studio MCP & Plugins panel renders truthful empty state without fabricated connected badges', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/code-studio');
  await page.getByTitle('MCP & Plugins').click();
  await expect(page.getByText('No runtime extensions connected')).toBeVisible();
  await expect(page.getByText('Google Antigravity SDK')).toHaveCount(0);
  await expect(page.getByText('Chrome DevTools MCP')).toHaveCount(0);
});

test('desktop IDE panels resize with keyboard and pointer and the terminal panel collapses', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/code-studio');
  const explorerResize = page.getByRole('separator', { name: 'Resize Explorer panel' });
  await expect(explorerResize).toHaveAttribute('aria-valuenow', '260');
  await explorerResize.focus();
  await page.keyboard.press('ArrowRight');
  await expect(explorerResize).toHaveAttribute('aria-valuenow', '276');
  const explorerBounds = await explorerResize.boundingBox();
  expect(explorerBounds).not.toBeNull();
  if (explorerBounds) {
    await page.mouse.move(explorerBounds.x + 3, explorerBounds.y + 30);
    await page.mouse.down();
    await page.mouse.move(explorerBounds.x + 43, explorerBounds.y + 30);
    await page.mouse.up();
  }
  await expect(explorerResize).toHaveAttribute('aria-valuenow', '316');

  const agentResize = page.getByRole('separator', { name: 'Resize Roxy Agent panel' });
  await expect(agentResize).toHaveAttribute('aria-valuenow', '380');
  await agentResize.focus();
  await page.keyboard.press('ArrowLeft');
  await expect(agentResize).toHaveAttribute('aria-valuenow', '396');
  await page.getByRole('button', { name: 'ROXY Agent' }).click();
  await expect(agentResize).toHaveCount(0);
  await expect(page.locator('.ide-agent-panel')).toBeHidden();
  await page.getByRole('button', { name: 'ROXY Agent' }).click();
  await expect(agentResize).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('code-studio-resizable-panels.png') });

  const bottom = page.locator('.ide-bottom-panel');
  await page.getByTitle('Toggle Panel').click();
  await expect(bottom).toHaveClass(/is-collapsed/);
  await expect(bottom.locator('.bottom-panel-content')).toHaveCount(0);
  await page.getByTitle('Toggle Panel').click();
  await expect(bottom.locator('.bottom-panel-content')).toBeVisible();
});

test('Code Studio opens and saves a workspace file and shows a rejected terminal command truthfully', async ({ page }, testInfo) => {
  let savedFile: Record<string, unknown> | null = null;
  await page.route('**/api/v1/coding/workspace/file**', async (route) => {
    if (route.request().method() === 'GET') {
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ content: '# Current workspace file\n' }) });
      return;
    }
    savedFile = route.request().postDataJSON() as Record<string, unknown>;
    await route.fulfill({ status: 200, contentType: 'application/json', body: '{"saved":true}' });
  });
  let terminalCommand: Record<string, unknown> | null = null;
  await page.route('**/api/v1/coding/terminal/exec', async (route) => {
    terminalCommand = route.request().postDataJSON() as Record<string, unknown>;
    await route.fulfill({ status: 403, contentType: 'application/json', body: JSON.stringify({ stderr: 'Rejected by the configured command sandbox.', exit_code: 1 }) });
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/code-studio');
  await page.locator('.tree-file').filter({ hasText: 'README.md' }).click();
  const editor = page.locator('.code-textarea');
  await expect(editor).toHaveValue('# Current workspace file\n');
  await editor.fill('# Saved workspace edit\n');
  await page.getByRole('button', { name: 'Save (Ctrl+S)' }).click();
  await expect.poll(() => savedFile).toMatchObject({ file_path: 'README.md', content: '# Saved workspace edit\n', overwrite: true });
  await expect(page.locator('.tab-dirty-indicator')).toHaveCount(0);

  await page.getByRole('button', { name: 'PROBLEMS' }).click();
  await expect(page.getByText('Diagnostics are not available in this panel yet.')).toBeVisible();
  await expect(page.getByText('No syntax or linter problems detected in workspace files.')).toHaveCount(0);
  await page.getByRole('button', { name: 'TERMINAL' }).click();
  const terminalInput = page.getByPlaceholder('Enter shell command (e.g. pytest tests/ -v, npm test)...');
  await terminalInput.fill('rm -rf /');
  await terminalInput.press('Enter');
  await expect.poll(() => terminalCommand).toMatchObject({ command: 'rm -rf /', cwd: '.' });
  await expect(page.locator('.term-stderr')).toContainText('Rejected by the configured command sandbox.');
  await page.screenshot({ path: testInfo.outputPath('code-studio-terminal-rejected-command.png') });
});
