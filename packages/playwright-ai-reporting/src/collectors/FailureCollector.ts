import * as os from 'node:os';
import type { FullConfig, FullProject, TestCase, TestResult } from '@playwright/test/reporter';
import type { CollectedAttempt, CollectedEnvironment, CollectedTest, TestOutcome } from '../models/FailureModels';
import { readFailureContext } from '../context/FailureContext';
import { collectSteps, toCollectedError } from './StepCollector';
import { collectAttachments } from './AttachmentCollector';
import { stripAnsi } from '../utils/text';
import { isCI } from '../config/options';

export function ciProvider(env: NodeJS.ProcessEnv = process.env): string | undefined {
  if (env.GITHUB_ACTIONS) return 'GitHub Actions';
  if (env.TF_BUILD) return 'Azure Pipelines';
  if (env.GITLAB_CI) return 'GitLab CI';
  if (env.JENKINS_URL) return 'Jenkins';
  if (env.BUILDKITE) return 'Buildkite';
  if (env.CIRCLECI) return 'CircleCI';
  if (env.BITBUCKET_BUILD_NUMBER) return 'Bitbucket Pipelines';
  return isCI(env) ? 'CI' : undefined;
}

export function collectEnvironment(config: FullConfig | undefined, project: FullProject | undefined): CollectedEnvironment {
  const use = (project?.use ?? {}) as Record<string, unknown>;
  const viewport = use.viewport as { width: number; height: number } | null | undefined;
  return {
    os: `${os.type()} ${os.release()} (${os.arch()})`,
    nodeVersion: process.version,
    playwrightVersion: config?.version,
    ci: isCI(),
    ciProvider: ciProvider(),
    browserName: typeof use.browserName === 'string' ? use.browserName : (use.defaultBrowserType as string | undefined),
    channel: typeof use.channel === 'string' ? use.channel : undefined,
    headless: typeof use.headless === 'boolean' ? use.headless : undefined,
    viewport: viewport ? `${viewport.width}x${viewport.height}` : undefined,
    baseURL: typeof use.baseURL === 'string' ? use.baseURL : undefined,
    workers: config?.workers,
  };
}

function lines(chunks: (string | Buffer)[] | undefined, max = 200): string[] | undefined {
  if (!chunks?.length) return undefined;
  const out: string[] = [];
  for (const c of chunks) {
    for (const l of stripAnsi(typeof c === 'string' ? c : c.toString('utf8')).split('\n')) {
      if (l.trim()) out.push(l);
      if (out.length >= max) return out;
    }
  }
  return out;
}

export function toAttempt(r: TestResult): CollectedAttempt {
  return {
    retry: r.retry,
    status: r.status,
    durationMs: r.duration,
    startTime: r.startTime.toISOString(),
    errors: (r.errors ?? []).map(toCollectedError).filter((e): e is NonNullable<typeof e> => !!e),
    workerIndex: r.workerIndex,
    parallelIndex: r.parallelIndex,
  };
}

/** Builds the CollectedTest for a TestCase using its final (last) result. */
export function collectTest(
  test: TestCase,
  config: FullConfig | undefined,
  options: { skipAttachmentNames?: string[]; result?: TestResult } = {},
): CollectedTest {
  const results = test.results;
  const final = options.result ?? results[results.length - 1];
  const project = test.parent?.project();
  const titlePath = test.titlePath().filter(Boolean);
  const runtimeAnnotations = (final as { annotations?: { type: string; description?: string }[] } | undefined)?.annotations ?? [];
  const annotations = [...test.annotations, ...runtimeAnnotations.filter(a => !test.annotations.some(b => b.type === a.type && b.description === a.description))];
  const errors = (final?.errors ?? (final?.error ? [final.error] : []))
    .map(toCollectedError)
    .filter((e): e is NonNullable<typeof e> => !!e);

  return {
    testId: test.id,
    title: test.title,
    titlePath,
    file: test.location.file,
    line: test.location.line,
    column: test.location.column,
    projectName: project?.name ?? '',
    tags: (test as { tags?: string[] }).tags ?? [],
    annotations: annotations.map(a => ({ type: a.type, description: a.description })),
    outcome: test.outcome() as TestOutcome,
    finalStatus: final?.status ?? 'skipped',
    expectedStatus: test.expectedStatus,
    retries: test.retries,
    attempts: results.map(toAttempt),
    steps: final ? collectSteps(final) : [],
    errors,
    attachments: final ? collectAttachments(final, options.skipAttachmentNames) : [],
    durationMs: results.reduce((sum, r) => sum + r.duration, 0),
    context: readFailureContext(annotations),
    environment: collectEnvironment(config, project),
    stdout: final ? lines(final.stdout) : undefined,
    stderr: final ? lines(final.stderr) : undefined,
  };
}
