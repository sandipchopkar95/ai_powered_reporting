// Re-export the AI-enabled test once; spec files import from here instead of '@playwright/test'.
// To combine with your own fixtures: mergeTests(yourTest, aiTest) from '@playwright/test'.
export { test, expect } from 'playwright-ai-reporting/fixture';
