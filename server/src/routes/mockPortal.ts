import { Router } from 'express';
import multer from 'multer';
import { v4 as uuidv4 } from 'uuid';
import { config } from '../config.js';

export const mockPortalRouter = Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024 } });

/**
 * Strictly test-only local mock career portal for safe Playwright E2E testing.
 * Supports: verified field auto-fill, real resume file upload, screening question,
 * optional CAPTCHA gate (?captcha=true), and confirmation evidence generation.
 * NEVER submits to real employers.
 */
mockPortalRouter.get('/apply', (req, res) => {
  if (!config.playwright.enableMockPortal || config.nodeEnv === 'production') {
    res.status(404).send('Mock portal is disabled.');
    return;
  }
  const withCaptcha = req.query.captcha === 'true';
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.send(`<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>JobPilot Test Sandbox — Mock Career Portal</title>
  <style>
    body { font-family: system-ui, sans-serif; max-width: 680px; margin: 36px auto; padding: 24px; background: #0b1120; color: #f1f5f9; }
    .banner { background: #422006; border: 1px solid #f59e0b; padding: 12px; border-radius: 10px; margin-bottom: 20px; font-size: 13px; color: #fde68a; }
    label { display: block; margin-top: 14px; font-weight: 600; font-size: 13px; color: #cbd5e1; }
    input, textarea, select { width: 100%; padding: 10px; margin-top: 6px; border-radius: 8px; border: 1px solid #334155; background: #1e293b; color: #fff; box-sizing: border-box; }
    button { margin-top: 22px; background: linear-gradient(135deg,#6366f1,#8b5cf6); color: #fff; border: none; padding: 12px 22px; border-radius: 10px; font-weight: 600; cursor: pointer; font-size: 14px; }
    .captcha { margin-top: 18px; padding: 16px; border: 1px dashed #ef4444; background: rgba(239,68,68,0.1); border-radius: 10px; font-size: 13px; }
  </style>
</head>
<body>
  <div class="banner">TEST SANDBOX ONLY — Local mock career portal for automated Playwright E2E testing. No real employer receives this submission.</div>
  <h1>Software Engineer Intern — Application Form</h1>
  <form method="POST" action="/api/mock-portal/submit" enctype="multipart/form-data">
    <label>Full Name <input name="full_name" required placeholder="Jane Doe" /></label>
    <label>Email <input type="email" name="email" required placeholder="jane@example.com" /></label>
    <label>Phone <input type="tel" name="phone" placeholder="+91 9876543210" /></label>
    <label>LinkedIn URL <input name="linkedin" placeholder="https://linkedin.com/in/janedoe" /></label>
    <label>GitHub URL <input name="github" placeholder="https://github.com/janedoe" /></label>
    <label>Current Location <input name="location" placeholder="Bengaluru, India" /></label>
    <label>Resume (PDF/DOCX/TXT) <input type="file" name="resume" accept=".pdf,.docx,.txt" /></label>
    <label>Work Authorization / Sponsorship <input name="sponsorship" placeholder="No sponsorship required" /></label>
    <label>Cover Letter <textarea name="cover_letter" rows="4"></textarea></label>
    ${withCaptcha ? `<div class="captcha" data-captcha="true">
      <strong>Simulated CAPTCHA Verification Gate</strong>
      <p style="margin:6px 0">JobPilot AI never bypasses CAPTCHAs. Complete this manually in the live browser viewer and click Resume Agent.</p>
      <label style="display:flex;align-items:center;gap:8px;margin-top:8px"><input type="checkbox" name="captcha_check" style="width:auto;margin:0" /> I am human (simulated verification)</label>
    </div>` : ''}
    <button type="submit">Submit Test Application</button>
  </form>
</body>
</html>`);
});

mockPortalRouter.post('/submit', upload.single('resume'), (req, res) => {
  if (!config.playwright.enableMockPortal || config.nodeEnv === 'production') {
    res.status(404).send('Mock portal is disabled.');
    return;
  }
  const confirmationId = `MOCK-${uuidv4().slice(0, 8).toUpperCase()}`;
  const name = String(req.body?.full_name || 'Candidate').replace(/[<>]/g, '');
  const resumeInfo = req.file ? `${req.file.originalname.replace(/[<>]/g, '')} (${req.file.size} bytes)` : 'No file attached';
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.send(`<!doctype html>
<html lang="en">
<head><meta charset="UTF-8" /><title>Test Application Received</title>
<style>body{font-family:system-ui,sans-serif;max-width:560px;margin:60px auto;padding:24px;background:#0b1120;color:#f1f5f9;text-align:center}.card{background:#1e293b;border:1px solid #10b981;border-radius:14px;padding:30px}.id{font-family:monospace;font-size:18px;color:#34d399;margin:12px 0}</style>
</head>
<body>
  <div class="card">
    <h1>Thank you for applying, ${name}!</h1>
    <p>Your test application has been submitted successfully.</p>
    <p class="id"><strong>Confirmation ID: ${confirmationId}</strong></p>
    <p style="color:#cbd5e1;font-size:13px">Resume uploaded: ${resumeInfo}</p>
    <p style="color:#94a3b8;font-size:12px;margin-top:16px">Mock sandbox only — no real employer was contacted.</p>
  </div>
</body>
</html>`);
});
