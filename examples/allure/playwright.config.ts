import { defineConfig } from '@playwright/test';

const ai = process.env.AI_MODE !== 'off';

export default defineConfig({
  testDir: '../sample-tests',
  retries: 1,
  reporter: [
    ...(ai
      ? ([['playwright-ai-reporting', {
          provider: 'anthropic',
          outputDir: 'ai-failure-report',
          // The AI analysis is attached to the matching Allure result after the run.
          // resultsDir is auto-detected from the allure-playwright options below.
          embed: { allure: true },
        }]] as const)
      : []),
    ['allure-playwright', { resultsDir: 'allure-results' }],
    ['list'],
  ],
});
