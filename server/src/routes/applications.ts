import { Router } from 'express';
import { z } from 'zod';
import { dbStore } from '../db/store.js';
import { requireAuth } from '../middleware/auth.js';
import { csvEscape } from '../utils/crypto.js';
import type { ApplicationRecord, JobRecord } from '../types.js';

export const applicationsRouter = Router();
applicationsRouter.use(requireAuth);

const VALID_STATUSES = [
  'Discovered', 'Eligible', 'Saved', 'In Progress', 'Verification Required',
  'Pending Approval', 'Applied', 'Assessment Received', 'Interview Scheduled',
  'Shortlisted', 'Rejected', 'Offer Received', 'Failed', 'Expired',
] as const;

applicationsRouter.get('/', async (req, res, next) => {
  try {
    const applications = await dbStore.list<ApplicationRecord & Record<string, unknown>>(
      'applications',
      { user_id: req.user!.id },
      { column: 'updated_at', ascending: false }
    );
    res.json({ applications });
  } catch (err) {
    next(err);
  }
});

applicationsRouter.get('/stats', async (req, res, next) => {
  try {
    const userId = req.user!.id;
    const [jobs, applications, sessions, skills] = await Promise.all([
      dbStore.list<JobRecord & Record<string, unknown>>('jobs', { is_active: true }),
      dbStore.list<ApplicationRecord & Record<string, unknown>>('applications', { user_id: userId }),
      dbStore.list('agent_sessions', { user_id: userId }, { column: 'updated_at', ascending: false }),
      dbStore.list<{ name: string } & Record<string, unknown>>('skills', { user_id: userId }),
    ]);

    const appliedCount = applications.filter((a) =>
      ['Applied', 'Assessment Received', 'Interview Scheduled', 'Shortlisted', 'Offer Received', 'Rejected'].includes(a.status)
    ).length;
    const pendingCount = applications.filter((a) =>
      ['In Progress', 'Verification Required', 'Pending Approval', 'Saved'].includes(a.status)
    ).length;
    const interviewsCount = applications.filter((a) =>
      ['Interview Scheduled', 'Shortlisted', 'Offer Received'].includes(a.status)
    ).length;
    const offersCount = applications.filter((a) => a.status === 'Offer Received').length;

    // Weekly activity aggregated from real DB timestamps
    const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const weekBuckets = new Map<string, number>();
    for (let i = 6; i >= 0; i--) {
      const d = new Date(Date.now() - i * 86400000);
      weekBuckets.set(days[d.getDay()], 0);
    }
    for (const app of applications) {
      const ts = new Date(app.applied_at || app.created_at);
      if (Date.now() - ts.getTime() <= 7 * 86400000) {
        const label = days[ts.getDay()];
        weekBuckets.set(label, (weekBuckets.get(label) || 0) + 1);
      }
    }
    const weeklyActivity = Array.from(weekBuckets.entries()).map(([day, count]) => ({ day, applications: count }));

    // Real skills demand analytics from discovered jobs
    const demandMap = new Map<string, number>();
    for (const j of jobs) {
      for (const s of j.skills || []) {
        const k = s.toLowerCase();
        demandMap.set(k, (demandMap.get(k) || 0) + 1);
      }
    }
    const skillsDemand = Array.from(demandMap.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 8)
      .map(([skill, count]) => ({
        skill,
        demand: count,
        hasSkill: skills.some((us) => us.name.toLowerCase() === skill),
      }));

    res.json({
      totalJobsDiscovered: jobs.length,
      eligibleJobs: jobs.filter((j) => j.scam_risk_score < 50).length,
      totalApplications: applications.length,
      appliedCount,
      pendingApplications: pendingCount,
      interviewsReceived: interviewsCount,
      offersReceived: offersCount,
      successRate: appliedCount > 0 ? Math.round((interviewsCount / appliedCount) * 100) : 0,
      weeklyActivity,
      skillsDemand,
      recentSessions: sessions.slice(0, 5),
    });
  } catch (err) {
    next(err);
  }
});

