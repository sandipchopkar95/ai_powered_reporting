/**
 * Compatibility tests: run REAL `playwright test` in the example projects (../../../examples/*)
 * with the real reporters installed, using the mock AI provider (no network, no API key).
 *
 * Prerequisite: `npm install` at the workspace root and `npm run build` of this package.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import JSZip from 'jszip';

const ROOT = path.resolve(__dirname, '../../../..');
const EXAMPLES = path.join(ROOT, 'examples');
const AI = 'AI Failure Analysis';
const FINAL_FAILURES = ['adds item to cart', 'cart total updates in time', 'submit order', 'submit order'];
const SECRET = 'hunter2-secret';

interface Run {
  dir: string;
  status: number | null;
  output: string;
}

const OUTPUTS = ['playwright-report', 'allure-results', 'allure-report', 'reporting-labs', 'ai-failure-report', 'test-results', 'custom-report.json', 'results.json', 'reporting-labs.history.json'];

function runExample(name: string, env: Record<string, string> = {}): Run {
  // realpath.native gives the canonical drive-letter case on Windows; a d:/D: mismatch between cwd and the
  // symlinked workspace package would make Node load @playwright/test twice.
  const dir = fs.realpathSync.native(path.join(EXAMPLES, name));
  for (const o of OUTPUTS) fs.rmSync(path.join(dir, o), { recursive: true, force: true });
  const res = spawnSync('npx', ['playwright', 'test'], {
    cwd: dir,
    shell: process.platform === 'win32',
    encoding: 'utf8',
    env: { ...process.env, PW_AI_PROVIDER: 'mock', ANTHROPIC_API_KEY: '', CI: '', FORCE_COLOR: '0', ...env },
    timeout: 240_000,
  });
  return { dir, status: res.status, output: `${res.stdout}\n${res.stderr}` };
}

interface HtmlReportTest {
  title: string;
  outcome: string;
  results: { retry: number; status: string; attachments: { name: string; contentType: string; body?: string; path?: string }[] }[];
}

async function readHtmlReport(dir: string): Promise<HtmlReportTest[]> {
  const html = fs.readFileSync(path.join(dir, 'playwright-report', 'index.html'), 'utf8');
  const m = /data:application\/zip;base64,([A-Za-z0-9+/=]+)/.exec(html);
  if (!m) throw new Error('Playwright HTML report data not found');
  const zip = await JSZip.loadAsync(Buffer.from(m[1]!, 'base64'));
  const tests: HtmlReportTest[] = [];
  for (const f of Object.keys(zip.files)) {
    if (f === 'report.json') continue;
    const j = JSON.parse(await zip.file(f)!.async('string')) as { tests?: HtmlReportTest[] };
    tests.push(...(j.tests ?? []));
  }
  return tests;
}

function aiOnResults(tests: HtmlReportTest[]) {
  return tests.flatMap(t =>
    t.results.map(r => ({
      title: t.title,
      outcome: t.outcome,
      retry: r.retry,
      ai: r.attachments.filter(a => a.name === AI || a.name === `${AI} (HTML)`),
      pointer: r.attachments.filter(a => a.name.startsWith(`${AI} (see Retry`)),
    })),
  );
}

function readAllure(dir: string) {
  const d = path.join(dir, 'allure-results');
  return fs
    .readdirSync(d)
    .filter(f => f.endsWith('-result.json'))
    .map(f => JSON.parse(fs.readFileSync(path.join(d, f), 'utf8')) as { name: string; status: string; start: number; attachments: { name: string; source: string; type: string }[] })
    .map(r => ({ ...r, ai: r.attachments.filter(a => a.name === AI), dir: d }));
}

function readRL(dir: string) {
  const j = JSON.parse(fs.readFileSync(path.join(dir, 'reporting-labs', 'report.json'), 'utf8'));
  const hits: { name: string; contentType: string; text?: string }[] = [];
  (function walk(o: unknown) {
    if (Array.isArray(o)) o.forEach(walk);
    else if (o && typeof o === 'object') {
      const r = o as Record<string, unknown>;
      if (typeof r.name === 'string' && r.name.startsWith(AI) && 'contentType' in r) hits.push(r as never);
      Object.values(r).forEach(walk);
    }
  })(j);
  return hits;
}

/** Outcome per test from Playwright's own JSON reporter, to prove the AI reporter changes nothing. */
function outcomes(dir: string): string[] {
  const j = JSON.parse(fs.readFileSync(path.join(dir, 'results.json'), 'utf8'));
  const out: string[] = [];
  (function walk(s: { suites?: unknown[]; specs?: { file: string; title: string; tests: { status: string; results: { status: string }[] }[] }[] }) {
    for (const sp of s.specs ?? []) for (const t of sp.tests) out.push(`${sp.file}|${sp.title}|${t.status}|${t.results.map(r => r.status).join(',')}`);
    for (const c of s.suites ?? []) walk(c as never);
  })(j);
  return out.sort();
}

