import type { NextFunction, Request, Response } from 'express';
import { config } from '../config.js';
import { getSupabaseAnon } from '../db/supabase.js';
import { ensureUserRecords } from '../db/store.js';
import type { UserRole } from '../types.js';

export interface AuthenticatedUser {
  id: string;
  email: string;
  role: UserRole;
  fullName?: string;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthenticatedUser;
    }
  }
}

/**
 * Verifies a Bearer token (used by both HTTP middleware and WebSocket upgrade auth).
 * Local dev fallback is strictly disabled when NODE_ENV === 'production'.
 */
export async function verifySessionToken(
  token: string,
  localHeaderEmail?: string
): Promise<AuthenticatedUser | null> {
  const sbAnon = getSupabaseAnon();
  if (sbAnon) {
    if (!token) return null;
    const { data, error } = await sbAnon.auth.getUser(token);
    if (error || !data?.user) return null;
    // Role comes strictly from public.profiles (never user_metadata)
    const profile = await ensureUserRecords(
      data.user.id,
      data.user.email || '',
      typeof data.user.user_metadata?.full_name === 'string'
        ? data.user.user_metadata.full_name
        : undefined
    );
    return {
      id: profile.id,
      email: profile.email,
      role: profile.role,
      fullName: profile.full_name || undefined,
    };
  }

  // Strictly block local dev bypass in production!
  if (config.nodeEnv === 'production') {
    return null;
  }

  if (token.startsWith('local:')) {
    const email = token.slice(6).trim().toLowerCase() || 'candidate@local.dev';
    const safeId = `local-${Buffer.from(email).toString('hex').slice(0, 24)}`;
    const profile = await ensureUserRecords(safeId, email, email.split('@')[0]);
    return {
      id: profile.id,
      email: profile.email,
      role: profile.role,
      fullName: profile.full_name || undefined,
    };
  }

  const email = (localHeaderEmail || '').trim().toLowerCase() || 'candidate@jobpilot.local';
  const userId = localHeaderEmail
    ? `local-${Buffer.from(localHeaderEmail.trim().toLowerCase()).toString('hex').slice(0, 24)}`
    : 'local-default-user';
  const profile = await ensureUserRecords(userId, email, email.split('@')[0]);
  return {
    id: profile.id,
    email: profile.email,
    role: profile.role,
    fullName: profile.full_name || undefined,
  };
}

export async function requireAuth(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';

    if (config.nodeEnv === 'production' && !getSupabaseAnon()) {
      res.status(503).json({ error: 'Authentication service is not configured for production.' });
      return;
    }

    const user = await verifySessionToken(
      token,
      typeof req.headers['x-local-user-email'] === 'string' ? req.headers['x-local-user-email'] : undefined
    );
    if (!user) {
      res.status(401).json({ error: 'Authentication required. Please sign in.' });
      return;
    }
    req.user = user;
    next();
  } catch (err) {
    res.status(401).json({ error: err instanceof Error ? err.message : 'Unauthorized' });
  }
}

export function requireAdmin(req: Request, res: Response, next: NextFunction): void {
  if (!req.user) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  if (req.user.role !== 'admin') {
    res.status(403).json({ error: 'Admin privileges required for this action.' });
    return;
  }
  next();
}
