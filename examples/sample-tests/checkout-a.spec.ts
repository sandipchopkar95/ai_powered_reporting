import { test, expect } from '@playwright/test';

// Same title as in checkout-b.spec.ts — the analysis must be associated with the right test.
test('submit order', async () => {
  await test.step('Send order', async () => {
    const response = { status: 500, body: 'Internal Server Error' };
    expect(response.status, 'order API status').toBe(201);
  });
});
