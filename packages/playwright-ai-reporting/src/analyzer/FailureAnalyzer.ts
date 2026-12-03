import type { CollectedTest } from '../models/FailureModels';
import type { AnalysisRecord, AnalysisSource, FailureAnalysis } from '../models/ReportingModels';
import type { ResolvedOptions } from '../config/options';
import type { AIProvider } from './providers/AIProvider';
import { ProviderError } from './providers/AIProvider';
import { createProvider } from './providers/registry';
import { ANALYSIS_SCHEMA, SCHEMA_NAME, SYSTEM_PROMPT, buildUserPrompt } from './prompts';
import { validateModelAnalysis, type ModelAnalysis } from './validate';
import { analyzeByRules, failureDetailsFor } from './FailureClassifier';
import { buildEvidence } from '../core/EvidenceBuilder';
import { Redactor } from '../core/Redactor';
import { failureSignature, groupIdFor } from '../core/FailureGrouper';
import { resultKey } from '../core/RetryResolver';

export interface Logger {
  info(msg: string): void;
  warn(msg: string): void;
}

/** Minimal promise semaphore for AI concurrency. */
class Limiter {
  private active = 0;
  private readonly queue: (() => void)[] = [];
  constructor(private readonly max: number) {}
  async run<T>(fn: () => Promise<T>): Promise<T> {
    if (this.active >= this.max) await new Promise<void>(r => this.queue.push(r));
    this.active++;
    try {
      return await fn();
    } finally {
      this.active--;
      this.queue.shift()?.();
    }
  }
}

/**
 * The common analysis engine: one per run, independent of any reporter.
 * Never throws from analyze(): on any AI problem it returns a rule-based analysis instead,
 * so reporting always completes and test statuses are never affected.
 */
export class FailureAnalyzer {
  private provider?: AIProvider;
  private aiActive: boolean;
  private aiStopReason?: string;
  private readonly limiter: Limiter;
  private aiCallsStarted = 0;
  readonly errors: string[] = [];
  readonly evidenceSent = new Set<string>();
  analyzedByAI = 0;
  fallbacks = 0;

  constructor(
    private readonly opts: ResolvedOptions,
    private readonly redactor: Redactor,
    private readonly logger: Logger,
  ) {
    this.aiActive = opts.aiEnabled;
    this.limiter = new Limiter(opts.concurrency);
  }

  get providerName(): string | undefined {
    return this.provider?.name ?? (this.opts.aiEnabled ? this.opts.provider : undefined);
  }
  get modelName(): string | undefined {
    return this.provider?.model ?? (this.opts.aiEnabled ? this.opts.model : undefined);
  }
  get aiEnabled(): boolean {
    return this.opts.aiEnabled;
  }

  private async getProvider(): Promise<AIProvider | undefined> {
    if (!this.aiActive) return undefined;
    if (this.provider) return this.provider;
    try {
      this.provider =
        this.opts.providerInstance ??
        (await createProvider(this.opts.provider, {
          model: this.opts.model,
          apiKey: this.opts.apiKeyEnv ? process.env[this.opts.apiKeyEnv] : undefined,
          baseURL: this.opts.baseURL,
          maxRetries: this.opts.maxRetries,
          timeoutMs: this.opts.timeoutMs,
          effort: this.opts.effort,
        }));
      return this.provider;
    } catch (e) {
      this.stopAI(`could not create provider "${this.opts.provider}": ${(e as Error).message}`);
      return undefined;
    }
  }

  private stopAI(reason: string) {
    if (!this.aiActive) return;
    this.aiActive = false;
    this.aiStopReason = this.redactor.redact(reason);
    this.errors.push(this.aiStopReason);
    this.logger.warn(`AI analysis disabled for the rest of this run: ${this.aiStopReason}`);
  }

  /** Analyze one final failed test. Never throws. */
  analyze(test: CollectedTest): Promise<AnalysisRecord> {
    return this.limiter.run(() => this.analyzeNow(test));
  }

