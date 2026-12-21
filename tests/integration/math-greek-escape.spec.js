import { test, expect } from './math-input-fixture';

import { escapeSequence, source } from './math-input-fixture';

test('complete Greek names and abbreviations with Escape', async ({ page, input }) => {
  for (const [name, expected] of [['alpha', 'Alpha'], ['beta', 'Beta'], ['capitalgamma', 'CapitalGamma'], ['omega', 'Omega']]) {
    await input.focus();
    await page.keyboard.press('Control+a');
    if (await source(input)) await page.keyboard.press('Backspace');
    await escapeSequence(page, name);
    await expect.poll(() => source(input)).toBe('\\[' + expected + ']');
  }
  await page.keyboard.press('Shift+Enter');
  await expect(page.locator('.cout').first()).toHaveText('ω');
});
