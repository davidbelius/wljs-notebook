import { test, expect } from './math-input-fixture';

test('scripts use the preceding operand or the selection', async ({ page, input }) => {
  for (const [expression, select, result] of [
    ['2+3', false, '11'], ['2+3', true, '25'],
    ['2*(3+1)', false, '32'], ['2+Sqrt[16]', false, '18']
  ]) {
    await input.focus();
    await page.keyboard.press('Control+a');
    await page.keyboard.type(expression);
    if (select) await page.keyboard.press('Control+a');
    await page.keyboard.press('Control+6');
    await expect(input.locator('sup .cm-content')).toBeFocused();
    await page.keyboard.type('2');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Shift+Enter');
    await expect(page.locator('.cout').first()).toHaveText(result);
  }
  await input.focus();
  await page.keyboard.press('Control+a');
  await page.keyboard.type('x');
  await page.keyboard.press('Control+-');
  await expect(input.locator('sub .cm-content')).toBeFocused();
  await page.keyboard.type('i');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Control+6');
  await expect(input.locator('sup .cm-content').last()).toBeFocused();
  await page.keyboard.type('2');
  await expect(input.locator('sub')).toHaveText('i');
  await expect(input.locator('sup')).toHaveText('2');
});
