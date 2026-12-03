import * as fs from 'node:fs';
import * as path from 'node:path';
import { randomUUID } from 'node:crypto';
import type { AnalysisRecord } from '../../models/ReportingModels';
import { renderAnalysisHtmlDocument } from '../../generators/render';

export interface AllureTarget {
  record: AnalysisRecord;
  /** Test title (Allure result "name"). */
  name: string;
  /** Start time (ms since epoch) of the analyzed attempt — allure-playwright writes this as result.start. */
  startMs: number;
}

export interface AllureEnrichResult {
  resultsDir: string;
  attached: number;
  unmatched: string[];
  skipped?: string;
}

interface AllureResultFile {
  uuid?: string;
  name?: string;
  start?: number;
  attachments?: { name: string; source: string; type: string }[];
}

/**
 * Adds the analysis as an HTML attachment to the matching Allure test result in allure-results,
 * using the documented results format ({uuid}-result.json + {uuid}-attachment.ext files).
 *
 * Safety:
 * - Only appends an entry to the result's top-level `attachments` array; nothing else changes.
 * - Matches by exact name + start timestamp, so identical titles and retries map to the right result.
 * - Writes atomically (temp file + rename) and skips results that already have the attachment.
 * - Any problem is reported, never thrown.
 */
export async function enrichAllureResults(resultsDir: string, targets: AllureTarget[], attachmentName: string): Promise<AllureEnrichResult> {
  const out: AllureEnrichResult = { resultsDir, attached: 0, unmatched: [] };
  if (!targets.length) return out;
  let files: string[];
  try {
    files = (await fs.promises.readdir(resultsDir)).filter(f => f.endsWith('-result.json'));
  } catch {
    out.skipped = `allure results directory not found: ${resultsDir}`;
    return out;
  }

  const index = new Map<string, { file: string; data: AllureResultFile }>();
  for (const f of files) {
    const full = path.join(resultsDir, f);
    try {
      const data = JSON.parse(await fs.promises.readFile(full, 'utf8')) as AllureResultFile;
      if (typeof data.start === 'number' && typeof data.name === 'string') index.set(`${data.name}\u0000${data.start}`, { file: full, data });
    } catch {
      /* not ours to fix */
    }
  }

  for (const t of targets) {
    const hit = index.get(`${t.name}\u0000${t.startMs}`);
    if (!hit) {
      out.unmatched.push(t.record.key);
      continue;
    }
    const attachments = Array.isArray(hit.data.attachments) ? hit.data.attachments : [];
    if (attachments.some(a => a.name === attachmentName)) continue;
    const source = `${randomUUID()}-attachment.html`;
    try {
      await fs.promises.writeFile(path.join(resultsDir, source), renderAnalysisHtmlDocument(t.record), 'utf8');
      const updated = { ...hit.data, attachments: [...attachments, { name: attachmentName, source, type: 'text/html' }] };
      const tmp = `${hit.file}.tmp-${process.pid}`;
      await fs.promises.writeFile(tmp, JSON.stringify(updated), 'utf8');
      await fs.promises.rename(tmp, hit.file);
      out.attached++;
    } catch (e) {
      out.unmatched.push(`${t.record.key} (${(e as Error).message})`);
    }
  }
  return out;
}
