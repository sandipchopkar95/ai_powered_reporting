# Changelog

All notable changes to `playwright-ai-reporting` are documented here.
This project follows [Semantic Versioning](https://semver.org/).

## 0.1.0 — 2026-12-03

First release.

- Playwright reporter that analyzes final failed tests with AI (Anthropic Claude, OpenAI, or a custom provider).
- Analysis embedded in Playwright HTML, Reporting-Labs and custom reporters (attachment on the final result) and in Allure (`allure-results` attachment).
- Optional fixture mode using `testInfo.attach()`.
- Standalone HTML, JSON and Excel reports with categories, grouped failures, root-cause summary and flaky tests.
- Rule-based fallback when AI is disabled or unavailable; AI never changes test results.
- Evidence controls (screenshots, source, logs off by default) and secret redaction.
- `addFailureContext()` for optional business context.
