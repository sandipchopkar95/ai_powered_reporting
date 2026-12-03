# Example: HTML + Allure + Reporting-Labs + custom reporter + AI reporting together

```bash
npm install            # once, at the workspace root
ANTHROPIC_API_KEY=... npx playwright test     # real AI analysis
AI_MODE=off npx playwright test               # same project without the AI reporter
PW_AI_PROVIDER=mock npx playwright test       # offline mock analysis
```

See `playwright.config.ts` for the configuration and the package README for details.
