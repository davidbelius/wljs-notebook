import { test, expect } from '@playwright/test';
import { spawn } from 'node:child_process';
import { copyFile, mkdtemp, readFile, rm } from 'node:fs/promises';
import { once } from 'node:events';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

const hostedURL = process.env.WLJS_SELECTOR_TEST_URL;
if (hostedURL) test.use({ contextOptions: {
  ignoreHTTPSErrors: true,
  clientCertificates: [hostedURL, process.env.WLJS_SELECTOR_TEST_NOTEBOOK_ORIGIN].map(origin => ({
    origin, certPath: process.env.WLJS_SELECTOR_TEST_CERT, keyPath: process.env.WLJS_SELECTOR_TEST_KEY,
  })),
} });

test.skip(!process.env.WLJS_TEST_NOTEBOOK_EVALUATORS, 'Requires Wolfram, Woxi and Symja executables');

test('three notebooks use independent evaluator sessions in the same WLJS server', async ({ page, context }) => {
  test.setTimeout(900_000);
  const folder = await mkdtemp(join(tmpdir(), 'wljs-evaluator-test-'));
  const launcher = hostedURL ? null : spawn(process.execPath, ['Scripts/launcher/server.mjs'], {
    env: { ...process.env, WLJS_LAUNCHER_PORT: '0', WLJS_LAUNCHER_FOLDER: folder, WLJS_LAUNCHER_DATA: folder },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  const closed = launcher && once(launcher, 'close');
  let url;
  try {
    url = hostedURL || (await once(launcher.stdout, 'data'))[0].toString().match(/http:\/\/127\.0\.0\.1:\d+/)[0];
    const files = ['a', 'b', 'c'].map(id => join(folder, id + '.wln'));
    await Promise.all(files.map(file => copyFile(join(__dirname, 'notebook.wln'), file)));
    const api = await context.newPage();
    await api.goto(url + '/api/status');
    const status = () => api.evaluate(() => fetch('/api/status').then(result => result.json()));
    const { instance, attempt, phase } = await status();
    expect(phase).toBe('stopped');
    const launch = await api.evaluate(async data => {
      const response = await fetch('/api/start', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data),
      });
      return response.status;
    }, { instance, attempt, host: process.env.WLJS_TEST_EVALUATOR_HOST || 'symja',
      evaluator: 'woxi', returnPath: '/folder/' + encodeURIComponent(files[0]) });
    expect(launch).toBe(202);
    await expect.poll(async () => (await status()).phase, { timeout: 620_000 }).toBe('running');
    const running = await status();
    if (hostedURL) expect(running.websocketPorts).toEqual([4001]);
    const base = new URL(running.url).origin;
    const pages = [page, await context.newPage(), await context.newPage()];
    const session = p => p.locator('.wljs-notebook-picker [role=status]');
    await Promise.all(pages.map((p, i) => p.goto(base + '/folder/' + encodeURIComponent(files[i]))));

    async function select(p, option) {
      await p.getByRole('button', { name: 'Change notebook backend' }).click();
      await p.getByText(option, { exact: typeof option === 'string' }).click();
    }
    async function submit(p, code) {
      const input = p.locator('.cin .cm-content').first();
      await input.click();
      await p.keyboard.press('ControlOrMeta+a');
      await p.keyboard.insertText(code);
      await p.keyboard.press('Shift+Enter');
    }
    async function evaluate(p, code, result) {
      await submit(p, code);
      await expect(p.locator('.cout').first()).toHaveText(result, { timeout: 110_000 });
    }

    await select(pages[0], 'Start new · Wolfram Engine');
    await expect(session(pages[0])).toHaveText(/^Wolfram Engine [a-f0-9]+$/, { timeout: 100_000 });
    const original = await session(pages[0]).innerText();
    await select(pages[1], 'Start new · Woxi');
    await expect(session(pages[1])).toHaveText(/^Woxi [a-f0-9]+$/, { timeout: 100_000 });
    const shared = await session(pages[1]).innerText();
    await select(pages[2], 'Start new · Symja');
    await expect(session(pages[2])).toHaveText(/^Symja [a-f0-9]+$/, { timeout: 100_000 });
    await Promise.all([
      evaluate(pages[0], 'x=11;{$Version,x^2}', /for Linux.*121/),
      evaluate(pages[1], 'x=22;{$Version,x^2}', /Woxi.*484/),
      evaluate(pages[2], 'x=33;{$Version,x^2}', /Symja.*1089/),
    ]);
    await select(pages[0], 'Start new · Woxi');
    await expect(session(pages[0])).toHaveText(/^Woxi [a-f0-9]+$/, { timeout: 100_000 });
    await expect(pages[0].locator('.cin .cm-content').first()).toHaveText('x=11;{$Version,x^2}');
    await evaluate(pages[0], 'ValueQ[x]', 'False');
    await evaluate(pages[1], 'x', '22');
    await evaluate(pages[2], 'x', '33');
    await submit(pages[1], 'Pause[18];122');
    await expect(session(pages[1])).toContainText('Busy');
    await select(pages[0], 'Connect · ' + original);
    await expect(session(pages[0])).toHaveText(original);
    await evaluate(pages[0], 'x', '11');
    await expect(session(pages[1])).toContainText('Busy', { timeout: 1000 });
    await expect(pages[1].locator('.cout').first()).toHaveText('122', { timeout: 25_000 });
    await select(pages[0], 'Connect · ' + shared);
    await expect(session(pages[0])).toHaveText(shared);
    await evaluate(pages[0], 'x', '22');
    await select(pages[2], 'Restart evaluator…');
    await pages[2].getByText('Continue', { exact: true }).click();
    await expect(session(pages[2])).toHaveText(/^Symja [a-f0-9]+$/, { timeout: 100_000 });
    await evaluate(pages[2], 'x', 'x');
    await evaluate(pages[1], 'x', '22');
    const preferences = join(hostedURL ? process.env.WLJS_LAUNCHER_DATA : folder, running.host, 'evaluator-preferences.json');
    await expect.poll(async () => JSON.parse(await readFile(preferences, 'utf8'))[files[2]]).toBe('symja');
    await pages[2].close();
    pages[2] = await context.newPage();
    await pages[2].goto(base + '/folder/' + encodeURIComponent(files[2]));
    await evaluate(pages[2], '{$Version, 17*23}', /Symja.*391/);
    expect((await status()).attempt).toBe(running.attempt);
    expect(pages.map(p => new URL(p.url()).origin)).toEqual([base, base, base]);
  } finally {
    launcher?.kill('SIGTERM');
    await closed;
    await rm(folder, { recursive: true, force: true });
  }
});
