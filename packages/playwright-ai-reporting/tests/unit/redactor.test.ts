import { describe, expect, it } from 'vitest';
import { Redactor } from '../../src/core/Redactor';

describe('Redactor', () => {
  const r = new Redactor([/customer-\d+/g], ['super-secret-key-value']);

  it('masks bearer tokens, API keys, JWTs and keeps the key name for key=value', () => {
    const out = r.redact(
      [
        'Authorization: Bearer abcdefghijklmnop123',
        'key sk-ant-api03-ABCDEFGHIJKLMNOP',
        'jwt eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.abcdefghijk',
        'password=hunter22 next',
        '{"api_key": "abc123"}',
      ].join('\n'),
    );
    expect(out).not.toMatch(/abcdefghijklmnop123|sk-ant-api03|eyJhbGci|hunter22|abc123/);
    expect(out).toContain('Authorization: [REDACTED]');
    expect(out).toContain('password=[REDACTED] next');
    expect(out).toContain('"api_key": [REDACTED]');
  });

  it('masks literal secret values and custom patterns', () => {
    expect(r.redact('value super-secret-key-value here')).toBe('value [REDACTED] here');
    expect(r.redact('id customer-123 failed')).toBe('id [REDACTED] failed');
  });

  it('leaves ordinary test output untouched', () => {
    const s = 'expect(locator).toHaveText(expected) failed\nExpected string: "2"\nReceived string: "1"';
    expect(r.redact(s)).toBe(s);
  });

  it('redactDeep walks objects and arrays', () => {
    expect(r.redactDeep({ a: ['token password=x1'], b: { c: 'super-secret-key-value' }, n: 1 })).toEqual({ a: ['token password=[REDACTED]'], b: { c: '[REDACTED]' }, n: 1 });
  });
});
