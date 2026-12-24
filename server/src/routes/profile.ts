import { Router } from 'express';
import { z } from 'zod';
import { dbStore } from '../db/store.js';
import { requireAuth } from '../middleware/auth.js';

export const profileRouter = Router();
profileRouter.use(requireAuth);

profileRouter.get('/', async (req, res, next) => {
  try {
    const userId = req.user!.id;
    const [candidate, education, experience, skills, screeningAnswers] = await Promise.all([
      dbStore.findOne('candidate_profiles', { user_id: userId }),
      dbStore.list('education', { user_id: userId }),
      dbStore.list('experience', { user_id: userId }),
      dbStore.list('skills', { user_id: userId }),
      dbStore.list('screening_answers', { user_id: userId }),
    ]);
    res.json({ candidate, education, experience, skills, screeningAnswers });
  } catch (err) {
    next(err);
  }
});

const candidateSchema = z.object({
  full_name: z.string().max(150).optional(),
  email: z.string().email().optional().or(z.literal('')),
  phone: z.string().max(40).nullable().optional(),
  current_location: z.string().max(150).nullable().optional(),
  preferred_locations: z.array(z.string()).optional(),
  headline: z.string().max(200).nullable().optional(),
  summary: z.string().max(3000).nullable().optional(),
  graduation_year: z.number().int().min(1970).max(2035).nullable().optional(),
  cgpa: z.number().min(0).max(10).nullable().optional(),
  percentage: z.number().min(0).max(100).nullable().optional(),
  github_url: z.string().max(300).nullable().optional(),
  linkedin_url: z.string().max(300).nullable().optional(),
  portfolio_url: z.string().max(300).nullable().optional(),
  expected_salary_min: z.number().int().min(0).nullable().optional(),
  expected_salary_max: z.number().int().min(0).nullable().optional(),
  salary_currency: z.string().max(10).optional(),
  preferred_roles: z.array(z.string()).optional(),
  certifications: z.array(z.string()).optional(),
  projects: z.array(z.object({ name: z.string(), description: z.string(), tech: z.array(z.string()).default([]), url: z.string().optional() })).optional(),
  notice_period_days: z.number().int().min(0).max(365).nullable().optional(),
  work_authorization: z.string().max(120).nullable().optional(),
  work_mode_preferences: z.array(z.string()).optional(),
  willing_to_relocate: z.boolean().optional(),
  internship_available: z.boolean().optional(),
  active_backlogs: z.number().int().min(0).max(50).optional(),
  years_of_experience: z.number().min(0).max(60).optional(),
});

profileRouter.put('/', async (req, res, next) => {
  try {
    const parsed = candidateSchema.parse(req.body);
    const updated = await dbStore.upsert('candidate_profiles', { user_id: req.user!.id, ...parsed }, ['user_id']);
    await dbStore.logAudit(req.user!.id, 'candidate_profile_updated', 'candidate_profiles', req.user!.id);
    res.json({ candidate: updated });
  } catch (err) {
    next(err);
  }
});

profileRouter.post('/skills', async (req, res, next) => {
  try {
    const parsed = z.object({
      name: z.string().min(1).max(80),
      category: z.enum(['technical', 'soft', 'tool', 'language']).default('technical'),
      proficiency: z.enum(['beginner', 'intermediate', 'advanced', 'expert']).default('intermediate'),
      years: z.number().min(0).max(40).nullable().optional(),
    }).parse(req.body);
    const skill = await dbStore.upsert('skills', { user_id: req.user!.id, ...parsed, years: parsed.years ?? null }, ['user_id', 'name']);
    res.status(201).json({ skill });
  } catch (err) {
    next(err);
  }
});

profileRouter.delete('/skills/:id', async (req, res, next) => {
  try {
    await dbStore.remove('skills', { id: req.params.id, user_id: req.user!.id });
    res.json({ deleted: true });
  } catch (err) {
    next(err);
  }
});

profileRouter.post('/education', async (req, res, next) => {
  try {
    const parsed = z.object({
      institution: z.string().min(1).max(200),
      degree: z.string().min(1).max(150),
      field_of_study: z.string().max(150).nullable().optional(),
      start_year: z.number().int().min(1970).max(2035).nullable().optional(),
      end_year: z.number().int().min(1970).max(2035).nullable().optional(),
      grade: z.string().max(40).nullable().optional(),
      cgpa: z.number().min(0).max(10).nullable().optional(),
      percentage: z.number().min(0).max(100).nullable().optional(),
      is_current: z.boolean().default(false),
    }).parse(req.body);
    const item = await dbStore.insert('education', { user_id: req.user!.id, ...parsed });
    res.status(201).json({ education: item });
  } catch (err) {
    next(err);
  }
});

profileRouter.delete('/education/:id', async (req, res, next) => {
  try {
    await dbStore.remove('education', { id: req.params.id, user_id: req.user!.id });
    res.json({ deleted: true });
  } catch (err) {
    next(err);
  }
});

profileRouter.post('/experience', async (req, res, next) => {
  try {
    const parsed = z.object({
      company: z.string().min(1).max(200),
      title: z.string().min(1).max(200),
      experience_type: z.enum(['full_time', 'part_time', 'internship', 'freelance']).default('full_time'),
      location: z.string().max(150).nullable().optional(),
      start_date: z.string().nullable().optional(),
      end_date: z.string().nullable().optional(),
      is_current: z.boolean().default(false),
      description: z.string().max(3000).nullable().optional(),
      highlights: z.array(z.string()).default([]),
    }).parse(req.body);
    const item = await dbStore.insert('experience', { user_id: req.user!.id, ...parsed });
    res.status(201).json({ experience: item });
  } catch (err) {
    next(err);
  }
});

profileRouter.delete('/experience/:id', async (req, res, next) => {
  try {
    await dbStore.remove('experience', { id: req.params.id, user_id: req.user!.id });
    res.json({ deleted: true });
  } catch (err) {
    next(err);
  }
});

profileRouter.post('/screening-answers', async (req, res, next) => {
  try {
    const parsed = z.object({
      question_pattern: z.string().min(2).max(200),
      answer: z.string().min(1).max(2000),
      confirmed_by_user: z.boolean().default(true),
    }).parse(req.body);
    const item = await dbStore.upsert('screening_answers', { user_id: req.user!.id, ...parsed }, ['user_id', 'question_pattern']);
    res.status(201).json({ screeningAnswer: item });
  } catch (err) {
    next(err);
  }
});

profileRouter.delete('/screening-answers/:id', async (req, res, next) => {
  try {
    await dbStore.remove('screening_answers', { id: req.params.id, user_id: req.user!.id });
    res.json({ deleted: true });
  } catch (err) {
    next(err);
  }
});
