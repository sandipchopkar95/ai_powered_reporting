import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { FailureAnalyzer } from '../../src/analyzer/FailureAnalyzer';
import { MockProvider } from '../../src/analyzer/providers/MockProvider';
import { ProviderError, type AIAnalysisRequest, type AIProvider } from '../../src/analyzer/providers/AIProvider';
import { resolveOptions, type AIReportingOptions } from '../../src/config/options';
import { Redactor } from '../../src/core/Redactor';
import { buildEvidence } from '../../src/core/EvidenceBuilder';
import { collected, tmpDir } from '../helpers';

const silent = { info: () => {}, warn: () => {} };

function analyzer(opts: AIReportingOptions) {
  const { options } = resolveOptions(opts, {}, '/repo');
  return new FailureAnalyzer(options, new Redactor(options.redact), silent);
}

const goodResponse = (req: AIAnalysisRequest) => ({
  testCaseName: 'ignored by engine',
  objective: { text: 'Verify cart count', basis: 'hypothesis', evidenceRefs: ['test.title'] },
  scenario: { text: 'User adds an item', basis: 'hypothesis', evidenceRefs: ['steps'] },
  steps: [],
  expectedResult: { text: 'Count "2"', basis: 'fact', evidenceRefs: ['error[0].message'] },
  actualResult: { text: 'Count "1"', basis: 'fact', evidenceRefs: ['error[0].message'] },
  failurePoint: { text: 'toHaveText', basis: 'fact', evidenceRefs: ['error[0].message'] },
  rootCause: { text: `Cart not updated (prompt had ${req.prompt.length} chars)`, basis: 'hypothesis', evidenceRefs: ['error[0].message'] },
  classification: 'Application Bug',
  confidence: 0.8,
  suggestedResolution: [{ text: 'Check the add-to-cart API', basis: 'hypothesis', evidenceRefs: [] }],
});

describe('FailureAnalyzer', () => {
  it('uses the AI result but owns title, failure details and evidence', async () => {
    const provider = new MockProvider({ respond: goodResponse });
    const rec = await analyzer({ providerInstance: provider }).analyze(collected());
    expect(rec.source).toBe('ai');
    expect(rec.analysis.testCaseName).toBe('adds item to cart');
    expect(rec.analysis.classification).toBe('Application Bug');
    expect(rec.analysis.failureDetails.errorMessage).toContain('toHaveText');
    expect(rec.key).toBe('t1#0');
    expect(provider.calls[0]!.jsonSchema).toBeTruthy();
    expect(provider.calls[0]!.system).toMatch(/Do not invent/);
  });

  it('falls back to rules when the provider fails, without throwing', async () => {
    const a = analyzer({ providerInstance: new MockProvider({ failWith: { message: 'upstream 503', retryable: true, status: 503 } }) });
    const rec = await a.analyze(collected());
    expect(rec.source).toBe('rules');
    expect(rec.aiError).toContain('upstream 503');
    expect(rec.analysis.classification).toBe('Application Bug');
    expect(a.fallbacks).toBe(1);
  });

  it('falls back to rules when the model returns invalid JSON shape', async () => {
    const rec = await analyzer({ providerInstance: new MockProvider({ respond: () => ['not', 'an', 'object'] }) }).analyze(collected());
    expect(rec.source).toBe('rules');
    expect(rec.aiError).toMatch(/not a JSON object/);
  });

  it('stops calling the AI after an authentication error (circuit breaker)', async () => {
    const provider = new MockProvider({ failWith: { message: 'bad key', status: 401 } });
    const a = analyzer({ providerInstance: provider });
    await a.analyze(collected({ testId: 'a' }));
    await a.analyze(collected({ testId: 'b' }));
    expect(provider.calls).toHaveLength(1);
    expect(a.errors.join()).toMatch(/disabled|bad key/);
  });

  it('respects maxFailuresToAnalyze', async () => {
    const provider = new MockProvider({ respond: goodResponse });
    const a = analyzer({ providerInstance: provider, maxFailuresToAnalyze: 1 });
    const [r1, r2] = await Promise.all([a.analyze(collected({ testId: 'a' })), a.analyze(collected({ testId: 'b' }))]);
    expect(provider.calls).toHaveLength(1);
    expect([r1.source, r2.source].sort()).toEqual(['ai', 'rules']);
  });

  it('limits concurrency', async () => {
    let active = 0;
    let peak = 0;
    const provider: AIProvider = {
      name: 'slow',
      model: 'm',
      async analyze(req) {
        active++;
        peak = Math.max(peak, active);
        await new Promise(r => setTimeout(r, 20));
        active--;
        return { json: goodResponse(req) };
      },
    };
    const a = analyzer({ providerInstance: provider, concurrency: 2 });
    await Promise.all(Array.from({ length: 6 }, (_, i) => a.analyze(collected({ testId: `t${i}` }))));
    expect(peak).toBe(2);
  });

  it('enforces a wall-clock timeout', async () => {
    const provider: AIProvider = { name: 'hang', model: 'm', analyze: () => new Promise(() => {}) };
    const a = analyzer({ providerInstance: provider, timeoutMs: 1000, maxRetries: 0 });
    // guard = timeoutMs * (retries+1) + 5s; shorten by faking timers would complicate; accept ~6s
    const rec = await a.analyze(collected());
    expect(rec.source).toBe('rules');
    expect(rec.aiError).toMatch(/exceeded/);
  }, 15000);

  it('does not wrap non-ProviderErrors into a crash', async () => {
    const provider: AIProvider = { name: 'x', model: 'm', analyze: async () => { throw new Error('kaboom'); } };
    const rec = await analyzer({ providerInstance: provider }).analyze(collected());
    expect(rec.source).toBe('rules');
    expect(rec.aiError).toBe('kaboom');
  });

  it('redacts secrets from AI errors and analysis', async () => {
    const provider = new MockProvider({ failWith: { message: 'failed with Authorization: Bearer abcdefghijklmnopqrst' } });
    const rec = await analyzer({ providerInstance: provider }).analyze(collected({ errors: [{ message: 'login failed password=hunter2' }] }));
    expect(JSON.stringify(rec)).not.toMatch(/abcdefghijklmnopqrst|hunter2/);
  });

  it('ProviderError carries retry metadata', () => {
    const e = new ProviderError('rl', true, 429, 2000);
    expect(e).toMatchObject({ retryable: true, status: 429, retryAfterMs: 2000 });
  });
});

