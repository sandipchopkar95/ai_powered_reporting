import type { TestCase, TestResult } from '@playwright/test/reporter';

/**
 * Retry semantics, following Playwright's own outcome rules:
 * - A test that fails then passes on retry is "flaky" — counted, never analyzed as a failure.
 * - A test that fails on every attempt is "unexpected" — only its LAST attempt is analyzed;
 *   earlier attempts are kept as history.
 * - test.fail() tests that fail are "expected" — not failures.
 */

/**
 * Called from onTestEnd: is this result the final attempt of a failing test, so analysis can
 * start early (in parallel with the rest of the run)?
 * Conservative: if unsure, returns false and onEnd will pick the test up via outcome().
 */
export function isFinalFailedAttempt(test: TestCase, result: TestResult): boolean {
  if (result.status === 'skipped' || result.status === 'interrupted') return false;
  if (result.status === test.expectedStatus) return false;
  return result.retry >= test.retries;
}

/** In onEnd: tests whose final outcome is a real failure. */
export function isFinalFailure(test: TestCase): boolean {
  return test.outcome() === 'unexpected' && test.results.length > 0 && test.results[test.results.length - 1]!.status !== 'skipped';
}

export function isFlaky(test: TestCase): boolean {
  return test.outcome() === 'flaky';
}

/** Association key used across all integrations. Includes the retry so a key always names one exact result. */
export function resultKey(testId: string, retry: number): string {
  return `${testId}#${retry}`;
}
