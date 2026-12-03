import * as fs from 'node:fs';
import * as path from 'node:path';
import type { TestResult } from '@playwright/test/reporter';
import type { AnalysisRecord } from '../../models/ReportingModels';
import { renderAnalysisHtmlDocument, renderAnalysisText } from '../../generators/render';
import { anchorFor } from '../../generators/HTMLReport';

export const TEXT_CONTENT_TYPE = 'text/plain';

/**
 * Adds the analysis to the final TestResult so reporters that build their output in onEnd and run
 * after this reporter show it on the failed test:
 *  - "<name>": text/plain body (shown inline by Playwright HTML & Reporting-Labs)
 *  - "<name> (HTML)": formatted text/html file (Playwright HTML opens it in a new tab)
 *
 * Only appends — never modifies or removes existing attachments. Idempotent per name.
 */
export function embedInResult(result: TestResult, record: AnalysisRecord, outputDir: string, attachmentName: string, withHtml = true): void {
  const attachments = result.attachments as TestResult['attachments'];
  if (!Array.isArray(attachments) || attachments.some(a => a.name === attachmentName)) return;

  attachments.push({
    name: attachmentName,
    contentType: TEXT_CONTENT_TYPE,
    body: Buffer.from(renderAnalysisText(record), 'utf8'),
  });
  if (!withHtml) return;

  const dir = path.join(outputDir, 'analyses');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${anchorFor(record.key)}.html`);
  fs.writeFileSync(file, renderAnalysisHtmlDocument(record), 'utf8');
  attachments.push({ name: `${attachmentName} (HTML)`, contentType: 'text/html', path: file });
}

/**
 * Earlier failed attempts get a one-line pointer (not a second analysis): Playwright HTML opens a
 * test on its first attempt, while the analysis lives on the final attempt's tab.
 */
export function embedPointer(result: TestResult, attachmentName: string, finalRetry: number): void {
  const name = `${attachmentName} (see Retry #${finalRetry})`;
  if (!Array.isArray(result.attachments) || result.attachments.some(a => a.name === name)) return;
  result.attachments.push({
    name,
    contentType: TEXT_CONTENT_TYPE,
    body: Buffer.from(`The AI failure analysis of this test is attached to its final attempt: open the "Retry #${finalRetry}" tab.\n`, 'utf8'),
  });
}

interface ReporterEntry {
  name: string;
  options?: Record<string, unknown>;
}

export function normalizeReporters(reporter: unknown): ReporterEntry[] {
  if (!Array.isArray(reporter)) return typeof reporter === 'string' ? [{ name: reporter }] : [];
  return reporter.map(r => (Array.isArray(r) ? { name: String(r[0]), options: (r[1] ?? undefined) as Record<string, unknown> | undefined } : { name: String(r) }));
}

const SELF_NAMES = /playwright-ai-reporting|AIReportingReporter/i;
/** Reporters known to build their output in onEnd (and therefore can show in-results attachments). */
const ONEND_REPORTERS = /^(html|reporting-labs)$|reporting-labs/i;

/** Checks reporter order and output folder collisions; returns human-readable warnings. */
export function checkReporterSetup(reporter: unknown, outputDir: string, cwd: string): string[] {
  const list = normalizeReporters(reporter);
  const warnings: string[] = [];
  const selfIdx = list.findIndex(r => SELF_NAMES.test(r.name));
  list.forEach((r, i) => {
    if (selfIdx >= 0 && i < selfIdx && ONEND_REPORTERS.test(r.name)) {
      warnings.push(`Reporter "${r.name}" is listed before playwright-ai-reporting, so it will not show the AI analysis on failed tests. List the AI reporter first.`);
    }
    const out = (r.options?.outputFolder ?? (r.name === 'html' ? 'playwright-report' : r.name.includes('reporting-labs') ? 'reporting-labs' : undefined)) as string | undefined;
    if (out) {
      const abs = path.resolve(cwd, out);
      const rel = path.relative(abs, outputDir);
      if (!rel.startsWith('..') && !path.isAbsolute(rel)) {
        warnings.push(`outputDir "${outputDir}" is inside the output folder of "${r.name}" (${abs}), which that reporter clears on every run. Choose a separate outputDir.`);
      }
    }
  });
  return warnings;
}

export function hasPlaywrightHtmlReporter(reporter: unknown): boolean {
  return normalizeReporters(reporter).some(r => r.name === 'html' || /playwright[\\/]lib[\\/]reporters[\\/]html/.test(r.name));
}

/** Finds allure-playwright's resultsDir from the reporter config (default ./allure-results). */
export function findAllureResultsDir(reporter: unknown, cwd: string): string | undefined {
  const entry = normalizeReporters(reporter).find(r => /allure-playwright/.test(r.name));
  if (!entry) return undefined;
  const dir = (entry.options?.resultsDir as string | undefined) ?? process.env.ALLURE_RESULTS_DIR ?? 'allure-results';
  return path.resolve(cwd, dir);
}
