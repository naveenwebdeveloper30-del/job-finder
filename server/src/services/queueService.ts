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

/**
 * Live browser sessions must stay in the API process because the WebSocket
 * viewer and Playwright Page handles are process-local. Redis being configured
 * is not proof that jobs are processed by BullMQ; report the actual engine.
 */
export function getQueueStatus(): {
  engine: 'in_process';
  durable: false;
  redisConfigured: boolean;
  pendingCount: number;
  recentTasks: QueuedTask[];
} {
  return {
    engine: 'in_process',
    durable: false,
    redisConfigured: config.redis.isConfigured,
    pendingCount: recentTasks.filter((task) => task.status === 'queued' || task.status === 'active').length,
    recentTasks: recentTasks.slice(0, 20),
  };
}

/**
 * Enqueues process-local interactive work. This is intentionally not advertised
 * as durable: use a registered BullMQ worker before changing the engine status.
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

/** No queue connection is opened until a real worker implementation is registered. */
export async function initializeQueue(): Promise<void> {
  // Intentionally process-local for interactive browser sessions.
}
