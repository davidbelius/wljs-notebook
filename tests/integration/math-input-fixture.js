import { test as base, expect } from '@playwright/test';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

export const test = base.extend({
  input: async ({ page }, use) => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'wljs-math-'));
    const file = path.join(dir, 'input.wln');
    try {
      await fs.copyFile(path.join(__dirname, 'notebook.wln'), file);
      const url = process.env.WLJS_TEST_URL || 'http://127.0.0.1:20560';
      await page.goto(url + '/iframe/' + encodeURIComponent(file));
      const input = page.locator('.cin .cm-content').first();
      await input.click();
      await use(input);
    } finally {
      await page.close();
      await fs.rm(dir, { recursive: true, force: true });
    }
  }
});
export { expect };

export async function source(input) {
  return input.evaluate(element => window.SupportedCells.codemirror.context.EditorView.findFromDOM(element.closest(".cm-editor")).state.doc.toString());
}

export async function escapeSequence(page, name) {
  await page.keyboard.press('Escape');
  await page.keyboard.type(name);
  await page.keyboard.press('Escape');
}
