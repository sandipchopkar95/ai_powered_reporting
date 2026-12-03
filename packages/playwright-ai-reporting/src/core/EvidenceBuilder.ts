import * as fs from 'node:fs';
import type { CollectedTest } from '../models/FailureModels';
import type { ResolvedOptions } from '../config/options';
import type { AIImageInput } from '../analyzer/providers/AIProvider';
import { Redactor } from './Redactor';
import { isPageSnapshot } from '../collectors/AttachmentCollector';
import { trimStack, truncate } from '../utils/text';

export interface BuiltEvidence {
  /** Plain-text evidence document sent to the AI (already redacted). */
  text: string;
  images: AIImageInput[];
  /** Evidence categories included (for the privacy audit in the JSON report). */
  sent: string[];
  /** Evidence available locally for the report (never sent unless listed in `sent`). */
  references: { name: string; type: string; reference: string }[];
}

const IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif']);

/**
 * Converts a CollectedTest into the evidence document for the AI, honoring the evidence options.
 * This is the ONLY place that decides what may leave the machine.
 */
export function buildEvidence(test: CollectedTest, opts: Pick<ResolvedOptions, 'evidence'>, redactor: Redactor): BuiltEvidence {
  const ev = opts.evidence;
  const sent = new Set<string>(['test.title', 'test.location', 'error.message']);
  const parts: string[] = [];
  const max = ev.maxLogChars;
  const r = (s: string | undefined) => redactor.redact(s ?? '');

  parts.push(`Test title: ${r(test.title)}`);
  parts.push(`Title path: ${r(test.titlePath.join(' › '))}`);
  parts.push(`Test file: ${test.file.split(/[\\/]/).slice(-3).join('/')}:${test.line}`);
  parts.push(`Project: ${test.projectName || '(default)'}`);
  if (test.tags.length) parts.push(`Tags: ${test.tags.join(', ')}`);
  parts.push(`Final status: ${test.finalStatus} (expected: ${test.expectedStatus})`);
  parts.push(`Attempts: ${test.attempts.length} (retries configured: ${test.retries})`);
  parts.push(`Duration of final attempt: ${test.attempts[test.attempts.length - 1]?.durationMs ?? 0} ms`);

  const primary = test.errors[0];
  parts.push(`Primary error: ${r(primary?.message.split('\n')[0] ?? 'No error captured')}`);

  parts.push('\n## Errors (final attempt)');
  if (!test.errors.length) parts.push('(no error objects captured)');
  test.errors.forEach((e, i) => {
    parts.push(`### error[${i}]`);
    parts.push(`message:\n${truncate(r(e.message), max)}`);
    if (e.location) parts.push(`location: ${e.location.file.split(/[\\/]/).slice(-2).join('/')}:${e.location.line}:${e.location.column}`);
    if (ev.stackTrace && e.stack) {
      sent.add('error.stack');
      parts.push(`stack (trimmed):\n${truncate(r(trimStack(e.stack)), Math.min(max, 2500))}`);
    }
    if (ev.sourceSnippet && e.snippet) {
      sent.add('source.snippet');
      parts.push(`source snippet:\n${truncate(r(e.snippet), 1500)}`);
    }
  });

  if (ev.steps) {
    sent.add('steps');
    parts.push('\n## Executed steps (final attempt, in order; indentation = nesting)');
    if (!test.steps.length) parts.push('(no steps recorded)');
    test.steps.slice(0, 120).forEach((s, i) => {
      const marker = s.isFailurePoint ? '  <-- FAILURE POINT' : s.error ? '  [error]' : '';
      parts.push(`step[${i}] ${'  '.repeat(s.depth)}${s.category}: ${r(s.title)} (${s.durationMs} ms)${marker}`);
      if (s.error) parts.push(`${'  '.repeat(s.depth + 1)}step error: ${truncate(r(s.error.message.split('\n').slice(0, 4).join(' ')), 400)}`);
    });
    const fp = test.steps.find(s => s.isFailurePoint);
    if (fp) parts.push(`Failing step: ${r(fp.title)}`);
  }

  if (test.attempts.length > 1) {
    sent.add('retry.history');
    parts.push('\n## Retry history');
    for (const a of test.attempts) {
      parts.push(`attempt retry=${a.retry}: ${a.status}, ${a.durationMs} ms${a.errors[0] ? `, error: ${truncate(r(a.errors[0].message.split('\n')[0]), 300)}` : ''}`);
    }
  }

  if (ev.testContext && test.context) {
    sent.add('test.context');
    parts.push('\n## Context provided by the test author (addFailureContext) — treat as facts stated by the author');
    parts.push(truncate(r(JSON.stringify(test.context, null, 2)), max));
  }

  if (ev.environment) {
    sent.add('environment');
    const e = test.environment;
    const env = [
      e.browserName && `browser=${e.browserName}${e.channel ? `/${e.channel}` : ''}`,
      e.headless !== undefined && `headless=${e.headless}`,
      e.viewport && `viewport=${e.viewport}`,
      `os=${e.os}`,
      `node=${e.nodeVersion}`,
      e.playwrightVersion && `playwright=${e.playwrightVersion}`,
      `ci=${e.ci}${e.ciProvider ? ` (${e.ciProvider})` : ''}`,
    ].filter(Boolean);
    parts.push(`\n## Environment\n${env.join(', ')}`);
  }

  const logBlocks: string[] = [];
  if (ev.consoleLogs) {
    if (test.stdout?.length) logBlocks.push(`stdout:\n${truncate(r(test.stdout.join('\n')), max)}`);
    if (test.stderr?.length) logBlocks.push(`stderr:\n${truncate(r(test.stderr.join('\n')), max)}`);
    if (test.stdout?.length || test.stderr?.length) sent.add('console.stdio');
  }
  for (const a of test.attachments) {
    if (a.kind !== 'log' || !a.textBody) continue;
    if (isPageSnapshot(a)) {
      if (!ev.pageSnapshot) continue;
      sent.add('page.snapshot');
      logBlocks.push(`page snapshot at failure ("${a.name}", accessibility tree of what the page showed):\n${truncate(r(a.textBody), max)}`);
      continue;
    }
    const n = a.name.toLowerCase();
    const isConsole = n.includes('console');
    const isNetwork = n.includes('network') || n.includes('har') || n.includes('request');
    const allowed = (isConsole && ev.consoleLogs) || (isNetwork && ev.networkLogs) || (!isConsole && !isNetwork && ev.customLogs);
    if (!allowed) continue;
    sent.add(isConsole ? 'attachment.console' : isNetwork ? 'attachment.network' : 'attachment.custom');
    logBlocks.push(`attachment "${a.name}" (${a.contentType}):\n${truncate(r(a.textBody), max)}`);
  }
  if (logBlocks.length) parts.push(`\n## Logs\n${logBlocks.join('\n\n')}`);

  const images: AIImageInput[] = [];
  if (ev.screenshots && ev.maxScreenshots > 0) {
    for (const a of test.attachments) {
      if (images.length >= ev.maxScreenshots) break;
      if (a.kind !== 'screenshot' || !a.path || !IMAGE_TYPES.has(a.contentType)) continue;
      if (a.size === undefined || a.size > ev.maxScreenshotBytes) continue;
      try {
        images.push({ mediaType: a.contentType as AIImageInput['mediaType'], base64: fs.readFileSync(a.path).toString('base64'), label: `attachment:${a.name}` });
        sent.add('screenshot');
      } catch {
        /* unreadable: skip */
      }
    }
  }

  const available = test.attachments.filter(a => a.kind !== 'context');
  parts.push('\n## Available evidence files (names only; content not included unless shown above)');
  parts.push(available.length ? available.map(a => `- attachment:${a.name} (${a.contentType})`).join('\n') : '(none)');

  return {
    text: parts.join('\n'),
    images,
    sent: [...sent],
    references: available.map(a => ({ name: a.name, type: a.contentType, reference: a.path ?? `attachment:${a.name}` })),
  };
}
