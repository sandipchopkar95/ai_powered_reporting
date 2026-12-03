import { describe, expect, it } from 'vitest';
import { buildGroups, failureSignature, groupIdFor, normalizeMessage } from '../../src/core/FailureGrouper';
import { validateModelAnalysis, AnalysisValidationError } from '../../src/analyzer/validate';
import { UNDETERMINED_TEXT } from '../../src/models/ReportingModels';
import type { AnalysisRecord } from '../../src/models/ReportingModels';

describe('failure grouping', () => {
  it('normalizes volatile details so similar failures share a signature', () => {
    const a = failureSignature('locator.click: Timeout 30000ms exceeded.\nCall log:\n  - waiting for item 123');
    const b = failureSignature('locator.click: Timeout 15000ms exceeded.\nCall log:\n  - waiting for item 999');
    expect(a).toBe(b);
    expect(normalizeMessage('id 3f2a1b4c-1234-4abc-8def-0123456789ab at https://x.io/p?a=1')).toBe('id <uuid> at https://x.io/p?<query>');
  });

  it('keeps different errors apart and counts groups', () => {
    const rec = (testId: string, msg: string): AnalysisRecord => {
      const signature = failureSignature(msg);
      return { testId, signature, groupId: groupIdFor(signature), analysis: { classification: 'Unknown', failureDetails: { errorMessage: msg } } } as AnalysisRecord;
    };
    const groups = buildGroups([rec('a', 'Error 1 boom'), rec('b', 'Error 2 boom'), rec('c', 'Different')]);
    expect(groups).toHaveLength(2);
    expect(groups[0]).toMatchObject({ count: 2, testIds: ['a', 'b'] });
  });
});

describe('validateModelAnalysis', () => {
  const base = {
    testCaseName: 'x',
    objective: { text: 'Check cart', basis: 'hypothesis', evidenceRefs: ['test.title'] },
    scenario: { text: '', basis: 'undetermined', evidenceRefs: [] },
    steps: [{ text: 'Open cart', basis: 'fact', evidenceRefs: ['step[0]'] }],
    expectedResult: { text: 'count 2', basis: 'fact', evidenceRefs: [] },
    actualResult: { text: 'count 1', basis: 'fact', evidenceRefs: ['error[0].message'] },
    failurePoint: { text: 'expect', basis: 'fact', evidenceRefs: ['step[0]'] },
    rootCause: { text: 'Probably stale cart', basis: 'hypothesis', evidenceRefs: [] },
    classification: 'Application Bug',
    confidence: 70,
    suggestedResolution: [{ text: 'Check API', basis: 'hypothesis', evidenceRefs: [] }],
  };

  it('downgrades "facts" without evidence to hypotheses and normalizes undetermined text', () => {
    const v = validateModelAnalysis(base);
    expect(v.expectedResult.basis).toBe('hypothesis');
    expect(v.actualResult.basis).toBe('fact');
    expect(v.scenario).toEqual({ text: UNDETERMINED_TEXT, basis: 'undetermined', evidenceRefs: [] });
    expect(v.confidence).toBe(0.7);
  });

  it('maps an unknown classification to Unknown', () => {
    expect(validateModelAnalysis({ ...base, classification: 'Cosmic rays' }).classification).toBe('Unknown');
  });

  it('rejects unusable responses', () => {
    expect(() => validateModelAnalysis('nope')).toThrow(AnalysisValidationError);
    expect(() => validateModelAnalysis({ classification: 'Unknown' })).toThrow(/rootCause/);
  });
});
