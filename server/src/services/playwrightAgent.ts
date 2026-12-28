import fs from 'fs';
import path from 'path';
import os from 'os';
import type { Browser, BrowserContext, Page } from 'playwright';
import { v4 as uuidv4 } from 'uuid';
import { config } from '../config.js';
import { dbStore } from '../db/store.js';
import { getSupabaseAdmin } from '../db/supabase.js';
import { broadcastToUser, createNotification } from './notificationService.js';
import { evaluateJobMatch } from './eligibilityEngine.js';
import { generateTailoredResumeAndCoverLetter } from './resumeParser.js';
import { isUrlAllowedForBrowser } from '../utils/crypto.js';
import type {
  AgentLogEntry,
  AgentSessionRecord,
  ApplicationMode,
  ApplicationRecord,
  CandidateProfile,
  JobRecord,
  ProfileRecord,
  ResumeRecord,
  ScreeningAnswerRecord,
  SkillItem,
  VerificationRequestRecord,
} from '../types.js';

interface LiveSessionHandle {
  sessionId: string;
  userId: string;
  browser: Browser | null;
  context: BrowserContext | null;
  page: Page | null;
  streamTimer: NodeJS.Timeout | null;
  cancelled: boolean;
  held: boolean;
  resumeResolver: ((action: { command: 'resume' | 'skip' | 'hold' | 'cancel'; response?: Record<string, unknown> }) => void) | null;
}

const activeHandles = new Map<string, LiveSessionHandle>();

// On managed Node hosts, keep the browser inside node_modules so it ships with the build artifact.
// Playwright's Docker image sets its own shared browser directory; preserve that path when present.
if (!process.env.PLAYWRIGHT_BROWSERS_PATH) {
  process.env.PLAYWRIGHT_BROWSERS_PATH = '0';
}

let browserRuntimeStatus: { available: boolean; error: string | null } = {
  available: false,
  error: 'Browser runtime preflight has not run.',
};

/** Launch Chromium once at startup so missing binaries are visible before a user starts an agent. */
export async function initializeBrowserRuntime(): Promise<void> {
  let browser: Browser | null = null;
  try {
    const { chromium } = await import('playwright');
    browser = await chromium.launch({
      headless: config.playwright.headless,
      args: ['--no-sandbox', '--disable-dev-shm-usage'],
    });
    browserRuntimeStatus = { available: true, error: null };
    console.log('Playwright headless browser preflight passed.');
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unknown Chromium launch error';
    browserRuntimeStatus = { available: false, error: message };
    console.error('Playwright Chromium preflight failed:', message);
  } finally {
    await browser?.close().catch(() => {});
  }
}

export function getBrowserRuntimeStatus(): { available: boolean; error: string | null } {
  return { ...browserRuntimeStatus };
}

export type BrowserInteraction =
  | { type: 'click'; x: number; y: number }
  | { type: 'type'; text: string }
  | { type: 'press'; key: string }
  | { type: 'scroll'; deltaX?: number; deltaY: number }
  | { type: 'navigate'; action: 'back' | 'forward' | 'reload' }
  | { type: 'screenshot' };

/** Ensure a resume path is owned by the current user and still exists locally or in their private object namespace. */
export function isUserOwnedResumePath(
  storagePath: string | null | undefined,
  userId: string,
  localFileExists: (filePath: string) => boolean = fs.existsSync
): boolean {
  if (!storagePath || !userId) return false;
  const safeOwnerSegment = userId.replace(/[^a-zA-Z0-9_-]/g, '');
  if (!safeOwnerSegment || storagePath.includes('\\')) return false;

  if (path.isAbsolute(storagePath)) {
    const resolved = path.resolve(storagePath);
    return resolved.includes(`${path.sep}${safeOwnerSegment}${path.sep}`) && localFileExists(resolved);
  }

  const segments = storagePath.split('/');
  return segments[0] === safeOwnerSegment
    && segments.length >= 2
    && segments.every((segment) => segment.length > 0 && segment !== '.' && segment !== '..');
}

