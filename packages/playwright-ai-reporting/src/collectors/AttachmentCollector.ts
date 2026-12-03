import * as fs from 'node:fs';
import type { TestResult } from '@playwright/test/reporter';
import type { CollectedAttachment } from '../models/FailureModels';

const MAX_INLINE_TEXT = 64 * 1024;

/** Playwright's page snapshot saved on failure ("error-context": the page's accessibility tree, as markdown). */
export function isPageSnapshot(a: Pick<CollectedAttachment, 'name'>): boolean {
  return a.name === 'error-context';
}

export function classifyAttachment(name: string, contentType: string): CollectedAttachment['kind'] {
  const n = name.toLowerCase();
  if (contentType.startsWith('image/')) return 'screenshot';
  if (contentType.startsWith('video/')) return 'video';
  if (n === 'trace' || contentType === 'application/zip' && n.includes('trace')) return 'trace';
  if (n.includes('ai-failure-context')) return 'context';
  if (contentType.startsWith('text/') || contentType.includes('json')) return 'log';
  return 'other';
}

/**
 * Collects attachment metadata for one attempt. Small text bodies are kept inline so logs can be
 * offered to the AI later — whether they are actually SENT is decided by EvidenceBuilder per the
 * evidence options. Binary files are never read here.
 */
export function collectAttachments(result: Pick<TestResult, 'attachments'>, skipNames: string[] = []): CollectedAttachment[] {
  const out: CollectedAttachment[] = [];
  for (const a of result.attachments ?? []) {
    if (skipNames.includes(a.name)) continue;
    const kind = classifyAttachment(a.name, a.contentType);
    const item: CollectedAttachment = { name: a.name, contentType: a.contentType, path: a.path, kind };
    if (a.body) item.size = a.body.length;
    else if (a.path) {
      try {
        item.size = fs.statSync(a.path).size;
      } catch {
        /* file may be gone (e.g. trace cleanup) */
      }
    }
    if (kind === 'log') {
      if (a.body && a.body.length <= MAX_INLINE_TEXT) item.textBody = a.body.toString('utf8');
      else if (a.path && item.size !== undefined && item.size <= MAX_INLINE_TEXT) {
        try {
          item.textBody = fs.readFileSync(a.path, 'utf8');
        } catch {
          /* ignore */
        }
      }
    }
    out.push(item);
  }
  return out;
}
