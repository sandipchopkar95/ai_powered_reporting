import { describe, expect, it } from 'vitest';
import { analyzeByRules, classifyByRules, extractExpectedReceived } from '../../src/analyzer/FailureClassifier';
import { collected } from '../helpers';

describe('classifyByRules', () => {
  const cases: [string, string][] = [
    ['expect(locator).toHaveText(expected) failed\n\nExpected string: "2"\nReceived string: "1"\nTimeout: 5000ms\n\nCall log:\n  - waiting for locator(\'.count\')', 'Application Bug'],
    ["expect(locator).toBeVisible() failed\n\nLocator: getByRole('button')\nExpected: visible\nReceived: <element(s) not found>\nTimeout: 5000ms", 'Timeout / Synchronization Issue'],
    ['locator.click: Timeout 30000ms exceeded.\nCall log:\n  - waiting for getByText(\'Buy\')', 'Timeout / Synchronization Issue'],
    ['Test timeout of 30000ms exceeded.', 'Timeout / Synchronization Issue'],
    ["locator.click: Error: strict mode violation: getByRole('button') resolved to 2 elements", 'Automation Issue'],
    ["TypeError: Cannot read properties of undefined (reading 'name')", 'Automation Issue'],
    ['page.goto: net::ERR_CONNECTION_REFUSED at http://localhost:3000/', 'Environment Issue'],
    ["browserType.launch: Executable doesn't exist at /ms-playwright/chromium", 'Configuration Issue'],
    ['Error: user already exists in the system', 'Test Data Issue'],
    ['Something odd happened', 'Unknown'],
  ];
  it.each(cases)('%s -> %s', (msg, cat) => {
    expect(classifyByRules(msg).category).toBe(cat);
  });
});

describe('extractExpectedReceived', () => {
  it('reads Playwright assertion values', () => {
    expect(extractExpectedReceived('Expected string: "2"\nReceived string: "1"')).toEqual({ expected: '"2"', received: '"1"' });
    expect(extractExpectedReceived('Expected: 5\nReceived: 4')).toEqual({ expected: '5', received: '4' });
  });
});

describe('analyzeByRules', () => {
  it('builds facts only from evidence and marks the rest undetermined/hypothesis', () => {
    const a = analyzeByRules(
      collected({
        steps: [
          { title: 'Open cart', category: 'test.step', depth: 0, durationMs: 1, startOffsetMs: 0 },
          { title: 'expect toHaveText', category: 'expect', depth: 1, durationMs: 1, startOffsetMs: 1, isFailurePoint: true, error: { message: 'x' } },
        ],
      }),
    );
    expect(a.classification).toBe('Application Bug');
    expect(a.expectedResult).toMatchObject({ basis: 'fact', text: 'Expected: "2"' });
    expect(a.actualResult).toMatchObject({ basis: 'fact', text: 'Received: "1"' });
    expect(a.failurePoint).toMatchObject({ basis: 'fact', text: 'expect: expect toHaveText' });
    expect(a.objective.basis).toBe('hypothesis');
    expect(a.scenario.basis).toBe('undetermined');
    expect(a.rootCause.basis).toBe('hypothesis');
    expect(a.steps.map(s => s.text)).toEqual(['Open cart', 'expect toHaveText']);
  });

  it('uses author context as facts', () => {
    const a = analyzeByRules(collected({ context: { feature: 'Customization', action: 'Switch method', expected: 'Effects reset', actual: 'Effects remained' } }));
    expect(a.objective).toMatchObject({ basis: 'fact', text: 'Verify Customization — Switch method.' });
    expect(a.expectedResult).toMatchObject({ basis: 'fact', text: 'Effects reset' });
    expect(a.actualResult).toMatchObject({ basis: 'fact', text: 'Effects remained' });
  });
});