/** Block duplicate submissions while the previous attempt is unresolved. */
export function isDuplicateApplicationStatus(status: ApplicationRecord['status']): boolean {
  const blockingStatuses: ApplicationRecord['status'][] = [
    'In Progress',
    'Verification Required',
    'Pending Approval',
    'Applied',
    'Assessment Received',
    'Interview Scheduled',
    'Shortlisted',
    'Offer Received',
  ];
  return blockingStatuses.includes(status);
}

/** True when a persisted browser session cannot be resumed after this process starts. */
export function isInterruptedSessionStatus(status: AgentSessionRecord['status']): boolean {
  return status === 'running'
    || status === 'paused_verification'
    || status === 'paused_approval'
    || status === 'paused_user';
}

/**
 * Browser/Page handles are process-local. Reconcile sessions left active by a
 * previous Render instance before accepting new sessions, without inventing
 * application success or resubmitting to any employer portal.
 */
export async function recoverInterruptedSessionsAtStartup(): Promise<number> {
  const sessions = await dbStore.list<AgentSessionRecord & Record<string, unknown>>('agent_sessions');
  const interrupted = sessions.filter((session) => isInterruptedSessionStatus(session.status));
  let recovered = 0;

  for (const session of interrupted) {
    const now = new Date().toISOString();
    const message = 'Browser session was interrupted by a server restart. Review the official portal before retrying; submission status was not verified.';
    await appendLog(session, 'error', message, 'Interrupted', session.progress, {
      status: 'failed',
      ended_at: now,
    });

    if (session.application_id) {
      const application = await dbStore.findOne<ApplicationRecord & Record<string, unknown>>(
        'applications',
        { id: session.application_id, user_id: session.user_id }
      );
      if (application && ['In Progress', 'Verification Required', 'Pending Approval'].includes(application.status)) {
        await dbStore.update('applications', application.id, {
          status: 'Pending Approval',
          failure_reason: message,
          next_action: 'Review the official career portal to verify whether it received the application before retrying.',
        });
      }
    }
    recovered += 1;
  }

  if (recovered > 0) {
    console.warn(`[AgentRecovery] Reconciled ${recovered} interrupted browser session(s) after restart.`);
  }
  return recovered;
}

export function getActiveSessionCount(): number {
  return activeHandles.size;
}

async function appendLog(
  session: AgentSessionRecord,
  level: AgentLogEntry['level'],
  message: string,
  step?: string,
  progress?: number,
  extraPatch: Record<string, unknown> = {}
): Promise<AgentSessionRecord> {
  const entry: AgentLogEntry = { timestamp: new Date().toISOString(), level, message, step };
  const logs = [...(session.logs || []), entry].slice(-200);
  const patch: Record<string, unknown> = {
    logs,
    current_step: step ?? session.current_step,
    progress: progress ?? session.progress,
    ...extraPatch,
  };
  const updated = (await dbStore.update<AgentSessionRecord & Record<string, unknown>>(
    'agent_sessions',
    session.id,
    patch
  )) || { ...session, ...patch, logs };
  broadcastToUser(session.user_id, { type: 'agent_session', payload: updated });
  return updated as AgentSessionRecord;
}

async function captureScreenshot(handle: LiveSessionHandle, persist = true): Promise<string | null> {
  if (!handle.page || handle.page.isClosed()) return null;
  try {
    const buf = await handle.page.screenshot({ type: 'jpeg', quality: 62, fullPage: false });
    const b64 = buf.toString('base64');
    if (persist) {
      await dbStore.update('agent_sessions', handle.sessionId, {
        last_screenshot_base64: b64,
        portal_url: handle.page.url(),
      });
    }
    broadcastToUser(handle.userId, {
      type: 'agent_screenshot',
      payload: {
        sessionId: handle.sessionId,
        screenshot: b64,
        url: handle.page.url(),
      },
    });
    return b64;
  } catch {
    return null;
  }
}

/**
 * Real interactive remote browser control (strictly isolated per owning user).
 */
