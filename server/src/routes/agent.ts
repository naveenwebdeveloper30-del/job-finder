import { Router } from 'express';
import { z } from 'zod';
import { dbStore } from '../db/store.js';
import { requireAuth } from '../middleware/auth.js';
import {
  controlAgentSession,
  getActiveSessionCount,
  interactWithSession,
  startApplicationAgent,
  stopAllSessionsForUser,
} from '../services/playwrightAgent.js';
import { getQueueStatus } from '../services/queueService.js';

export const agentRouter = Router();
agentRouter.use(requireAuth);

agentRouter.get('/sessions', async (req, res, next) => {
  try {
    const [sessions, verifications] = await Promise.all([
      dbStore.list('agent_sessions', { user_id: req.user!.id }, { column: 'updated_at', ascending: false }),
      dbStore.list('verification_requests', { user_id: req.user!.id, status: 'pending' }, { column: 'created_at', ascending: false }),
    ]);
    res.json({
      sessions: sessions.slice(0, 25),
      pendingVerifications: verifications,
      activeBrowserSessions: getActiveSessionCount(),
      queue: getQueueStatus(),
    });
  } catch (err) {
    next(err);
  }
});

agentRouter.post('/start', async (req, res, next) => {
  try {
    const parsed = z.object({
      jobId: z.string().min(1),
      mode: z.enum(['manual', 'semi_auto', 'auto']).optional(),
    }).parse(req.body);

    const session = await startApplicationAgent({
      userId: req.user!.id,
      jobId: parsed.jobId,
      mode: parsed.mode,
    });
    res.status(201).json({ session });
  } catch (err) {
    next(err);
  }
});

agentRouter.post('/sessions/:id/control', async (req, res, next) => {
  try {
    const parsed = z.object({
      command: z.enum(['resume', 'skip', 'hold', 'cancel']),
      response: z.record(z.string(), z.unknown()).optional(),
    }).parse(req.body);

    const result = await controlAgentSession(req.params.id, req.user!.id, parsed.command, parsed.response);
    res.json(result);
  } catch (err) {
    next(err);
  }
});

const interactSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('click'), x: z.number(), y: z.number() }),
  z.object({ type: z.literal('type'), text: z.string().max(500) }),
  z.object({ type: z.literal('press'), key: z.string().max(24) }),
  z.object({ type: z.literal('scroll'), deltaX: z.number().optional(), deltaY: z.number() }),
  z.object({ type: z.literal('navigate'), action: z.enum(['back', 'forward', 'reload']) }),
  z.object({ type: z.literal('screenshot') }),
]);

agentRouter.post('/sessions/:id/interact', async (req, res, next) => {
  try {
    const interaction = interactSchema.parse(req.body);
    const result = await interactWithSession(req.params.id, req.user!.id, interaction);
    res.json(result);
  } catch (err) {
    next(err);
  }
});

agentRouter.post('/stop-all', async (req, res, next) => {
  try {
    const stopped = await stopAllSessionsForUser(req.user!.id);
    res.json({ stopped });
  } catch (err) {
    next(err);
  }
});
