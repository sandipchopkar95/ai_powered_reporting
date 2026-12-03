# Changelog

All notable changes to `playwright-ai-reporting` are documented here.
This project follows [Semantic Versioning](https://semver.org/).

## 0.2.0 — 2026-12-03

- New option `reuseSimilarAnalyses` (default `true`): failures with the same normalized error at the same source line share one AI call. The others reuse its root cause, category and resolution as hypotheses, labelled as reused, and keep their own steps, results and failure details. Reused analyses do not count against `maxFailuresToAnalyze`.
- `AIReport.ai.reused` and `AnalysisRecord.reusedFrom` added (additive; `schemaVersion` stays 1).
- Summary line, HTML and Excel reports show the number of reused analyses.
- Default `maxFailuresToAnalyze` raised from 50 to 300.
- README: new Cost control section.

## 0.1.0 — 2026-12-03

First release.

- Playwright reporter that analyzes final failed tests with AI (Anthropic Claude, OpenAI, or a custom provider).
- Analysis embedded in Playwright HTML, Reporting-Labs and custom reporters (attachment on the final result) and in Allure (`allure-results` attachment).
- Optional fixture mode using `testInfo.attach()`.
- Standalone HTML, JSON and Excel reports with categories, grouped failures, root-cause summary and flaky tests.
- Rule-based fallback when AI is disabled or unavailable; AI never changes test results.
- Evidence controls (screenshots, source, logs off by default) and secret redaction.
- `addFailureContext()` for optional business context.
