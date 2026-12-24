import { Router } from 'express';
import { z } from 'zod';
import { dbStore } from '../db/store.js';
import { requireAuth } from '../middleware/auth.js';
import { generateIcsCalendar, generateInterviewPrep } from '../services/interviewService.js';
import type { InterviewEventRecord, SkillItem } from '../types.js';

export const interviewsRouter = Router();
interviewsRouter.use(requireAuth);

interviewsRouter.get('/events', async (req, res, next) => {
  try {
    const events = await dbStore.list('interview_events', { user_id: req.user!.id }, { column: 'scheduled_at', ascending: true });
    res.json({ events });
  } catch (err) {
    next(err);
  }
});

interviewsRouter.post('/events', async (req, res, next) => {
  try {
    const parsed = z.object({
      application_id: z.string().nullable().optional(),
      company_name: z.string().min(1).max(150),
      role_title: z.string().min(1).max(150),
      round_type: z.enum(['screening', 'technical', 'system_design', 'hr', 'assessment', 'mock']).default('technical'),
      scheduled_at: z.string().nullable().optional(),
      duration_minutes: z.number().int().min(15).max(300).default(60),
      meeting_url: z.string().nullable().optional(),
      notes: z.string().nullable().optional(),
    }).parse(req.body);
    const event = await dbStore.insert('interview_events', {
      user_id: req.user!.id,
      ...parsed,
      reminder_sent: false,
    });
    res.status(201).json({ event });
  } catch (err) {
    next(err);
  }
});

interviewsRouter.get('/events/:id/ics', async (req, res, next) => {
  try {
    const event = await dbStore.findOne<InterviewEventRecord & Record<string, unknown>>('interview_events', {
      id: req.params.id,
      user_id: req.user!.id,
    });
    if (!event) {
      res.status(404).json({ error: 'Interview event not found.' });
      return;
    }
    res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="interview-${event.id}.ics"`);
    res.send(generateIcsCalendar(event));
  } catch (err) {
    next(err);
  }
});

interviewsRouter.delete('/events/:id', async (req, res, next) => {
  try {
    await dbStore.remove('interview_events', { id: req.params.id, user_id: req.user!.id });
    res.json({ deleted: true });
  } catch (err) {
    next(err);
  }
});

interviewsRouter.post('/prep', async (req, res, next) => {
  try {
    const parsed = z.object({
      company: z.string().min(1).max(120),
      role: z.string().min(1).max(120),
    }).parse(req.body);
    const skills = await dbStore.list<SkillItem & Record<string, unknown>>('skills', { user_id: req.user!.id });
    const prep = await generateInterviewPrep({
      company: parsed.company,
      role: parsed.role,
      skills: skills.map((s) => s.name),
    });
    res.json(prep);
  } catch (err) {
    next(err);
  }
});