function aiReport(dir: string) {
  return JSON.parse(fs.readFileSync(path.join(dir, 'ai-failure-report', 'ai-analysis.json'), 'utf8'));
}

function expectStandaloneReports(dir: string) {
  for (const f of ['index.html', 'ai-analysis.json', 'ai-analysis.xlsx']) expect(fs.existsSync(path.join(dir, 'ai-failure-report', f)), f).toBe(true);
  const r = aiReport(dir);
  expect(r.stats).toMatchObject({ total: 8, passed: 2, failed: 4, flaky: 1, skipped: 1, expectedFailures: 1 });
  expect(r.failures.map((f: { title: string }) => f.title).sort()).toEqual([...FINAL_FAILURES].sort());
  expect(r.failures.every((f: { retry: number }) => f.retry === 1)).toBe(true); // final attempt (retries: 1)
  expect(r.flakyTests.map((f: { title: string }) => f.title)).toEqual(['applies discount code']);
  expect(JSON.stringify(r)).not.toContain(SECRET);
  return r;
}

beforeAll(() => {
  if (!fs.existsSync(path.resolve(__dirname, '../../dist/index.js'))) throw new Error('Build the package first: npm run build');
});

describe('1-3. existing reporters alone (AI reporter not configured)', () => {
  it('1. Playwright HTML only', async () => {
    const run = runExample('playwright-html', { AI_MODE: 'off' });
    expect(run.status).toBe(1);
    const tests = await readHtmlReport(run.dir);
    expect(tests).toHaveLength(8);
    expect(aiOnResults(tests).every(r => r.ai.length === 0)).toBe(true);
    expect(fs.existsSync(path.join(run.dir, 'ai-failure-report'))).toBe(false);
  });

  it('2. Allure only', () => {
    const run = runExample('allure', { AI_MODE: 'off' });
    expect(run.status).toBe(1);
    const results = readAllure(run.dir);
    expect(results.length).toBe(13); // 8 tests + 5 retries
    expect(results.every(r => r.ai.length === 0)).toBe(true);
  });

  it('3. Reporting-Labs only', () => {
    const run = runExample('reporting-labs', { AI_MODE: 'off' });
    expect(run.status).toBe(1);
    expect(fs.existsSync(path.join(run.dir, 'reporting-labs', 'index.html'))).toBe(true);
    expect(readRL(run.dir)).toHaveLength(0);
  });

  it('4. Playwright HTML + Allure + Reporting-Labs + custom + JSON together (no AI)', () => {
    const run = runExample('multi-reporter', { AI_MODE: 'off' });
    expect(run.status).toBe(1);
    for (const p of ['playwright-report/index.html', 'allure-results', 'reporting-labs/index.html', 'results.json', 'custom-report.json']) {
      expect(fs.existsSync(path.join(run.dir, p)), p).toBe(true);
    }
  });
});

