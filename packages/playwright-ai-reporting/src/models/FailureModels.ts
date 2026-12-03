/**
 * Data collected from Playwright about one test and its attempts.
 * Everything here is a *fact* taken from the Playwright reporter API — nothing is AI-generated.
 */

export type TestStatus = 'passed' | 'failed' | 'timedOut' | 'skipped' | 'interrupted';
export type TestOutcome = 'expected' | 'unexpected' | 'flaky' | 'skipped';

export interface CollectedLocation {
  file: string;
  line: number;
  column: number;
}

export interface CollectedError {
  message: string;
  stack?: string;
  /** Code snippet Playwright attaches to the error (only kept when evidence.sourceSnippet is enabled). */
  snippet?: string;
  location?: CollectedLocation;
  /** The assertion value Playwright reports for expect() failures, when present. */
  value?: string;
}

export interface CollectedStep {
  title: string;
  category: string;
  /** Nesting depth (0 = top level). */
  depth: number;
  durationMs: number;
  /** Offset from test start, ms. */
  startOffsetMs: number;
  error?: CollectedError;
  location?: CollectedLocation;
  /** True for the deepest step that carries the failure. */
  isFailurePoint?: boolean;
}

export interface CollectedAttachment {
  name: string;
  contentType: string;
  /** Absolute path on disk, if the attachment was file based. */
  path?: string;
  /** Size in bytes if known. */
  size?: number;
  /** Inline text body for small text attachments (console logs, custom logs). */
  textBody?: string;
  kind: 'screenshot' | 'video' | 'trace' | 'log' | 'context' | 'other';
}

export interface CollectedAttempt {
  retry: number;
  status: TestStatus;
  durationMs: number;
  startTime: string;
  errors: CollectedError[];
  workerIndex: number;
  parallelIndex: number;
}

/** User-supplied context recorded with addFailureContext(). */
export interface FailureContext {
  feature?: string;
  action?: string;
  expected?: string;
  actual?: string;
  testData?: Record<string, unknown>;
  notes?: string;
  [key: string]: unknown;
}

export interface CollectedEnvironment {
  os: string;
  nodeVersion: string;
  playwrightVersion?: string;
  ci: boolean;
  ciProvider?: string;
  browserName?: string;
  channel?: string;
  headless?: boolean;
  viewport?: string;
  baseURL?: string;
  workers?: number;
}

export interface CollectedTest {
  /**
   * Stable identifier: Playwright's TestCase.id (file + title + project), unique per run
   * even when two tests share a title.
   */
  testId: string;
  title: string;
  /** Full title path, e.g. ["chromium", "cart.spec.ts", "Cart", "adds item"]. */
  titlePath: string[];
  file: string;
  line: number;
  column: number;
  projectName: string;
  tags: string[];
  annotations: { type: string; description?: string }[];
  outcome: TestOutcome;
  /** Status of the final attempt. */
  finalStatus: TestStatus;
  expectedStatus: TestStatus;
  retries: number;
  /** All attempts, in order. */
  attempts: CollectedAttempt[];
  /** Steps of the final attempt. */
  steps: CollectedStep[];
  /** Errors of the final attempt. */
  errors: CollectedError[];
  attachments: CollectedAttachment[];
  durationMs: number;
  context?: FailureContext;
  environment: CollectedEnvironment;
  /** Console / stdout / stderr lines, only when evidence.consoleLogs is enabled. */
  stdout?: string[];
  stderr?: string[];
}
