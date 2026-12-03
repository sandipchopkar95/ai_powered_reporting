import type { FullResult, TestCase } from '@playwright/test/reporter';
import type { AIReport, AnalysisRecord, FailureCategory, FlakyTestSummary, RunStatistics } from '../models/ReportingModels';
import { FAILURE_CATEGORIES } from '../models/ReportingModels';
import { buildGroups } from './FailureGrouper';
import { stripAnsi } from '../utils/text';

export const PACKAGE_NAME = 'playwright-ai-reporting';
declare const __PKG_VERSION__: string | undefined;
export const PACKAGE_VERSION = typeof __PKG_VERSION__ === 'string' ? __PKG_VERSION__ : '0.0.0-dev';

export function computeStats(tests: TestCase[], result: Pick<FullResult, 'status' | 'duration' | 'startTime'>): RunStatistics {
  const s: RunStatistics = {
    total: tests.length,
    passed: 0,
    failed: 0,
    skipped: 0,
    flaky: 0,
    interrupted: 0,
    expectedFailures: 0,
    durationMs: result.duration,
    startTime: result.startTime.toISOString(),
    status: result.status,
  };
  for (const t of tests) {
    const last = t.results[t.results.length - 1];
    if (last?.status === 'interrupted') {
      s.interrupted++;
      continue;
    }
    switch (t.outcome()) {
      case 'expected':
        s.passed++;
        if (t.expectedStatus === 'failed') s.expectedFailures++;
        break;
      case 'unexpected':
        s.failed++;
        break;
      case 'flaky':
        s.flaky++;
        break;
      case 'skipped':
        s.skipped++;
        break;
    }
  }
  return s;
}

export function flakySummary(test: TestCase): FlakyTestSummary {
  return {
    testId: test.id,
    title: test.title,
    titlePath: test.titlePath().filter(Boolean),
    projectName: test.parent?.project()?.name ?? '',
    file: test.location.file,
    attempts: test.results.length,
    failedAttemptErrors: test.results
      .filter(r => r.status !== 'passed' && r.status !== 'skipped')
      .map(r => stripAnsi(r.error?.message ?? r.status).split('\n')[0] ?? r.status),
  };
}

export function buildReport(input: {
  stats: RunStatistics;
  records: AnalysisRecord[];
  flaky: FlakyTestSummary[];
  ai: AIReport['ai'];
  evidenceSent: string[];
}): AIReport {
  const categories = Object.fromEntries(FAILURE_CATEGORIES.map(c => [c, 0])) as Record<FailureCategory, number>;
  for (const r of input.records) categories[r.analysis.classification]++;

  const rootCauseSummary = FAILURE_CATEGORIES.filter(c => categories[c] > 0).map(category => {
    const freq = new Map<string, number>();
    for (const r of input.records) {
      if (r.analysis.classification !== category || r.analysis.rootCause.basis === 'undetermined') continue;
      const text = r.analysis.rootCause.text.slice(0, 240);
      freq.set(text, (freq.get(text) ?? 0) + 1);
    }
    const topCauses = [...freq.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([t, n]) => (n > 1 ? `${t} (×${n})` : t));
    return { category, count: categories[category], topCauses };
  });

  return {
    schemaVersion: 1,
    generator: { name: PACKAGE_NAME, version: PACKAGE_VERSION },
    generatedAt: new Date().toISOString(),
    stats: input.stats,
    categories,
    failures: input.records,
    flakyTests: input.flaky,
    groups: buildGroups(input.records),
    rootCauseSummary,
    ai: input.ai,
    evidenceSent: input.evidenceSent,
  };
}
