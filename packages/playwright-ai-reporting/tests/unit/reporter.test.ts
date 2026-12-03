import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { AIReportingReporter } from '../../src/reporter/AIReportingReporter';
import { MockProvider } from '../../src/analyzer/providers/MockProvider';
import { getAIAnalysis, getAIReport, loadAIReport, onAIAnalysisReady } from '../../src/integrations/custom/api';
import { checkReporterSetup } from '../../src/integrations/playwright/inResults';
import { fakeConfig, fakeStep, fakeTest, fullResult, runReporter, tmpDir } from '../helpers';

let warn: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

const ASSERT = 'expect(locator).toHaveText(expected) failed\n\nExpected string: "2"\nReceived string: "1"';

function scenario() {
  return {
    passed: fakeTest({ title: 'passes', results: [{ status: 'passed' }] }),
    failedAll: fakeTest({
      title: 'checkout total',
      retries: 2,
      results: [
        { status: 'failed', error: 'attempt 0 error' },
        { status: 'failed', error: 'attempt 1 error' },
        { status: 'failed', error: ASSERT, steps: [fakeStep('Open cart'), fakeStep('Check total', 'test.step', ASSERT, [fakeStep('expect toHaveText', 'expect', ASSERT)])] },
      ],
    }),
    flaky: fakeTest({ title: 'flaky search', retries: 2, results: [{ status: 'failed', error: 'Timeout 5000ms exceeded' }, { status: 'passed' }] }),
    skipped: fakeTest({ title: 'skipped one', results: [{ status: 'skipped' }] }),
    expectedFail: fakeTest({ title: 'known bug', expectedStatus: 'failed', results: [{ status: 'failed', error: 'known' }] }),
    // Two tests with the SAME title in different files/projects
    dupA: fakeTest({ title: 'same title', file: '/repo/tests/a.spec.ts', results: [{ status: 'failed', error: 'error in A' }] }),
    dupB: fakeTest({ title: 'same title', file: '/repo/tests/b.spec.ts', project: 'firefox', results: [{ status: 'timedOut', error: 'Test timeout of 30000ms exceeded.' }] }),
  };
}

