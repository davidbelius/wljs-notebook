import { test, expect } from './math-input-fixture';

import { escapeSequence, source } from './math-input-fixture';

test('Escape sqrt inserts an editable radical', async ({ page, input }) => {
  await page.keyboard.type('1+');
  await escapeSequence(page, 'sqrt');
  await expect(input.locator('.sqroot .cm-content')).toBeFocused();
  await page.keyboard.type('9');
  await page.keyboard.press('ArrowRight');
  await expect.poll(() => source(input)).toBe('1+(*SqB[*)Sqrt[9](*]SqB*)');
  await page.keyboard.press('Shift+Enter');
  await expect(page.locator('.cout').first()).toHaveText('4');
});

test('radical Escape input works inside another radical', async ({ page, input }) => {
  await escapeSequence(page, 'sqrt');
  await expect(input.locator('.sqroot .cm-content')).toBeFocused();
  await escapeSequence(page, 'sqrt');
  await expect(input.locator('.sqroot .sqroot .cm-content')).toBeFocused();
  await page.keyboard.type('16');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Shift+Enter');
  await expect(page.locator('.cout').first()).toHaveText('2');

  await input.focus();
  await page.keyboard.press('Control+a');
  await page.keyboard.type('9');
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Control+2');
  await expect.poll(() => source(input)).toBe('(*SqB[*)Sqrt[9](*]SqB*)');
});