describe('5-8. with AI reporting', () => {
  it('5. Playwright HTML + AI: analysis on the final attempt of each failed test, nowhere else', async () => {
    const run = runExample('playwright-html');
    expect(run.status).toBe(1);
    expect(run.output).toContain('[ai-reporting]');
    const rows = aiOnResults(await readHtmlReport(run.dir));
    const withAI = rows.filter(r => r.ai.length);
    expect(withAI.map(r => r.title).sort()).toEqual([...FINAL_FAILURES].sort());
    expect(withAI.every(r => r.retry === 1 && r.outcome === 'unexpected')).toBe(true);
    for (const r of withAI) {
      expect(r.ai.map(a => a.contentType)).toEqual(['text/plain', 'text/html']);
      expect(r.ai[0]!.body).toContain(`AI Failure Analysis — ${r.title}`);
      expect(r.ai[1]!.path).toMatch(/^data[\\/]/); // copied into the HTML report by Playwright
    }
    expect(rows.filter(r => r.title === 'applies discount code').every(r => r.ai.length === 0 && r.pointer.length === 0)).toBe(true);
    // earlier failed attempts of failed tests carry only a pointer to the final attempt
    const earlier = rows.filter(r => r.outcome === 'unexpected' && r.retry === 0);
    expect(earlier).toHaveLength(4);
    expect(earlier.every(r => r.ai.length === 0 && r.pointer.length === 1)).toBe(true);
    expectStandaloneReports(run.dir);
  });

  it('6. Allure + AI: attached to the matching final Allure result; allure generate still works', () => {
    const run = runExample('allure');
    expect(run.status).toBe(1);
    const results = readAllure(run.dir);
    expect(results.length).toBe(13);
    const withAI = results.filter(r => r.ai.length);
    expect(withAI.map(r => r.name).sort()).toEqual([...FINAL_FAILURES].sort());
    for (const r of withAI) {
      // it is the LAST attempt of that test
      const same = results.filter(x => x.name === r.name);
      expect(r.status).toBe('failed');
      expect(fs.readFileSync(path.join(r.dir, r.ai[0]!.source), 'utf8')).toContain(r.name);
      expect(r.start).toBeGreaterThanOrEqual(Math.min(...same.map(x => x.start)));
    }
    // identical titles: each "submit order" analysis describes its own error
    const submits = withAI.filter(r => r.name === 'submit order').map(r => fs.readFileSync(path.join(r.dir, r.ai[0]!.source), 'utf8'));
    expect(submits.some(h => h.includes('order API status'))).toBe(true);
    expect(submits.some(h => h.includes('login failed'))).toBe(true);
    expect(submits.join()).not.toContain(SECRET);
    expectStandaloneReports(run.dir);

    const gen = spawnSync('npx', ['allure', 'generate', 'allure-results', '-o', 'allure-report'], { cwd: run.dir, shell: process.platform === 'win32', encoding: 'utf8', timeout: 120_000 });
    expect(gen.status, gen.stderr).toBe(0);
    const files = fs.readdirSync(path.join(run.dir, 'allure-report', 'data', 'attachments'));
    const aiFiles = files.filter(f => fs.readFileSync(path.join(run.dir, 'allure-report', 'data', 'attachments', f), 'utf8').includes('AI Failure Analysis —'));
    expect(aiFiles.length).toBe(4);
  });

  it('Reporting-Labs + AI: analysis text shown in failed test details', () => {
    const run = runExample('reporting-labs');
    expect(run.status).toBe(1);
    const hits = readRL(run.dir).filter(h => h.name === AI);
    expect(hits).toHaveLength(4);
    expect(hits.every(h => h.name === AI && h.contentType === 'text/plain' && (h.text ?? '').startsWith('# AI Failure Analysis —'))).toBe(true);
    expectStandaloneReports(run.dir);
  });

  it('7. Multiple reporters together: every report generated, statuses identical to the no-AI run', async () => {
    const baseline = runExample('multi-reporter', { AI_MODE: 'off' });
    const before = outcomes(baseline.dir);
    const run = runExample('multi-reporter');
    expect(run.status).toBe(baseline.status);
    expect(outcomes(run.dir)).toEqual(before);
    expect(aiOnResults(await readHtmlReport(run.dir)).filter(r => r.ai.length)).toHaveLength(4);
    expect(readAllure(run.dir).filter(r => r.ai.length)).toHaveLength(4);
    expect(readRL(run.dir).filter(h => h.name === AI)).toHaveLength(4);
    const custom = JSON.parse(fs.readFileSync(path.join(run.dir, 'custom-report.json'), 'utf8'));
    expect(custom.failures).toHaveLength(4);
    expectStandaloneReports(run.dir);
  });

  it('8. Custom reporter reads the analysis via the public API', () => {
    const run = runExample('custom-reporter');
    expect(run.status).toBe(1);
    const custom = JSON.parse(fs.readFileSync(path.join(run.dir, 'custom-report.json'), 'utf8'));
    expect(custom.failures).toHaveLength(4);
    expect(custom.failures.every((f: { aiCategory: string; hasAttachment: boolean }) => f.aiCategory !== '(no analysis)' && f.hasAttachment)).toBe(true);
    expect(Object.values(custom.categories).reduce((a: number, b) => a + (b as number), 0)).toBe(4);
  });
});

