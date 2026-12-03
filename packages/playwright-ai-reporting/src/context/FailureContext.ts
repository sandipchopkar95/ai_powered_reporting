import type { TestInfo } from '@playwright/test';
import type { FailureContext } from '../models/FailureModels';

export const CONTEXT_ANNOTATION = 'ai-failure-context';

/**
 * Optionally enrich the AI analysis of a test with business context (feature, action, expected/actual).
 * Purely additive: tests that never call this still get full analysis.
 *
 * Stored as a Playwright annotation (type "ai-failure-context"), so it is synchronous, works in
 * every Playwright version >= 1.40 and is visible in reporters that show annotations.
 * Calling it several times in one test merges the objects (later keys win).
 *
 * @example
 * addFailureContext(test.info(), {
 *   feature: 'Product Customization',
 *   action: 'Switch Decoration Method',
 *   expected: 'Previously applied effects should reset',
 * });
 */
export function addFailureContext(testInfo: Pick<TestInfo, 'annotations'>, context: FailureContext): void {
  if (!testInfo || !Array.isArray(testInfo.annotations)) {
    throw new TypeError('addFailureContext(testInfo, context): pass test.info() as the first argument');
  }
  if (!context || typeof context !== 'object') return;
  let description: string;
  try {
    description = JSON.stringify(context);
  } catch {
    description = JSON.stringify({ notes: String(context) });
  }
  testInfo.annotations.push({ type: CONTEXT_ANNOTATION, description });
}

/** Merge all ai-failure-context annotations into one object (used by the reporter). */
export function readFailureContext(annotations: ReadonlyArray<{ type: string; description?: string }>): FailureContext | undefined {
  let merged: FailureContext | undefined;
  for (const a of annotations) {
    if (a.type !== CONTEXT_ANNOTATION || !a.description) continue;
    try {
      const parsed = JSON.parse(a.description);
      if (parsed && typeof parsed === 'object') merged = { ...(merged ?? {}), ...parsed };
    } catch {
      merged = { ...(merged ?? {}), notes: a.description };
    }
  }
  return merged;
}
