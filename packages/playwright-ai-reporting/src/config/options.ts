import * as path from 'node:path';
import type { AIProvider } from '../analyzer/providers/AIProvider';

export type BuiltInProvider = 'anthropic' | 'openai' | 'mock';

export interface EvidenceOptions {
  /** Trimmed stack traces. Default: true. */
  stackTrace?: boolean;
  /** Step titles, categories and step errors. Default: true. */
  steps?: boolean;
  /** Code snippet around the failing line that Playwright attaches to the error. Default: false. */
  sourceSnippet?: boolean;
  /** Send the failure screenshot (image) to the AI. Default: false. */
  screenshots?: boolean;
  /** Skip screenshots bigger than this. Default: 1 MB. */
  maxScreenshotBytes?: number;
  /** At most this many screenshots per test. Default: 1. */
  maxScreenshots?: number;
  /** Test stdout/stderr and attachments whose name contains "console". Default: false. */
  consoleLogs?: boolean;
  /** Attachments whose name contains "network" or "har". Default: false. */
  networkLogs?: boolean;
  /** Text attachments not matched above (custom logs). Default: false. */
  customLogs?: boolean;
  /**
   * Playwright's page snapshot saved on failure (the "error-context" attachment: the page's
   * accessibility tree as text). Shows what the page displayed, e.g. an outage banner. Default: false.
   * The rule-based analysis always reads it locally; this option only controls sending it to the AI.
   */
  pageSnapshot?: boolean;
  /** Context recorded via addFailureContext(). Default: true. */
  testContext?: boolean;
  /** Browser / OS / CI information. Default: true. */
  environment?: boolean;
  /** Max characters per log/text block sent to the AI. Default: 4000. */
  maxLogChars?: number;
}

export interface EmbedOptions {
  /**
   * Push an "AI Failure Analysis" attachment onto the final Playwright TestResult in onEnd, so
   * reporters that build their output in onEnd and run AFTER this reporter (Playwright HTML,
   * Reporting-Labs, most custom reporters) show it on the failed test. List this reporter first.
   * Relies on current Playwright behavior (sequential onEnd) — see README. Default: true.
   */
  inResults?: boolean;
  /**
   * Add the analysis as an attachment to the matching Allure result in allure-results after the run.
   * `true` = auto-detect ./allure-results (or allure-playwright's configured resultsDir). Default: true.
   */
  allure?: boolean | { resultsDir: string };
  /** Attachment name used in all integrations. Default: "AI Failure Analysis". */
  attachmentName?: string;
  /**
   * Also add a formatted "<name> (HTML)" attachment (Playwright HTML opens it in a new tab).
   * "auto" (default) adds it only when Playwright's 'html' reporter is configured, because other
   * reporters (e.g. Reporting-Labs) would show its raw HTML source as text.
   */
  htmlAttachment?: boolean | 'auto';
}

export interface AIReportingOptions {
  /** Master switch. When false the reporter does nothing at all. Default: true. Env: PW_AI_REPORTING_ENABLED. */
  enabled?: boolean;
  /**
   * Where AI analysis runs. "always" (default), "ci" (only when CI env var is set), "local", or "never"
   * (collect + rule-based analysis only, no AI calls). Env: PW_AI_RUN_IN.
   */
  runIn?: 'always' | 'ci' | 'local' | 'never';
  /** AI provider: "anthropic", "openai", "mock", or a name registered with registerProvider(). Env: PW_AI_PROVIDER. */
  provider?: BuiltInProvider | (string & {});
  /** Model id. Defaults per provider. Env: PW_AI_MODEL. */
  model?: string;
  /** Name of the env var holding the API key. Defaults: ANTHROPIC_API_KEY / OPENAI_API_KEY. The key itself is never accepted in config. */
  apiKeyEnv?: string;
  /** Override API base URL (proxies / gateways). */
  baseURL?: string;
  /** Optional effort hint for providers/models that support it (Anthropic output_config.effort, OpenAI reasoning_effort). */
  effort?: 'low' | 'medium' | 'high';
  /** Parallel AI requests. Default: 2. */
  concurrency?: number;
  /** Per-request timeout. Default: 120000 ms. */
  timeoutMs?: number;
  /** Retries on 429/5xx/network errors. Default: 2. */
  maxRetries?: number;
  /** Upper bound of failures sent to AI per run (rest get rule-based analysis). Default: 300. */
  maxFailuresToAnalyze?: number;
  /**
   * Analyze identical failures once: failures with the same normalized error message at the same
   * source location share one AI call. The others reuse its root cause, category and resolution
   * (marked as reused) and keep their own steps, expected/actual result and failure details.
   * Reused analyses do not count against maxFailuresToAnalyze. Default: true.
   */
  reuseSimilarAnalyses?: boolean;
  /** Max output tokens per analysis. Default: 4096. */
  maxOutputTokens?: number;
  /** Output folder for the standalone AI reports. Must not be inside another reporter's output folder. Default: "ai-failure-report". */
  outputDir?: string;
  generateHtml?: boolean;
  generateJson?: boolean;
  generateExcel?: boolean;
  /** Shortcut for evidence.screenshots. */
  analyzeScreenshots?: boolean;
  evidence?: EvidenceOptions;
  /** Extra redaction patterns applied to every text sent to the AI and written to reports. */
  redact?: (string | RegExp)[];
  embed?: EmbedOptions;
  /** Print a short summary to the console at the end. Default: true. */
  printSummary?: boolean;
  /** Custom provider instance (advanced / tests). Takes precedence over `provider`. */
  providerInstance?: AIProvider;
  /** Report title. */
  title?: string;
}