export async function interactWithSession(
  sessionId: string,
  userId: string,
  interaction: BrowserInteraction
): Promise<{ ok: boolean; screenshot: string | null; url: string | null }> {
  const handle = activeHandles.get(sessionId);
  if (!handle || handle.userId !== userId || !handle.page || handle.page.isClosed()) {
    throw new Error('No active interactive browser session found for this user.');
  }

  const page = handle.page;
  switch (interaction.type) {
    case 'click': {
      const x = Math.max(0, Math.min(1280, Math.round(interaction.x)));
      const y = Math.max(0, Math.min(800, Math.round(interaction.y)));
      await page.mouse.click(x, y);
      await page.waitForTimeout(200);
      break;
    }
    case 'type': {
      await page.keyboard.type(interaction.text.slice(0, 500));
      await page.waitForTimeout(120);
      break;
    }
    case 'press': {
      const allowedKeys = new Set([
        'Enter', 'Tab', 'Backspace', 'Delete', 'Escape', 'Space',
        'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End',
      ]);
      if (!allowedKeys.has(interaction.key)) {
        throw new Error(`Key "${interaction.key}" is not allowed.`);
      }
      await page.keyboard.press(interaction.key);
      await page.waitForTimeout(150);
      break;
    }
    case 'scroll': {
      const dx = Math.max(-1000, Math.min(1000, Math.round(interaction.deltaX || 0)));
      const dy = Math.max(-1500, Math.min(1500, Math.round(interaction.deltaY)));
      await page.mouse.wheel(dx, dy);
      await page.waitForTimeout(150);
      break;
    }
    case 'navigate': {
      if (interaction.action === 'back') await page.goBack({ waitUntil: 'domcontentloaded' }).catch(() => {});
      else if (interaction.action === 'forward') await page.goForward({ waitUntil: 'domcontentloaded' }).catch(() => {});
      else if (interaction.action === 'reload') await page.reload({ waitUntil: 'domcontentloaded' }).catch(() => {});
      break;
    }
    case 'screenshot':
      break;
  }

  const screenshot = await captureScreenshot(handle, true);
  return { ok: true, screenshot, url: page.url() };
}

async function waitForHumanDecision(
  handle: LiveSessionHandle,
  session: AgentSessionRecord,
  reason: VerificationRequestRecord['reason'],
  promptMessage: string,
  fieldContext: Record<string, unknown> = {}
): Promise<{ command: 'resume' | 'skip' | 'hold' | 'cancel'; response?: Record<string, unknown> }> {
  const request = await dbStore.insert<VerificationRequestRecord & Record<string, unknown>>(
    'verification_requests',
    {
      user_id: session.user_id,
      session_id: session.id,
      application_id: session.application_id,
      reason,
      prompt_message: promptMessage,
      field_context: fieldContext,
      user_response: null,
      status: 'pending',
      resolved_at: null,
    }
  );

  const pausedStatus = reason === 'final_approval' ? 'paused_approval' : 'paused_verification';
  await appendLog(session, 'warn', promptMessage, `Waiting: ${reason}`, session.progress, { status: pausedStatus });

  if (session.application_id) {
    await dbStore.update('applications', session.application_id, {
      status: reason === 'final_approval' ? 'Pending Approval' : 'Verification Required',
      next_action: promptMessage,
    });
  }

  await captureScreenshot(handle, true);

  await createNotification({
    userId: session.user_id,
    title: reason === 'final_approval' ? 'Application Ready for Approval' : 'Manual Verification Required',
    message: promptMessage,
    severity: 'warning',
    category: 'verification',
    actionUrl: '/live-agent',
  });

  broadcastToUser(session.user_id, { type: 'verification_request', payload: request });

  return new Promise((resolve) => {
    handle.resumeResolver = async (decision) => {
      handle.resumeResolver = null;
      await dbStore.update('verification_requests', request.id, {
        status: decision.command === 'resume' ? 'resolved' : decision.command === 'skip' ? 'skipped' : 'cancelled',
        user_response: decision.response || null,
        resolved_at: new Date().toISOString(),
      });
      resolve(decision);
    };
  });
}

