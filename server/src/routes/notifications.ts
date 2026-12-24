import { Router } from 'express';
import { dbStore } from '../db/store.js';
import { requireAuth } from '../middleware/auth.js';

export const notificationsRouter = Router();
notificationsRouter.use(requireAuth);

notificationsRouter.get('/', async (req, res, next) => {
  try {
    const notifications = await dbStore.list(
      'notifications',
      { user_id: req.user!.id },
      { column: 'created_at', ascending: false }
    );
    res.json({
      notifications: notifications.slice(0, 50),
      unreadCount: notifications.filter((n) => !n.is_read).length,
    });
  } catch (err) {
    next(err);
  }
});

notificationsRouter.patch('/:id/read', async (req, res, next) => {
  try {
    const existing = await dbStore.findOne('notifications', { id: req.params.id, user_id: req.user!.id });
    if (!existing) {
      res.status(404).json({ error: 'Notification not found.' });
      return;
    }
    const updated = await dbStore.update('notifications', req.params.id, { is_read: true });
    res.json({ notification: updated });
  } catch (err) {
    next(err);
  }
});

notificationsRouter.post('/read-all', async (req, res, next) => {
  try {
    const list = await dbStore.list<{ id: string; is_read: boolean } & Record<string, unknown>>('notifications', {
      user_id: req.user!.id,
      is_read: false,
    });
    for (const n of list) {
      await dbStore.update('notifications', n.id, { is_read: true });
    }
    res.json({ updated: list.length });
  } catch (err) {
    next(err);
  }
});
