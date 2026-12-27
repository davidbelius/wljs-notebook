import { test, expect } from './math-input-fixture';

import { escapeSequence, source } from './math-input-fixture';

test('complete lower and upper case Greek names with Escape', async ({ page, input }) => {
  const names = 'alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu xi omicron pi rho sigma tau upsilon phi chi psi omega'.split(' ');
  const forms = names.flatMap(name => {
    const symbol = name[0].toUpperCase() + name.slice(1);
    return [['capital' + name, 'Capital' + symbol], [name, symbol]];
  });
  for (const [name, expected] of forms) {
    await input.focus();
    await page.keyboard.press('Control+a');
    if (await source(input)) await page.keyboard.press('Backspace');
    await escapeSequence(page, name);
    await expect.poll(() => source(input)).toBe('\\[' + expected + ']');
  }
  await page.keyboard.press('Shift+Enter');
  await expect(page.locator('.cout').first()).toHaveText('ω');
  await expect.poll(() => page.evaluate(() =>
    window.SupportedCells.codemirror.context.EditorAutocomplete.data.some(item =>
      item.label === '\u28ffal\u28ff')
  )).toBe(true);
  await input.focus();
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Backspace');
  await escapeSequence(page, 'al');
  await expect.poll(() => source(input)).toBe('\\[Alpha]');

});
