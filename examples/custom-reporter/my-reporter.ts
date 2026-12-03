import * as fs from 'node:fs';
import type { FullResult, Reporter, Suite, TestCase, TestResult, FullConfig } from '@playwright/test/reporter';
import { getAIAnalysis, onAIAnalysisReady } from 'playwright-ai-reporting';

/**
 * Example custom reporter. It must be listed AFTER the AI reporter in playwright.config.ts.
 * Two ways to read the analysis are shown: getAIAnalysis(test, result) and onAIAnalysisReady().
 */
export default class MyReporter implements Reporter {
  private suite!: Suite;
  private categories: Record<string, number> = {};

  constructor() {
    onAIAnalysisReady(report => {
      this.categories = Object.fromEntries(Object.entries(report.categories).filter(([, n]) => n > 0));
    });
  }

  onBegin(_config: FullConfig, suite: Suite) {
    this.suite = suite;
  }

  onTestEnd(_test: TestCase, _result: TestResult) {}

  async onEnd(_result: FullResult) {
    const rows = this.suite.allTests()
      .filter(t => t.outcome() === 'unexpected')
      .map(t => {
        const last = t.results[t.results.length - 1]!;
        const ai = getAIAnalysis(t, last);
        return {
          test: t.titlePath().filter(Boolean).join(' > '),
          status: last.status,
          aiCategory: ai?.analysis.classification ?? '(no analysis)',
          aiRootCause: ai?.analysis.rootCause.text ?? '',
          // The markdown attachment is also on the result itself:
          hasAttachment: last.attachments.some(a => a.name === 'AI Failure Analysis'),
        };
      });
    fs.writeFileSync('custom-report.json', JSON.stringify({ categories: this.categories, failures: rows }, null, 2));
  }
}
