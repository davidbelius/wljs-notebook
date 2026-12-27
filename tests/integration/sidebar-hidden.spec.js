import { test, expect } from '@playwright/test';
import { copyFile, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

test.skip(!process.env.WLJS_SIDEBAR_TEST_URL, 'Requires a local WLJS server with access to the temporary directory');

test('Show hidden filters dotfiles and folders throughout the sidebar', async ({ page }) => {
  const folder = await mkdtemp(join(tmpdir(), 'wljs-sidebar-'));
  const file = join(folder, 'visible.wln');
  try {
    await copyFile(join(__dirname, 'notebook.wln'), file);
    await mkdir(join(folder, 'folder.with.dots'));
    await mkdir(join(folder, '.hidden-dir'));
    for (const path of ['.hidden-file', '.DS_Store', 'folder.with.dots/.nested', 'folder.with.dots/visible.txt']) {
      await writeFile(join(folder, path), '');
    }
    await page.goto(process.env.WLJS_SIDEBAR_TEST_URL + '/folder/' + encodeURIComponent(file));
    const sidebar = page.locator('#sidebar');
    const toggle = sidebar.getByRole('checkbox', { name: 'Show hidden' });
    const entry = name => sidebar.getByText(name, { exact: true }).first();
    await expect(toggle).not.toBeChecked();
    await expect(entry('visible.wln')).toBeVisible();
    await entry('folder.with.dots').click();
    await expect(entry('visible.txt')).toBeVisible();
    const hidden = ['.hidden-dir', '.hidden-file', '.DS_Store', '.nested'];
    for (const name of hidden) await expect(entry(name)).toBeHidden();
    await toggle.check();
    for (const name of hidden) await expect(entry(name)).toBeVisible();
    await toggle.uncheck();
    for (const name of hidden) await expect(entry(name)).toBeHidden();
    await expect(entry('visible.txt')).toBeVisible();
    await toggle.check();
    await page.reload();
    await expect(toggle).toBeChecked();
    await expect(entry('.hidden-file')).toBeVisible();
  } finally {
    await page.close();
    await rm(folder, { recursive: true, force: true });
  }
});