  private async analyzeNow(test: CollectedTest): Promise<AnalysisRecord> {
    const started = Date.now();
    const finalRetry = test.attempts[test.attempts.length - 1]?.retry ?? 0;
    const evidence = buildEvidence(test, this.opts, this.redactor);
    let modelAnalysis: ModelAnalysis | undefined;
    let source: AnalysisSource = 'rules';
    let aiError: string | undefined;

    // Reserve the budget slot synchronously, before any await, so concurrent analyses can't overshoot.
    const withinBudget = this.aiActive && this.aiCallsStarted < this.opts.maxFailuresToAnalyze;
    if (withinBudget) this.aiCallsStarted++;
    const provider = withinBudget ? await this.getProvider() : undefined;
    if (provider && this.aiActive) {
      try {
        const response = await this.callWithGuard(provider, evidence.text, evidence.images);
        modelAnalysis = validateModelAnalysis(response);
        source = 'ai';
        this.analyzedByAI++;
        evidence.sent.forEach(s => this.evidenceSent.add(s));
      } catch (e) {
        aiError = this.redactor.redact(e instanceof Error ? e.message : String(e));
        this.errors.push(`${test.title}: ${aiError}`);
        if (e instanceof ProviderError && !e.retryable && e.status && [401, 403, 404].includes(e.status)) {
          this.stopAI(aiError);
        }
      }
    } else if (this.opts.aiEnabled && this.aiStopReason) {
      aiError = this.aiStopReason;
    } else if (this.opts.aiEnabled && !withinBudget) {
      aiError = `maxFailuresToAnalyze (${this.opts.maxFailuresToAnalyze}) reached`;
    }

    if (!modelAnalysis) {
      modelAnalysis = analyzeByRules(test);
      if (this.opts.aiEnabled) this.fallbacks++;
    }

    const analysis: FailureAnalysis = this.redactor.redactDeep({
      ...modelAnalysis,
      testCaseName: test.title, // always the real title
      steps: modelAnalysis.steps.length ? modelAnalysis.steps : analyzeByRules(test).steps,
      failureDetails: failureDetailsFor(test),
      evidence: evidence.references,
    });
    const signature = failureSignature(this.redactor.redact(test.errors[0]?.message ?? ''));
    return {
      key: resultKey(test.testId, finalRetry),
      testId: test.testId,
      retry: finalRetry,
      title: test.title,
      titlePath: test.titlePath,
      projectName: test.projectName,
      file: test.file,
      source,
      provider: source === 'ai' ? provider?.name : undefined,
      model: source === 'ai' ? provider?.model : undefined,
      aiError,
      analysis,
      signature,
      groupId: groupIdFor(signature),
      durationMs: Date.now() - started,
      createdAt: new Date().toISOString(),
    };
  }

  /** Hard wall-clock guard on top of the SDK's own timeout/retries. */
  private async callWithGuard(provider: AIProvider, evidenceText: string, images: ReturnType<typeof buildEvidence>['images']): Promise<unknown> {
    const controller = new AbortController();
    const budget = this.opts.timeoutMs * (this.opts.maxRetries + 1) + 5_000;
    let timer: NodeJS.Timeout | undefined;
    const guard = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        controller.abort();
        reject(new ProviderError(`AI analysis exceeded ${Math.round(budget / 1000)}s`, false));
      }, budget);
      timer.unref?.();
    });
    try {
      const res = await Promise.race([
        provider.analyze({
          system: SYSTEM_PROMPT,
          prompt: buildUserPrompt(evidenceText),
          images,
          jsonSchema: ANALYSIS_SCHEMA,
          schemaName: SCHEMA_NAME,
          maxOutputTokens: this.opts.maxOutputTokens,
          timeoutMs: this.opts.timeoutMs,
          signal: controller.signal,
        }),
        guard,
      ]);
      return res.json;
    } finally {
      if (timer) clearTimeout(timer);
    }
  }
}