export interface ResolvedOptions {
  enabled: boolean;
  aiEnabled: boolean;
  aiDisabledReason?: string;
  runIn: 'always' | 'ci' | 'local' | 'never';
  provider: string;
  model: string;
  apiKeyEnv: string;
  baseURL?: string;
  effort?: 'low' | 'medium' | 'high';
  concurrency: number;
  timeoutMs: number;
  maxRetries: number;
  maxFailuresToAnalyze: number;
  reuseSimilarAnalyses: boolean;
  maxOutputTokens: number;
  outputDir: string;
  generateHtml: boolean;
  generateJson: boolean;
  generateExcel: boolean;
  evidence: Required<EvidenceOptions>;
  redact: RegExp[];
  embed: { inResults: boolean; allure: false | { resultsDir?: string }; attachmentName: string; htmlAttachment: boolean | 'auto' };
  printSummary: boolean;
  providerInstance?: AIProvider;
  title: string;
}

export const DEFAULT_MODELS: Record<string, string> = {
  anthropic: 'claude-opus-5-5',
  openai: 'gpt-5',
  mock: 'mock-1',
};

export const DEFAULT_KEY_ENV: Record<string, string> = {
  anthropic: 'ANTHROPIC_API_KEY',
  openai: 'OPENAI_API_KEY',
  mock: '',
};

const DEFAULT_EVIDENCE: Required<EvidenceOptions> = {
  stackTrace: true,
  steps: true,
  sourceSnippet: false,
  screenshots: false,
  maxScreenshotBytes: 1_000_000,
  maxScreenshots: 1,
  consoleLogs: false,
  networkLogs: false,
  customLogs: false,
  pageSnapshot: false,
  testContext: true,
  environment: true,
  maxLogChars: 4000,
};

export function parseBool(v: string | undefined): boolean | undefined {
  if (v === undefined || v === '') return undefined;
  const s = v.trim().toLowerCase();
  if (['1', 'true', 'yes', 'on'].includes(s)) return true;
  if (['0', 'false', 'no', 'off'].includes(s)) return false;
  return undefined;
}

/** An env var that is unset, empty or only whitespace (e.g. `PW_AI_MODEL=` in a .env file) counts as not set. */
export function envStr(v: string | undefined): string | undefined {
  const s = v?.trim();
  return s ? s : undefined;
}

function posInt(name: string, v: unknown, def: number, warnings: string[], min = 1): number {
  if (v === undefined) return def;
  if (typeof v !== 'number' || !Number.isFinite(v) || v < min) {
    warnings.push(`Option "${name}" must be a number >= ${min}; using default ${def}.`);
    return def;
  }
  return Math.floor(v);
}

export function isCI(env: NodeJS.ProcessEnv = process.env): boolean {
  return !!(env.CI && parseBool(env.CI) !== false) || !!env.GITHUB_ACTIONS || !!env.TF_BUILD || !!env.GITLAB_CI || !!env.JENKINS_URL || !!env.BUILDKITE;
}

