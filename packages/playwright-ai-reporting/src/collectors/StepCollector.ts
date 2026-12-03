import type { TestStep, TestResult } from '@playwright/test/reporter';
import type { CollectedError, CollectedStep } from '../models/FailureModels';
import { stripAnsi } from '../utils/text';

/** Step categories worth showing (fixture/attach internals are skipped unless they failed). */
const KEEP = new Set(['test.step', 'expect', 'pw:api', 'hook']);

export function toCollectedError(e: { message?: string; stack?: string; snippet?: string; value?: string; location?: { file: string; line: number; column: number } } | undefined): CollectedError | undefined {
  if (!e) return undefined;
  const message = stripAnsi(e.message ?? e.value ?? '').trim();
  if (!message && !e.stack) return undefined;
  return {
    message: message || stripAnsi(e.stack?.split('\n')[0] ?? 'Unknown error'),
    stack: e.stack ? stripAnsi(e.stack) : undefined,
    snippet: e.snippet ? stripAnsi(e.snippet) : undefined,
    value: e.value ? stripAnsi(e.value) : undefined,
    location: e.location ? { file: e.location.file, line: e.location.line, column: e.location.column } : undefined,
  };
}

/**
 * Flattens the step tree of one attempt (pre-order) and marks the failure point:
 * the deepest, last step that carries an error.
 */
export function collectSteps(result: Pick<TestResult, 'steps' | 'startTime'>, maxSteps = 200): CollectedStep[] {
  const out: CollectedStep[] = [];
  const start = result.startTime instanceof Date ? result.startTime.getTime() : Date.now();

  const visit = (step: TestStep, depth: number) => {
    if (out.length >= maxSteps) return;
    const hasError = !!step.error;
    if (KEEP.has(step.category) || hasError) {
      out.push({
        title: stripAnsi(step.title),
        category: step.category,
        depth,
        durationMs: Math.max(0, step.duration),
        startOffsetMs: Math.max(0, step.startTime.getTime() - start),
        error: toCollectedError(step.error),
        location: step.location ? { file: step.location.file, line: step.location.line, column: step.location.column } : undefined,
      });
    }
    for (const child of step.steps ?? []) visit(child, KEEP.has(step.category) || hasError ? depth + 1 : depth);
  };
  for (const s of result.steps ?? []) visit(s, 0);

  // Failure point: the deepest step with an error; ties -> the last one.
  let idx = -1;
  for (let i = 0; i < out.length; i++) {
    const s = out[i]!;
    if (s.error && (idx === -1 || s.depth >= out[idx]!.depth)) idx = i;
  }
  if (idx >= 0) out[idx]!.isFailurePoint = true;
  return out;
}
