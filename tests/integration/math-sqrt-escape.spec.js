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