export function resolveOptions(
  user: AIReportingOptions = {},
  env: NodeJS.ProcessEnv = process.env,
  cwd: string = process.cwd(),
): { options: ResolvedOptions; warnings: string[] } {
  const warnings: string[] = [];
  if (user && typeof user !== 'object') {
    warnings.push('Reporter options must be an object; using defaults.');
    user = {};
  }
  if ('apiKey' in (user as Record<string, unknown>)) {
    warnings.push('Option "apiKey" is not supported and was ignored: provide the key through an environment variable (see apiKeyEnv).');
  }

  const enabled = parseBool(env.PW_AI_REPORTING_ENABLED) ?? user.enabled ?? true;
  const runInRaw = (envStr(env.PW_AI_RUN_IN) as ResolvedOptions['runIn'] | undefined) ?? user.runIn ?? 'always';
  const runIn = (['always', 'ci', 'local', 'never'] as const).includes(runInRaw) ? runInRaw : 'always';
  if (runIn !== runInRaw) warnings.push(`Unknown runIn "${String(runInRaw)}"; using "always".`);

  const provider = envStr(env.PW_AI_PROVIDER) ?? (user.providerInstance?.name || user.provider || 'anthropic').trim();
  const model = envStr(env.PW_AI_MODEL) ?? (user.model || user.providerInstance?.model || DEFAULT_MODELS[provider] || '');
  const apiKeyEnv = user.apiKeyEnv ?? DEFAULT_KEY_ENV[provider] ?? `${provider.toUpperCase()}_API_KEY`;

  let aiEnabled = enabled;
  let aiDisabledReason: string | undefined;
  const ci = isCI(env);
  if (runIn === 'never') {
    aiEnabled = false;
    aiDisabledReason = 'runIn is "never"';
  } else if (runIn === 'ci' && !ci) {
    aiEnabled = false;
    aiDisabledReason = 'runIn is "ci" and this is not a CI environment';
  } else if (runIn === 'local' && ci) {
    aiEnabled = false;
    aiDisabledReason = 'runIn is "local" and this is a CI environment';
  }
  if (aiEnabled && !user.providerInstance && apiKeyEnv && !env[apiKeyEnv] && provider !== 'mock') {
    aiEnabled = false;
    aiDisabledReason = `environment variable ${apiKeyEnv} is not set`;
  }
  if (aiEnabled && !model) {
    aiEnabled = false;
    aiDisabledReason = `no model configured for provider "${provider}"`;
  }

  const outputDir = path.resolve(cwd, user.outputDir ?? 'ai-failure-report');
  const evidence: Required<EvidenceOptions> = { ...DEFAULT_EVIDENCE, ...(user.evidence ?? {}) };
  if (user.analyzeScreenshots !== undefined && user.evidence?.screenshots === undefined) {
    evidence.screenshots = user.analyzeScreenshots;
  }
  evidence.maxScreenshotBytes = posInt('evidence.maxScreenshotBytes', evidence.maxScreenshotBytes, DEFAULT_EVIDENCE.maxScreenshotBytes, warnings);
  evidence.maxScreenshots = posInt('evidence.maxScreenshots', evidence.maxScreenshots, DEFAULT_EVIDENCE.maxScreenshots, warnings, 0);
  evidence.maxLogChars = posInt('evidence.maxLogChars', evidence.maxLogChars, DEFAULT_EVIDENCE.maxLogChars, warnings, 100);

  const redact: RegExp[] = [];
  for (const r of user.redact ?? []) {
    if (r instanceof RegExp) redact.push(new RegExp(r.source, r.flags.includes('g') ? r.flags : r.flags + 'g'));
    else if (typeof r === 'string' && r) redact.push(new RegExp(r.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g'));
  }

  const embedUser = user.embed ?? {};
  let allure: ResolvedOptions['embed']['allure'];
  if (embedUser.allure === false) allure = false;
  else if (embedUser.allure && typeof embedUser.allure === 'object') allure = { resultsDir: path.resolve(cwd, embedUser.allure.resultsDir) };
  else allure = {};

  return {
    options: {
      enabled,
      aiEnabled,
      aiDisabledReason,
      runIn,
      provider,
      model,
      apiKeyEnv,
      baseURL: user.baseURL,
      effort: user.effort,
      concurrency: posInt('concurrency', user.concurrency, 2, warnings),
      timeoutMs: posInt('timeoutMs', user.timeoutMs, 120_000, warnings, 1000),
      maxRetries: posInt('maxRetries', user.maxRetries, 2, warnings, 0),
      reuseSimilarAnalyses: user.reuseSimilarAnalyses !== false,
      maxFailuresToAnalyze: posInt('maxFailuresToAnalyze', user.maxFailuresToAnalyze, 300, warnings, 0),
      maxOutputTokens: posInt('maxOutputTokens', user.maxOutputTokens, 4096, warnings, 256),
      outputDir,
      generateHtml: user.generateHtml ?? true,
      generateJson: user.generateJson ?? true,
      generateExcel: user.generateExcel ?? true,
      evidence,
      redact,
      embed: {
        inResults: embedUser.inResults ?? true,
        allure,
        attachmentName: embedUser.attachmentName ?? 'AI Failure Analysis',
        htmlAttachment: embedUser.htmlAttachment ?? 'auto',
      },
      printSummary: user.printSummary ?? true,
      providerInstance: user.providerInstance,
      title: user.title ?? 'AI Failure Analysis Report',
    },
    warnings,
  };
}
