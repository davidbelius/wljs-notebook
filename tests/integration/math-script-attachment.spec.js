import { test, expect, source } from './math-input-fixture';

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

test('operand boundaries and existing math widgets', async ({ page, input }) => {
  for (const [text, base] of [
    ['a+12.5', '12.5'], ['a+2.5*^3', '2.5*^3'], ['a+Global`x', 'Global`x'],
    ['a+\\[Alpha]', '\\[Alpha]'], ['a+Sin[x]', 'Sin[x]'],
    ['a+(* nested (* comment *) *)b', 'b']
  ]) {
    await input.focus();
    await page.keyboard.press('Control+a');
    await page.keyboard.type(text);
    await page.keyboard.press('Control+6');
    await expect(input.locator('sup .cm-content')).toBeFocused();
    await page.keyboard.type('2');
    await page.keyboard.press('ArrowRight');
    await expect.poll(() => source(input)).toBe(text.slice(0, -base.length) + '(*SpB[*)Power[' + base + '(*|*),(*|*)2](*]SpB*)');
  }
  await input.focus();
  await page.keyboard.press('Control+a');
  await page.keyboard.type('x+');
  await page.keyboard.press('Control+6');
  await expect.poll(() => source(input)).toBe('x+(*SpB[*)Power[_(*|*),(*|*)_](*]SpB*)');

  await input.focus();
  await page.keyboard.press('Control+a');
  await page.keyboard.type('9');
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Control+2');
  await input.focus();
  await page.keyboard.press('End');
  await page.keyboard.press('Control+6');
  await page.keyboard.type('2');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Shift+Enter');
  await expect(page.locator('.cout').first()).toHaveText('9');
});

test('script insertion is undoable and survives saving a notebook', async ({ page, input }) => {
  await page.goto(page.url().replace('/iframe/', '/'));
  await input.click();
  await page.keyboard.type('x');
  await page.keyboard.press('Control+6');
  await expect(input.locator('sup .cm-content')).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Control+z');
  await expect.poll(() => source(input)).toBe('x');
  await page.keyboard.press('Control+y');
  await expect(input.locator('sup')).toHaveCount(1);
  await input.locator('sup .cm-content').click();
  await expect(input.locator('sup .cm-content')).toBeFocused();
  await page.keyboard.press('Control+a');
  await page.keyboard.type('2');
  await page.keyboard.press('ArrowRight');
  await expect.poll(() => source(input)).toBe('(*SpB[*)Power[x(*|*),(*|*)2](*]SpB*)');
  // CellWrapper throttles edits sent to the notebook before Save.
  await page.waitForTimeout(await page.evaluate(() => window.CellWrapper.inputSaveDelay + 50));
  await page.keyboard.press('Control+s');
  const file = decodeURIComponent(new URL(page.url()).pathname.slice(1));
  const fs = await import('node:fs/promises');
  await expect.poll(() => fs.readFile(file, 'utf8')).toContain('(*SpB[*)Power[x(*|*),(*|*)2](*]SpB*)');
  await page.reload();
  await expect(input.locator('sup')).toHaveText('2');
  await input.focus();
  await page.keyboard.press('Shift+Enter');
  await expect(page.locator('.cout').first().locator('sup')).toHaveText('2');
});
