import { test as base, type TestInfo } from '@playwright/test';
import type { AIReportingOptions } from '../config/options';
import { resolveOptions } from '../config/options';
import type { CollectedTest } from '../models/FailureModels';
import { FailureAnalyzer } from '../analyzer/FailureAnalyzer';
import { Redactor } from '../core/Redactor';
import { toCollectedError } from '../collectors/StepCollector';
import { classifyAttachment } from '../collectors/AttachmentCollector';
import { collectEnvironment } from '../collectors/FailureCollector';
import { readFailureContext } from '../context/FailureContext';
import { renderAnalysisHtmlDocument, renderAnalysisText } from '../generators/render';

export const DATA_ATTACHMENT_SUFFIX = ' (data)';

/**
 * Fixture mode (optional, officially supported API only): analysis runs inside the worker at the end
 * of the final failed attempt and is attached with testInfo.attach(), so every reporter (Playwright
 * HTML, Allure, Reporting-Labs, custom) receives it as a normal attachment.
 *
 *   // tests/fixtures.ts
 *   export { test, expect } from 'playwright-ai-reporting/fixture';
 *   // or: import { mergeTests } from '@playwright/test'; mergeTests(myTest, aiTest)
 *
 * Trade-offs vs reporter mode: adds AI latency to the failing test's teardown, and the step tree is
 * not available inside a test (errors, context, attachments and environment are).
 * Configure with test.use({ aiReporting: { ... } }) or playwright.config `use: { aiReporting: {...} }`.
 */
type AIFixtures = { aiReporting: AIReportingOptions; _aiFailureAnalysis: void };
type AIWorkerFixtures = { _aiAnalyzer: { get(opts: AIReportingOptions): FailureAnalyzer | undefined } };

function collectFromTestInfo(info: TestInfo, skip: string[]): CollectedTest {
  const errors = info.errors.map(toCollectedError).filter((e): e is NonNullable<typeof e> => !!e);
  return {
    testId: info.testId,
    title: info.title,
    titlePath: info.titlePath,
    file: info.file,
    line: info.line,
    column: info.column,
    projectName: info.project.name,
    tags: info.tags ?? [],
    annotations: info.annotations.map(a => ({ type: a.type, description: a.description })),
    outcome: 'unexpected',
    finalStatus: info.status ?? 'failed',
    expectedStatus: info.expectedStatus,
    retries: info.project.retries,
    attempts: [{ retry: info.retry, status: info.status ?? 'failed', durationMs: info.duration, startTime: new Date().toISOString(), errors, workerIndex: info.workerIndex, parallelIndex: info.parallelIndex }],
    steps: [],
    errors,
    attachments: info.attachments
      .filter(a => !skip.includes(a.name))
      .map(a => ({ name: a.name, contentType: a.contentType, path: a.path, size: a.body?.length, textBody: a.body && a.body.length < 65536 && /^text\/|json/.test(a.contentType) ? a.body.toString('utf8') : undefined, kind: classifyAttachment(a.name, a.contentType) })),
    durationMs: info.duration,
    context: readFailureContext(info.annotations),
    environment: collectEnvironment(info.config as never, info.project as never),
  };
}

export const test = base.extend<AIFixtures, AIWorkerFixtures>({
  aiReporting: [{}, { option: true }],

  _aiAnalyzer: [
    async ({}, use) => {
      let cached: { key: string; analyzer?: FailureAnalyzer } | undefined;
      await use({
        get(opts) {
          const key = JSON.stringify(opts, (_k, v) => (v instanceof RegExp ? v.toString() : v));
          if (cached?.key !== key) {
            const { options } = resolveOptions(opts);
            const redactor = new Redactor(options.redact, [options.apiKeyEnv ? process.env[options.apiKeyEnv] : undefined]);
            cached = {
              key,
              analyzer: options.enabled ? new FailureAnalyzer(options, redactor, { info: () => {}, warn: m => console.warn(`[ai-reporting] ${m}`) }) : undefined,
            };
          }
          return cached.analyzer;
        },
      });
    },
    { scope: 'worker' },
  ],

  _aiFailureAnalysis: [
    async ({ aiReporting, _aiAnalyzer }, use, testInfo) => {
      await use();
      const failed = testInfo.status !== testInfo.expectedStatus && testInfo.status !== 'skipped' && testInfo.status !== 'interrupted';
      const finalAttempt = testInfo.retry >= testInfo.project.retries;
      if (process.env.PW_AI_DEBUG) console.log(`[ai-reporting] fixture: "${testInfo.title}" status=${testInfo.status} expected=${testInfo.expectedStatus} retry=${testInfo.retry}/${testInfo.project.retries}`);
      if (!failed || !finalAttempt) return;
      try {
        const analyzer = _aiAnalyzer.get(aiReporting);
        if (process.env.PW_AI_DEBUG) console.log(`[ai-reporting] fixture: analyzer ${analyzer ? 'ready' : 'disabled'}`);
        if (!analyzer) return;
        const name = resolveOptions(aiReporting).options.embed.attachmentName;
        const record = await analyzer.analyze(collectFromTestInfo(testInfo, [name, `${name} (HTML)`, name + DATA_ATTACHMENT_SUFFIX]));
        await testInfo.attach(name, { body: renderAnalysisText(record), contentType: 'text/plain' });
        await testInfo.attach(`${name} (HTML)`, { body: renderAnalysisHtmlDocument(record), contentType: 'text/html' });
        await testInfo.attach(name + DATA_ATTACHMENT_SUFFIX, { body: JSON.stringify(record), contentType: 'application/json' });
      } catch (e) {
        console.warn(`[ai-reporting] fixture analysis failed: ${(e as Error).message}`);
      }
    },
    { auto: true, title: 'AI failure analysis' },
  ],
});

export { expect } from '@playwright/test';
export type { AIReportingOptions };
