import { test as base, expect, chromium } from '@playwright/test';
import { spawn } from 'node:child_process';
import { mkdtemp, copyFile, rm, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const test = base.extend({
  browser: [async ({}, use) => {
    const connected = process.env.WLJS_SELECTOR_CDP_URL ?
      await chromium.connectOverCDP(process.env.WLJS_SELECTOR_CDP_URL) : await chromium.launch();
    try { await use(connected); } finally { await connected.close(); }
  }, { scope: 'worker' }],
});

const backends = { woxi: /Woxi.*391/i, wolfram: /for Linux.*391/i, symja: /Symja.*391/i };
const requested = process.env.WLJS_SELECTOR_TEST_BACKENDS?.split(',') || [];
const hostedURL = process.env.WLJS_SELECTOR_TEST_URL;
const notebookOrigin = process.env.WLJS_SELECTOR_TEST_NOTEBOOK_ORIGIN;
test.skip(!requested.length, 'Set WLJS_SELECTOR_TEST_BACKENDS to a comma-separated list');

test('select engines in the browser and keep a saved notebook across switches', async ({ page, browser }) => {
  const context = hostedURL ? await browser.newContext({
    ignoreHTTPSErrors: true,
    clientCertificates: [hostedURL, notebookOrigin].map(origin => ({
      origin, certPath: process.env.WLJS_SELECTOR_TEST_CERT, keyPath: process.env.WLJS_SELECTOR_TEST_KEY,
    })),
  }) : null;
  if (context) {
    context.on('page', opened => {
      opened.on('pageerror', error => console.error(opened.url(), error.stack));
      opened.on('websocket', ws => ws.on('socketerror', error => console.error(ws.url(), error)));
    });
    page = await context.newPage();
  }
  test.setTimeout(1_800_000);
  const folder = await mkdtemp(join(tmpdir(), 'wljs-selector-'));
  const file = join(folder, hostedURL ? 'Ränta + 50%.wln' : 'notebook.wln');
  await copyFile(join(__dirname, 'notebook.wln'), file);
  const launcher = hostedURL ? null : spawn(process.execPath, ['Scripts/launcher/server.mjs'], {
    env: { ...process.env, WLJS_LAUNCHER_PORT: '0', WLJS_LAUNCHER_FOLDER: folder, WLJS_LAUNCHER_DATA: folder },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  const closed = launcher && new Promise(resolve => launcher.once('close', resolve));
  const filePath = '/folder/' + encodeURIComponent(file);
  const graphicsChecked = new Set();
  let notebook = page;
  let launcherURL;
  try {
    const url = hostedURL || await new Promise((resolve, reject) => {
      launcher.once('exit', code => reject(new Error('Launcher exited ' + code)));
      launcher.stdout.setEncoding('utf8').on('data', text => {
        const match = text.match(/http:\/\/127\.0\.0\.1:\d+/);
        if (match) resolve(match[0]);
      });
    });
    launcherURL = url;
    await page.goto(url + '/?return=' + encodeURIComponent(filePath));
    for (const [index, backend] of requested.entries()) {
      console.log('Testing backend ' + backend);
      const [host, evaluator = host] = backend.split('+');
      const picker = notebook;
      await expect(picker.getByRole('heading', { name: 'Choose a WLJS backend' })).toBeVisible();
      await picker.locator('input[value="' + host + '"]').check({ timeout: 65000 });
      if (await picker.locator('details').getAttribute('open') === null) {
        await picker.getByText('Advanced settings').click();
      }
      if (host !== 'woxi') {
        await picker.getByLabel('Default notebook evaluator').selectOption(host === evaluator ? 'host' : evaluator);
      }
      if (index > 0) {
        picker.once('dialog', dialog => dialog.dismiss());
        await picker.getByRole('button', { name: 'Switch WLJS backend' }).click();
        await expect(picker.getByRole('link', { name: 'Return to notebook' })).toBeVisible();
        picker.once('dialog', dialog => dialog.accept());
      }
      await picker.getByRole('button', { name: /Start WLJS|Switch WLJS backend/ }).click();
      await picker.waitForURL(u => u.origin === (notebookOrigin || u.origin) && u.origin !== url && u.pathname !== '/', { timeout: 620000 });
      const input = picker.locator('.cin .cm-content').first();
      const output = picker.locator('.cout').first();
      // The HTML server can be ready minutes before a linked kernel.
      await expect(picker.locator('[id^="state-"][style*="74, 222, 128"], [id^="state-"][style*="74 222 128"]').first())
        .toBeAttached({ timeout: 150000 });
      async function evaluate(code) {
        await input.click({ timeout: 45000 });
        await picker.keyboard.press('ControlOrMeta+a');
        await picker.keyboard.insertText(code);
        await picker.keyboard.press('Shift+Enter');
      }
      if (index > 0) await expect(input).toContainText('probe[4]');
      await evaluate('{$Version, 17*23}');
      await expect(output).toHaveText(backends[evaluator], { timeout: 150000 });
      const labels = { wolfram: 'Wolfram Engine', symja: 'Symja', woxi: 'Woxi' };
      await expect(picker.locator('.wljs-notebook-picker [role=status]')).toHaveText(labels[evaluator], { timeout: 15000 });
      await evaluate('probe[t_] := t^3 + 2 t; probe[7]');
      await expect(output).toHaveText('357', { timeout: 30000 });
      if (hostedURL && !graphicsChecked.has(evaluator)) {
        await evaluate('Plot[x^2, {x, -1, 1}]');
        if (evaluator === 'woxi') {
          const plot = output.getByRole('img', { name: 'Woxi graphic' });
          await expect(plot).toBeVisible({ timeout: 30000 });
          await expect.poll(() => plot.evaluate(image => image.naturalWidth)).toBeGreaterThan(0);
          await evaluate('Manipulate[probe[n], {{n,3}, 1, 10, 1}]');
          const control = output.locator('wljs-woxi-sliders');
          await expect(control.locator('output')).toHaveText('33', { timeout: 30000 });
          await control.getByRole('slider').press('ArrowRight');
          await expect(control.locator('output')).toHaveText('72', { timeout: 30000 });
        } else {
          await expect(output.locator('svg').first()).toBeVisible({ timeout: 30000 });
        }
        graphicsChecked.add(evaluator);
      }
      await evaluate('probe[4]');
      await expect(output).toHaveText('72', { timeout: 30000 });
      await picker.keyboard.press('ControlOrMeta+s');
      await expect.poll(() => readFile(file, 'utf8'), { timeout: 15000 }).toContain('probe[4]');
      const link = picker.getByRole('link', { name: 'Change WLJS backend' });
      await expect(link).toBeVisible();
      if (hostedURL) expect(new URL(await link.getAttribute('href')).origin).toBe(hostedURL);
      if (index + 1 < requested.length) {
        const popup = picker.waitForEvent('popup');
        await link.click();
        notebook = await popup;
      }
    }
  } catch (error) {
    const status = !hostedURL && await fetch(launcherURL + '/api/status?log=1').then(response => response.json()).catch(() => ({}));
    if (status.log) console.error(status.log);
    throw error;
  } finally {
    launcher?.kill('SIGTERM');
    await closed;
    await context?.close();
    await rm(folder, { recursive: true, force: true });
  }
});
