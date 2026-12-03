import * as fs from 'node:fs';
import * as path from 'node:path';
import type { AIReport } from '../models/ReportingModels';

export const JSON_REPORT_FILE = 'ai-analysis.json';

export async function writeJSONReport(report: AIReport, outputDir: string): Promise<string> {
  const file = path.join(outputDir, JSON_REPORT_FILE);
  await fs.promises.mkdir(outputDir, { recursive: true });
  const tmp = `${file}.tmp-${process.pid}`;
  await fs.promises.writeFile(tmp, JSON.stringify(report, null, 2), 'utf8');
  await fs.promises.rename(tmp, file);
  return file;
}
