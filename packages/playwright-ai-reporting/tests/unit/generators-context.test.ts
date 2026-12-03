import { describe, expect, it } from 'vitest';
import * as path from 'node:path';
import ExcelJS from 'exceljs';
import { renderHTMLReport } from '../../src/generators/HTMLReport';
import { renderAnalysisText } from '../../src/generators/render';
import { writeExcelReport } from '../../src/generators/ExcelReport';
import { buildReport } from '../../src/core/ReportBuilder';
import { analyzeByRules, failureDetailsFor } from '../../src/analyzer/FailureClassifier';
import { addFailureContext, readFailureContext } from '../../src/context/FailureContext';
import type { AnalysisRecord } from '../../src/models/ReportingModels';
import { collected, tmpDir } from '../helpers';

function record(title: string): AnalysisRecord {
  const t = collected({ title, errors: [{ message: `<img src=x onerror=alert(1)> ${title}` }] });
  return {
    key: `${title}#0`,
    testId: title,
    retry: 0,
    title,
    titlePath: ['p', title],
    projectName: 'chromium',
    file: '/r/a.spec.ts',
    source: 'rules',
    analysis: { ...analyzeByRules(t), failureDetails: failureDetailsFor(t), evidence: [] },
    signature: 's',
    groupId: 'G-1',
    createdAt: new Date().toISOString(),
  };
}

const report = buildReport({
  stats: { total: 2, passed: 0, failed: 2, skipped: 0, flaky: 0, interrupted: 0, expectedFailures: 0, durationMs: 1, startTime: new Date().toISOString(), status: 'failed' },
  records: [record('first <script>'), record('second')],
  flaky: [],
  ai: { enabled: false, analyzed: 0, fallbacks: 0, errors: [] },
  evidenceSent: [],
});

describe('generators', () => {
  it('HTML report escapes all test-controlled text', () => {
    const html = renderHTMLReport(report, 'T');
    expect(html).not.toContain('<img src=x');
    expect(html).not.toContain('first <script>');
    expect(html).toContain('first &lt;script&gt;');
  });

  it('text rendering separates confirmed facts from hypotheses', () => {
    const md = renderAnalysisText(report.failures[0]!);
    expect(md).toContain('[Confirmed]');
    expect(md).toContain('[AI hypothesis]');
    expect(md).toContain('[Undetermined]');
  });

  it('root cause summary and groups are computed', () => {
    expect(report.groups).toEqual([expect.objectContaining({ groupId: 'G-1', count: 2 })]);
    expect(report.categories.Unknown).toBe(2);
  });

  it('Excel workbook has the expected sheets and one row per failure', async () => {
    const dir = tmpDir();
    const file = await writeExcelReport(report, dir);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.readFile(file);
    expect(wb.worksheets.map(w => w.name)).toEqual(['Summary', 'Failures', 'Failure groups', 'Flaky tests']);
    expect(wb.getWorksheet('Failures')!.rowCount).toBe(3);
    expect(path.basename(file)).toBe('ai-analysis.xlsx');
  });
});

describe('addFailureContext', () => {
  it('stores context as a synchronous annotation and merges repeated calls', () => {
    const info = { annotations: [] as { type: string; description?: string }[] };
    addFailureContext(info, { feature: 'Cart', expected: 'A' });
    addFailureContext(info, { expected: 'B', actual: 'C' });
    expect(info.annotations).toHaveLength(2);
    expect(readFailureContext(info.annotations)).toEqual({ feature: 'Cart', expected: 'B', actual: 'C' });
  });

  it('rejects a missing testInfo with a clear error', () => {
    expect(() => addFailureContext(undefined as never, {})).toThrow(/test\.info\(\)/);
  });
});