async function detectVerificationChallenges(page: Page): Promise<{ reason: VerificationRequestRecord['reason']; message: string } | null> {
  const hasCaptcha = await page.locator(
    'iframe[src*="recaptcha"], iframe[src*="hcaptcha"], iframe[src*="turnstile"], .g-recaptcha, .h-captcha, [data-captcha="true"]'
  ).count();
  if (hasCaptcha > 0) {
    return {
      reason: 'captcha',
      message: 'CAPTCHA detected. JobPilot AI never bypasses security challenges. Interact directly with the live browser viewport below to complete it, then click Resume Agent.',
    };
  }

  const hasPassword = await page.locator('input[type="password"]').count();
  if (hasPassword > 0) {
    return {
      reason: 'login',
      message: 'Portal login or password creation required. Sign in directly using the live browser viewport, then click Resume Agent.',
    };
  }

  const bodyText = (await page.locator('body').innerText().catch(() => '')).toLowerCase();
  if (/enter.*(?:otp|verification code|one-time password|6-digit code)/i.test(bodyText)) {
    return {
      reason: 'email_otp',
      message: 'OTP / verification code prompt detected. Complete verification directly in the browser viewer and click Resume Agent.',
    };
  }

  return null;
}

export async function controlAgentSession(
  sessionId: string,
  userId: string,
  command: 'resume' | 'skip' | 'hold' | 'cancel',
  response?: Record<string, unknown>
): Promise<{ ok: boolean; status: string }> {
  const session = await dbStore.findOne<AgentSessionRecord & Record<string, unknown>>('agent_sessions', {
    id: sessionId,
    user_id: userId,
  });
  if (!session) throw new Error('Agent session not found.');

  const handle = activeHandles.get(sessionId);
  if (command === 'cancel') {
    if (handle) {
      handle.cancelled = true;
      if (handle.resumeResolver) handle.resumeResolver({ command: 'cancel', response });
      await closeHandle(handle);
    }
    await dbStore.update('agent_sessions', sessionId, { status: 'cancelled', ended_at: new Date().toISOString() });
    return { ok: true, status: 'cancelled' };
  }

  if (command === 'hold') {
    if (handle) {
      handle.held = true;
      if (handle.resumeResolver) handle.resumeResolver({ command: 'hold', response });
    }
    await dbStore.update('agent_sessions', sessionId, { status: 'paused_user' });
    return { ok: true, status: 'paused_user' };
  }

  if (command === 'skip') {
    if (handle?.resumeResolver) {
      handle.resumeResolver({ command: 'skip', response });
    }
    await dbStore.update('agent_sessions', sessionId, { status: 'skipped', ended_at: new Date().toISOString() });
    return { ok: true, status: 'skipped' };
  }

  if (handle?.resumeResolver) {
    handle.resumeResolver({ command: 'resume', response });
    return { ok: true, status: 'running' };
  }

  return { ok: false, status: session.status };
}

export async function stopAllSessionsForUser(userId: string): Promise<number> {
  let stopped = 0;
  for (const [id, handle] of activeHandles.entries()) {
    if (handle.userId === userId) {
      handle.cancelled = true;
      if (handle.resumeResolver) handle.resumeResolver({ command: 'cancel' });
      await closeHandle(handle);
      await dbStore.update('agent_sessions', id, { status: 'cancelled', ended_at: new Date().toISOString() });
      stopped++;
    }
  }
  return stopped;
}

async function closeHandle(handle: LiveSessionHandle): Promise<void> {
  if (handle.streamTimer) {
    clearInterval(handle.streamTimer);
    handle.streamTimer = null;
  }
  activeHandles.delete(handle.sessionId);
  try {
    await handle.page?.close();
    await handle.context?.close();
    await handle.browser?.close();
  } catch {
    // Ignore close errors
  }
  handle.page = null;
  handle.context = null;
  handle.browser = null;
}