applicationsRouter.get('/export/csv', async (req, res, next) => {
  try {
    const apps = await dbStore.list<ApplicationRecord & Record<string, unknown>>(
      'applications',
      { user_id: req.user!.id },
      { column: 'updated_at', ascending: false }
    );
    const headers = [
      'Company', 'Job Title', 'Status', 'Mode', 'Location', 'Salary',
      'Application ID', 'Applied At', 'Portal URL', 'Failure Reason', 'Next Action',
    ];
    const rows = apps.map((a) =>
      [
        a.company_name, a.job_title, a.status, a.mode, a.location || '', a.salary_display || '',
        a.external_application_id || '', a.applied_at || '', a.apply_url, a.failure_reason || '', a.next_action || '',
      ].map(csvEscape).join(',')
    );
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="jobpilot-applications.csv"');
    res.send([headers.join(','), ...rows].join('\n'));
  } catch (err) {
    next(err);
  }
});

applicationsRouter.post('/', async (req, res, next) => {
  try {
    const parsed = z.object({
      jobId: z.string().min(1),
      status: z.enum(VALID_STATUSES).default('Saved'),
      mode: z.enum(['manual', 'semi_auto', 'auto']).default('semi_auto'),
      notes: z.string().optional(),
    }).parse(req.body);

    const job = await dbStore.findOne<JobRecord & Record<string, unknown>>('jobs', { id: parsed.jobId });
    if (!job) {
      res.status(404).json({ error: 'Job not found.' });
      return;
    }

    const existing = await dbStore.findOne('applications', { user_id: req.user!.id, job_id: job.id });
    if (existing) {
      res.status(409).json({ error: 'Application already exists for this job.', application: existing });
      return;
    }

    const app = await dbStore.insert('applications', {
      user_id: req.user!.id,
      job_id: job.id,
      company_name: job.company_name,
      company_logo: job.company_logo,
      job_title: job.title,
      salary_display: null,
      location: job.location,
      apply_url: job.apply_url,
      resume_version_id: null,
      external_application_id: null,
      status: parsed.status,
      mode: parsed.mode,
      cover_letter: null,
      confirmation_evidence: {},
      failure_reason: null,
      next_action: parsed.notes || 'Review and launch application agent or apply on official portal.',
      applied_at: parsed.status === 'Applied' ? new Date().toISOString() : null,
    });

    await dbStore.insert('application_events', {
      application_id: app.id,
      user_id: req.user!.id,
      event_type: 'created',
      message: `Application created with status "${parsed.status}".`,
      metadata: { mode: parsed.mode },
    });

    res.status(201).json({ application: app });
  } catch (err) {
    next(err);
  }
});

applicationsRouter.patch('/:id', async (req, res, next) => {
  try {
    const parsed = z.object({
      status: z.enum(VALID_STATUSES).optional(),
      external_application_id: z.string().nullable().optional(),
      next_action: z.string().nullable().optional(),
      failure_reason: z.string().nullable().optional(),
    }).parse(req.body);

    const existing = await dbStore.findOne('applications', { id: req.params.id, user_id: req.user!.id });
    if (!existing) {
      res.status(404).json({ error: 'Application not found.' });
      return;
    }

    const patch: Record<string, unknown> = { ...parsed };
    if (parsed.status === 'Applied' && !existing.applied_at) {
      patch.applied_at = new Date().toISOString();
    }
    const updated = await dbStore.update('applications', req.params.id, patch);

    if (parsed.status && parsed.status !== existing.status) {
      await dbStore.insert('application_events', {
        application_id: req.params.id,
        user_id: req.user!.id,
        event_type: 'status_changed',
        message: `Status changed from "${existing.status}" to "${parsed.status}".`,
        metadata: {},
      });
    }
    res.json({ application: updated });
  } catch (err) {
    next(err);
  }
});

applicationsRouter.get('/:id/events', async (req, res, next) => {
  try {
    const events = await dbStore.list(
      'application_events',
      { application_id: req.params.id, user_id: req.user!.id },
      { column: 'created_at', ascending: false }
    );
    res.json({ events });
  } catch (err) {
    next(err);
  }
});

applicationsRouter.delete('/:id', async (req, res, next) => {
  try {
    await dbStore.remove('applications', { id: req.params.id, user_id: req.user!.id });
    res.json({ deleted: true });
  } catch (err) {
    next(err);
  }
});
