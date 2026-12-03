# AI-powered Playwright reporting — workspace

| Path | What it is |
|---|---|
| [`packages/playwright-ai-reporting`](packages/playwright-ai-reporting/README.md) | The npm package `playwright-ai-reporting` (full documentation) |
| [`examples/`](examples/) | Working example projects, also used by the compatibility tests |

## Getting started

```bash
npm install
npm run build
npm test                    # unit tests
npm run test:integration    # runs real Playwright in every example (mock AI, no key needed)
```

## Examples

| Example | Reporters |
|---|---|
| `examples/playwright-html` | Playwright HTML + AI |
| `examples/allure` | Allure (allure-playwright) + AI |
| `examples/reporting-labs` | Reporting-Labs + AI |
| `examples/custom-reporter` | A custom reporter that reads the analysis |
| `examples/multi-reporter` | HTML + Allure + Reporting-Labs + custom + JSON + AI |
| `examples/fixture-mode` | Fixture mode (no AI reporter, `testInfo.attach`) |

Run one example:

```bash
cd examples/playwright-html
ANTHROPIC_API_KEY=... npx playwright test      # real AI
PW_AI_PROVIDER=mock npx playwright test        # offline mock AI
AI_MODE=off npx playwright test                # same project without the AI reporter
```

The sample tests in `examples/sample-tests` fail on purpose, to show how failures are reported.
