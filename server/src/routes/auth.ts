import { Router } from 'express';
import { z } from 'zod';
import { dbStore } from '../db/store.js';
import { getSupabaseAdmin } from '../db/supabase.js';
import { requireAuth } from '../middleware/auth.js';
import { generateAIText, getAIStatus } from '../services/aiEngine.js';
import { getQueueStatus } from '../services/queueService.js';
import { config } from '../config.js';

export const authRouter = Router();

authRouter.get('/status', (_req, res) => {
  res.json({
    supabaseConfigured: config.supabase.isConfigured,
    ai: getAIStatus(),
    queue: getQueueStatus().engine,
    gmailConfigured: config.google.isConfigured,
    mockPortalEnabled: config.playwright.enableMockPortal,
  });
});

authRouter.post('/ai-test', requireAuth, async (_req, res) => {
  const before = getAIStatus();
  if (!before.configured) {
    res.status(503).json({ error: 'AI provider is not configured.', ai: before });
    return;
  }

  const reply = await generateAIText({
    systemPrompt: 'You are testing a job-search assistant connection. Reply with the exact words: JobPilot AI connection successful.',
    userPrompt: 'Reply with: JobPilot AI connection successful.',
    maxTokens: 24,
  });
  const after = getAIStatus();
  if (!reply) {
    res.status(502).json({ error: 'The configured AI provider did not return a valid response.', ai: after });
    return;
  }
  res.json({ ok: true, provider: after.provider, model: after.model, ai: after, reply });
});

authRouter.get('/me', requireAuth, async (req, res, next) => {
  try {
    const profile = await dbStore.findOne('profiles', { id: req.user!.id });
    res.json({ user: req.user, profile });
  } catch (err) {
    next(err);
  }
});

const consentSchema = z.object({
  privacy_consent: z.boolean(),
  application_mode: z.enum(['manual', 'semi_auto', 'auto']).optional(),
  max_apps_per_day: z.number().int().min(1).max(100).optional(),
});

authRouter.patch('/settings', requireAuth, async (req, res, next) => {
  try {
    const parsed = consentSchema.parse(req.body);
    const updated = await dbStore.update('profiles', req.user!.id, {
      ...parsed,
      consent_updated_at: new Date().toISOString(),
    });
    await dbStore.logAudit(req.user!.id, 'settings_updated', 'profiles', req.user!.id, parsed);
    res.json({ profile: updated });
  } catch (err) {
    next(err);
  }
});

authRouter.delete('/account', requireAuth, async (req, res, next) => {
  try {
    const userId = req.user!.id;
    const sb = getSupabaseAdmin();
    await dbStore.logAudit(userId, 'account_deleted', 'profiles', userId);
    if (sb) {
      await sb.auth.admin.deleteUser(userId);
    } else {
      await dbStore.remove('candidate_profiles', { user_id: userId });
      await dbStore.remove('education', { user_id: userId });
      await dbStore.remove('experience', { user_id: userId });
      await dbStore.remove('skills', { user_id: userId });
      await dbStore.remove('resumes', { user_id: userId });
      await dbStore.remove('applications', { user_id: userId });
      await dbStore.remove('notifications', { user_id: userId });
      await dbStore.remove('profiles', { id: userId });
    }
    res.json({ deleted: true });
  } catch (err) {
    next(err);
  }
});

authRouter.get('/export', requireAuth, async (req, res, next) => {
  try {
    const userId = req.user!.id;
    const [profile, candidate, education, experience, skills, applications, preferences] = await Promise.all([
      dbStore.findOne('profiles', { id: userId }),
      dbStore.findOne('candidate_profiles', { user_id: userId }),
      dbStore.list('education', { user_id: userId }),
      dbStore.list('experience', { user_id: userId }),
      dbStore.list('skills', { user_id: userId }),
      dbStore.list('applications', { user_id: userId }),
      dbStore.list('search_preferences', { user_id: userId }),
    ]);
    res.setHeader('Content-Disposition', 'attachment; filename="jobpilot-data-export.json"');
    res.json({ exported_at: new Date().toISOString(), profile, candidate, education, experience, skills, applications, preferences });
  } catch (err) {
    next(err);
  }
});
