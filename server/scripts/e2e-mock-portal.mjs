import fs from 'fs';
import os from 'os';
import path from 'path';
import { chromium } from 'playwright';

const BASE = 'http://localhost:4000';

async function run() {
  const tmpResume = path.join(os.tmpdir(), 'jobpilot-e2e-resume.txt');
  fs.writeFileSync(
    tmpResume,
    'Jane Doe\njane@example.com\nSkills: TypeScript, React, Node.js, PostgreSQL\nEducation: B.Tech CS 2026\n',
    'utf8'
  );

  const fallbackPaths = [
    '/Users/kotanaveen/Library/Caches/ms-playwright/chromium_headless_shell-1259/chrome-headless-shell-mac-arm64/chrome-headless-shell',
    '/Users/kotanaveen/Library/Caches/ms-playwright/chromium-1259/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing',
  ];
  const executablePath = fallbackPaths.find((p) => fs.existsSync(p));
  const browser = await chromium.launch({ headless: true, ...(executablePath ? { executablePath } : {}) });
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();

  // 1. Test CAPTCHA pause detection on mock portal
  await page.goto(`${BASE}/api/mock-portal/apply?captcha=true`, { waitUntil: 'domcontentloaded' });
  const captchaCount = await page.locator('[data-captcha="true"]').count();
  if (captchaCount !== 1) throw new Error(`Expected CAPTCHA gate to be present, got ${captchaCount}`);
  console.log('PASS: CAPTCHA gate detected (triggers human-in-the-loop pause, never bypassed).');

  // 2. Test full mock application workflow (fill + upload + submit + confirm)
  await page.goto(`${BASE}/api/mock-portal/apply`, { waitUntil: 'domcontentloaded' });
  await page.fill('input[name="full_name"]', 'Jane Doe');
  await page.fill('input[name="email"]', 'jane.e2e@example.com');
  await page.fill('input[name="phone"]', '+91 9876543210');
  await page.fill('input[name="linkedin"]', 'https://linkedin.com/in/janedoe');
  await page.fill('input[name="github"]', 'https://github.com/janedoe');
  await page.fill('input[name="location"]', 'Bengaluru, India');
  await page.setInputFiles('input[name="resume"]', tmpResume);
  await page.fill('input[name="sponsorship"]', 'No sponsorship required');
  await page.fill('textarea[name="cover_letter"]', 'E2E automated test application for JobPilot AI.');

  await page.click('button[type="submit"]');
  await page.waitForLoadState('domcontentloaded');

  const body = await page.locator('body').innerText();
  const match = body.match(/Confirmation ID:\s*(MOCK-[A-Z0-9]+)/i);
  if (!match) throw new Error(`Confirmation ID missing from response:\n${body}`);
  if (!body.includes('jobpilot-e2e-resume.txt')) throw new Error('Uploaded resume filename missing from confirmation');

  console.log(`PASS: Full mock portal workflow verified! Confirmation ID: ${match[1]}`);

  await browser.close();
  fs.unlinkSync(tmpResume);
}

run().catch((err) => {
  console.error('E2E FAILED:', err);
  process.exit(1);
});
