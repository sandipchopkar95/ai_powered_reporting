# Sample tests (shared by all example projects)

Browser-free Playwright tests that produce every outcome the AI reporter must handle:
pass, assertion failure (with `addFailureContext`), timeout, flaky (fails on first attempt,
passes on retry), identical titles in two files, expected failure (`test.fail`), skip, and a
failure message containing a secret (to verify redaction).

They deliberately fail — the examples exist to show how failures are reported.
