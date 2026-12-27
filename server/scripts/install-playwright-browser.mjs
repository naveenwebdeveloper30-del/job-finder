import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const require = createRequire(import.meta.url);
const browserCache = process.env.PLAYWRIGHT_BROWSERS_PATH || '0';
process.env.PLAYWRIGHT_BROWSERS_PATH = browserCache;

// PLAYWRIGHT_BROWSERS_PATH=0 stores browsers beside the installed playwright-core package.
const packageRoot = path.dirname(require.resolve('playwright'));
const actualBrowserCache = browserCache === '0'
  ? path.resolve(packageRoot, '..', 'playwright-core', '.local-browsers')
  : browserCache;

console.log('[playwright-prebuild] Node:', process.version);
console.log('[playwright-prebuild] HOME:', os.homedir());
console.log('[playwright-prebuild] Browser cache mode:', browserCache);
console.log('[playwright-prebuild] Effective browser cache:', actualBrowserCache);

const cliPath = path.join(packageRoot, 'cli.js');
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
  if (!fs.existsSync(actualBrowserCache)) {
    throw new Error(`Expected Playwright browser cache was not created: ${actualBrowserCache}`);
  }
  const cacheEntries = fs.readdirSync(actualBrowserCache);
  console.log('[playwright-prebuild] Cache directory entries:', cacheEntries.join(', '));
  if (!cacheEntries.some((entry) => entry.startsWith('chromium_headless_shell-'))) {
    throw new Error('The Chromium headless-shell directory is missing from the persistent browser cache.');
  }
  console.log('[playwright-prebuild] Chromium reported executable:', chromium.executablePath());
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
  console.error('[playwright-prebuild] Cache entries:', fs.existsSync(actualBrowserCache) ? fs.readdirSync(actualBrowserCache) : 'cache directory missing');
  throw error;
} finally {
  await browser?.close().catch(() => {});
}
