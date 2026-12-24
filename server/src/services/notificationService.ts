import { WebSocket, WebSocketServer } from 'ws';
import { dbStore } from '../db/store.js';
import { verifySessionToken } from '../middleware/auth.js';
import type { NotificationRecord } from '../types.js';

interface WSClient {
  ws: WebSocket;
  userId: string;
}

const clients = new Set<WSClient>();

export function attachWebSocketServer(wss: WebSocketServer): void {
  wss.on('connection', async (ws, req) => {
    try {
      const url = new URL(req.url || '/ws', 'http://localhost');
      const token = url.searchParams.get('token') || '';
      const user = await verifySessionToken(token);
      if (!user) {
        ws.close(1008, 'Authentication required');
        return;
      }

      const client: WSClient = { ws, userId: user.id };
      clients.add(client);

      ws.send(JSON.stringify({ type: 'connected', userId: user.id, timestamp: new Date().toISOString() }));

      ws.on('close', () => {
        clients.delete(client);
      });
      ws.on('error', () => {
        clients.delete(client);
      });
    } catch {
      ws.close(1011, 'Auth error');
    }
  });
}

export function broadcastToUser(userId: string, event: { type: string; payload: unknown }): void {
  const message = JSON.stringify({ ...event, timestamp: new Date().toISOString() });
  for (const client of clients) {
    if ((client.userId === userId || userId === '*') && client.ws.readyState === WebSocket.OPEN) {
      client.ws.send(message);
    }
  }
}

export async function createNotification(input: {
  userId: string;
  title: string;
  message: string;
  severity?: NotificationRecord['severity'];
  category?: NotificationRecord['category'];
  actionUrl?: string;
}): Promise<NotificationRecord> {
  const record = await dbStore.insert<NotificationRecord & Record<string, unknown>>('notifications', {
    user_id: input.userId,
    title: input.title,
    message: input.message,
    severity: input.severity || 'info',
    category: input.category || 'system',
    action_url: input.actionUrl || null,
    is_read: false,
  });

  broadcastToUser(input.userId, { type: 'notification', payload: record });
  return record;
}