describe('buildEvidence (privacy)', () => {
  const dir = tmpDir();
  const shot = path.join(dir, 'shot.png');
  fs.writeFileSync(shot, Buffer.alloc(2000, 1));
  const big = path.join(dir, 'big.png');
  fs.writeFileSync(big, Buffer.alloc(5000, 1));
  const test = collected({
    errors: [{ message: 'boom', stack: 'Error: boom\n    at /repo/t.spec.ts:1:1', snippet: 'const secret = 1' }],
    attachments: [
      { name: 'screenshot', contentType: 'image/png', path: shot, size: 2000, kind: 'screenshot' },
      { name: 'big', contentType: 'image/png', path: big, size: 5000, kind: 'screenshot' },
      { name: 'console-log', contentType: 'text/plain', textBody: 'console error XYZ', kind: 'log' },
      { name: 'network', contentType: 'application/json', textBody: '{"url":"/api"}', kind: 'log' },
      { name: 'my-log', contentType: 'text/plain', textBody: 'custom CUSTOMLOG', kind: 'log' },
    ],
    stdout: ['stdout line STDOUT'],
  });
  const r = new Redactor();

  it('by default sends no screenshots, snippets or logs', () => {
    const { options } = resolveOptions({}, {}, '/r');
    const ev = buildEvidence(test, options, r);
    expect(ev.images).toHaveLength(0);
    expect(ev.text).not.toMatch(/const secret|XYZ|CUSTOMLOG|STDOUT|\/api/);
    expect(ev.sent).not.toContain('screenshot');
    expect(ev.text).toContain('attachment:screenshot (image/png)'); // name only
  });

  it('sends opted-in evidence, respecting screenshot size limit', () => {
    const { options } = resolveOptions({ evidence: { screenshots: true, maxScreenshotBytes: 3000, maxScreenshots: 5, sourceSnippet: true, consoleLogs: true, networkLogs: true, customLogs: true } }, {}, '/r');
    const ev = buildEvidence(test, options, r);
    expect(ev.images).toHaveLength(1);
    expect(ev.images[0]!.label).toBe('attachment:screenshot');
    expect(ev.text).toMatch(/const secret/);
    expect(ev.text).toMatch(/XYZ/);
    expect(ev.text).toMatch(/CUSTOMLOG/);
    expect(ev.text).toMatch(/STDOUT/);
    expect(ev.text).toMatch(/\/api/);
    expect(ev.sent).toEqual(expect.arrayContaining(['screenshot', 'source.snippet', 'attachment.console', 'attachment.network', 'attachment.custom', 'console.stdio']));
  });
});
