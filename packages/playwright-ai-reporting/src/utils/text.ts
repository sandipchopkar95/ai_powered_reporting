import { createHash } from 'node:crypto';

// eslint-disable-next-line no-control-regex
const ANSI = /[\u001b\u009b][[\]()#;?]*(?:(?:(?:[a-zA-Z\d]*(?:;[a-zA-Z\d]*)*)?\u0007)|(?:(?:\d{1,4}(?:;\d{0,4})*)?[\dA-PRZcf-ntqry=><~]))/g;

export function stripAnsi(s: string | undefined): string {
  return (s ?? '').replace(ANSI, '');
}

export function truncate(s: string, max: number): string {
  if (s.length <= max) return s;
  return s.slice(0, Math.max(0, max - 30)) + `\n…[truncated ${s.length - max + 30} chars]`;
}

export function shortHash(s: string, len = 10): string {
  return createHash('sha256').update(s).digest('hex').slice(0, len);
}

export function escapeHtml(s: unknown): string {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** Keep the first N stack frames that are not from node_modules/node internals (plus the message lines). */
export function trimStack(stack: string | undefined, maxFrames = 8): string | undefined {
  if (!stack) return undefined;
  const lines = stripAnsi(stack).split('\n');
  const out: string[] = [];
  let frames = 0;
  for (const line of lines) {
    const isFrame = /^\s+at\s/.test(line);
    if (!isFrame) {
      if (frames === 0) out.push(line);
      continue;
    }
    if (/node_modules|node:internal|\(internal\//.test(line)) continue;
    if (frames++ < maxFrames) out.push(line);
  }
  return out.join('\n').trim() || undefined;
}

export function sanitizeFileName(s: string, max = 80): string {
  return s.replace(/[^a-z0-9._-]+/gi, '_').replace(/_+/g, '_').slice(0, max) || 'file';
}
