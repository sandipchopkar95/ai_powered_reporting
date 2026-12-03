import type { AIAnalysisRequest, AIAnalysisResponse, AIProvider } from './AIProvider';
import { ProviderError } from './AIProvider';

export interface MockProviderOptions {
  model?: string;
  /** Return this object (or compute it from the request) instead of the default echo response. */
  respond?: (request: AIAnalysisRequest) => unknown;
  /** Fail every call with this error (simulates outages). */
  failWith?: { message: string; retryable?: boolean; status?: number };
  /** Artificial latency in ms. */
  delayMs?: number;
}

/**
 * Deterministic, offline provider for tests, demos and dry runs. It never calls a network service.
 * The default response is built only from the prompt's facts and labels everything else as undetermined.
 * Env overrides (useful in integration tests): PW_AI_MOCK_FAIL=1 makes every call fail.
 */
export class MockProvider implements AIProvider {
  readonly name = 'mock';
  readonly model: string;
  readonly calls: AIAnalysisRequest[] = [];

  constructor(private readonly opts: MockProviderOptions = {}) {
    this.model = opts.model ?? 'mock-1';
  }

  async analyze(request: AIAnalysisRequest): Promise<AIAnalysisResponse> {
    this.calls.push(request);
    if (this.opts.delayMs) await new Promise(r => setTimeout(r, this.opts.delayMs));
    const fail = this.opts.failWith ?? (process.env.PW_AI_MOCK_FAIL === '1' ? { message: 'Mock provider outage (PW_AI_MOCK_FAIL=1)', retryable: false, status: 503 } : undefined);
    if (fail) throw new ProviderError(fail.message, fail.retryable ?? false, fail.status);
    if (this.opts.respond) return { json: this.opts.respond(request), model: this.model };
    return { json: defaultMockAnalysis(request.prompt), model: this.model };
  }
}

function between(prompt: string, label: string): string | undefined {
  const m = new RegExp(`^${label}:\\s*(.+)$`, 'm').exec(prompt);
  return m?.[1]?.trim();
}

function defaultMockAnalysis(prompt: string) {
  const title = between(prompt, 'Test title') ?? 'Unknown test';
  const error = between(prompt, 'Primary error') ?? 'No error message captured';
  const failingStep = between(prompt, 'Failing step');
  const und = { text: 'Could not be determined from the available evidence.', basis: 'undetermined', evidenceRefs: [] };
  return {
    testCaseName: title,
    objective: { text: `Verify the behavior described by the test title "${title}".`, basis: 'hypothesis', evidenceRefs: ['test.title'] },
    scenario: und,
    steps: [],
    expectedResult: und,
    actualResult: { text: error, basis: 'fact', evidenceRefs: ['error.message'] },
    failurePoint: failingStep
      ? { text: failingStep, basis: 'fact', evidenceRefs: ['steps'] }
      : und,
    rootCause: { text: '[mock] No real AI analysis was performed (mock provider).', basis: 'hypothesis', evidenceRefs: [] },
    classification: /timeout|timed out/i.test(error) ? 'Timeout / Synchronization Issue' : 'Unknown',
    confidence: 0.1,
    suggestedResolution: [{ text: '[mock] Configure a real provider (anthropic/openai) for actionable suggestions.', basis: 'hypothesis', evidenceRefs: [] }],
  };
}
