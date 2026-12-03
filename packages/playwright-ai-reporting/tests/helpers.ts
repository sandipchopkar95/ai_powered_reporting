import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import type { FullConfig, FullResult, Suite, TestCase, TestResult, TestStep } from '@playwright/test/reporter';
import type { CollectedTest } from '../src/models/FailureModels';

export function tmpDir(prefix = 'aiwr-'): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

let seq = 0;
const T0 = new Date('2026-12-01T10:00:00.000Z').getTime();

export interface FakeResultSpec {
  status: TestResult['status'];
  error?: string;
  steps?: Partial<TestStep>[];
  attachments?: TestResult['attachments'];
}

export function fakeStep(title: string, category = 'test.step', error?: string, children: Partial<TestStep>[] = []): Partial<TestStep> {
  return { title, category, duration: 10, startTime: new Date(T0 + 5), error: error ? { message: error } : undefined, steps: children as TestStep[] };
}

export function fakeTest(opts: {
  title: string;
  file?: string;
  project?: string;
  retries?: number;
  expectedStatus?: TestResult['status'];
  results: FakeResultSpec[];
  annotations?: { type: string; description?: string }[];
  id?: string;
}): TestCase {
  const id = opts.id ?? `id-${++seq}`;
  const file = opts.file ?? '/repo/tests/example.spec.ts';
  const project = opts.project ?? 'chromium';
  const expectedStatus = opts.expectedStatus ?? 'passed';
  const results: TestResult[] = opts.results.map((r, i) => ({
    retry: i,
    status: r.status,
    duration: 100 + i,
    startTime: new Date(T0 + seq * 10_000 + i * 1000),
    errors: r.error ? [{ message: r.error, stack: `Error: ${r.error}\n    at /repo/tests/example.spec.ts:12:5\n    at /repo/node_modules/x/y.js:1:1` }] : [],
    error: r.error ? { message: r.error } : undefined,
    attachments: r.attachments ?? [],
    steps: (r.steps ?? []).map(s => ({ steps: [], duration: 10, startTime: new Date(T0), ...s })) as TestStep[],
    stdout: [],
    stderr: [],
    workerIndex: 0,
    parallelIndex: 0,
    annotations: [],
  }) as unknown as TestResult);

  const test = {
    id,
    title: opts.title,
    location: { file, line: 10, column: 3 },
    retries: opts.retries ?? 0,
    expectedStatus,
    annotations: opts.annotations ?? [],
    tags: [],
    results,
    parent: { project: () => ({ name: project, use: { browserName: 'chromium', headless: true } }) },
    titlePath: () => ['', project, path.basename(file), opts.title],
    outcome(): 'expected' | 'unexpected' | 'flaky' | 'skipped' {
      const statuses = results.map(r => r.status);
      if (!statuses.length || statuses.every(s => s === 'skipped')) return 'skipped';
      const last = statuses[statuses.length - 1];
      if (last === expectedStatus) return statuses.some(s => s !== expectedStatus && s !== 'skipped') ? 'flaky' : 'expected';
      return 'unexpected';
    },
  };
  return test as unknown as TestCase;
}

export function fakeSuite(tests: TestCase[]): Suite {
  return { allTests: () => tests } as unknown as Suite;
}

export function fakeConfig(reporter: unknown[] = []): FullConfig {
  return { version: '1.65.2', workers: 2, reporter, rootDir: '/repo', projects: [] } as unknown as FullConfig;
}

export const fullResult = (status: FullResult['status'] = 'failed'): FullResult =>
  ({ status, duration: 1234, startTime: new Date(T0) }) as FullResult;

export function collected(over: Partial<CollectedTest> = {}): CollectedTest {
  return {
    testId: 't1',
    title: 'adds item to cart',
    titlePath: ['chromium', 'cart.spec.ts', 'Cart', 'adds item to cart'],
    file: '/repo/tests/cart.spec.ts',
    line: 10,
    column: 3,
    projectName: 'chromium',
    tags: [],
    annotations: [],
    outcome: 'unexpected',
    finalStatus: 'failed',
    expectedStatus: 'passed',
    retries: 0,
    attempts: [{ retry: 0, status: 'failed', durationMs: 100, startTime: new Date(T0).toISOString(), errors: [], workerIndex: 0, parallelIndex: 0 }],
    steps: [],
    errors: [{ message: 'expect(locator).toHaveText(expected) failed\n\nExpected string: "2"\nReceived string: "1"\nTimeout: 5000ms' }],
    attachments: [],
    durationMs: 100,
    environment: { os: 'test', nodeVersion: 'v24', ci: false },
    ...over,
  };
}

/** Drive a reporter through a fake run: onBegin, onTestEnd for every result, onEnd, onExit. */
export async function runReporter(
  reporter: { onBegin?: Function; onTestEnd?: Function; onEnd?: Function; onExit?: Function },
  tests: TestCase[],
  config: FullConfig = fakeConfig(),
  result: FullResult = fullResult(),
): Promise<unknown> {
  reporter.onBegin?.call(reporter, config, fakeSuite(tests));
  for (const t of tests) for (const r of t.results) reporter.onTestEnd?.call(reporter, t, r);
  const ret = await reporter.onEnd?.call(reporter, result);
  await reporter.onExit?.call(reporter);
  return ret;
}
