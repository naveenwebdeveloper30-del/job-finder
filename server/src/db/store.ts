import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { v4 as uuidv4 } from 'uuid';
import { getSupabaseAdmin } from './supabase.js';
import type {
  AgentSessionRecord,
  ApplicationEventRecord,
  ApplicationRecord,
  AuditLogRecord,
  CandidateProfile,
  EducationItem,
  ExperienceItem,
  InterviewEventRecord,
  JobMatchRecord,
  JobRecord,
  JobSourceRecord,
  NotificationRecord,
  ProfileRecord,
  ResumeRecord,
  ResumeVersionRecord,
  ScamReportRecord,
  ScreeningAnswerRecord,
  SearchPreferenceRecord,
  SkillItem,
  UserFeedbackRecord,
  VerificationRequestRecord,
} from '../types.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.resolve(__dirname, '../../data');
const DATA_FILE = path.join(DATA_DIR, 'store.json');

interface LocalDatabase {
  profiles: ProfileRecord[];
  candidate_profiles: CandidateProfile[];
  education: EducationItem[];
  experience: ExperienceItem[];
  skills: SkillItem[];
  resumes: ResumeRecord[];
  resume_versions: ResumeVersionRecord[];
  job_sources: JobSourceRecord[];
  jobs: JobRecord[];
  job_matches: JobMatchRecord[];
  saved_jobs: Array<{ id: string; user_id: string; job_id: string; notes: string | null; created_at: string }>;
  applications: ApplicationRecord[];
  application_events: ApplicationEventRecord[];
  agent_sessions: AgentSessionRecord[];
  verification_requests: VerificationRequestRecord[];
  search_preferences: SearchPreferenceRecord[];
  screening_answers: ScreeningAnswerRecord[];
  email_integrations: Array<{
    id: string;
    user_id: string;
    provider: 'gmail';
    email_address: string | null;
    scopes: string[];
    encrypted_access_token: string | null;
    encrypted_refresh_token: string | null;
    token_expires_at: string | null;
    is_connected: boolean;
    last_synced_at: string | null;
    updated_at: string;
  }>;
  interview_events: InterviewEventRecord[];
  notifications: NotificationRecord[];
  audit_logs: AuditLogRecord[];
  scam_reports: ScamReportRecord[];
  user_feedback: UserFeedbackRecord[];
}

const DEFAULT_SOURCES: JobSourceRecord[] = [
  {
    id: 'src-greenhouse',
    name: 'Greenhouse',
    source_type: 'ats_api',
    base_url: 'https://boards-api.greenhouse.io/v1/boards',
    enabled: true,
    rate_limit_ms: 1500,
    requires_auth: false,
    notes: 'Public read-only Greenhouse Job Board API',
    last_synced_at: null,
  },
  {
    id: 'src-lever',
    name: 'Lever',
    source_type: 'ats_api',
    base_url: 'https://api.lever.co/v0/postings',
    enabled: true,
    rate_limit_ms: 1500,
    requires_auth: false,
    notes: 'Public read-only Lever Postings API',
    last_synced_at: null,
  },
  {
    id: 'src-ashby',
    name: 'Ashby',
    source_type: 'ats_api',
    base_url: 'https://api.ashbyhq.com/posting-api/job-board',
    enabled: true,
    rate_limit_ms: 1500,
    requires_auth: false,
    notes: 'Public read-only Ashby Job Board API',
    last_synced_at: null,
  },
  {
    id: 'src-arbeitnow',
    name: 'Arbeitnow',
    source_type: 'public_feed',
    base_url: 'https://www.arbeitnow.com/api/job-board-api',
    enabled: true,
    rate_limit_ms: 2000,
    requires_auth: false,
    notes: 'Public free job board API (no API key required)',
    last_synced_at: null,
  },
  {
    id: 'src-remotive',
    name: 'Remotive',
    source_type: 'public_feed',
    base_url: 'https://remotive.com/api/remote-jobs',
    enabled: true,
    rate_limit_ms: 2000,
    requires_auth: false,
    notes: 'Public remote jobs feed (rate-limited)',
    last_synced_at: null,
  },
  {
    id: 'src-mock',
    name: 'Mock Career Portal',
    source_type: 'mock_test',
    base_url: '/api/mock-portal',
    enabled: false,
    rate_limit_ms: 100,
    requires_auth: false,
    notes: 'Strictly for automated Playwright testing — never submits to real employers',
    last_synced_at: null,
  },
];

function createEmptyDb(): LocalDatabase {
  return {
    profiles: [],
    candidate_profiles: [],
    education: [],
    experience: [],
    skills: [],
    resumes: [],
    resume_versions: [],
    job_sources: [...DEFAULT_SOURCES],
    jobs: [],
    job_matches: [],
    saved_jobs: [],
    applications: [],
    application_events: [],
    agent_sessions: [],
    verification_requests: [],
    search_preferences: [],
    screening_answers: [],
    email_integrations: [],
    interview_events: [],
    notifications: [],
    audit_logs: [],
    scam_reports: [],
    user_feedback: [],
  };
}

