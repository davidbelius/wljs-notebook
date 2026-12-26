// @ts-check
import { test, expect } from '@playwright/test';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { startWoxi } from './woxi-server.js';

const executable = process.env.WLJS_WOXI_EXECUTABLE;
let host = process.env.WLJS_WOXI_TEST_URL;
/** @type {Awaited<ReturnType<typeof startWoxi>> | undefined} */
let server;
test.skip(!host && !executable, 'Set WLJS_WOXI_EXECUTABLE or WLJS_WOXI_TEST_URL');

test.beforeAll(async () => {
  if (!executable) return;
  test.setTimeout(1250000);
  server = await startWoxi(executable);
  host = server.url;
});

test.afterAll(async () => {
  await server?.close();
});

test('New Notebook opens an editable file on the standalone server', async ({ page }) => {
  // Only create files through the home page in the isolated server's folder.
  test.skip(!server, 'Requires WLJS_WOXI_EXECUTABLE');
  if (!server) return;
  test.setTimeout(180000);
  await page.goto(server.url + '/', { timeout: 60000 });
  await page.getByRole('button', { name: 'New Notebook', exact: true }).last().click();
  await page.waitForURL('**/folder/**', { timeout: 60000 });
  const file = decodeURIComponent(new URL(page.url()).pathname.slice('/folder/'.length));
  expect(path.dirname(file)).toBe(server.documents);
  expect(path.extname(file)).toBe('.wln');
  expect((await fs.stat(file)).isFile()).toBe(true);
  const input = page.locator('.cin .cm-content').first();
  await input.click({ timeout: 30000 });
  await page.keyboard.insertText('17*23');
  await page.keyboard.press('Shift+Enter');
  await expect(page.locator('.cout .cm-content').first()).toHaveText('391', { timeout: 40000 });
});

test('ordinary cells use one Woxi session and save their outputs', async ({ page }) => {
  test.setTimeout(180000);
  const directory = await fs.mkdtemp(path.join(server?.documents ?? os.tmpdir(), 'wljs-woxi-'));
  const file = path.join(directory, 'notebook.wln');
  const input = page.locator('.cin .cm-content').first();
  const output = page.locator('.cout .cm-content').first();
  const submit = async (code) => {
    await input.click();
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.insertText(code);
    await page.keyboard.press('Shift+Enter');
  };
  const open = async (name) => {
    // Save shortcuts belong to the full notebook window.
    await page.goto(host + '/' + encodeURIComponent(name), { timeout: 60000 });
    await expect(input).toBeVisible({ timeout: 30000 });
    await expect(page.locator('body')).not.toContainText('ProcessString[Import[');
  };
  try {
    await fs.copyFile(path.join(__dirname, 'notebook.wln'), file);
    await open(file);
    await submit('{$Version, 17*23}');
    await expect(output).toHaveText(/Woxi.*391/, { timeout: 40000 });
    await submit('wljsProbe[t_] := t^3 + 2 t; wljsProbe[7]');
    await expect(output).toHaveText('357', { timeout: 15000 });
    await submit('wljsProbe[4]');
    await expect(output).toHaveText('72', { timeout: 15000 });
    await submit('ToCharacterCode["λ"]');
    await expect(output).toHaveText('{955}', { timeout: 15000 });
    await submit('FileNameTake[NotebookDirectory[]]');
    await expect(output).toHaveText(path.basename(directory), { timeout: 15000 });
    await submit('Plot[x^2, {x, -1, 1}]');
    const plot = page.getByRole('img', { name: 'Woxi graphic' });
    await expect(plot).toBeVisible({ timeout: 20000 });
    await expect.poll(() => plot.evaluate(image =>
      image instanceof HTMLImageElement && image.naturalWidth > 0)).toBe(true);

    await submit('wljsProbe[9]');
    await expect(output).toHaveText('747', { timeout: 15000 });
    await page.keyboard.press('ControlOrMeta+s');
    await expect.poll(() => fs.readFile(file, 'utf8'), { timeout: 15000 }).toContain('747');
    const reopened = path.join(directory, 'reopened.wln');
    await fs.copyFile(file, reopened);
    await open(reopened);
    await expect(input).toContainText('wljsProbe[9]');
    await expect(output).toHaveText('747');
    await submit('wljsProbe[5]');
    await expect(output).toHaveText('135', { timeout: 20000 });
    await submit('Manipulate[wljsProbe[n], {{n,3}, 1, 10, 1}]');
    const controls = page.locator('wljs-woxi-sliders');
    await expect(controls.locator('output')).toHaveText('33', { timeout: 15000 });
    await controls.getByRole('slider').press('ArrowRight');
    await expect(controls.locator('output')).toHaveText('72', { timeout: 15000 });
    await submit('Head[%]');
    await expect(output).toHaveText('Manipulate', { timeout: 15000 });
    await submit('Manipulate[Plot[x^k, {x,0,1}], {k,1,4,1}]');
    await expect(controls.locator('img')).toBeVisible({ timeout: 15000 });
    const initialPlot = await controls.locator('img').getAttribute('src');
    await controls.getByRole('slider').press('ArrowRight');
    await expect.poll(() => controls.locator('img').getAttribute('src')).not.toBe(initialPlot);
    await submit('Manipulate[f[n], {{f, Sqrt, "Function"}, {Sqrt -> "Root", Abs -> "Magnitude", Factorial -> "Factorial"}}, {{n,4}, 1, 6, 1}]');
    const choice = controls.getByRole('combobox', { name: 'Function' });
    await expect(choice).toBeVisible({ timeout: 15000 });
    // The old plot can remain mounted while WLJS replaces its output.
    await expect(controls).toHaveCount(1);
    await expect(controls.locator('output')).toHaveText('2');
    await choice.selectOption({ label: 'Factorial' });
    await expect(controls.locator('output')).toHaveText('24', { timeout: 15000 });
    await controls.getByRole('slider').press('ArrowRight');
    await expect(controls.locator('output')).toHaveText('120', { timeout: 15000 });
    await submit('.md\n# Markdown still works');
    await expect(page.locator('.cout h1')).toHaveText('Markdown still works', { timeout: 15000 });
  } finally {
    await page.close();
    await fs.rm(directory, { recursive: true, force: true });
  }
});
