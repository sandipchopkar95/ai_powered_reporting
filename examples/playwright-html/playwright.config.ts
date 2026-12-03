import { defineConfig } from '@playwright/test';

// Set AI_MODE=off to run the same project without the AI reporter (baseline).
const ai = process.env.AI_MODE !== 'off';

export default defineConfig({
  testDir: '../sample-tests',
  retries: 1,
  reporter: [
    // List the AI reporter BEFORE 'html' so the HTML report shows the analysis on failed tests.
    ...(ai
      ? ([['playwright-ai-reporting', {
          provider: 'anthropic',          // API key read from ANTHROPIC_API_KEY
          model: 'claude-opus-5-5',
          outputDir: 'ai-failure-report',
          concurrency: 2,
        }]] as const)
      : []),
    ['html', { outputFolder: 'playwright-report', open: 'never' }],
    ['list'],
  ],
});
