import { expect, test } from '@playwright/test';
import { _electron as electron } from 'playwright';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

test('a new file retains the last edit after closing and reopening TreeNote', async () => {
  const testInfo = test.info();
  const file = testInfo.outputPath('notes with spaces.tnyml');
  const launch = () =>
    electron.launch({
      args: [
        resolve('.'),
        ...(process.platform === 'linux' ? ['--ozone-platform=x11', '--disable-gpu'] : []),
        '--user-data-dir=' + testInfo.outputPath('profile'),
        '--file=' + file,
      ],
      env: { ...process.env, ELECTRON_RENDERER_URL: '' },
    });

  const text = 'Последняя правка — café 🌳';
  const app = await launch();
  try {
    const page = await app.firstWindow();
    await expect(page).toHaveURL('treenote://bundle/index.html');
    await page.getByText('Welcome', { exact: true }).click({ timeout: 5000 });
    expect(await page.evaluate(() => typeof Reflect.get(window, 'require'))).toBe('undefined');
    await page.getByPlaceholder('Start writing...').fill(text);
  } finally {
    await app.close();
  }

  expect(await readFile(file, 'utf8')).toContain(text);
  const reopened = await launch();
  try {
    const page = await reopened.firstWindow();
    await page.getByText('Welcome', { exact: true }).click();
    await expect(page.getByPlaceholder('Start writing...')).toHaveValue(text);
  } finally {
    await reopened.close();
  }
});