export async function startApplicationAgent(input: {
  userId: string;
  jobId: string;
  mode?: ApplicationMode;
}): Promise<AgentSessionRecord> {
  if (!browserRuntimeStatus.available) {
    throw new Error(`Live browser is unavailable: ${browserRuntimeStatus.error || 'Chromium preflight did not pass.'}`);
  }

  if (activeHandles.size >= config.playwright.maxSessions) {
    throw new Error(`Maximum concurrent browser sessions (${config.playwright.maxSessions}) reached. Wait for an active session to finish.`);
  }

  const job = await dbStore.findOne<JobRecord & Record<string, unknown>>('jobs', { id: input.jobId });
  if (!job) throw new Error('Job listing not found.');

  // SSRF safety check BEFORE launching Playwright
  if (!isUrlAllowedForBrowser(job.apply_url)) {
    throw new Error('Blocked unsafe application URL (private network or disallowed protocol).');
  }

  const userProfile = await dbStore.findOne<ProfileRecord & Record<string, unknown>>('profiles', { id: input.userId });
  const maxPerDay = userProfile?.max_apps_per_day || 10;
  const userApps = await dbStore.list<ApplicationRecord & Record<string, unknown>>('applications', { user_id: input.userId });
  const todayStart = new Date();
  todayStart.setHours(0, 0, 0, 0);
  const appliedToday = userApps.filter((a) => a.applied_at && new Date(a.applied_at) >= todayStart).length;
  if (appliedToday >= maxPerDay) {
    throw new Error(`Daily application safety limit reached (${appliedToday}/${maxPerDay}). Increase your limit in AI Auto Apply if desired.`);
  }

  const profileRow = await dbStore.findOne<CandidateProfile & Record<string, unknown>>('candidate_profiles', { user_id: input.userId });
  const skills = await dbStore.list<SkillItem & Record<string, unknown>>('skills', { user_id: input.userId });
  const resumes = await dbStore.list<ResumeRecord & Record<string, unknown>>('resumes', { user_id: input.userId }, { column: 'created_at', ascending: false });
  const primaryResume = resumes.find((resume) => resume.is_primary) || resumes[0];
  if (!isUserOwnedResumePath(primaryResume?.storage_path, input.userId)) {
    throw new Error('No retrievable resume file is available. Upload your original PDF or DOCX again before starting an application.');
  }
  if (!path.isAbsolute(primaryResume!.storage_path!)) {
    const storage = getSupabaseAdmin();
    if (!storage) throw new Error('Private resume storage is unavailable. Please upload your resume again.');
    const { data, error } = await storage.storage.from('resumes').download(primaryResume!.storage_path!);
    if (error || !data) {
      throw new Error('Your saved resume file is missing from private storage. Upload your original PDF or DOCX again before applying.');
    }
  }
  const screeningAnswers = await dbStore.list<ScreeningAnswerRecord & Record<string, unknown>>('screening_answers', { user_id: input.userId });

  const mode: ApplicationMode = input.mode || userProfile?.application_mode || 'semi_auto';

  // Duplicate application protection
  const existingApp = await dbStore.findOne<ApplicationRecord & Record<string, unknown>>('applications', {
    user_id: input.userId,
    job_id: job.id,
  });
  if (existingApp && isDuplicateApplicationStatus(existingApp.status)) {
    throw new Error(`Duplicate application prevented: you already have status "${existingApp.status}" for ${job.company_name} — ${job.title}.`);
  }

  // Eligibility gate
  const match = evaluateJobMatch(input.userId, job, profileRow, skills);
  if (match.classification === 'Not Eligible') {
    throw new Error(`Automatic apply blocked: candidate profile is marked "Not Eligible" (${match.explanation}).`);
  }

  const appRecord = existingApp || (await dbStore.insert<ApplicationRecord & Record<string, unknown>>('applications', {
    user_id: input.userId,
    job_id: job.id,
    company_name: job.company_name,
    company_logo: job.company_logo,
    job_title: job.title,
    salary_display: job.salary_min || job.salary_max ? `${job.salary_currency || ''} ${job.salary_min || ''}-${job.salary_max || ''}`.trim() : null,
    location: job.location,
    apply_url: job.apply_url,
    resume_version_id: null,
    external_application_id: null,
    status: mode === 'manual' ? 'Saved' : 'In Progress',
    mode,
    cover_letter: null,
    confirmation_evidence: {},
    failure_reason: null,
    next_action: mode === 'manual' ? 'Apply directly on the official portal.' : 'Agent initializing browser session.',
    applied_at: null,
  }));

  let session: AgentSessionRecord = await dbStore.insert<AgentSessionRecord & Record<string, unknown>>('agent_sessions', {
    user_id: input.userId,
    application_id: appRecord.id,
    job_id: job.id,
    status: 'running',
    mode,
    current_step: 'Initializing',
    progress: 5,
    portal_url: job.apply_url,
    last_screenshot_base64: null,
    logs: [],
    started_at: new Date().toISOString(),
    ended_at: null,
  });

  if (mode === 'manual') {
    session = await appendLog(session, 'info', `Manual Mode selected. Open the official portal: ${job.apply_url}`, 'Ready for manual apply', 100, {
      status: 'completed',
      ended_at: new Date().toISOString(),
    });
    return session;
  }

  const handle: LiveSessionHandle = {
    sessionId: session.id,
    userId: input.userId,
    browser: null,
    context: null,
    page: null,
    streamTimer: null,
    cancelled: false,
    held: false,
    resumeResolver: null,
  };
  activeHandles.set(session.id, handle);

  void (async () => {
    let temporaryResumePath: string | null = null;
    try {
      session = await appendLog(session, 'info', `Checking eligibility: ${match.classification} (${match.overall_score}% match).`, 'Eligibility checked', 12);

      const tailored = await generateTailoredResumeAndCoverLetter({
        profile: profileRow,
        skills,
        resumeText: primaryResume?.raw_text || '',
        job,
      });
      await dbStore.update('applications', appRecord.id, { cover_letter: tailored.coverLetter });

      session = await appendLog(session, 'info', 'Launching isolated Playwright Chromium session...', 'Opening browser', 22);
      const { chromium } = await import('playwright');
      handle.browser = await chromium.launch({ headless: config.playwright.headless, args: ['--disable-dev-shm-usage'] });
      handle.context = await handle.browser.newContext({
        viewport: { width: 1280, height: 800 },
        userAgent: 'JobPilotAI/1.0 (+human-in-the-loop career assistant)',
      });
      handle.page = await handle.context.newPage();
      handle.page.setDefaultTimeout(15000);

      // SSRF route guard on every navigation & redirect inside the browser context
      await handle.page.route('**/*', async (route) => {
        const reqUrl = route.request().url();
        if (reqUrl.startsWith('data:') || reqUrl.startsWith('blob:') || isUrlAllowedForBrowser(reqUrl)) {
          await route.continue();
        } else {
          await route.abort('blockedbyclient');
        }
      });

      // Stream live JPEG frames over authenticated WebSocket while active
      handle.streamTimer = setInterval(() => {
        if (!handle.cancelled && handle.page && !handle.page.isClosed()) {
          void captureScreenshot(handle, false);
        }
      }, 1400);

      if (handle.cancelled) return;

      session = await appendLog(session, 'info', `Navigating to ${job.apply_url}`, 'Opening portal', 35);
      await handle.page.goto(job.apply_url, { waitUntil: 'domcontentloaded' });
      await captureScreenshot(handle, true);

      const challenge = await detectVerificationChallenges(handle.page);
      if (challenge) {
        const decision = await waitForHumanDecision(handle, session, challenge.reason, challenge.message, {
          portalUrl: handle.page.url(),
        });
        if (decision.command !== 'resume') {
          await dbStore.update('applications', appRecord.id, {
            status: decision.command === 'skip' ? 'Saved' : 'Failed',
            failure_reason: `User selected ${decision.command} during verification.`,
          });
          await appendLog(session, 'warn', `Session ended with action: ${decision.command}`, 'Stopped', 100, {
            status: decision.command === 'skip' ? 'skipped' : decision.command === 'hold' ? 'paused_user' : 'cancelled',
            ended_at: new Date().toISOString(),
          });
          return;
        }
      }

      if (handle.cancelled) return;

      session = await appendLog(session, 'info', 'Scanning application form fields...', 'Detecting form fields', 50);
      const filledFields: string[] = [];
      const missingFields: string[] = [];

      const fillIfPresent = async (selector: string, value: string | null | undefined, label: string) => {
        const el = handle.page!.locator(selector).first();
        if ((await el.count()) === 0) return;
        if (!value) {
          missingFields.push(label);
          return;
        }
        await el.fill(value).catch(() => {});
        filledFields.push(label);
      };

      await fillIfPresent('input[name="full_name"], input[name*="name" i]:not([name*="company" i])', profileRow?.full_name, 'Full Name');
      await fillIfPresent('input[type="email"], input[name*="email" i]', profileRow?.email, 'Email');
      await fillIfPresent('input[type="tel"], input[name*="phone" i], input[name*="mobile" i]', profileRow?.phone, 'Phone');
      await fillIfPresent('input[name*="linkedin" i]', profileRow?.linkedin_url, 'LinkedIn URL');
      await fillIfPresent('input[name*="github" i]', profileRow?.github_url, 'GitHub URL');
      await fillIfPresent('input[name*="portfolio" i], input[name*="website" i]', profileRow?.portfolio_url, 'Portfolio URL');
      await fillIfPresent('input[name*="location" i], input[name*="city" i]', profileRow?.current_location, 'Location');
      await fillIfPresent('textarea[name*="cover" i]', tailored.coverLetter, 'Cover Letter');

      // Attach the user's private resume. Cloud objects are downloaded server-side
      // to a short-lived temp file because Playwright requires a filesystem path.
      const fileInput = handle.page.locator('input[type="file"]').first();
      if ((await fileInput.count()) > 0 && primaryResume?.storage_path) {
        const safeOwnerSegment = input.userId.replace(/[^a-zA-Z0-9_-]/g, '');
        let attachPath: string | null = null;
        if (path.isAbsolute(primaryResume.storage_path)) {
          const resolved = path.resolve(primaryResume.storage_path);
          if (resolved.includes(`${path.sep}${safeOwnerSegment}${path.sep}`) && fs.existsSync(resolved)) {
            attachPath = resolved;
          }
        } else if (primaryResume.storage_path.startsWith(`${safeOwnerSegment}/`)) {
          const storage = getSupabaseAdmin();
          if (!storage) throw new Error('Private resume storage is unavailable; cannot attach the resume.');
          const { data, error } = await storage.storage.from('resumes').download(primaryResume.storage_path);
          if (error || !data) throw new Error(`Could not retrieve private resume for application: ${error?.message || 'file not found'}`);
          temporaryResumePath = path.join(os.tmpdir(), `jobpilot-resume-${uuidv4()}${path.extname(primaryResume.file_name) || '.pdf'}`);
          fs.writeFileSync(temporaryResumePath, Buffer.from(await data.arrayBuffer()));
          attachPath = temporaryResumePath;
        }
        if (attachPath) {
          await fileInput.setInputFiles(attachPath);
          filledFields.push(`Resume (${primaryResume.file_name})`);
        }
      }

      // Reusable confirmed screening answers
      for (const sa of screeningAnswers.filter((a) => a.confirmed_by_user)) {
        const safePat = sa.question_pattern.replace(/"/g, '');
        const matchInput = handle.page.locator(`input[name*="${safePat}" i], textarea[name*="${safePat}" i]`).first();
        if ((await matchInput.count()) > 0) {
          await matchInput.fill(sa.answer).catch(() => {});
          filledFields.push(`Screening: ${sa.question_pattern}`);
        }
      }

      session = await appendLog(
        session,
        'info',
        `Filled ${filledFields.length} verified fields${filledFields.length ? `: ${filledFields.join(', ')}` : ''}.`,
        'Form filled',
        68
      );
      await captureScreenshot(handle, true);

      if (missingFields.length > 0) {
        const decision = await waitForHumanDecision(
          handle,
          session,
          'unknown_question',
          `Missing candidate profile fields required by this form: ${missingFields.join(', ')}. Fill them directly in the live browser viewer or provide values below before resuming.`,
          { missingFields }
        );
        if (decision.command !== 'resume') {
          await appendLog(session, 'warn', `Stopped at missing fields (${decision.command}).`, 'Stopped', 68, {
            status: decision.command === 'skip' ? 'skipped' : 'cancelled',
            ended_at: new Date().toISOString(),
          });
          return;
        }
      }

      // Semi-automatic mode ALWAYS requests explicit final approval
      if (mode === 'semi_auto') {
        const approval = await waitForHumanDecision(
          handle,
          session,
          'final_approval',
          `Application form for ${job.company_name} — ${job.title} is ready. Review the live browser screenshot and approve submission.`,
          { filledFields, coverLetterPreview: tailored.coverLetter.slice(0, 400) }
        );
        if (approval.command !== 'resume') {
          await dbStore.update('applications', appRecord.id, {
            status: approval.command === 'hold' ? 'Pending Approval' : 'Saved',
            next_action: `User chose ${approval.command} before submission.`,
          });
          await appendLog(session, 'info', `Submission paused/cancelled by user (${approval.command}).`, 'Awaiting user', 85, {
            status: approval.command === 'skip' ? 'skipped' : approval.command === 'hold' ? 'paused_user' : 'cancelled',
            ended_at: approval.command === 'hold' ? null : new Date().toISOString(),
          });
          return;
        }
      }

      const submitBtn = handle.page.locator('button[type="submit"], input[type="submit"]').first();
      if ((await submitBtn.count()) === 0) {
        throw new Error('Could not locate a submit button on this portal. Please complete submission manually.');
      }

      session = await appendLog(session, 'info', 'Submitting application on portal...', 'Submitting', 88);
      await submitBtn.click();
      await handle.page.waitForLoadState('domcontentloaded').catch(() => {});
      await new Promise((r) => setTimeout(r, 900));
      await captureScreenshot(handle, true);

      const postText = await handle.page.locator('body').innerText().catch(() => '');
      const confirmMatch = postText.match(/(?:application\s+id|confirmation\s+(?:id|number|#))\s*[:#]?\s*([A-Z0-9-]{4,})/i);
      const confirmed = /(thank you for applying|application (?:has been )?(?:submitted|received)|confirmation\s+(?:id|number))/i.test(postText);

      if (confirmed) {
        const confirmationId = confirmMatch?.[1] || `verified-${uuidv4().slice(0, 8)}`;
        await dbStore.update('applications', appRecord.id, {
          status: 'Applied',
          external_application_id: confirmationId,
          applied_at: new Date().toISOString(),
          confirmation_evidence: {
            verified: true,
            url: handle.page.url(),
            confirmationId,
            excerpt: postText.slice(0, 300),
          },
          next_action: 'Monitor email for confirmation and interview updates.',
        });
        await dbStore.insert('application_events', {
          application_id: appRecord.id,
          user_id: input.userId,
          event_type: 'submitted_verified',
          message: `Application submission verified on portal (Confirmation ID: ${confirmationId}).`,
          metadata: { confirmationId, url: handle.page.url() },
        });
        session = await appendLog(session, 'success', `Application submitted and verified! Confirmation ID: ${confirmationId}`, 'Completed', 100, {
          status: 'completed',
          ended_at: new Date().toISOString(),
        });
        await createNotification({
          userId: input.userId,
          title: 'Application Verified',
          message: `Your application to ${job.company_name} (${job.title}) was confirmed (ID: ${confirmationId}).`,
          severity: 'success',
          category: 'application',
          actionUrl: '/applications',
        });
      } else {
        await dbStore.update('applications', appRecord.id, {
          status: 'Pending Approval',
          failure_reason: 'Submitted form, but no explicit confirmation text was detected. Verify manually on the portal.',
          next_action: 'Check your email or portal to confirm receipt.',
        });
        session = await appendLog(
          session,
          'warn',
          'Submission clicked, but confirmation could not be automatically verified. Marked Pending Approval — never fabricating success.',
          'Unverified',
          95,
          { status: 'failed', ended_at: new Date().toISOString() }
        );
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Browser automation failed.';
      await dbStore.update('applications', appRecord.id, {
        status: 'Failed',
        failure_reason: msg,
        next_action: 'Review the error and retry or apply directly via the official portal link.',
      });
      await appendLog(session, 'error', msg, 'Failed', session.progress, {
        status: 'failed',
        ended_at: new Date().toISOString(),
      });
    } finally {
      try {
        if (temporaryResumePath) fs.rmSync(temporaryResumePath, { force: true });
      } catch {
        // Temporary-file cleanup must never prevent browser/session shutdown.
      } finally {
        await closeHandle(handle);
      }
    }
  })();

  return session;
}
