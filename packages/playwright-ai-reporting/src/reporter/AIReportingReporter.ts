import type { FullConfig, FullResult, Reporter, Suite, TestCase, TestResult } from '@playwright/test/reporter';
import type { AIReportingOptions, ResolvedOptions } from '../config/options';
import { resolveOptions } from '../config/options';
import type { AnalysisRecord, AIReport } from '../models/ReportingModels';
import { collectTest } from '../collectors/FailureCollector';
import { FailureAnalyzer, type Logger } from '../analyzer/FailureAnalyzer';
import { Redactor } from '../core/Redactor';
import { isFinalFailedAttempt, isFinalFailure, isFlaky } from '../core/RetryResolver';
import { buildReport, computeStats, flakySummary } from '../core/ReportBuilder';
import { writeJSONReport } from '../generators/JSONReport';
import { writeHTMLReport, anchorFor } from '../generators/HTMLReport';
import { writeExcelReport } from '../generators/ExcelReport';
import { checkReporterSetup, embedInResult, embedPointer, findAllureResultsDir, hasPlaywrightHtmlReporter } from '../integrations/playwright/inResults';
import { enrichAllureResults, type AllureTarget } from '../integrations/allure/AllureWriter';
import { publishReport } from '../integrations/custom/api';
import * as path from 'node:path';

const PREFIX = '[ai-reporting]';

/**
 * Playwright reporter that adds AI failure analysis to existing reports and writes standalone
 * HTML/JSON/Excel AI reports.
 *
 * Guarantees:
 * - Never changes test results or the run status (onEnd returns nothing).
 * - Never throws out of a lifecycle method; every failure degrades to a warning.
 * - Only analyzes the final attempt of tests whose outcome is "unexpected"; flaky tests are counted.
 */
export class AIReportingReporter implements Reporter {
  private readonly opts: ResolvedOptions;
  private readonly logger: Logger;
  private readonly redactor: Redactor;
  private readonly analyzer?: FailureAnalyzer;
  private config?: FullConfig;
  private suite?: Suite;
  /** In-flight analyses keyed by test.id; value remembers which retry was analyzed. */
  private readonly pending = new Map<string, { retry: number; promise: Promise<AnalysisRecord> }>();
  private allureTargets: AllureTarget[] = [];
  private allureDir?: string;
  private report?: AIReport;

  constructor(options: AIReportingOptions = {}) {
    const { options: resolved, warnings } = resolveOptions(options);
    this.opts = resolved;
    this.logger = {
      info: (m: string) => console.log(`${PREFIX} ${m}`),
      warn: (m: string) => console.warn(`${PREFIX} ${m}`),
    };
    for (const w of warnings) this.logger.warn(w);
    this.redactor = new Redactor(resolved.redact, [resolved.apiKeyEnv ? process.env[resolved.apiKeyEnv] : undefined]);
    if (resolved.enabled) this.analyzer = new FailureAnalyzer(resolved, this.redactor, this.logger);
  }

  printsToStdio(): boolean {
    return false;
  }

  onBegin(config: FullConfig, suite: Suite): void {
    if (!this.opts.enabled) return;
    this.config = config;
    this.suite = suite;
    try {
      const cwd = process.cwd();
      for (const w of checkReporterSetup(config.reporter, this.opts.outputDir, cwd)) this.logger.warn(w);
      if (this.opts.embed.allure) this.allureDir = this.opts.embed.allure.resultsDir ?? findAllureResultsDir(config.reporter, cwd);
      if (!this.opts.aiEnabled) this.logger.info(`AI analysis off (${this.opts.aiDisabledReason ?? 'disabled'}); failures get rule-based analysis.`);
    } catch (e) {
      this.logger.warn(`setup check failed: ${(e as Error).message}`);
    }
  }

  onTestEnd(test: TestCase, result: TestResult): void {
    if (!this.analyzer) return;
    try {
      // Start analysis early for final failed attempts so AI calls overlap with the remaining tests.
      if (isFinalFailedAttempt(test, result)) this.startAnalysis(test, result);
    } catch (e) {
      this.logger.warn(`could not start analysis for "${test.title}": ${(e as Error).message}`);
    }
  }

  private startAnalysis(test: TestCase, result: TestResult): void {
    const existing = this.pending.get(test.id);
    if (existing && existing.retry === result.retry) return;
    // Fixture mode already analyzed this attempt: reuse its record instead of a second AI call.
    const reused = this.readFixtureRecord(test, result);
    if (reused) {
      this.pending.set(test.id, { retry: result.retry, promise: Promise.resolve(reused) });
      return;
    }
    const collected = collectTest(test, this.config, { result, skipAttachmentNames: this.ownAttachmentNames() });
    this.pending.set(test.id, { retry: result.retry, promise: this.analyzer!.analyze(collected) });
  }

  private withHtmlAttachment(): boolean {
    const v = this.opts.embed.htmlAttachment;
    return v === 'auto' ? hasPlaywrightHtmlReporter(this.config?.reporter) : v;
  }

  private ownAttachmentNames(): string[] {
    const n = this.opts.embed.attachmentName;
    return [n, `${n} (HTML)`, `${n} (data)`];
  }

  private readFixtureRecord(test: TestCase, result: TestResult): AnalysisRecord | undefined {
    const name = `${this.opts.embed.attachmentName} (data)`;
    const a = result.attachments.find(x => x.name === name && x.contentType === 'application/json' && x.body);
    if (!a?.body) return undefined;
    try {
      const rec = JSON.parse(a.body.toString('utf8')) as AnalysisRecord;
      return rec && rec.testId === test.id && rec.analysis ? rec : undefined;
    } catch {
      return undefined;
    }
  }

