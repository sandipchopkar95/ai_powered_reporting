import * as fs from 'node:fs';
import * as path from 'node:path';
import type { AIReport, Statement } from '../models/ReportingModels';

export const EXCEL_REPORT_FILE = 'ai-analysis.xlsx';

const st = (s: Statement) => (s.basis === 'undetermined' ? s.text : `[${s.basis === 'fact' ? 'Confirmed' : 'Hypothesis'}] ${s.text}`);
const list = (items: Statement[]) => items.map((s, i) => `${i + 1}. ${st(s)}`).join('\n');
/** Excel cell limit is 32767 chars. */
const cell = (s: string) => (s.length > 32000 ? s.slice(0, 32000) + '…' : s);

export async function writeExcelReport(report: AIReport, outputDir: string): Promise<string> {
  // Loaded lazily: exceljs is only needed when Excel output is enabled.
  const ExcelJS = (await import('exceljs')).default;
  const wb = new ExcelJS.Workbook();
  wb.creator = report.generator.name;
  wb.created = new Date(report.generatedAt);

  const header = (ws: import('exceljs').Worksheet) => {
    const row = ws.getRow(1);
    row.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    row.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF24292F' } };
    row.alignment = { vertical: 'middle' };
    ws.views = [{ state: 'frozen', ySplit: 1 }];
  };

  // Summary
  const sum = wb.addWorksheet('Summary');
  sum.columns = [
    { header: 'Metric', key: 'k', width: 34 },
    { header: 'Value', key: 'v', width: 60 },
  ];
  const s = report.stats;
  [
    ['Generated', report.generatedAt],
    ['Run status', s.status],
    ['Total tests', s.total],
    ['Passed', s.passed],
    ['Failed', s.failed],
    ['Flaky', s.flaky],
    ['Skipped', s.skipped],
    ['Interrupted', s.interrupted],
    ['Duration (s)', Math.round(s.durationMs / 100) / 10],
    ['AI enabled', report.ai.enabled ? 'yes' : 'no'],
    ['AI provider / model', report.ai.enabled ? `${report.ai.provider ?? ''} / ${report.ai.model ?? ''}` : '-'],
    ['Analyzed by AI', report.ai.analyzed],
    ['AI analysis reused (identical failures)', report.ai.reused ?? 0],
    ['Rule-based fallbacks', report.ai.fallbacks],
    ['Evidence sent to AI', report.evidenceSent.join(', ') || 'none'],
  ].forEach(([k, v]) => sum.addRow({ k, v }));
  sum.addRow({});
  sum.addRow({ k: 'Failure category', v: 'Count' }).font = { bold: true };
  for (const [k, v] of Object.entries(report.categories)) sum.addRow({ k, v });
  header(sum);

  // Failures
  const ws = wb.addWorksheet('Failures');
  ws.columns = [
    { header: 'Test name', key: 'title', width: 40 },
    { header: 'Full title', key: 'path', width: 50 },
    { header: 'Project', key: 'project', width: 14 },
    { header: 'File', key: 'file', width: 36 },
    { header: 'Retry analyzed', key: 'retry', width: 8 },
    { header: 'Category', key: 'cat', width: 24 },
    { header: 'Confidence', key: 'conf', width: 10 },
    { header: 'Source', key: 'src', width: 10 },
    { header: 'Objective', key: 'obj', width: 50 },
    { header: 'Steps', key: 'steps', width: 60 },
    { header: 'Expected result', key: 'exp', width: 45 },
    { header: 'Actual result', key: 'act', width: 45 },
    { header: 'Failure point', key: 'fp', width: 40 },
    { header: 'Root cause', key: 'rc', width: 60 },
    { header: 'Suggested resolution', key: 'res', width: 60 },
    { header: 'Error message', key: 'err', width: 60 },
    { header: 'Group', key: 'group', width: 12 },
    { header: 'Result key', key: 'key', width: 30 },
  ];
  for (const r of report.failures) {
    const a = r.analysis;
    ws.addRow({
      title: r.title,
      path: r.titlePath.join(' › '),
      project: r.projectName,
      file: path.basename(r.file),
      retry: r.retry,
      cat: a.classification,
      conf: Math.round(a.confidence * 100) / 100,
      src: r.source === 'ai' ? (r.reusedFrom ? `AI (reused from: ${r.reusedFrom.title})` : 'AI') : 'Rules',
      obj: cell(st(a.objective)),
      steps: cell(list(a.steps)),
      exp: cell(st(a.expectedResult)),
      act: cell(st(a.actualResult)),
      fp: cell(st(a.failurePoint)),
      rc: cell(st(a.rootCause)),
      res: cell(list(a.suggestedResolution)),
      err: cell(a.failureDetails.errorMessage),
      group: r.groupId,
      key: r.key,
    });
  }
  ws.eachRow((row, n) => {
    if (n > 1) row.alignment = { wrapText: true, vertical: 'top' };
  });
  ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: ws.columns.length } };
  header(ws);

  // Groups
  const gs = wb.addWorksheet('Failure groups');
  gs.columns = [
    { header: 'Group', key: 'g', width: 12 },
    { header: 'Count', key: 'c', width: 8 },
    { header: 'Category', key: 'cat', width: 26 },
    { header: 'Representative error', key: 'm', width: 90 },
    { header: 'Signature', key: 's', width: 60 },
  ];
  for (const g of report.groups) gs.addRow({ g: g.groupId, c: g.count, cat: g.category, m: cell(g.sampleMessage), s: cell(g.signature) });
  header(gs);

  // Flaky
  const fl = wb.addWorksheet('Flaky tests');
  fl.columns = [
    { header: 'Test', key: 't', width: 60 },
    { header: 'Project', key: 'p', width: 14 },
    { header: 'Attempts', key: 'a', width: 10 },
    { header: 'Errors before passing', key: 'e', width: 90 },
  ];
  for (const f of report.flakyTests) fl.addRow({ t: f.titlePath.join(' › '), p: f.projectName, a: f.attempts, e: cell(f.failedAttemptErrors.join('\n')) });
  header(fl);

  await fs.promises.mkdir(outputDir, { recursive: true });
  const file = path.join(outputDir, EXCEL_REPORT_FILE);
  await wb.xlsx.writeFile(file);
  return file;
}
