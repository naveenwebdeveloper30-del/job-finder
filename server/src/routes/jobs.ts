import { Router } from 'express';
import { z } from 'zod';
import { dbStore } from '../db/store.js';
import { requireAuth } from '../middleware/auth.js';
import { discoverJobsFromPublicSources } from '../services/jobDiscovery.js';
import { evaluateJobMatch } from '../services/eligibilityEngine.js';
import { analyzeJobScamRisk } from '../services/scamDetector.js';
import type { CandidateProfile, JobMatchRecord, JobRecord, SkillItem } from '../types.js';

export const jobsRouter = Router();
jobsRouter.use(requireAuth);

jobsRouter.get('/', async (req, res, next) => {
  try {
    const userId = req.user!.id;
    const {
      q = '',
      location = '',
      workMode = '',
      employmentType = '',
      experienceLevel = '',
      companyType = '',
      minScore = '0',
      onlySaved = 'false',
    } = req.query as Record<string, string>;

    const [jobs, profile, skills, savedRows] = await Promise.all([
      dbStore.list<JobRecord & Record<string, unknown>>('jobs', { is_active: true }, { column: 'posted_at', ascending: false }),
      dbStore.findOne<CandidateProfile & Record<string, unknown>>('candidate_profiles', { user_id: userId }),
      dbStore.list<SkillItem & Record<string, unknown>>('skills', { user_id: userId }),
      dbStore.list<{ job_id: string } & Record<string, unknown>>('saved_jobs', { user_id: userId }),
    ]);

    const savedSet = new Set(savedRows.map((s) => s.job_id));
    const qLower = q.trim().toLowerCase();
    const locLower = location.trim().toLowerCase();
    const minScoreNum = Math.max(0, parseInt(minScore, 10) || 0);

    const enriched = jobs
      .map((job) => {
        const match: JobMatchRecord = evaluateJobMatch(userId, job, profile, skills);
        return { ...job, match, isSaved: savedSet.has(job.id) };
      })
      .filter((j) => {
        if (onlySaved === 'true' && !j.isSaved) return false;
        if (workMode && workMode !== 'all' && j.work_mode !== workMode) return false;
        if (employmentType && employmentType !== 'all' && j.employment_type !== employmentType) return false;
        if (experienceLevel && experienceLevel !== 'all' && j.experience_level !== experienceLevel) return false;
        if (companyType && companyType !== 'all' && j.company_type !== companyType) return false;
        if (j.match.overall_score < minScoreNum) return false;
        if (locLower && !j.location.toLowerCase().includes(locLower)) return false;
        if (qLower) {
          const hay = `${j.title} ${j.company_name} ${j.skills.join(' ')} ${j.description.slice(0, 500)}`.toLowerCase();
          if (!hay.includes(qLower)) return false;
        }
        return true;
      })
      .sort((a, b) => b.match.overall_score - a.match.overall_score);

    // Keep the user's latest match explanations and component scores queryable.
    // The database enforces one row per (user_id, job_id); cache failures do not block job browsing.
    await Promise.allSettled(enriched.map(({ match }) =>
      dbStore.upsert('job_matches', match as unknown as Record<string, unknown>, ['user_id', 'job_id'])
    ));

    res.json({ jobs: enriched, total: enriched.length });
  } catch (err) {
    next(err);
  }
});

jobsRouter.post('/discover', async (req, res, next) => {
  try {
    const parsed = z.object({
      query: z.string().max(120).optional(),
      location: z.string().max(120).optional(),
      limitPerSource: z.number().int().min(1).max(50).optional(),
      includeMockPortal: z.boolean().optional(),
    }).parse(req.body || {});

    const result = await discoverJobsFromPublicSources(parsed);
    await dbStore.logAudit(req.user!.id, 'jobs_discovered', 'jobs', undefined, {
      query: parsed.query,
      saved: result.saved,
      sources: result.sourcesQueried,
    });
    res.json(result);
  } catch (err) {
    next(err);
  }
});

