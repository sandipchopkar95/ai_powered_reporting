import { defineConfig } from '@playwright/test';
import { aiReportSection } from 'playwright-ai-reporting';

const ai = process.env.AI_MODE !== 'off';

export default defineConfig({
  testDir: '../sample-tests',
  retries: 1,
  reporter: [
    // AI reporter first: Reporting-Labs builds its report in onEnd and shows text attachments inline.
    ...(ai ? ([['playwright-ai-reporting', { provider: 'anthropic', outputDir: 'ai-failure-report' }]] as const) : []),
    ['reporting-labs', {
      outputFolder: 'reporting-labs',
      pdf: false,
      open: 'never', // don't open a browser tab after each run
      // Optional: a report-level link to the standalone AI report.
      sections: ai ? [aiReportSection({ href: '../ai-failure-report/index.html' })] : [],
    }],
    ['list'],
  ],
});
