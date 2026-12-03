import { test, expect } from '@playwright/test';
import { addFailureContext } from 'playwright-ai-reporting';

// 1x1 transparent PNG, attached as a stand-in for a failure screenshot.
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');

const cart = { items: [] as string[], add(item: string) { /* bug: item is never stored */ void item; } };

test.describe('Cart', () => {
  test('lists products', async () => {
    await test.step('Load catalog', async () => {
      expect(['mug', 'shirt']).toHaveLength(2);
    });
  });

  test('adds item to cart', async ({}, testInfo) => {
    addFailureContext(testInfo, {
      feature: 'Cart',
      action: 'Add a product to the cart',
      expected: 'Cart badge shows 1 item',
    });
    await test.step('Open product page', async () => {
      expect('mug').toBeTruthy();
    });
    await test.step('Click "Add to cart"', async () => {
      cart.add('mug');
    });
    await testInfo.attach('screenshot', { body: PNG, contentType: 'image/png' });
    await test.step('Verify cart badge', async () => {
      expect(cart.items.length, 'cart badge count').toBe(1);
    });
  });

  test('cart total updates in time', async () => {
    await test.step('Wait for total to recalculate', async () => {
      await expect.poll(() => 0, { timeout: 300, message: 'cart total' }).toBe(42);
    });
  });

  test('applies discount code', async ({}, testInfo) => {
    // Flaky on purpose: fails on the first attempt, passes on retry.
    expect(testInfo.retry, 'discount service warm-up').toBeGreaterThan(0);
  });

  test('known rounding bug', async () => {
    test.fail(true, 'Tracked bug: totals are rounded down');
    expect(0.1 + 0.2).toBe(0.3);
  });

  test('gift wrapping', async () => {
    test.skip(true, 'Feature not enabled in this environment');
  });
});
