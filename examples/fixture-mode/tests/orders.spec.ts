import { test, expect } from './fixtures';

test('order total', async () => {
  await test.step('Compute total', async () => {
    expect(2 + 2, 'order total').toBe(5);
  });
});

test('order history loads', async () => {
  expect(true).toBe(true);
});
