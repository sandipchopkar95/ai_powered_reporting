# Example: Fixture mode: AI analysis attached from inside the test with testInfo.attach (no AI reporter needed)

```bash
npm install            # once, at the workspace root
ANTHROPIC_API_KEY=... npx playwright test     # real AI analysis
PW_AI_PROVIDER=mock npx playwright test       # offline mock analysis
```

See `playwright.config.ts` for the configuration and the package README for details.
