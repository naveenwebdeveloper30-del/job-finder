import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const require = createRequire(import.meta.url);
const browserCache = process.env.PLAYWRIGHT_BROWSERS_PATH || path.join(os.homedir(), '.cache', 'ms-playwright');
process.env.PLAYWRIGHT_BROWSERS_PATH = browserCache;

console.log('[playwright-prebuild] Node:', process.version);
console.log('[playwright-prebuild] HOME:', os.homedir());
console.log('[playwright-prebuild] Browser cache:', browserCache);

const cliPath = path.join(path.dirname(require.resolve('playwright')), 'cli.js');
const install = spawnSync(process.execPath, [cliPath, 'install', 'chromium', '--only-shell'], {
  cwd: process.cwd(),
  env: process.env,
  stdio: 'inherit',
});
if (install.error) throw install.error;
if (install.status !== 0) {
  throw new Error(`Playwright Chromium install failed with exit code ${install.status}`);
}

const { chromium } = await import('playwright');
let browser;
try {
  const expectedPath = path.join(
    browserCache,
    `chromium_headless_shell-${require('playwright/package.json').version.replace(/^\d+\.\d+\./, '')}`
  );
  console.log('[playwright-prebuild] Chromium reported executable:', chromium.executablePath());
  console.log('[playwright-prebuild] Cache directory entries:', fs.readdirSync(browserCache).join(', '));
  browser = await chromium.launch({
    headless: true,
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
  });
  const page = await browser.newPage();
  await page.setContent('<title>JobPilot browser preflight</title><main>ready</main>');
  const title = await page.title();
  if (title !== 'JobPilot browser preflight') throw new Error('Chromium smoke test returned an unexpected page title.');
  console.log('[playwright-prebuild] Chromium headless-shell launch and page smoke test passed.');
} catch (error) {
  console.error('[playwright-prebuild] Cache entries:', fs.existsSync(browserCache) ? fs.readdirSync(browserCache) : 'cache directory missing');
  throw error;
} finally {
  await browser?.close().catch(() => {});
}
