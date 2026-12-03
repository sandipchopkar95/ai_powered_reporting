import { describe, expect, it } from 'vitest';
import { FailureAnalyzer } from '../../src/analyzer/FailureAnalyzer';
import { MockProvider } from '../../src/analyzer/providers/MockProvider';
import type { AIAnalysisRequest } from '../../src/analyzer/providers/AIProvider';
import { resolveOptions, type AIReportingOptions } from '../../src/config/options';
import { Redactor } from '../../src/core/Redactor';
import { renderAnalysisText } from '../../src/generators/render';
import type { CollectedError } from '../../src/models/FailureModels';
import { collected } from '../helpers';

const silent = { info: () => {}, warn: () => {} };
function analyzer(opts: AIReportingOptions) {
  const { options } = resolveOptions(opts, {}, '/repo');
  return new FailureAnalyzer(options, new Redactor(options.redact), silent);
}

const response = (_req: AIAnalysisRequest) => ({
  testCaseName: 'x',
  objective: { text: 'Verify the product name', basis: 'hypothesis', evidenceRefs: ['test.title'] },
  scenario: { text: 'Open product page', basis: 'hypothesis', evidenceRefs: [] },
  steps: [],
  expectedResult: { text: 'Name visible', basis: 'fact', evidenceRefs: ['error[0].message'] },
  actualResult: { text: 'Not visible', basis: 'fact', evidenceRefs: ['error[0].message'] },
  failurePoint: { text: 'toBeVisible', basis: 'fact', evidenceRefs: ['error[0].message'] },
  rootCause: { text: 'The product name element was removed from the page.', basis: 'fact', evidenceRefs: ['error[0].message'] },
  classification: 'Application Bug',
  confidence: 0.7,
  suggestedResolution: [{ text: 'Check the product template.', basis: 'hypothesis', evidenceRefs: [] }],
});

const err = (line: number, id = 7): CollectedError => ({
  message: `expect(locator).toBeVisible() failed\nLocator: getByTestId('name-${id}')\nTimeout: 5000ms`,
  location: { file: '/repo/tests/helpers/product.ts', line, column: 5 },
});
const failure = (n: number, e: CollectedError) =>
  collected({ testId: `t${n}`, title: `product ${n}`, titlePath: ['chromium', `product ${n}`], errors: [e] });

describe('reuseSimilarAnalyses', () => {
  it('makes one AI call for identical failures and reuses it for the rest', async () => {
    const provider = new MockProvider({ respond: response });
    const a = analyzer({ providerInstance: provider, concurrency: 4 });
    // Same normalized message (only the id differs) at the same location.
    const recs = await Promise.all([1, 2, 3].map(n => a.analyze(failure(n, err(42, n)))));
    expect(provider.calls).toHaveLength(1);
    expect(recs.every(r => r.source === 'ai')).toBe(true);
    const [first, ...rest] = recs;
    expect(first!.reusedFrom).toBeUndefined();
    for (const r of rest) {
      expect(r.reusedFrom).toEqual({ key: 't1#0', title: 'product 1' });
      expect(r.analysis.classification).toBe('Application Bug');
      // A "fact" about another test becomes a hypothesis for this one.
      expect(r.analysis.rootCause).toEqual({ text: 'The product name element was removed from the page.', basis: 'hypothesis', evidenceRefs: ['similar-failure:product 1'] });
      // Test-specific parts are its own.
      expect(r.analysis.testCaseName).toBe(r.title);
      expect(r.analysis.failureDetails.errorMessage).toContain('toBeVisible');
      expect(renderAnalysisText(r)).toContain('reused from identical failure "product 1"');
    }
    expect(a.reused).toBe(2);
  });

  it('analyzes failures at different locations separately', async () => {
    const provider = new MockProvider({ respond: response });
    const a = analyzer({ providerInstance: provider });
    await Promise.all([a.analyze(failure(1, err(42))), a.analyze(failure(2, err(99)))]);
    expect(provider.calls).toHaveLength(2);
  });

  it('reused analyses do not count against maxFailuresToAnalyze', async () => {
    const provider = new MockProvider({ respond: response });
    const a = analyzer({ providerInstance: provider, maxFailuresToAnalyze: 1 });
    const recs = await Promise.all([1, 2, 3, 4].map(n => a.analyze(failure(n, err(42, n)))));
    expect(provider.calls).toHaveLength(1);
    expect(recs.every(r => r.source === 'ai')).toBe(true);
  });

  it('falls back to analyzing on its own when the first identical failure got no AI result', async () => {
    let n = 0;
    const provider = new MockProvider({ respond: req => { if (n++ === 0) throw new Error('boom'); return response(req); } });
    const a = analyzer({ providerInstance: provider, concurrency: 1 });
    const [r1, r2] = await Promise.all([a.analyze(failure(1, err(42))), a.analyze(failure(2, err(42)))]);
    expect(r1!.source).toBe('rules');
    expect(r2!.source).toBe('ai');
    expect(r2!.reusedFrom).toBeUndefined();
  });

  it('can be switched off', async () => {
    const provider = new MockProvider({ respond: response });
    const a = analyzer({ providerInstance: provider, reuseSimilarAnalyses: false });
    await Promise.all([a.analyze(failure(1, err(42))), a.analyze(failure(2, err(42)))]);
    expect(provider.calls).toHaveLength(2);
  });

  it('never reuses without an error location', async () => {
    const provider = new MockProvider({ respond: response });
    const a = analyzer({ providerInstance: provider });
    const noLoc = { message: err(42).message };
    await Promise.all([a.analyze(failure(1, noLoc)), a.analyze(failure(2, noLoc))]);
    expect(provider.calls).toHaveLength(2);
  });
});