jobsRouter.post('/scam-check', async (req, res, next) => {
  try {
    const parsed = z.object({
      title: z.string().min(1),
      companyName: z.string().min(1),
      description: z.string().default(''),
      applyUrl: z.string().min(1),
      salaryMax: z.number().nullable().optional(),
    }).parse(req.body);
    res.json(analyzeJobScamRisk(parsed));
  } catch (err) {
    next(err);
  }
});

jobsRouter.post('/:id/save', async (req, res, next) => {
  try {
    const existing = await dbStore.findOne('saved_jobs', { user_id: req.user!.id, job_id: req.params.id });
    if (existing) {
      await dbStore.remove('saved_jobs', { user_id: req.user!.id, job_id: req.params.id });
      res.json({ saved: false });
      return;
    }
    await dbStore.insert('saved_jobs', { user_id: req.user!.id, job_id: req.params.id, notes: req.body?.notes || null });
    res.json({ saved: true });
  } catch (err) {
    next(err);
  }
});

jobsRouter.post('/:id/report-scam', async (req, res, next) => {
  try {
    const parsed = z.object({ reason: z.string().min(5).max(500) }).parse(req.body);
    const report = await dbStore.insert('scam_reports', {
      job_id: req.params.id,
      reported_by: req.user!.id,
      reason: parsed.reason,
      status: 'open',
    });
    res.status(201).json({ report });
  } catch (err) {
    next(err);
  }
});

jobsRouter.get('/preferences', async (req, res, next) => {
  try {
    const preferences = await dbStore.list('search_preferences', { user_id: req.user!.id });
    res.json({ preferences });
  } catch (err) {
    next(err);
  }
});

jobsRouter.post('/preferences', async (req, res, next) => {
  try {
    const parsed = z.object({
      name: z.string().min(1).max(120).default('Saved Search'),
      frequency: z.enum(['daily', 'weekly', 'manual']).default('daily'),
      is_active: z.boolean().default(true),
      roles: z.array(z.string()).default([]),
      companies: z.array(z.string()).default([]),
      locations: z.array(z.string()).default([]),
      work_modes: z.array(z.string()).default(['remote', 'hybrid', 'onsite']),
      min_match_score: z.number().int().min(0).max(100).default(70),
      max_apps_per_day: z.number().int().min(1).max(50).default(5),
      min_salary: z.number().int().nullable().optional(),
      notify_email: z.boolean().default(true),
      notify_in_app: z.boolean().default(true),
    }).parse(req.body);
    const pref = await dbStore.insert('search_preferences', { user_id: req.user!.id, ...parsed, last_run_at: null });
    res.status(201).json({ preference: pref });
  } catch (err) {
    next(err);
  }
});

jobsRouter.patch('/preferences/:id', async (req, res, next) => {
  try {
    const existing = await dbStore.findOne('search_preferences', { id: req.params.id, user_id: req.user!.id });
    if (!existing) {
      res.status(404).json({ error: 'Search preference not found.' });
      return;
    }
    const allowed = z.object({
      name: z.string().min(1).max(120).optional(),
      frequency: z.enum(['daily', 'weekly', 'manual']).optional(),
      is_active: z.boolean().optional(),
      roles: z.array(z.string()).optional(),
      companies: z.array(z.string()).optional(),
      locations: z.array(z.string()).optional(),
      work_modes: z.array(z.string()).optional(),
      min_match_score: z.number().int().min(0).max(100).optional(),
      max_apps_per_day: z.number().int().min(1).max(50).optional(),
      min_salary: z.number().int().nullable().optional(),
      notify_email: z.boolean().optional(),
      notify_in_app: z.boolean().optional(),
    }).parse(req.body);
    const updated = await dbStore.update('search_preferences', req.params.id, allowed);
    res.json({ preference: updated });
  } catch (err) {
    next(err);
  }
});

jobsRouter.delete('/preferences/:id', async (req, res, next) => {
  try {
    await dbStore.remove('search_preferences', { id: req.params.id, user_id: req.user!.id });
    res.json({ deleted: true });
  } catch (err) {
    next(err);
  }
});
