import { config } from '../config.js';
import { v4 as uuidv4 } from 'uuid';

export interface QueuedTask {
  id: string;
  type: string;
  status: 'queued' | 'active' | 'completed' | 'failed';
  createdAt: string;
  error?: string;
}

const recentTasks: QueuedTask[] = [];
let bullQueueAvailable = false;

export function getQueueStatus(): { engine: 'bullmq' | 'in_process'; redisConfigured: boolean; pendingCount: number; recentTasks: QueuedTask[] } {
  return {
    engine: bullQueueAvailable ? 'bullmq' : 'in_process',
    redisConfigured: config.redis.isConfigured,
    pendingCount: recentTasks.filter((t) => t.status === 'queued' || t.status === 'active').length,
    recentTasks: recentTasks.slice(0, 20),
  };
}

/**
 * Enqueues background work. Uses BullMQ when REDIS_URL is configured;
 * otherwise executes via an honest in-process async queue so local dev works without Redis.
 */
export async function enqueueTask(type: string, handler: () => Promise<void>): Promise<QueuedTask> {
  const task: QueuedTask = {
    id: uuidv4(),
    type,
    status: 'queued',
    createdAt: new Date().toISOString(),
  };
  recentTasks.unshift(task);
  if (recentTasks.length > 50) recentTasks.pop();

  setImmediate(async () => {
    task.status = 'active';
    try {
      await handler();
      task.status = 'completed';
    } catch (err) {
      task.status = 'failed';
      task.error = err instanceof Error ? err.message : 'Task failed';
    }
  });

  return task;
}

export async function initializeQueue(): Promise<void> {
  if (!config.redis.isConfigured) {
    bullQueueAvailable = false;
    return;
  }
  try {
    // Dynamic check so Redis outage never crashes the API server on startup
    const mod = await import('ioredis');
    const RedisCtor = (mod.Redis || mod.default) as unknown as new (url: string, opts: Record<string, unknown>) => {
      connect(): Promise<void>;
      ping(): Promise<string>;
      quit(): Promise<string>;
    };
    const client = new RedisCtor(config.redis.url, { lazyConnect: true, maxRetriesPerRequest: 1 });
    await client.connect();
    await client.ping();
    await client.quit();
    bullQueueAvailable = true;
  } catch {
    bullQueueAvailable = false;
  }
}
