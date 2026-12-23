import { expect, test } from '@playwright/test';
import { _electron as electron } from 'playwright';
import { readFile, readdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { createNoteNode, createWelcomeData } from '../../src/renderer/models/NoteNode';

function launch(file: string) {
  return electron.launch({
    args: [
      resolve('.'),
      ...(process.platform === 'linux' ? ['--ozone-platform=x11', '--disable-gpu'] : []),
      '--user-data-dir=' + test.info().outputPath('profile'),
      '--file=' + file,
    ],
    env: { ...process.env, ELECTRON_RENDERER_URL: '' },
  });
}

test('typing a title updates only its label and keeps the tree in place', async () => {
  const file = test.info().outputPath('titles.tnyml');
  const data = createWelcomeData();
  data.root.children = Array.from({ length: 100 }, (_, i) =>
    createNoteNode(`Note ${i}`, data.root.id),
  );
  await writeFile(file, JSON.stringify(data));
  const app = await launch(file);
  try {
    const page = await app.firstWindow();
    const tree = page.getByRole('tree');
    const rows = tree.getByRole('treeitem');
    await rows.nth(80).click();
    const title = page.getByPlaceholder('Note title...');
    await title.press('End');
    const scrollTop = await tree.evaluate((el) => el.scrollTop);
    expect(scrollTop).toBeGreaterThan(0);
    const otherRow = await rows.first().elementHandle();
    await title.pressSequentially('abc');
    await page.keyboard.press('ControlOrMeta+s');
    expect(await rows.first().evaluate((el, original) => el === original, otherRow)).toBe(true);
    await expect(tree.locator('.tree-view__item--selected')).toHaveText('Note 80abc');
    await expect(title).toBeFocused();
    expect(await tree.evaluate((el) => el.scrollTop)).toBe(scrollTop);
  } finally {
    await app.close();
  }
});

test('approved autosave also flushes the last edit on quit', async () => {
  const file = test.info().outputPath('notes with spaces.tnyml');
  const text = 'Последняя правка — café 🌳';
  const app = await launch(file);
  try {
    const page = await app.firstWindow();
    await expect(page).toHaveURL('treenote://bundle/index.html');
    await page.getByText('Welcome', { exact: true }).click({ timeout: 5000 });
    expect(await page.evaluate(() => typeof Reflect.get(window, 'require'))).toBe('undefined');
    await page.getByPlaceholder('Start writing...').fill('first edit');
    const prompt = page.getByRole('dialog');
    await expect(prompt).toContainText(file);
    await expect(readFile(file)).rejects.toMatchObject({ code: 'ENOENT' });
    await prompt.getByRole('button', { name: 'Enable autosave' }).click();
    await expect(page.getByRole('status')).toContainText('Saved');
    await page.getByPlaceholder('Start writing...').fill(text);
  } finally {
    await app.close();
  }

  expect(await readFile(file, 'utf8')).toContain(text);
  const reopened = await launch(file);
  try {
    const page = await reopened.firstWindow();
    await page.getByText('Welcome', { exact: true }).click();
    await expect(page.getByPlaceholder('Start writing...')).toHaveValue(text);
  } finally {
    await reopened.close();
  }
});

test('Cancel protects the original file on tree changes, edits and quit', async () => {
  const file = test.info().outputPath('review.tnyml');
  const data = createWelcomeData();
  const parent = data.root.children[0];
  parent.children.push({
    ...parent,
    id: 'child',
    parentId: parent.id,
    name: 'Child',
    children: [],
  });
  const original = '# Keep this comment and formatting\n' + JSON.stringify(data);
  await writeFile(file, original);
  const app = await launch(file);
  try {
    const page = await app.firstWindow();
    await page.locator('.tree-view__chevron--collapsed').click();
    const prompt = page.getByRole('dialog');
    await expect(prompt).toContainText(file);
    const cancel = prompt.getByRole('button', { name: 'Cancel' });
    await expect(cancel).toBeFocused();
    expect(await readFile(file, 'utf8')).toBe(original);
    await cancel.click();
    await expect(page.getByRole('status')).toContainText('Autosave off');
    await page.getByText('Child', { exact: true }).click();
    await page.getByPlaceholder('Start writing...').fill('temporary changes');
  } finally {
    await app.close();
  }
  expect(await readFile(file, 'utf8')).toBe(original);
  expect(await readdir(dirname(file))).not.toContain('backups');
});

test('Escape during a quick close keeps the window open and manual save stays available', async () => {
  const file = test.info().outputPath('empty.tnyml');
  await writeFile(file, '  \n');
  const app = await launch(file);
  try {
    const page = await app.firstWindow();
    await page.getByText('Welcome', { exact: true }).click();
    await page.getByPlaceholder('Start writing...').fill('saved explicitly');
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close());
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('status')).toContainText('Autosave off');
    expect(await readFile(file, 'utf8')).toBe('  \n');
    await page.keyboard.press('ControlOrMeta+s');
    await expect(page.getByRole('status')).toContainText('Autosave off · Saved');
    await page.getByPlaceholder('Start writing...').fill('not saved');
  } finally {
    await app.close();
  }
  const saved = await readFile(file, 'utf8');
  expect(saved).toContain('saved explicitly');
  expect(saved).not.toContain('not saved');
});

test('switching files leaves a protected file intact and asks separately for the next one', async () => {
  const first = test.info().outputPath('first.tnyml');
  const second = test.info().outputPath('second.tnyml');
  const original = JSON.stringify(createWelcomeData());
  const next = createWelcomeData();
  next.root.children[0].name = 'Second note';
  await writeFile(first, original);
  await writeFile(second, JSON.stringify(next));
  const app = await launch(first);
  try {
    const page = await app.firstWindow();
    await page.getByText('Welcome', { exact: true }).click();
    await page.getByPlaceholder('Start writing...').fill('temporary');
    await page.getByRole('button', { name: 'Cancel' }).click();
    await expect(page.getByRole('status')).toContainText('Autosave off');
    await app.evaluate(({ app }, path) => {
      app.emit('second-instance', {}, ['treenote', path], '', {});
    }, second);
    await page.getByText('Second note', { exact: true }).click();
    await expect(page.getByRole('status')).not.toContainText('Autosave off');
    await page.getByPlaceholder('Start writing...').fill('permitted');
    await expect(page.getByRole('dialog')).toContainText(second);
    await page.getByRole('button', { name: 'Enable autosave' }).click();
    await expect(page.getByRole('status')).toContainText('Saved');
  } finally {
    await app.close();
  }
  expect(await readFile(first, 'utf8')).toBe(original);
  expect(await readFile(second, 'utf8')).toContain('permitted');
});