describe('resilience', () => {
  it('AI provider failure does not interrupt reporting or change results', async () => {
    const baseline = runExample('multi-reporter', { AI_MODE: 'off' });
    const before = outcomes(baseline.dir);
    const run = runExample('multi-reporter', { PW_AI_MOCK_FAIL: '1' });
    expect(run.status).toBe(baseline.status);
    expect(outcomes(run.dir)).toEqual(before);
    const r = expectStandaloneReports(run.dir);
    expect(r.failures.every((f: { source: string }) => f.source === 'rules')).toBe(true);
    expect(r.ai.errors.join()).toContain('Mock provider outage');
    expect(aiOnResults(await readHtmlReport(run.dir)).filter(x => x.ai.length)).toHaveLength(4); // rule-based analysis still embedded
  });

  it('disabling the AI reporter leaves normal execution untouched', async () => {
    const baseline = runExample('multi-reporter', { AI_MODE: 'off' });
    const before = outcomes(baseline.dir);
    const run = runExample('multi-reporter', { PW_AI_REPORTING_ENABLED: 'false' });
    expect(run.status).toBe(baseline.status);
    expect(outcomes(run.dir)).toEqual(before);
    expect(fs.existsSync(path.join(run.dir, 'ai-failure-report'))).toBe(false);
    expect(aiOnResults(await readHtmlReport(run.dir)).every(x => x.ai.length === 0)).toBe(true);
  });

  it('no API key: AI is skipped with a notice, rule-based analysis still produced', () => {
    const run = runExample('playwright-html', { PW_AI_PROVIDER: 'anthropic' });
    expect(run.status).toBe(1);
    expect(run.output).toMatch(/AI analysis off \(environment variable ANTHROPIC_API_KEY is not set\)/);
    const r = expectStandaloneReports(run.dir);
    expect(r.ai.enabled).toBe(false);
  });
});

describe('fixture mode (officially supported testInfo.attach path)', () => {
  it('attaches the analysis on the final failed attempt for HTML and Allure without the AI reporter', async () => {
    const run = runExample('fixture-mode');
    expect(run.status).toBe(1);
    const rows = aiOnResults(await readHtmlReport(run.dir));
    const withAI = rows.filter(r => r.ai.length);
    expect(withAI).toHaveLength(1);
    expect(withAI[0]).toMatchObject({ title: 'order total', retry: 1 });
    expect(withAI[0]!.ai.map(a => a.name)).toEqual([AI, `${AI} (HTML)`]);
    const tests = await readHtmlReport(run.dir);
    const finalResult = tests.find(t => t.title === 'order total')!.results.find(r => r.retry === 1)!;
    expect(finalResult.attachments.some(a => a.name === `${AI} (data)` && a.contentType === 'application/json')).toBe(true);

    // Allure nests fixture attachments under the fixture's "After Hooks" step
    const d = path.join(run.dir, 'allure-results');
    const names: string[] = [];
    const walk = (o: { attachments?: { name: string }[]; steps?: unknown[] }) => {
      for (const a of o.attachments ?? []) names.push(a.name);
      for (const s of o.steps ?? []) walk(s as never);
    };
    for (const f of fs.readdirSync(d).filter(f => f.endsWith('-result.json'))) walk(JSON.parse(fs.readFileSync(path.join(d, f), 'utf8')));
    expect(names.filter(n => n === AI)).toHaveLength(1);
  });
});