// Only these Supabase tables currently define an updated_at column.
// Keep generic writes aligned with the deployed schema; append-only tables and
// lookup tables must not receive columns they do not have.
const TABLES_WITH_UPDATED_AT = new Set<keyof LocalDatabase>([
  'profiles',
  'candidate_profiles',
  'applications',
  'agent_sessions',
  'jobs',
  'resumes',
  'search_preferences',
]);

function withUpdatedAt(
  table: keyof LocalDatabase,
  record: Record<string, unknown>,
  now: string,
): Record<string, unknown> {
  return TABLES_WITH_UPDATED_AT.has(table) ? { ...record, updated_at: now } : record;
}

let memoryDb: LocalDatabase | null = null;

function loadLocalDb(): LocalDatabase {
  if (memoryDb) return memoryDb;
  try {
    if (fs.existsSync(DATA_FILE)) {
      const raw = fs.readFileSync(DATA_FILE, 'utf8');
      const parsed = JSON.parse(raw) as Partial<LocalDatabase>;
      memoryDb = { ...createEmptyDb(), ...parsed };
      if (!memoryDb.job_sources.length) memoryDb.job_sources = [...DEFAULT_SOURCES];
      return memoryDb;
    }
  } catch {
    // Corrupted local store falls back cleanly
  }
  memoryDb = createEmptyDb();
  return memoryDb;
}

function saveLocalDb(db: LocalDatabase): void {
  try {
    if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(DATA_FILE, JSON.stringify(db, null, 2), 'utf8');
  } catch {
    // Ignore disk write failure in ephemeral containers
  }
}

export function isUsingSupabase(): boolean {
  return Boolean(getSupabaseAdmin());
}

/**
 * Ensures a user profile & candidate_profile row exist in whichever backend is active.
 */
export async function ensureUserRecords(userId: string, email: string, fullName?: string): Promise<ProfileRecord> {
  const now = new Date().toISOString();
  const sb = getSupabaseAdmin();
  if (sb) {
    const { data: existing } = await sb.from('profiles').select('*').eq('id', userId).maybeSingle();
    if (existing) return existing as ProfileRecord;

    const newProfile = {
      id: userId,
      email,
      full_name: fullName || email.split('@')[0],
      avatar_url: null,
      role: 'user',
      privacy_consent: false,
      consent_updated_at: null,
      application_mode: 'semi_auto',
      max_apps_per_day: 10,
    };
    const { data } = await sb.from('profiles').upsert(newProfile).select('*').single();
    await sb.from('candidate_profiles').upsert({ user_id: userId, full_name: fullName || '', email }, { onConflict: 'user_id' });
    return (data || { ...newProfile, created_at: now, updated_at: now }) as ProfileRecord;
  }

  const db = loadLocalDb();
  let profile = db.profiles.find((p) => p.id === userId);
  if (!profile) {
    profile = {
      id: userId,
      email,
      full_name: fullName || email.split('@')[0],
      avatar_url: null,
      role: db.profiles.length === 0 ? 'admin' : 'user',
      privacy_consent: false,
      consent_updated_at: null,
      application_mode: 'semi_auto',
      max_apps_per_day: 10,
      created_at: now,
      updated_at: now,
    };
    db.profiles.push(profile);
    if (!db.candidate_profiles.some((c) => c.user_id === userId)) {
      db.candidate_profiles.push({
        id: uuidv4(),
        user_id: userId,
        full_name: fullName || '',
        email,
        phone: null,
        current_location: null,
        preferred_locations: [],
        headline: null,
        summary: null,
        graduation_year: null,
        cgpa: null,
        percentage: null,
        github_url: null,
        linkedin_url: null,
        portfolio_url: null,
        expected_salary_min: null,
        expected_salary_max: null,
        salary_currency: 'USD',
        preferred_roles: [],
        certifications: [],
        projects: [],
        notice_period_days: null,
        work_authorization: null,
        work_mode_preferences: ['remote', 'hybrid', 'onsite'],
        willing_to_relocate: false,
        internship_available: false,
        active_backlogs: 0,
        years_of_experience: 0,
        updated_at: now,
      });
    }
    saveLocalDb(db);
  }
  return profile;
}

