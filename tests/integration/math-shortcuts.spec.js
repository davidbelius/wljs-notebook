import { test, expect } from './math-input-fixture';

test('optional mathematical shortcuts respect keyboard layouts', async ({ page, input }) => {
  expect(await page.evaluate(() => window.wljsAlternativeMathShortcuts)).toBe(false);
  await page.keyboard.type('x');
  await page.keyboard.press('Alt+-');
  await expect(input.locator('sub')).toHaveCount(0);
  await page.evaluate(() => window.wljsAlternativeMathShortcuts = true);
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

test('editor setting controls the shortcut preference', async ({ page, input }) => {
  const notebook = page.url();
  const settings = await page.context().newPage();
  const url = new URL('/settings', notebook).href;
  await Promise.all([settings.waitForEvent('websocket'), settings.goto(url)]);
  await settings.waitForTimeout(400);
  const checkbox = settings.locator('#mathshortcuts');
  await expect(checkbox).toBeVisible();
  const initial = await checkbox.isChecked();
  try {
    await checkbox.setChecked(!initial);
    await expect.poll(async () => {
      try {
        await page.goto(notebook);
      } catch (error) {
        // A settings broadcast can navigate this page during the test reload.
        if (!String(error).includes('ERR_ABORTED')) throw error;
        return undefined;
      }
      return page.evaluate(() => window.wljsAlternativeMathShortcuts);
    }, { timeout: 15000 }).toBe(!initial);
  } finally {
    await Promise.all([settings.waitForEvent('websocket'), settings.goto(url)]);
    await settings.waitForTimeout(400);
    await checkbox.setChecked(initial);
    await expect.poll(async () => {
      try {
        await page.goto(notebook);
      } catch (error) {
        // A settings broadcast can navigate this page during the test reload.
        if (!String(error).includes('ERR_ABORTED')) throw error;
        return undefined;
      }
      return page.evaluate(() => window.wljsAlternativeMathShortcuts);
    }, { timeout: 15000 }).toBe(initial);
    await settings.close();
  }
});
