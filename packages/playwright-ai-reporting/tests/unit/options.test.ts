import { describe, expect, it } from 'vitest';
import * as path from 'node:path';
import { resolveOptions, isCI } from '../../src/config/options';

describe('resolveOptions', () => {
  it('applies safe defaults (privacy-sensitive evidence off)', () => {
    const { options } = resolveOptions({}, { ANTHROPIC_API_KEY: 'k' }, '/repo');
    expect(options.enabled).toBe(true);
    expect(options.aiEnabled).toBe(true);
    expect(options.provider).toBe('anthropic');
    expect(options.model).toBe('claude-opus-5-5');
    expect(options.concurrency).toBe(2);
    expect(options.maxFailuresToAnalyze).toBe(300);
    expect(options.reuseSimilarAnalyses).toBe(true);
    expect(options.outputDir).toBe(path.resolve('/repo', 'ai-failure-report'));
    expect(options.evidence.screenshots).toBe(false);
    expect(options.evidence.sourceSnippet).toBe(false);
    expect(options.evidence.consoleLogs).toBe(false);
    expect(options.evidence.networkLogs).toBe(false);
    expect(options.evidence.customLogs).toBe(false);
    expect(options.embed.inResults).toBe(true);
    expect(options.embed.allure).toEqual({});
  });

  it('disables AI (but not reporting) when the API key env var is missing', () => {
    const { options } = resolveOptions({ provider: 'openai', model: 'm' }, {}, '/repo');
    expect(options.enabled).toBe(true);
    expect(options.aiEnabled).toBe(false);
    expect(options.aiDisabledReason).toContain('OPENAI_API_KEY');
  });

  it('honors a custom apiKeyEnv and never accepts an apiKey option', () => {
    const { options, warnings } = resolveOptions({ apiKeyEnv: 'MY_KEY', apiKey: 'sk-secret' } as never, { MY_KEY: 'x' }, '/repo');
    expect(options.aiEnabled).toBe(true);
    expect(JSON.stringify(options)).not.toContain('sk-secret');
    expect(warnings.join()).toMatch(/apiKey.*not supported/);
  });

  it('treats empty or blank PW_AI_* variables as unset (e.g. "PW_AI_MODEL=" in a .env file)', () => {
    const { options, warnings } = resolveOptions(
      { model: 'from-config' },
      { ANTHROPIC_API_KEY: 'k', PW_AI_MODEL: '', PW_AI_PROVIDER: ' ', PW_AI_RUN_IN: '' },
      '/repo',
    );
    expect(options.model).toBe('from-config');
    expect(options.provider).toBe('anthropic');
    expect(options.runIn).toBe('always');
    expect(options.aiEnabled).toBe(true);
    expect(warnings).toEqual([]);
    expect(resolveOptions({}, { ANTHROPIC_API_KEY: 'k', PW_AI_MODEL: '' }, '/repo').options.model).toBe('claude-opus-5-5');
  });

  it('environment variables override config', () => {
    const { options } = resolveOptions({ enabled: true, provider: 'anthropic' }, { PW_AI_REPORTING_ENABLED: 'false', PW_AI_PROVIDER: 'mock', PW_AI_MODEL: 'x' }, '/repo');
    expect(options.enabled).toBe(false);
    expect(options.provider).toBe('mock');
    expect(options.model).toBe('x');
  });

  it('runIn ci / local / never', () => {
    expect(resolveOptions({ provider: 'mock', runIn: 'ci' }, {}, '/r').options.aiEnabled).toBe(false);
    expect(resolveOptions({ provider: 'mock', runIn: 'ci' }, { CI: 'true' }, '/r').options.aiEnabled).toBe(true);
    expect(resolveOptions({ provider: 'mock', runIn: 'local' }, { CI: '1' }, '/r').options.aiEnabled).toBe(false);
    expect(resolveOptions({ provider: 'mock', runIn: 'never' }, {}, '/r').options.aiEnabled).toBe(false);
  });

  it('analyzeScreenshots is a shortcut for evidence.screenshots, evidence wins when both set', () => {
    expect(resolveOptions({ analyzeScreenshots: true }, {}, '/r').options.evidence.screenshots).toBe(true);
    expect(resolveOptions({ analyzeScreenshots: true, evidence: { screenshots: false } }, {}, '/r').options.evidence.screenshots).toBe(false);
  });

  it('rejects invalid numbers with a warning', () => {
    const { options, warnings } = resolveOptions({ concurrency: 0, timeoutMs: -1 }, {}, '/r');
    expect(options.concurrency).toBe(2);
    expect(options.maxFailuresToAnalyze).toBe(300);
    expect(options.reuseSimilarAnalyses).toBe(true);
    expect(options.timeoutMs).toBe(120_000);
    expect(warnings.length).toBe(2);
  });

  it('turns string redact patterns into escaped global regexes', () => {
    const { options } = resolveOptions({ redact: ['a.b', /x+/i] }, {}, '/r');
    expect(options.redact[0]!.test('a.b')).toBe(true);
    expect(options.redact[0]!.flags).toContain('g');
    expect(options.redact[1]!.flags).toBe('gi');
  });

  it('allure embedding can be disabled or pointed to a dir', () => {
    expect(resolveOptions({ embed: { allure: false } }, {}, '/r').options.embed.allure).toBe(false);
    expect(resolveOptions({ embed: { allure: { resultsDir: 'out/allure' } } }, {}, '/r').options.embed.allure).toEqual({ resultsDir: path.resolve('/r', 'out/allure') });
  });

  it('isCI detects common CI providers', () => {
    expect(isCI({})).toBe(false);
    expect(isCI({ CI: 'false' })).toBe(false);
    expect(isCI({ GITHUB_ACTIONS: 'true' })).toBe(true);
    expect(isCI({ TF_BUILD: 'True' })).toBe(true);
  });
});
