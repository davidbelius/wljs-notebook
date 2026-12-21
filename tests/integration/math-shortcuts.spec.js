import { test, expect } from './math-input-fixture';

test('optional mathematical shortcuts respect keyboard layouts', async ({ page, input }) => {
  await expect(page.locator('meta[name="wljs-alternative-math-shortcuts"]')).toHaveAttribute('content', 'false');
  await page.keyboard.type('x');
  await page.keyboard.press('Alt+-');
  await expect(input.locator('sub')).toHaveCount(0);
  await page.evaluate(() => document.querySelector('meta[name="wljs-alternative-math-shortcuts"]').content = 'true');
  for (const [key, code, shiftKey, selector] of [
    ['-', 'Slash', false, 'sub'], ['_', 'Slash', true, 'sub'],
    ['Dead', 'BracketRight', true, 'sup'], ['6', 'Digit6', false, 'sup'],
    ['/', 'Digit7', true, '.fraction'], ['2', 'Digit2', false, '.sqroot'],
    ['ArrowDown', 'ArrowDown', false, 'sub'], ['ArrowUp', 'ArrowUp', false, 'sup']
  ]) {
    await input.focus();
    await page.keyboard.press('Control+a');
    await page.keyboard.type('x');
    await page.keyboard.press('Control+a');
    await input.dispatchEvent('keydown', { key, code, shiftKey, altKey: true, bubbles: true, cancelable: true });
    await expect(input.locator(selector)).toHaveCount(1);
  }
  await input.focus();
  await page.keyboard.press('Control+a');
  await page.keyboard.type('x');
  await page.keyboard.press('Control+a');
  await input.dispatchEvent('keydown', { key: '-', code: 'Slash', ctrlKey: true, altKey: true, bubbles: true });
  await expect(input.locator('sub')).toHaveCount(0);
});