  async onEnd(fullResult: FullResult): Promise<void> {
    if (!this.analyzer || !this.suite) return;
    try {
      await this.finish(fullResult);
    } catch (e) {
      this.logger.warn(`AI reporting failed: ${this.redactor.redact((e as Error).stack ?? String(e))}`);
    }
    // Intentionally returns nothing: the run status is never changed.
  }

  private async finish(fullResult: FullResult): Promise<void> {
    const tests = this.suite!.allTests();
    const failures = tests.filter(isFinalFailure);

    // Make sure every final failure is analyzed exactly once, on its last result.
    for (const t of failures) {
      const last = t.results[t.results.length - 1]!;
      const p = this.pending.get(t.id);
      if (!p || p.retry !== last.retry) this.startAnalysis(t, last);
    }
    // Drop early analyses for tests that ended up not failing (defensive; should not happen).
    const failingIds = new Set(failures.map(t => t.id));
    for (const id of [...this.pending.keys()]) if (!failingIds.has(id)) this.pending.delete(id);

    if (failures.length) this.logger.info(`analyzing ${failures.length} failed test${failures.length === 1 ? '' : 's'}${this.opts.aiEnabled ? ` with ${this.opts.provider}/${this.opts.model}` : ''}…`);
    const records: AnalysisRecord[] = [];
    for (const t of failures) {
      const rec = await this.pending.get(t.id)!.promise;
      records.push(rec);
      const last = t.results[t.results.length - 1]!;
      if (this.opts.embed.inResults) {
        try {
          embedInResult(last, rec, this.opts.outputDir, this.opts.embed.attachmentName, this.withHtmlAttachment());
          for (const earlier of t.results.slice(0, -1)) {
            if (earlier.status !== 'passed' && earlier.status !== 'skipped') embedPointer(earlier, this.opts.embed.attachmentName, last.retry);
          }
        } catch (e) {
          this.logger.warn(`could not attach analysis to "${t.title}": ${(e as Error).message}`);
        }
      }
      this.allureTargets.push({ record: rec, name: t.title, startMs: last.startTime.getTime() });
    }

    const analyzer = this.analyzer!;
    this.report = buildReport({
      stats: computeStats(tests, fullResult),
      records,
      flaky: tests.filter(isFlaky).map(flakySummary),
      ai: {
        enabled: this.opts.aiEnabled,
        provider: records.find(r => r.source === 'ai')?.provider ?? analyzer.providerName,
        model: records.find(r => r.source === 'ai')?.model ?? analyzer.modelName,
        analyzed: records.filter(r => r.source === 'ai' && !r.reusedFrom).length,
        reused: records.filter(r => r.reusedFrom).length,
        fallbacks: this.opts.aiEnabled ? records.filter(r => r.source !== 'ai').length : 0,
        errors: [...(this.opts.aiEnabled ? [] : [`AI disabled: ${this.opts.aiDisabledReason ?? 'disabled'}`]), ...analyzer.errors].slice(0, 50),
      },
      evidenceSent: [...analyzer.evidenceSent].sort(),
    });

    const written: string[] = [];
    const tryWrite = async (label: string, fn: () => Promise<string>) => {
      try {
        written.push(await fn());
      } catch (e) {
        this.logger.warn(`could not write ${label} report: ${(e as Error).message}`);
      }
    };
    if (this.opts.generateJson) await tryWrite('JSON', () => writeJSONReport(this.report!, this.opts.outputDir));
    if (this.opts.generateHtml) await tryWrite('HTML', () => writeHTMLReport(this.report!, this.opts.outputDir, this.opts.title));
    if (this.opts.generateExcel) await tryWrite('Excel', () => writeExcelReport(this.report!, this.opts.outputDir));

    publishReport(this.report);
    if (this.opts.printSummary) this.printSummary(written);
  }

  async onExit(): Promise<void> {
    // Allure: allure-playwright writes results and flushes attachments asynchronously during the run;
    // by onExit every reporter has finished onEnd, so the result files are final.
    if (!this.analyzer || !this.allureDir || !this.allureTargets.length) return;
    try {
      const res = await enrichAllureResults(this.allureDir, this.allureTargets, this.opts.embed.attachmentName);
      if (res.skipped) this.logger.warn(`Allure: ${res.skipped}`);
      else if (res.unmatched.length) this.logger.warn(`Allure: attached ${res.attached}, could not match ${res.unmatched.length} result(s).`);
    } catch (e) {
      this.logger.warn(`Allure enrichment failed: ${(e as Error).message}`);
    }
  }

  private printSummary(written: string[]): void {
    const r = this.report!;
    const s = r.stats;
    const lines = [`${s.failed} failed, ${s.flaky} flaky, ${s.passed} passed, ${s.skipped} skipped (of ${s.total}).`];
    if (r.failures.length) {
      const cats = Object.entries(r.categories)
        .filter(([, n]) => n > 0)
        .map(([c, n]) => `${c}: ${n}`)
        .join(', ');
      lines.push(`Failure categories — ${cats}.`);
      if (r.ai.enabled) lines.push(`AI analyzed ${r.ai.analyzed}${r.ai.reused ? `, reused for ${r.ai.reused} identical failure${r.ai.reused === 1 ? '' : 's'}` : ''}, rule-based fallback ${r.ai.fallbacks}.`);
    }
    const html = written.find(f => f.endsWith('.html'));
    if (html) lines.push(`AI report: ${path.relative(process.cwd(), html) || html}`);
    this.logger.info(lines.join(' '));
  }
}

export { anchorFor };
export default AIReportingReporter;
