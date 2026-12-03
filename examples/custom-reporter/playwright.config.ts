import { defineConfig } from '@playwright/test';

const ai = process.env.AI_MODE !== 'off';

export default defineConfig({
  testDir: '../sample-tests',
  retries: 1,
  reporter: [
    ...(ai ? ([['playwright-ai-reporting', { provider: 'anthropic', outputDir: 'ai-failure-report' }]] as const) : []),
    ['./my-reporter.ts'],
    ['list'],
  ],
});