export const dbStore = {
  async list<T extends Record<string, unknown>>(
    table: keyof LocalDatabase,
    filters?: Record<string, unknown>,
    orderBy?: { column: string; ascending?: boolean }
  ): Promise<T[]> {
    const sb = getSupabaseAdmin();
    if (sb) {
      let query = sb.from(table).select('*');
      if (filters) {
        for (const [k, v] of Object.entries(filters)) {
          if (v !== undefined) query = query.eq(k, v);
        }
      }
      if (orderBy) {
        query = query.order(orderBy.column, { ascending: orderBy.ascending ?? false });
      }
      const { data, error } = await query;
      if (error) throw new Error(`DB list(${table}) failed: ${error.message}`);
      return (data || []) as T[];
    }

    const db = loadLocalDb();
    let rows = [...((db[table] as unknown as T[]) || [])];
    if (filters) {
      rows = rows.filter((row) =>
        Object.entries(filters).every(([k, v]) => v === undefined || row[k] === v)
      );
    }
    if (orderBy) {
      rows.sort((a, b) => {
        const av = a[orderBy.column];
        const bv = b[orderBy.column];
        if (av === bv) return 0;
        if (av === null || av === undefined) return 1;
        if (bv === null || bv === undefined) return -1;
        const cmp = av < bv ? -1 : 1;
        return orderBy.ascending ? cmp : -cmp;
      });
    }
    return rows;
  },

  async findOne<T extends Record<string, unknown>>(
    table: keyof LocalDatabase,
    filters: Record<string, unknown>
  ): Promise<T | null> {
    const rows = await this.list<T>(table, filters);
    return rows[0] ?? null;
  },

  async insert<T extends Record<string, unknown>>(
    table: keyof LocalDatabase,
    record: Omit<T, 'id'> & { id?: string }
  ): Promise<T> {
    const now = new Date().toISOString();
    const row = {
      id: record.id || uuidv4(),
      ...record,
      created_at: (record as Record<string, unknown>).created_at || now,
      ...(TABLES_WITH_UPDATED_AT.has(table)
        ? { updated_at: (record as Record<string, unknown>).updated_at || now }
        : {}),
    } as unknown as T;

    const sb = getSupabaseAdmin();
    if (sb) {
      const { data, error } = await sb.from(table).insert(row).select('*').single();
      if (error) throw new Error(`DB insert(${table}) failed: ${error.message}`);
      return data as T;
    }

    const db = loadLocalDb();
    (db[table] as unknown as T[]).push(row);
    saveLocalDb(db);
    return row;
  },

  async upsert<T extends Record<string, unknown>>(
    table: keyof LocalDatabase,
    record: Record<string, unknown>,
    conflictKeys: string[]
  ): Promise<T> {
    const now = new Date().toISOString();
    const sb = getSupabaseAdmin();
    if (sb) {
      const { data, error } = await sb
        .from(table)
        .upsert(withUpdatedAt(table, record, now), { onConflict: conflictKeys.join(',') })
        .select('*')
        .single();
      if (error) throw new Error(`DB upsert(${table}) failed: ${error.message}`);
      return data as T;
    }

    const db = loadLocalDb();
    const rows = db[table] as unknown as Array<Record<string, unknown>>;
    const idx = rows.findIndex((r) => conflictKeys.every((k) => r[k] === record[k]));
    if (idx >= 0) {
      const updated = { ...rows[idx], ...record, updated_at: now };
      rows[idx] = updated;
      saveLocalDb(db);
      return updated as unknown as T;
    }
    const created = {
      id: (record.id as string) || uuidv4(),
      ...record,
      created_at: record.created_at || now,
      updated_at: now,
    };
    rows.push(created);
    saveLocalDb(db);
    return created as unknown as T;
  },

  async update<T extends Record<string, unknown>>(
    table: keyof LocalDatabase,
    id: string,
    patch: Record<string, unknown>,
    idColumn = 'id'
  ): Promise<T | null> {
    const now = new Date().toISOString();
    const sb = getSupabaseAdmin();
    if (sb) {
      const { data, error } = await sb
        .from(table)
        .update(withUpdatedAt(table, patch, now))
        .eq(idColumn, id)
        .select('*')
        .maybeSingle();
      if (error) throw new Error(`DB update(${table}) failed: ${error.message}`);
      return data as T | null;
    }

    const db = loadLocalDb();
    const rows = db[table] as unknown as Array<Record<string, unknown>>;
    const idx = rows.findIndex((r) => r[idColumn] === id);
    if (idx < 0) return null;
    rows[idx] = { ...rows[idx], ...patch, updated_at: now };
    saveLocalDb(db);
    return rows[idx] as T;
  },

  async remove(table: keyof LocalDatabase, filters: Record<string, unknown>): Promise<number> {
    const sb = getSupabaseAdmin();
    if (sb) {
      let query = sb.from(table).delete({ count: 'exact' });
      for (const [k, v] of Object.entries(filters)) {
        query = query.eq(k, v);
      }
      const { count, error } = await query;
      if (error) throw new Error(`DB remove(${table}) failed: ${error.message}`);
      return count || 0;
    }

    const db = loadLocalDb();
    const rows = db[table] as unknown as Array<Record<string, unknown>>;
    const before = rows.length;
    const kept = rows.filter((r) => !Object.entries(filters).every(([k, v]) => r[k] === v));
    (db[table] as unknown as Array<Record<string, unknown>>) = kept;
    saveLocalDb(db);
    return before - kept.length;
  },

  async logAudit(userId: string | null, action: string, entityType: string, entityId?: string, details: Record<string, unknown> = {}) {
    try {
      await this.insert('audit_logs', {
        user_id: userId,
        action,
        entity_type: entityType,
        entity_id: entityId || null,
        details,
      });
    } catch {
      // Never break user flow on audit write failure
    }
  },
};
