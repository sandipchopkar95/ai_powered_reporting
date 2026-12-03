import { defineConfig } from '@playwright/test';
import type { AIReportingOptions } from 'playwright-ai-reporting';

export default defineConfig<{ aiReporting: AIReportingOptions }>({
  testDir: './tests',
  retries: 1,
  use: {
    // Options for fixture mode (same shape as the reporter options).
    aiReporting: { provider: 'anthropic' },
  },
  // No AI reporter here: the analysis arrives as a normal attachment through testInfo.attach().
  reporter: [
    ['html', { outputFolder: 'playwright-report', open: 'never' }],
    ['allure-playwright', { resultsDir: 'allure-results' }],
    ['list'],
  ],
});
