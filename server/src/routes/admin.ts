import { Router } from 'express';
import { z } from 'zod';
import { dbStore, isUsingSupabase } from '../db/store.js';
import { requireAdmin, requireAuth } from '../middleware/auth.js';
import { getAIStatus } from '../services/aiEngine.js';
import { getQueueStatus } from '../services/queueService.js';
import { getActiveSessionCount } from '../services/playwrightAgent.js';

export const adminRouter = Router();
adminRouter.use(requireAuth, requireAdmin);

adminRouter.get('/overview', async (_req, res, next) => {
  try {
    const [profiles, jobs, applications, sessions, sources, scamReports, auditLogs, feedback] = await Promise.all([
      dbStore.list('profiles'),
      dbStore.list('jobs'),
      dbStore.list('applications'),
      dbStore.list('agent_sessions', undefined, { column: 'updated_at', ascending: false }),
      dbStore.list('job_sources'),
      dbStore.list('scam_reports', undefined, { column: 'created_at', ascending: false }),
      dbStore.list('audit_logs', undefined, { column: 'created_at', ascending: false }),
      dbStore.list('user_feedback', undefined, { column: 'created_at', ascending: false }),
    ]);

    // Never expose passwords, tokens, or private browser credentials to admins
    const safeUsers = profiles.map((p) => ({
      id: p.id,
      email: p.email,
      full_name: p.full_name,
      role: p.role,
      application_mode: p.application_mode,
      created_at: p.created_at,
    }));

    res.json({
      health: {
        database: isUsingSupabase() ? 'supabase_postgresql' : 'local_json_dev',
        ai: getAIStatus(),
        queue: getQueueStatus(),
        activeBrowserSessions: getActiveSessionCount(),
        uptimeSeconds: Math.round(process.uptime()),
      },
      counts: {
        users: profiles.length,
        jobs: jobs.length,
        applications: applications.length,
        failedApplications: applications.filter((a) => a.status === 'Failed').length,
        openScamReports: scamReports.filter((r) => r.status === 'open').length,
      },
      users: safeUsers.slice(0, 50),
      sources,
      failedSessions: sessions.filter((s) => s.status === 'failed').slice(0, 20),
      scamReports: scamReports.slice(0, 30),
      auditLogs: auditLogs.slice(0, 50),
      feedback: feedback.slice(0, 30),
    });
  } catch (err) {
    next(err);
  }
});

adminRouter.patch('/sources/:id', async (req, res, next) => {
  try {
    const parsed = z.object({
      enabled: z.boolean().optional(),
      rate_limit_ms: z.number().int().min(100).max(60000).optional(),
    }).parse(req.body);
    const updated = await dbStore.update('job_sources', req.params.id, parsed);
    await dbStore.logAudit(req.user!.id, 'source_updated', 'job_sources', req.params.id, parsed);
    res.json({ source: updated });
  } catch (err) {
    next(err);
  }
});

adminRouter.patch('/scam-reports/:id', async (req, res, next) => {
  try {
    const parsed = z.object({ status: z.enum(['open', 'reviewed', 'confirmed', 'dismissed']) }).parse(req.body);
    const updated = await dbStore.update('scam_reports', req.params.id, parsed);
    await dbStore.logAudit(req.user!.id, 'scam_report_updated', 'scam_reports', req.params.id, parsed);
    res.json({ report: updated });
  } catch (err) {
    next(err);
  }
});
