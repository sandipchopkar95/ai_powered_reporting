# playwright-ai-reporting

[![npm](https://img.shields.io/npm/v/playwright-ai-reporting.svg)](https://www.npmjs.com/package/playwright-ai-reporting) [![license: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

```bash
npm install -D playwright-ai-reporting
```

AI failure analysis for Playwright tests. It works with the reporters you already use.

Add one reporter to `playwright.config.ts`. After `npx playwright test`, each final failed test gets an **AI Failure Analysis** in:

- the reports you already use: Playwright HTML, Allure, Reporting-Labs, or your own reporter.
- standalone AI reports in HTML, JSON and Excel, with categories, grouped failures and a root-cause summary.

You don't change your tests or your reporters. Test results and the run's exit code are never modified.

---

## Contents

1. [What you get](#what-you-get)
2. [How it works](#how-it-works)
3. [Installation](#installation)
4. [Quick start](#quick-start)
5. [Team setup guide](#team-setup-guide): [API key](#1-get-an-anthropic-api-key), [setting the key](#2-set-the-key-as-an-environment-variable), [where the analysis appears](#4-where-the-analysis-appears), [extra folder](#5-files-the-package-adds-to-your-project), [existing reporter settings](#6-projects-that-already-have-custom-allure-or-reporting-labs-settings)
6. [Configuration reference](#configuration-reference)
7. [Cost control](#cost-control)
8. [AI providers and environment variables](#ai-providers-and-environment-variables)
9. [Reporter integrations](#reporter-integrations): [Playwright HTML](#playwright-html), [Allure](#allure), [Reporting-Labs](#reporting-labs), [custom reporters](#custom-reporters), [fixture mode](#fixture-mode-optional)
10. [Adding test context (optional)](#adding-test-context-optional)
11. [Report outputs](#report-outputs)
12. [Retries and flaky tests](#retries-and-flaky-tests)
13. [CI/CD](#cicd)
14. [Privacy and security](#privacy-and-security)
15. [Troubleshooting](#troubleshooting)
16. [Compatibility](#compatibility)
17. [Development, publishing and versioning](#development-publishing-and-versioning)

---

## What you get

For every **final** failed test, the analysis contains:

| Section | Content |
|---|---|
| **A. Test case understanding** | Test name, objective, scenario, steps executed, expected result, actual result |
| **B. Failure analysis** | Failure point, failure details (the exact error and stack), root cause, classification, suggested resolution, evidence |

Each statement is labelled:

- **Confirmed**: taken directly from execution evidence (error, steps, assertion values, your context). It cites that evidence, for example `error[0].message` or `step[4]`.
- **AI hypothesis**: inferred by the AI. Verify it before acting.
- **Undetermined**: the evidence doesn't answer it. The text says *"Could not be determined from the available evidence."*

The package enforces this labelling. If the AI marks something as fact without citing evidence, it is downgraded to a hypothesis. The test name and failure details always come from Playwright, never from the AI.

The classification is one of: Application Bug, Automation Issue, Environment Issue, Test Data Issue, Configuration Issue, Timeout / Synchronization Issue, Unknown.

## How it works

```
                 Playwright reporter API (onBegin / onTestEnd / onEnd / onExit)
                                     │
        ┌────────────────────────────▼────────────────────────────┐
        │  Collectors: test, steps, errors, attachments, retries,  │
        │  environment, context from addFailureContext()           │
        └────────────────────────────┬────────────────────────────┘
                                     │  final failed attempts only
        ┌────────────────────────────▼────────────────────────────┐
        │  Evidence builder: applies your evidence options and     │
        │  redaction; it alone decides what may leave the machine  │
        └────────────────────────────┬────────────────────────────┘
        ┌────────────────────────────▼────────────────────────────┐
        │  Analysis engine: provider (Anthropic / OpenAI / custom) │
        │  with structured JSON output, concurrency limit, timeout,│
        │  budget; falls back to built-in rules if the AI fails    │
        └────────────────────────────┬────────────────────────────┘
               ┌─────────────────────┼──────────────────────┐
     ┌─────────▼─────────┐ ┌─────────▼─────────┐ ┌──────────▼─────────┐
     │ Integrations      │ │ Standalone reports│ │ Custom reporter API│
     │ Playwright HTML,  │ │ HTML / JSON /     │ │ getAIAnalysis(),   │
     │ Reporting-Labs,   │ │ Excel             │ │ onAIAnalysisReady()│
     │ Allure            │ │                   │ │ loadAIReport()     │
     └───────────────────┘ └───────────────────┘ └────────────────────┘
```

- Analysis of a failed test **starts as soon as its final attempt ends** (in `onTestEnd`). AI calls therefore overlap with the rest of the run.
- If the AI is disabled, has no key, times out, is rate-limited or returns unusable output, that test gets a **rule-based analysis**. Reports are always produced.
- The rule-based analysis classifies by the main failure, not by incidental wording: a locator that was never found within its timeout is a *Timeout / Synchronization Issue*, even when the test timeout then closed the browser. It also reads Playwright's page snapshot locally (nothing is sent). If the page showed an availability message such as "temporarily unavailable" or "Bad Gateway", the failure is classified as an *Environment Issue* and the message is quoted.
- Lifecycle methods never throw. Problems are printed as `[ai-reporting] …` warnings.

## Installation

The package is published on the public npm registry. No `.npmrc` or token is needed to install it.

```bash
npm install -D playwright-ai-reporting
```

Requirements: Node.js 18.18+ and `@playwright/test` 1.40 or later (the test suite runs against 1.65.2). You don't need Allure or Reporting-Labs installed unless you use them.

## Quick start

```ts
// playwright.config.ts
import { defineConfig } from '@playwright/test';

export default defineConfig({
  retries: process.env.CI ? 1 : 0,
  reporter: [
    // 1. Put the AI reporter FIRST so the reporters after it can show the analysis.
    ['playwright-ai-reporting', {
      provider: 'anthropic',             // or 'openai'
      model: 'claude-opus-5-5',
      outputDir: 'ai-failure-report',
    }],
    // 2. Your existing reporters, unchanged.
    ['html', { open: 'never' }],
    ['allure-playwright'],
  ],
});
```

```bash
export ANTHROPIC_API_KEY=...        # PowerShell: $env:ANTHROPIC_API_KEY="..."
npx playwright test
```

You'll see a summary line like this:

```
[ai-reporting] 4 failed, 1 flaky, 2 passed, 1 skipped (of 8). Failure categories — Application Bug: 2, Timeout / Synchronization Issue: 2. AI analyzed 4, rule-based fallback 0. AI report: ai-failure-report/index.html
```

> **Order matters.** The Playwright HTML reporter and Reporting-Labs build their reports when the run ends. They only show the analysis if the AI reporter is listed before them. The package warns if it isn't.

## Team setup guide

Follow these steps to add the package to a team's Playwright project.

### 1. Get an Anthropic API key

API keys come from the **Claude Console**: <https://console.anthropic.com>. A claude.ai chat subscription is billed separately and does not include API access.

1. Sign in, or create an account.
2. Open **Settings → API Keys → Create Key**. Give it a recognizable name, for example `playwright-ai-reporting`.
3. Copy the key, which starts with `sk-ant-`. The Console shows it only once.
4. Open **Settings → Billing** and add credits or a payment method. The key does not work until you do.

If your company already has an Anthropic organization, ask its admin to invite you, or to create the key. The usage is then billed to the company account. Track usage and cost in the Console under **Usage**.

To use OpenAI, create a key at <https://platform.openai.com/api-keys>. Set it as `OPENAI_API_KEY` and set `provider: 'openai'` with an explicit `model`.

### 2. Set the key as an environment variable

Keep the key out of `playwright.config.ts`, committed files, tickets and chat. The package reads the key **only** from the environment. If an `apiKey` option is set, the package ignores it and prints a warning.

**Local: current PowerShell window only**

```powershell
$env:ANTHROPIC_API_KEY = "sk-ant-..."
npx playwright test
```

**Local: permanent for your Windows user.** Open a new terminal afterwards.

```powershell
setx ANTHROPIC_API_KEY "sk-ant-..."
```

**Local: macOS or Linux**

```bash
export ANTHROPIC_API_KEY="sk-ant-..."   # add to ~/.zshrc or ~/.bashrc to keep it
```

**CI/CD:** store the key as a secret named `ANTHROPIC_API_KEY`, then pass it to the test step. GitHub Actions example:

```yaml
- run: npx playwright test
  env:
    ANTHROPIC_API_KEY: ${{ secrets.ANTHROPIC_API_KEY }}
```

When the key reaches the reporter, the console prints this line at the end of a run that has failures:

```
[ai-reporting] analyzing 1 failed test with anthropic/claude-opus-5-5…
```

If the console prints `AI analysis off (ANTHROPIC_API_KEY not set)` instead, the key did not reach that terminal. After `setx`, open a new terminal and run again.

**Team members without a key:** nothing breaks. Their failures get a rule-based analysis, and the console prints one line saying AI is off. To switch the reporter off completely, set `PW_AI_REPORTING_ENABLED=false`.

**Cost:** at most one API call per *distinct* failure per run: identical failures share one call, and the total is capped by `maxFailuresToAnalyze` (default 300). Passed, skipped and flaky tests are not sent. See [Cost control](#cost-control) to analyze every failure cheaply.

### 3. Install the package in the shared test project

Add the package to the shared project's `devDependencies`. Everyone then gets it with `npm install`:

```bash
npm install -D playwright-ai-reporting
```

Next, add the reporter to `playwright.config.ts` as the **first** entry. Leave your existing reporters and their options as they are:

```ts
reporter: [
  ['playwright-ai-reporting', { outputDir: 'ai-failure-report' }], // must be first
  ['reporting-labs', { /* your existing options, unchanged */ }],
  ['allure-playwright', { /* your existing options, unchanged */ }],
],
```

> If `playwright.config.ts` references the package and a team member has not run `npm install`, Playwright stops with "Cannot find module". Commit the `package.json` and `package-lock.json` change together with the config change.

After that, run tests as usual. The package does not change any other part of the workflow.

### 4. Where the analysis appears

Example: a test that fails on its first attempt and again on `Retry #1`.

| Where | What you see |
|---|---|
| **Retry #1 tab** (the final attempt) in Reporting-Labs or the Playwright HTML report | A new attachment section titled **"AI Failure Analysis"**, next to Screenshot, Trace and Error context. It contains the analysis as plain text. The Playwright HTML report also gets an "AI Failure Analysis (HTML)" link with a formatted version. |
| **First attempt tab** | One line that points to the `Retry #1` tab. The package analyzes the test **once**, on the final attempt. |
| **Allure** | The same "AI Failure Analysis" attachment on the failed test result. |
| **Standalone report** | `ai-failure-report/index.html`, with totals, categories, similar failures grouped together, flaky tests and filters. See [Report outputs](#report-outputs). |

The test's status, errors, steps, screenshots and trace are never changed. The package only adds the analysis. A failed test still counts as **one** failure, and a test that passed on retry counts as flaky, not as failed.

The analysis has the following shape. The content below is illustrative:

```
AI Failure Analysis — AI (claude-opus-5-5)
Category: Application Bug   Confidence: medium

Failure point: step "Verify each product card shows its name", product-list.spec.ts:39
[Confirmed]     2 assertions failed: getByText('Red Shirt') and getByText('Blue Cap') matched 0 elements (expected 1).
[Confirmed]     The earlier sorting and paging steps passed.
[AI hypothesis] The product cards render without their name text.
[Undetermined]  Whether the names are missing or rendered with different text (no DOM or screenshot was sent).
Resolution: ...
```

- **[Confirmed]** statements come from the test's own errors, steps or attachments.
- **[AI hypothesis]** marks anything the AI inferred.
- **[Undetermined]** is used when the evidence is not there. The AI does not guess.

**Sent to the AI by default:** the test title, steps, error messages and annotations, with secrets redacted.

**Not sent by default:** screenshots, traces, source code and console logs. Each must be switched on in `evidence`. See [Privacy and security](#privacy-and-security).

### 5. Files the package adds to your project

The package adds **one folder**, `ai-failure-report/` by default:

```
ai-failure-report/
  index.html         standalone AI report (totals, categories, grouped failures, filters)
  ai-analysis.json   the same data as JSON
  ai-analysis.xlsx   Excel version
  analyses/*.html    only when Playwright's built-in html reporter is configured
```

- Existing reports (Reporting-Labs, Allure, the Playwright HTML report) get no new folders. They only get the extra section on failed tests.
- Nothing is written outside this folder. Source files, configs and tests are never changed.
- The folder is overwritten on every run, so old reports do not pile up.

Add the folder to `.gitignore`:

```
ai-failure-report/
```

To move the folder or skip some of its files:

```ts
['playwright-ai-reporting', {
  outputDir: 'test-results/ai-report', // any folder outside other reporters' output folders
  generateExcel: false,
  generateJson: false,
  generateHtml: false, // all three false: no extra report, only the analysis inside your existing reports
}]
```

### 6. Projects that already have custom Allure or Reporting-Labs settings

The package never reads or changes another reporter's options. It adds an attachment to failed results, and changes nothing else.

| Existing setup | What happens |
|---|---|
| Custom Reporting-Labs options (`outputFolder`, `pdf`, `open`, theme, …) | Left untouched. The analysis is added to the failed results before Reporting-Labs builds its report. |
| Custom Allure `resultsDir` | Detected automatically from the `allure-playwright` options or from `ALLURE_RESULTS_DIR`. After Allure finishes, the package appends one attachment to each matching failed result. Nothing else in the file changes, and running it again does not add a second copy. If the results folder is configured another way, set `embed.allure: { resultsDir: '...' }`. To leave Allure alone, set `embed.allure: false`. |
| AI reporter listed **after** another reporter | The run still works, but that reporter will not show the analysis. The console prints a warning saying to move the AI reporter first. The standalone AI report is still written. |
| `outputDir` inside another reporter's output folder | The console prints a warning, because that reporter clears its folder on every run. Choose a separate folder. |
| An existing attachment already named "AI Failure Analysis" | Rename ours with `embed.attachmentName`. |
| A team-built custom reporter | It sees one extra attachment on failed results. It can also read the analysis directly; see [Custom reporters](#custom-reporters). |
| Reporting-Labs opens a browser tab after every run | Reporting-Labs' own `open` option defaults to `'on-failure'`. Set `open: 'never'` in its options. |

**Before rolling out to the whole team:** run the real suite once on a branch, with a real key. Check the `Retry` tab in Reporting-Labs and the Allure report, then roll out.

## Configuration reference

Every option is optional.

| Option | Default | Description |
|---|---|---|
| `enabled` | `true` | Master switch. `false` turns the reporter into a no-op. Env: `PW_AI_REPORTING_ENABLED`. |
| `runIn` | `'always'` | When to call the AI: `'always'`, `'ci'`, `'local'` or `'never'` (rule-based analysis only). Env: `PW_AI_RUN_IN`. |
| `provider` | `'anthropic'` | `'anthropic'`, `'openai'`, `'mock'` or a name added with `registerProvider()`. Env: `PW_AI_PROVIDER`. |
| `model` | `claude-opus-5-5` (anthropic) | Model id. Env: `PW_AI_MODEL`. **Set this explicitly for OpenAI.** |
| `apiKeyEnv` | `ANTHROPIC_API_KEY` / `OPENAI_API_KEY` | Name of the env var holding the key. Keys are never accepted in config. |
| `baseURL` | — | API base URL for a proxy or gateway. |
| `effort` | — | `'low' \| 'medium' \| 'high'`, for models that support it. Leave unset for models that don't, such as Claude Haiku 4.5. |
| `concurrency` | `2` | Parallel AI requests. |
| `timeoutMs` | `120000` | Timeout per request. |
| `maxRetries` | `2` | Retries on 429, 5xx and network errors, with SDK backoff that honours `retry-after`. |
| `maxFailuresToAnalyze` | `300` | Maximum AI calls per run. Remaining failures get rule-based analysis. Reused analyses (below) do not count. |
| `reuseSimilarAnalyses` | `true` | Identical failures (same error at the same source line) share one AI call. See [Cost control](#cost-control). |
| `maxOutputTokens` | `4096` | Output cap per analysis. |
| `outputDir` | `'ai-failure-report'` | Folder for the standalone reports. Keep it outside other reporters' folders; the HTML reporter deletes its own folder on each run. |
| `generateHtml` / `generateJson` / `generateExcel` | `true` | Which standalone reports to write. |
| `analyzeScreenshots` | `false` | Shortcut for `evidence.screenshots`. |
| `evidence` | see [Privacy](#privacy-and-security) | What evidence may be sent to the AI. |
| `redact` | `[]` | Extra strings or regexes to mask, on top of the built-in secret patterns. |
| `embed.inResults` | `true` | Attach the analysis to the final Playwright result, for Playwright HTML, Reporting-Labs and custom reporters. |
| `embed.allure` | `true` | Add the analysis to the matching Allure result. `true` auto-detects `resultsDir` from `allure-playwright` options; you can also pass `{ resultsDir }` or `false`. |
| `embed.attachmentName` | `'AI Failure Analysis'` | Attachment name everywhere. |
| `embed.htmlAttachment` | `'auto'` | Also attach a formatted HTML version. `'auto'` does this only when Playwright's `html` reporter is configured. |
| `printSummary` | `true` | Print the summary line at the end. |
| `title` | `'AI Failure Analysis Report'` | Title of the HTML report. |

## Cost control

Only failed tests cost anything: passed, skipped and flaky tests are never sent. Three things decide the bill.

**1. Identical failures share one AI call** (`reuseSimilarAnalyses`, on by default). When many tests fail with the same error at the same source line, which is typical when an environment is down or a shared locator changed, the first one is sent to the AI. The others wait for that result and reuse its root cause, category and suggested resolution. Each still keeps its own steps, expected and actual result, and failure details.

- In the reports, a reused analysis is labelled *"AI analysis reused from identical failure …"*. Its reused statements are marked `[AI hypothesis]`, never `[Confirmed]`, because they were concluded for another test.
- Failures with a different message, a different source line, or no known error location always get their own call.
- Reused analyses do not count against `maxFailuresToAnalyze`.
- The summary line and the standalone report show how many analyses were reused.

**2. The model.** Per-token prices differ by about 40 times:

| Model | Price per million tokens (input / output) | Rough cost per AI call* |
|---|---|---|
| `claude-opus-5-5` (default) | $4 / $20 | about $0.04 |
| `claude-haiku-5-5` | $0.10 / $0.50 | about $0.001 |

*Estimate for a typical failure: about 3,000 input and 1,500 output tokens. Real numbers depend on the error size, the number of steps and the evidence options. Check the Console under **Usage**.

**3. The cap.** `maxFailuresToAnalyze` limits the AI calls per run (default 300) as a safety net against a runaway bill. Failures beyond it still get a rule-based analysis. Raise it if every failure must be analyzed by AI.

### Recommended setup: every failure analyzed by AI, low cost

```ts
[playwright-ai-reporting, {
  model: claude-haiku-5-5,   // about 40x cheaper per token than the default
  effort: low,               // less reasoning, fewer output tokens
  maxFailuresToAnalyze: 1000,  // high enough that no failure falls back to rules
  // reuseSimilarAnalyses: true  (default) identical failures share one call
  runIn: ci,                 // optional: only CI runs call the AI; local runs use rules, free
}]
```

Example: a run with 500 failures from 40 distinct errors makes about 40 AI calls. That is roughly $0.04 with Haiku, or about $1.60 with Opus, using the estimates above.

Each Playwright process has its own cap and its own reuse. If you start one process per project or client, each process counts separately.

## AI providers and environment variables

| Variable | Purpose |
|---|---|
| `ANTHROPIC_API_KEY` | Key for `provider: 'anthropic'` |
| `OPENAI_API_KEY` | Key for `provider: 'openai'` |
| `PW_AI_REPORTING_ENABLED` | `false` disables the reporter (overrides config) |
| `PW_AI_RUN_IN` | `always` / `ci` / `local` / `never` |
| `PW_AI_PROVIDER`, `PW_AI_MODEL` | Override provider and model without editing config |
| `PW_AI_DEBUG` | `1` prints fixture-mode decisions |

An empty value (for example `PW_AI_MODEL=` in a `.env` file) counts as not set, so the config value or the default is used.

**Anthropic.** Uses the official `@anthropic-ai/sdk` with structured JSON output. The default model is `claude-opus-5-5`. For lower cost on large suites, try `model: 'claude-haiku-5-5'` with `effort: 'low'`. On models that support it, the server-side refusal fallback is turned on, so a rare policy decline still returns an analysis from a fallback model.

**OpenAI.** Uses the official `openai` SDK (Responses API) with strict JSON-schema output. Set `model` to a model your account can use.

**No key?** The reporter still runs. It prints `AI analysis off (environment variable … is not set)` and produces rule-based analysis.

**Other providers.** Register a provider once, for example in a small file imported by `playwright.config.ts`:

```ts
import { registerProvider, type AIProvider } from 'playwright-ai-reporting';

registerProvider('my-gateway', cfg => ({
  name: 'my-gateway',
  model: cfg.model,
  async analyze(req) {
    // req.system, req.prompt, req.images, req.jsonSchema, req.maxOutputTokens, req.signal
    const json = await callYourModel(req);
    return { json };
  },
} satisfies AIProvider));
// then: provider: 'my-gateway'
```

Throw `ProviderError(message, retryable, status)` from `analyze` to report failures. A 401, 403 or 404 stops further AI calls for that run.

## Reporter integrations

Each integration was checked by running real Playwright with the reporter installed; see [Compatibility](#compatibility).

### Playwright HTML

Integration point: an attachment on the final failed attempt.

Open a failed test, choose the final attempt's tab (for example **Retry #1**), then **Attachments → AI Failure Analysis**:

- **AI Failure Analysis**: plain-text analysis shown inline, with a copy button.
- **AI Failure Analysis (HTML)**: the formatted version. It opens in a new tab.
- Earlier failed attempts get a one-line pointer, *"AI Failure Analysis (see Retry #1)"*, because the report opens on the first attempt.

How this works: in `onEnd` the AI reporter appends the attachments to the final `TestResult`. The HTML reporter builds its report afterwards, in its own `onEnd`. Playwright has no extension API for the HTML report, so this is the safe alternative: no report files are edited. The attachments are copied into the report by Playwright itself.

> This relies on Playwright running reporters' `onEnd` one after another, in config order. That is what the source code does (checked on 1.65.2), but it's not a documented guarantee. If a future Playwright version changes this, the HTML report simply won't show the attachment. The integration tests would catch that, and [fixture mode](#fixture-mode-optional) is a fully documented alternative.

### Allure

Integration point: an HTML attachment, **AI Failure Analysis**, on the matching test result. Allure renders it inline as formatted HTML.

```ts
reporter: [
  ['playwright-ai-reporting', { provider: 'anthropic' }],
  ['allure-playwright', { resultsDir: 'allure-results' }],
],
```

How this works: when all reporters have finished (`onExit`), the package writes an attachment file into `allure-results`. It then appends one entry to the matching result's `attachments` array, using Allure's documented results format.

- Results are matched by **test name + exact start time** of the analyzed attempt. Identical titles and retries therefore map correctly.
- Nothing else in the file changes. Writes are atomic, and running it again never duplicates the attachment.
- Generate the report as usual: `npx allure generate allure-results -o allure-report` (verified with Allure 3.33).

### Reporting-Labs

Integration point: the analysis text on the failed test's detail view.

Reporting-Labs builds its report in `onEnd` and shows `text/*` attachments inline in each test's detail view (checked in reporting-labs 0.6.26 source and with a real run). List the AI reporter first:

```ts
import { aiReportSection } from 'playwright-ai-reporting';

reporter: [
  ['playwright-ai-reporting', { provider: 'anthropic' }],
  ['reporting-labs', {
    // optional: a report-level link to the standalone AI report
    sections: [aiReportSection({ href: '../ai-failure-report/index.html' })],
  }],
],
```

Reporting-Labs documents no per-test plugin API. Its documented extension points are `meta()`, `log()`, `testData()` and the report-level `sections`. The attachment route above is the supported way to add per-test content.

### Custom reporters

List your reporter **after** the AI reporter, then use the API:

```ts
import { getAIAnalysis, onAIAnalysisReady } from 'playwright-ai-reporting';

class MyReporter implements Reporter {
  onEnd() {
    for (const test of this.suite.allTests()) {
      const analysis = getAIAnalysis(test);          // or getAIAnalysis(test, result)
      if (analysis) console.log(test.title, analysis.analysis.classification, analysis.analysis.rootCause.text);
    }
  }
}
onAIAnalysisReady(report => { /* the full AIReport for this run */ });
```

| API | Use |
|---|---|
| `getAIAnalysis(test, result?)` | Analysis for a test's final (or given) result, in the same process |
| `getAIAnalysisByKey(key)` | Look up by `${test.id}#${retry}` |
| `getAIReport()` / `onAIAnalysisReady(cb)` | The whole report for the run |
| `loadAIReport(dir)` | Read `ai-analysis.json` after the run, from any tool |
| `renderAnalysisText` / `renderAnalysisHtmlDocument` / `renderAnalysisFragment` | Render an analysis in your own format |

The plain-text attachment is also on `result.attachments`, so a reporter that just lists attachments shows it without any code. See `examples/custom-reporter`.

### Fixture mode (optional)

Fixture mode uses only documented Playwright APIs. The analysis runs inside the worker when a test's final attempt fails, and is attached with `testInfo.attach()`. Every reporter then receives it as a normal attachment, including reporters that write results during the run.

```ts
// tests/fixtures.ts
export { test, expect } from 'playwright-ai-reporting/fixture';
// or merge with your fixtures: mergeTests(yourTest, aiTest)

// playwright.config.ts
use: { aiReporting: { provider: 'anthropic' } },
```

Trade-offs:

- AI latency is added to the failing test's teardown.
- The step tree isn't available inside a test. Errors, attachments, context and environment are.
- Allure shows the attachment under *After Hooks → AI failure analysis*.
- You can use fixture mode together with the reporter. The reporter reuses the fixture's result and doesn't make a second AI call.

## Adding test context (optional)

Basic analysis needs no test changes. To give the AI business context:

```ts
import { addFailureContext } from 'playwright-ai-reporting';

test('switch decoration method', async ({ page }) => {
  addFailureContext(test.info(), {
    feature: 'Product Customization',
    action: 'Switch Decoration Method',
    expected: 'Previously applied effects should reset',
  });
  // ...
});
```

- The call is synchronous and you can make it several times (the context objects are merged).
- It is stored as an `ai-failure-context` annotation, so it's also visible in reports.
- The AI treats it as facts stated by the test author.

## Report outputs

`outputDir` (default `ai-failure-report/`) contains:

| File | Content |
|---|---|
| `index.html` | Self-contained report: totals (total, passed, failed, flaky, skipped), failures by category, root-cause summary, grouped similar failures, flaky tests, and the expandable analysis per failure. Filters by test name, category, project and source (AI or rules). Dark mode. Deep links: `index.html#<anchor>`. |
| `ai-analysis.json` | Full structured data (`schemaVersion: 1`). See the `AIReport` type. It includes `evidenceSent`, the list of evidence types sent to the AI. |
| `ai-analysis.xlsx` | Sheets: Summary, Failures (one row per failure, filterable), Failure groups, Flaky tests. |
| `analyses/*.html` | Per-test HTML used by the Playwright HTML attachment. |

## Retries and flaky tests

- **Failed on every attempt:** analyzed **once**, on the last attempt. The earlier attempts' errors are included as retry history.
- **Failed, then passed on retry:** counted as **flaky** and listed with the errors that came before the pass. It is not analyzed and not counted as a failure.
- **Expected failure** (`test.fail()`): counted as passed and not analyzed.
- **Statistics** follow Playwright's own `outcome()`.

## CI/CD

Store the key as a secret. If the key is missing, AI is skipped and reports are still produced.

**GitHub Actions**

```yaml
- run: npx playwright test
  env:
    ANTHROPIC_API_KEY: ${{ secrets.ANTHROPIC_API_KEY }}
- uses: actions/upload-artifact@v4
  if: always()
  with:
    name: reports
    path: |
      playwright-report/
      ai-failure-report/
      allure-results/
```

**Azure Pipelines**

```yaml
- script: npx playwright test
  env:
    ANTHROPIC_API_KEY: $(ANTHROPIC_API_KEY)   # secret variable
- task: PublishPipelineArtifact@1
  condition: always()
  inputs: { targetPath: ai-failure-report, artifact: ai-failure-report }
```

To call the AI only in CI, set `runIn: 'ci'`. Locally you then get rule-based analysis, with no cost and nothing sent anywhere.

## Privacy and security

**Always sent** when AI is enabled:

- test title and title path, file name and line, project name, tags
- status, retries and duration
- error messages
- names (not contents) of attachments

**Configurable** (`evidence.*`):

| Option | Default | What is sent |
|---|---|---|
| `stackTrace` | on | Trimmed stack frames, without `node_modules` |
| `steps` | on | Step titles, categories, durations, step errors |
| `testContext` | on | Data passed to `addFailureContext()` |
| `environment` | on | Browser, headless, viewport, OS, Node, Playwright version, CI flag (**not** `baseURL`) |
| `sourceSnippet` | **off** | Source code around the failing line |
| `screenshots` | **off** | Screenshot images, limited by `maxScreenshotBytes` (1 MB) and `maxScreenshots` (1) |
| `consoleLogs` | **off** | stdout/stderr and attachments with "console" in the name |
| `networkLogs` | **off** | Attachments with "network", "har" or "request" in the name |
| `pageSnapshot` | **off** | Playwright's page snapshot saved on failure (`error-context`): the text of what the page showed, such as an outage banner |
| `customLogs` | **off** | Other text attachments |
| `maxLogChars` | 4000 | Size limit per text block |

Safeguards:

- **Redaction** runs on everything sent to the AI and everything written to reports. It covers bearer and authorization tokens, common API key formats (Anthropic, OpenAI, AWS, GitHub, Slack), JWTs, and `password=`, `secret`, `api_key`, `token` and `cookie` values. Add your own patterns with `redact`.
- **API keys** are read only from environment variables. The literal key value is masked anywhere it appears, and keys are never written to reports or logs.
- The AI is instructed to treat all evidence as data, never as instructions.
- `ai-analysis.json` lists the evidence types actually sent in each run (`evidenceSent`), so you can audit them.
- Data is sent only to the provider you configure (Anthropic or OpenAI API, or your `baseURL`). Nothing else leaves the machine.

## Troubleshooting

| Symptom | Fix |
|---|---|
| No analysis in the Playwright HTML / Reporting-Labs report | List `playwright-ai-reporting` **before** them (check for the warning), and open the final attempt's tab. |
| Allure: `could not match N result(s)` | Make sure `allure-playwright` and the AI reporter use the same `resultsDir`, or set `embed.allure: { resultsDir }`. |
| `AI analysis off (environment variable … is not set)` | Export the key, or set `apiKeyEnv` to your variable's name. |
| `AI analysis disabled for the rest of this run: … authentication failed` | Wrong key or model. Remaining failures get rule-based analysis. |
| Analyses say "maxFailuresToAnalyze reached" | Raise `maxFailuresToAnalyze`, or fix the common cause first (see the grouped failures). For a cheaper way to analyze them all, see [Cost control](#cost-control). |
| `outputDir … is inside the output folder of "html"` | Choose a separate `outputDir`; the HTML reporter deletes its folder on each run. |
| Windows: `Requiring @playwright/test second time` with a locally linked package (npm workspaces / `npm link`) | Start the run from a path whose drive letter has the same case as the real path (`D:\…`, not `d:\…`). Packages installed from the registry aren't affected. |
| Want to see what fixture mode decides | `PW_AI_DEBUG=1`. |
| A Reporting-Labs report opens in the browser after every run | That's Reporting-Labs' own `open` option (default `'on-failure'`, skipped on CI). Set `open: 'never'` in its reporter options. |

## Compatibility

Verified by the integration suite (`tests/integration/compat.test.ts`), which runs real `playwright test` in `examples/*`:

| Scenario | Verified |
|---|---|
| 1. Playwright HTML only (no AI) | ✅ report unchanged |
| 2. Allure only (no AI) | ✅ |
| 3. Reporting-Labs only (no AI) | ✅ |
| 4. HTML + Allure + Reporting-Labs + custom + JSON (no AI) | ✅ |
| 5. Playwright HTML + AI | ✅ analysis on the final attempt of each failed test only |
| 6. Allure + AI | ✅ attached to the correct result; `allure generate` succeeds and includes it |
| Reporting-Labs + AI | ✅ analysis text in the test details |
| 7. All reporters together | ✅ every report generated; per-test statuses identical to the no-AI run |
| 8. Custom reporter | ✅ reads the analysis through the API and from the attachment |
| AI provider down / AI disabled / no API key | ✅ reporting completes; results unchanged |
| Fixture mode (HTML + Allure, no AI reporter) | ✅ |

Tested versions: Playwright 1.65.2, allure-playwright 3.15.0, Allure CLI 3.33.0, reporting-labs 0.6.26, Node 24. The tests use the offline mock provider. Live Anthropic and OpenAI calls aren't part of the automated suite.

## Development, publishing and versioning

```bash
npm install                 # at the workspace root
npm run build               # tsup → dist/ (CJS + ESM + .d.ts)
npm run typecheck
npm test                    # unit tests
npm run test:integration    # real Playwright runs in examples/ (needs a build first)
```

Source: <https://github.com/sandipchopkar95/ai_powered_reporting>. The package is in `packages/playwright-ai-reporting`.

**Release to npm** (public, as [`playwright-ai-reporting`](https://www.npmjs.com/package/playwright-ai-reporting)):

```bash
npm login                     # once per machine, as the package owner
cd packages/playwright-ai-reporting
# update CHANGELOG.md first
npm version minor             # or patch / major; creates a git commit and tag
npm publish --dry-run         # check the file list
npm publish                   # prepublishOnly runs typecheck + tests + build
git push --follow-tags
```

The package follows **SemVer**:

- **patch**: fixes, prompt wording
- **minor**: new options, providers, integrations
- **major**: breaking changes to options, the `AIReport` JSON schema or public APIs. Changing `schemaVersion` is always major.

Record changes in `CHANGELOG.md`.

### Source layout

```
src/
  reporter/        AIReportingReporter: Playwright lifecycle, orchestration
  collectors/      Failure / Step / Attachment / Environment collectors
  core/            RetryResolver, EvidenceBuilder, Redactor, FailureGrouper, ReportBuilder
  analyzer/        FailureAnalyzer (engine), FailureClassifier (rules), prompts, validate
    providers/     AIProvider interface, Anthropic, OpenAI, Mock, registry
  integrations/    playwright (in-results), allure (results writer), reporting-labs, custom (API)
  generators/      HTML / JSON / Excel reports, renderers
  context/         addFailureContext
  fixture/         optional fixture mode
  models/          public types
```