describe('AIReportingReporter', () => {
  it('analyzes only final failures, counts flaky, never changes the run status', async () => {
    const out = tmpDir();
    const provider = new MockProvider();
    const s = scenario();
    const tests = Object.values(s);
    const reporter = new AIReportingReporter({ providerInstance: provider, outputDir: out, embed: { allure: false } });
    const ret = await runReporter(reporter, tests);

    expect(ret).toBeUndefined(); // onEnd must not override status
    expect(provider.calls).toHaveLength(3); // failedAll (final attempt only) + dupA + dupB

    const report = loadAIReport(out);
    expect(report.stats).toMatchObject({ total: 7, passed: 2, failed: 3, flaky: 1, skipped: 1, expectedFailures: 1 });
    expect(report.flakyTests.map(f => f.title)).toEqual(['flaky search']);
    expect(report.failures.map(f => f.key).sort()).toEqual([`${s.dupA.id}#0`, `${s.dupB.id}#0`, `${s.failedAll.id}#2`].sort());
    // The analyzed attempt is the last one, earlier attempts are kept as history in the prompt
    const prompt = provider.calls.find(c => c.prompt.includes('checkout total'))!.prompt;
    expect(prompt).toContain('attempt retry=0: failed');
    expect(prompt).toContain('Failing step: expect toHaveText');
  });

  it('associates analysis with the right test when titles are identical', async () => {
    const out = tmpDir();
    const s = scenario();
    await runReporter(new AIReportingReporter({ provider: 'mock', outputDir: out, embed: { allure: false } }), [s.dupA, s.dupB]);
    const a = getAIAnalysis(s.dupA)!;
    const b = getAIAnalysis(s.dupB)!;
    expect(a.analysis.failureDetails.errorMessage).toBe('error in A');
    expect(b.analysis.failureDetails.errorMessage).toContain('Test timeout');
    expect(b.projectName).toBe('firefox');
  });

  it('embeds markdown + HTML attachments into the final result only (append-only)', async () => {
    const out = tmpDir();
    const s = scenario();
    const existing = { name: 'screenshot', contentType: 'image/png', path: '/x.png' };
    s.failedAll.results[2]!.attachments.push(existing);
    await runReporter(new AIReportingReporter({ provider: 'mock', outputDir: out, embed: { allure: false } }), [s.failedAll, s.flaky], fakeConfig([['playwright-ai-reporting'], ['html']]));
    const final = s.failedAll.results[2]!.attachments;
    expect(final[0]).toBe(existing);
    expect(final.map(a => a.name)).toEqual(['screenshot', 'AI Failure Analysis', 'AI Failure Analysis (HTML)']);
    expect(final[1]!.contentType).toBe('text/plain');
    expect(final[1]!.body!.toString()).toContain('## B. Failure analysis');
    expect(fs.existsSync(final[2]!.path!)).toBe(true);
    // earlier failed attempts only get a pointer, flaky tests are untouched
    expect(s.failedAll.results[0]!.attachments.map(a => a.name)).toEqual(['AI Failure Analysis (see Retry #2)']);
    expect(s.failedAll.results[1]!.attachments.map(a => a.name)).toEqual(['AI Failure Analysis (see Retry #2)']);
    expect(s.flaky.results.every(r => r.attachments.length === 0)).toBe(true);
  });

  it('writes HTML, JSON and Excel reports', async () => {
    const out = tmpDir();
    await runReporter(new AIReportingReporter({ provider: 'mock', outputDir: out, embed: { allure: false } }), Object.values(scenario()));
    for (const f of ['index.html', 'ai-analysis.json', 'ai-analysis.xlsx']) expect(fs.existsSync(path.join(out, f))).toBe(true);
    const html = fs.readFileSync(path.join(out, 'index.html'), 'utf8');
    expect(html).toContain('checkout total');
    expect(html).toContain('id="f-cat"');
    expect(html).toContain('Flaky tests');
  });

  it('keeps reporting when the AI provider is down', async () => {
    const out = tmpDir();
    const reporter = new AIReportingReporter({ providerInstance: new MockProvider({ failWith: { message: 'outage', status: 503, retryable: true } }), outputDir: out, embed: { allure: false } });
    await runReporter(reporter, Object.values(scenario()));
    const report = loadAIReport(out);
    expect(report.failures).toHaveLength(3);
    expect(report.failures.every(f => f.source === 'rules')).toBe(true);
    expect(report.ai.fallbacks).toBe(3);
    expect(report.ai.errors.join()).toContain('outage');
  });

  it('does nothing at all when disabled', async () => {
    const out = tmpDir();
    const s = scenario();
    const ret = await runReporter(new AIReportingReporter({ enabled: false, provider: 'mock', outputDir: out }), Object.values(s));
    expect(ret).toBeUndefined();
    expect(fs.readdirSync(out)).toHaveLength(0);
    expect(s.failedAll.results[2]!.attachments).toHaveLength(0);
  });

  it('without an API key it still produces rule-based analysis', async () => {
    const out = tmpDir();
    const prev = process.env.ANTHROPIC_API_KEY;
    delete process.env.ANTHROPIC_API_KEY;
    try {
      await runReporter(new AIReportingReporter({ outputDir: out, embed: { allure: false } }), Object.values(scenario()));
    } finally {
      if (prev !== undefined) process.env.ANTHROPIC_API_KEY = prev;
    }
    const report = loadAIReport(out);
    expect(report.ai.enabled).toBe(false);
    expect(report.failures.every(f => f.source === 'rules')).toBe(true);
  });

  it('enriches allure-results: matches name + start time, appends one attachment, idempotent', async () => {
    const out = tmpDir();
    const allure = tmpDir();
    const s = scenario();
    const write = (uuid: string, name: string, start: number) =>
      fs.writeFileSync(path.join(allure, `${uuid}-result.json`), JSON.stringify({ uuid, name, start, status: 'failed', attachments: [{ name: 'screenshot', source: 'x-attachment.png', type: 'image/png' }] }));
    // a result per attempt of the retried test + both identical titles
    s.failedAll.results.forEach((r, i) => write(`fa${i}`, 'checkout total', r.startTime.getTime()));
    write('dupA', 'same title', s.dupA.results[0]!.startTime.getTime());
    write('dupB', 'same title', s.dupB.results[0]!.startTime.getTime());

    const config = fakeConfig([['playwright-ai-reporting', {}], ['allure-playwright', { resultsDir: allure }]]);
    const run = () => runReporter(new AIReportingReporter({ provider: 'mock', outputDir: out }), [s.failedAll, s.dupA, s.dupB], config, fullResult());
    await run();

    const read = (uuid: string) => JSON.parse(fs.readFileSync(path.join(allure, `${uuid}-result.json`), 'utf8'));
    expect(read('fa0').attachments).toHaveLength(1); // earlier attempts untouched
    expect(read('fa1').attachments).toHaveLength(1);
    const fa2 = read('fa2');
    expect(fa2.attachments.map((a: { name: string }) => a.name)).toEqual(['screenshot', 'AI Failure Analysis']);
    expect(fa2.status).toBe('failed');
    const html = fs.readFileSync(path.join(allure, fa2.attachments[1].source), 'utf8');
    expect(html).toContain('checkout total');
    expect(fs.readFileSync(path.join(allure, read('dupA').attachments[1].source), 'utf8')).toContain('error in A');
    expect(fs.readFileSync(path.join(allure, read('dupB').attachments[1].source), 'utf8')).toContain('Test timeout');

    // Re-running enrichment must not duplicate the attachment
    s.failedAll.results[2]!.attachments.length = 0;
    await run();
    expect(read('fa2').attachments).toHaveLength(2);
  });

  it('notifies custom reporters through onAIAnalysisReady / getAIReport', async () => {
    const out = tmpDir();
    const seen: number[] = [];
    const off = onAIAnalysisReady(r => seen.push(r.failures.length));
    await runReporter(new AIReportingReporter({ provider: 'mock', outputDir: out, embed: { allure: false } }), Object.values(scenario()));
    off();
    expect(seen.at(-1)).toBe(3);
    expect(getAIReport()?.stats.failed).toBe(3);
  });

  it('warns when the HTML reporter is listed before the AI reporter or outputDir collides', () => {
    const w = checkReporterSetup([['html'], ['playwright-ai-reporting']], path.resolve('playwright-report/ai'), process.cwd());
    expect(w.join('\n')).toMatch(/listed before/);
    expect(w.join('\n')).toMatch(/clears on every run/);
    expect(checkReporterSetup([['playwright-ai-reporting'], ['html']], path.resolve('ai-failure-report'), process.cwd())).toEqual([]);
  });

  it('survives internal errors without throwing', async () => {
    const out = tmpDir();
    const bad = fakeTest({ title: 'weird', results: [{ status: 'failed', error: 'x' }] });
    (bad as unknown as { titlePath: () => never }).titlePath = () => {
      throw new Error('broken test object');
    };
    const reporter = new AIReportingReporter({ provider: 'mock', outputDir: out, embed: { allure: false } });
    await expect(runReporter(reporter, [bad])).resolves.toBeUndefined();
    expect(warn).toHaveBeenCalled();
  });
});

describe('htmlAttachment option', () => {
  beforeEach(() => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });
  const names = async (embed: object, reporters: unknown[]) => {
    const t = fakeTest({ title: 'x', results: [{ status: 'failed', error: 'boom' }] });
    await runReporter(new AIReportingReporter({ provider: 'mock', outputDir: tmpDir(), embed: { allure: false, ...embed } }), [t], fakeConfig(reporters));
    return t.results[0]!.attachments.map(a => a.name);
  };
  it('auto: HTML attachment only when the Playwright html reporter is configured', async () => {
    expect(await names({}, [['playwright-ai-reporting'], ['html']])).toEqual(['AI Failure Analysis', 'AI Failure Analysis (HTML)']);
    expect(await names({}, [['playwright-ai-reporting'], ['reporting-labs']])).toEqual(['AI Failure Analysis']);
  });
  it('explicit true/false overrides auto', async () => {
    expect(await names({ htmlAttachment: true }, [])).toHaveLength(2);
    expect(await names({ htmlAttachment: false }, [['html']])).toHaveLength(1);
  });
});
