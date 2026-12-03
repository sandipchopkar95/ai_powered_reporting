import * as fs from 'node:fs';
import * as path from 'node:path';
import type { TestCase, TestResult } from '@playwright/test/reporter';
import type { AIReport, AnalysisRecord } from '../../models/ReportingModels';
import { JSON_REPORT_FILE } from '../../generators/JSONReport';
import { resultKey } from '../../core/RetryResolver';

/**
 * Public API for custom reporters.
 *
 * In-process (a custom reporter listed AFTER the AI reporter in the same run):
 *   onEnd() { const a = getAIAnalysis(test, result); }   // or onAIAnalysisReady(cb)
 * Out-of-process (any tool, after the run):
 *   const report = loadAIReport('ai-failure-report');
 *
 * The in-process registry lives on globalThis so it works even if the package is loaded twice
 * (e.g. once as CJS by Playwright and once as ESM by your reporter).
 */
interface Registry {
  records: Map<string, AnalysisRecord>;
  report?: AIReport;
  listeners: Set<(report: AIReport) => void>;
}

const KEY = Symbol.for('playwright-ai-reporting/registry');

function registry(): Registry {
  const g = globalThis as unknown as Record<symbol, Registry | undefined>;
  if (!g[KEY]) g[KEY] = { records: new Map(), listeners: new Set() };
  return g[KEY]!;
}

/** Internal: called by the AI reporter when analysis is complete. */
export function publishReport(report: AIReport): void {
  const r = registry();
  r.records.clear();
  for (const rec of report.failures) r.records.set(rec.key, rec);
  r.report = report;
  for (const l of r.listeners) {
    try {
      l(report);
    } catch {
      /* listener errors never break reporting */
    }
  }
}

/** Analysis for a specific test result (defaults to the test's last result). */
export function getAIAnalysis(test: Pick<TestCase, 'id' | 'results'>, result?: Pick<TestResult, 'retry'>): AnalysisRecord | undefined {
  const retry = result?.retry ?? test.results[test.results.length - 1]?.retry ?? 0;
  return registry().records.get(resultKey(test.id, retry));
}

export function getAIAnalysisByKey(key: string): AnalysisRecord | undefined {
  return registry().records.get(key);
}

/** The whole report of the current run, once available. */
export function getAIReport(): AIReport | undefined {
  return registry().report;
}

/** Subscribe to the report of the current run. Fires immediately if it already exists. Returns an unsubscribe function. */
export function onAIAnalysisReady(listener: (report: AIReport) => void): () => void {
  const r = registry();
  r.listeners.add(listener);
  if (r.report) listener(r.report);
  return () => r.listeners.delete(listener);
}

/** Load the JSON report written by a previous run (outputDir or path to ai-analysis.json). */
export function loadAIReport(outputDirOrFile = 'ai-failure-report'): AIReport {
  const file = outputDirOrFile.endsWith('.json') ? outputDirOrFile : path.join(outputDirOrFile, JSON_REPORT_FILE);
  const data = JSON.parse(fs.readFileSync(file, 'utf8')) as AIReport;
  if (data.schemaVersion !== 1) throw new Error(`Unsupported AI report schemaVersion ${String(data.schemaVersion)}`);
  return data;
}
