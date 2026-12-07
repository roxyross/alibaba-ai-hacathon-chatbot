import { expect, test } from '@playwright/test';

const viewports = [
  { name: 'desktop-1920', width: 1920, height: 1080 },
  { name: 'desktop-1440', width: 1440, height: 900 },
  { name: 'laptop-1024', width: 1024, height: 768 },
  { name: 'tablet-768', width: 768, height: 1024 },
  { name: 'mobile-390', width: 390, height: 844 },
  { name: 'mobile-360', width: 360, height: 800 },
];

function contrastRatio(foreground: string, background: string) {
  const luminance = (color: string) => {
    const channels = color.match(/[\d.]+/g)?.slice(0, 3).map(Number) ?? [];
    const [r, g, b] = channels.map((channel) => {
      const value = channel / 255;
      return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const values = [luminance(foreground), luminance(background)].sort((a, b) => b - a);
  return (values[0] + 0.05) / (values[1] + 0.05);
}

test.beforeEach(async ({ page }) => {
  await page.route('**/api/v1/**', async (route) => {
    await route.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
  });
  await page.route('**/api/v1/sessions**', async (route) => {
    await route.fulfill({ status: 200, contentType: 'application/json', body: '[]' });
  });
  await page.route('**/api/v1/auth/me', async (route) => {
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ id: 'study-test-user', email: 'study@example.test', is_active: true }) });
  });
  await page.route('**/api/v1/ai/providers/health', async (route) => {
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ providers: [] }) });
  });
  await page.route('**/api/v1/models**', async (route) => {
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ providers: [] }) });
  });
  await page.route('**/api/v1/study/decks?limit=100', async (route) => {
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ decks: [] }) });
  });
  await page.route('**/api/v1/study/stats', async (route) => {
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ total_decks: 0, total_cards: 0, cards_due_for_review: 0, average_mastery: 0, completed_quizzes: 0, average_quiz_score: 0 }) });
  });
  await page.route('**/api/v1/study/quizzes?limit=20', async (route) => {
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ quizzes: [] }) });
  });
  await page.route('**/api/v1/study/generate/flashcards', async (route) => {
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ cards: [{ front: 'How does a replicated state machine preserve consistency when nodes fail?', back: 'Consensus orders the same commands at each healthy replica.', explanation: 'Replicas apply a shared ordered log.' }] }) });
  });
  await page.route('**/api/v1/study/generate/quiz', async (route) => {
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ questions: [{ question: 'Which property does consensus provide?', options: ['A shared order of commands', 'Faster network bandwidth'], correct_index: 0, explanation: 'Consensus helps replicas agree on an ordered log.' }] }) });
  });
  await page.route('**/api/v1/study/quizzes', async (route) => {
    if (route.request().method() === 'POST') {
      await route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify({ id: 'quiz-test' }) });
      return;
    }
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ quizzes: [] }) });
  });
  await page.addInitScript(() => {
    localStorage.setItem('roxy.access_token', 'study-ui-test-token');
    localStorage.setItem('roxy_guest_prompt_count', '0');
    localStorage.setItem('roxy-theme', 'light');
  });
});

async function openStudy(page: import('@playwright/test').Page) {
  await page.goto('/');
  if ((page.viewportSize()?.width ?? 1280) <= 768) {
    await page.getByRole('button', { name: 'Toggle sidebar' }).click();
  }
  const groups = page.locator('.session-sidebar__group-header');
  for (const group of await groups.all()) {
    if ((await page.locator('.session-sidebar__nav-link').filter({ hasText: 'Study Studio' }).count()) > 0) break;
    if ((await group.getAttribute('aria-expanded')) !== 'true') await group.click();
  }
  await page.locator('.session-sidebar__nav-link').filter({ hasText: 'Study Studio' }).click();
  await expect(page.locator('.study-studio')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Study & Quiz Studio' })).toBeVisible();
}

for (const viewport of viewports) {
  test(`Study Studio workflow is usable at ${viewport.name} in both themes`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await openStudy(page);
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await expect(page.getByRole('heading', { name: 'No study decks found' })).toBeVisible();
    const generatorTab = page.getByRole('tab', { name: /AI Study Generator/ });
    const quizTab = page.getByRole('tab', { name: /Practice Quizzes/ });
    await expect(generatorTab).toBeVisible();
    await expect(quizTab).toBeVisible();

    const widths = await page.locator('.study-studio').evaluate((root) => ({
      document: document.documentElement.scrollWidth,
      viewport: window.innerWidth,
      root: root.scrollWidth,
      client: root.clientWidth,
    }));
    expect(widths.document, 'Study page horizontal overflow').toBeLessThanOrEqual(viewport.width);
    expect(widths.root, 'Study content horizontal overflow').toBeLessThanOrEqual(widths.client + 1);
    await page.screenshot({ path: testInfo.outputPath(`study-${viewport.name}-light.png`) });

    await generatorTab.click();
    await page.getByPlaceholder('e.g. Distributed Systems Consensus').fill('Distributed systems');
    await page.getByRole('button', { name: /Generate Flashcards/ }).click();
    await expect(page.getByText('Generated Flashcards (1)')).toBeVisible();
    await expect(page.getByText('Consensus orders the same commands at each healthy replica.')).toBeVisible();

    await quizTab.click();
    await page.getByPlaceholder('e.g. Python AsyncIO & Event Loop').fill('Consensus');
    await page.getByRole('button', { name: /Start Practice Quiz/ }).click();
    await expect(page.getByRole('heading', { name: /Which property does consensus provide/ })).toBeVisible();
    await page.getByRole('button', { name: /A\. A shared order of commands/ }).click();
    await page.getByRole('button', { name: /Submit & Check Answers/ }).click();
    await expect(page.getByText(/Score: 1 \/ 1/)).toBeVisible();
    const correctContrast = await page.getByRole('button', { name: /A\. A shared order of commands/ }).evaluate((button) => {
      const style = getComputedStyle(button);
      return { foreground: style.color, background: style.backgroundColor, opacity: style.opacity };
    });
    expect(Number(correctContrast.opacity), 'Submitted answer text must remain fully legible').toBe(1);
    expect(contrastRatio(correctContrast.foreground, correctContrast.background), 'Submitted answer contrast').toBeGreaterThanOrEqual(4.5);

    await page.getByRole('button', { name: 'Toggle theme' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expect(page.locator('.study-studio')).toBeVisible();
    const darkWidths = await page.evaluate(() => document.documentElement.scrollWidth);
    expect(darkWidths, 'Study dark theme horizontal overflow').toBeLessThanOrEqual(viewport.width);
    const darkCorrectContrast = await page.getByRole('button', { name: /A\. A shared order of commands/ }).evaluate((button) => {
      const style = getComputedStyle(button);
      return { foreground: style.color, background: style.backgroundColor, opacity: style.opacity };
    });
    expect(Number(darkCorrectContrast.opacity), 'Dark submitted answer text must remain fully legible').toBe(1);
    expect(contrastRatio(darkCorrectContrast.foreground, darkCorrectContrast.background), 'Dark submitted answer contrast').toBeGreaterThanOrEqual(4.5);
    await page.screenshot({ path: testInfo.outputPath(`study-${viewport.name}-dark.png`) });
  });
}
