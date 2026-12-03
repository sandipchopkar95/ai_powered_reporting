import { test, expect } from '@playwright/test';

// Same title as in checkout-a.spec.ts, different failure.
test('submit order', async () => {
  await test.step('Log in', async () => {
    const login = 'login failed for user qa@example.test password=hunter2-secret';
    throw new Error(login);
  });
  expect(true).toBe(true);
});
