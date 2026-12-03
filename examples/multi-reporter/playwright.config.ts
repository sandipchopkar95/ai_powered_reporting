import { defineConfig } from '@playwright/test';

const ai = process.env.AI_MODE !== 'off';

export default defineConfig({
  testDir: '../sample-tests',
  retries: 1,
  reporter: [
    ...(ai ? ([['playwright-ai-reporting', { provider: 'anthropic', outputDir: 'ai-failure-report' }]] as const) : []),
    ['html', { outputFolder: 'playwright-report', open: 'never' }],
    ['allure-playwright', { resultsDir: 'allure-results' }],
    ['reporting-labs', { outputFolder: 'reporting-labs', pdf: false, open: 'never' }],
    ['../custom-reporter/my-reporter.ts'],
    ['json', { outputFile: 'results.json' }],
    ['list'],
  ],
});
