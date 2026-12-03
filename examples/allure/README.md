# Example: Allure (allure-playwright) + AI reporting

```bash
npm install            # once, at the workspace root
ANTHROPIC_API_KEY=... npx playwright test     # real AI analysis
AI_MODE=off npx playwright test               # same project without the AI reporter
PW_AI_PROVIDER=mock npx playwright test       # offline mock analysis
```

See `playwright.config.ts` for the configuration and the package README for details.

Then build the Allure report: `npx allure generate allure-results -o allure-report && npx allure open allure-report`.
Open a failed test → its last attempt → attachment **AI Failure Analysis**.
