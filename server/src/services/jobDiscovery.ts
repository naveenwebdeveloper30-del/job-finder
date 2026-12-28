import { dbStore } from '../db/store.js';
import { extractSkillsFromText } from './eligibilityEngine.js';
import { analyzeJobScamRisk } from './scamDetector.js';
import { isSafeHttpUrl } from '../utils/crypto.js';
import type { JobRecord, SearchPreferenceRecord } from '../types.js';
import { config } from '../config.js';

function stripHtml(html: string): string {
  return (html || '')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function inferWorkMode(location: string, isRemote?: boolean): JobRecord['work_mode'] {
  if (isRemote || /\bremote\b/i.test(location)) return 'remote';
  if (/\bhybrid\b/i.test(location)) return 'hybrid';
  if (location && location !== 'Unspecified') return 'onsite';
  return 'unspecified';
}

function inferEmploymentType(title: string, rawType?: string): JobRecord['employment_type'] {
  const combined = `${title} ${rawType || ''}`.toLowerCase();
  if (/intern|internship/.test(combined)) return 'internship';
  if (/part[\s-]?time/.test(combined)) return 'part_time';
  if (/contract|freelance/.test(combined)) return 'contract';
  return 'full_time';
}

function inferExperienceLevel(title: string, desc: string): JobRecord['experience_level'] {
  const t = title.toLowerCase();
  if (/intern|fresher|graduate|new grad|campus|trainee/.test(t)) return 'fresher';
  if (/junior|entry|associate|sde\s*1|l3/.test(t)) return 'entry';
  if (/lead|principal|staff|architect|director/.test(t)) return 'lead';
  if (/senior|sr\.|sde\s*2|sde\s*3|l5/.test(t)) return 'senior';
  if (/0[\s-]+2 years|freshers/.test(desc.toLowerCase())) return 'entry';
  return 'mid';
}

function inferGraduationBatch(text: string): string[] {
  const matches = text.match(/\b(202[3-9]|2030)\b/g) || [];
  const contextual = /(batch|graduat|class of|pass[\s-]?out)/i.test(text);
  if (!contextual) return [];
  return Array.from(new Set(matches)).slice(0, 4);
}

export interface AshbyPublicJob {
  id: string;
  title: string;
  department?: string;
  team?: string;
  employmentType?: string;
  location?: string;
  secondaryLocations?: Array<{ location?: string }>;
  isListed?: boolean;
  isRemote?: boolean;
  workplaceType?: string;
  publishedAt?: string;
  jobUrl?: string;
  applyUrl?: string;
  descriptionPlain?: string;
  descriptionHtml?: string;
}

export interface AshbyBoard {
  slug: string;
  name: string;
  companyType: JobRecord['company_type'];
}

/** Normalize one official Ashby public posting; never expose unlisted or unsafe links. */
export function mapAshbyPublicJob(
  board: AshbyBoard,
  job: AshbyPublicJob
): Omit<JobRecord, 'id' | 'created_at' | 'updated_at'> | null {
  if (!job.id || !job.title?.trim() || job.isListed === false) return null;
  const applyUrl = job.applyUrl || job.jobUrl || '';
  if (!isSafeHttpUrl(applyUrl) || !/^https:\/\//i.test(applyUrl)) return null;

  const location = [
    job.location,
    ...(job.secondaryLocations || []).map((item) => item.location || ''),
  ].filter(Boolean).join(' · ') || 'Unspecified';
  const description = stripHtml(job.descriptionPlain || job.descriptionHtml || '').slice(0, 6000);
  const workplace = (job.workplaceType || '').toLowerCase();
  const workMode: JobRecord['work_mode'] = workplace.includes('hybrid')
    ? 'hybrid'
    : inferWorkMode(location, job.isRemote || workplace.includes('remote'));
  const parsedDate = job.publishedAt ? new Date(job.publishedAt) : null;
  const postedAt = parsedDate && Number.isFinite(parsedDate.getTime())
    ? parsedDate.toISOString()
    : new Date().toISOString();
  const scam = analyzeJobScamRisk({
    title: job.title,
    companyName: board.name,
    description,
    applyUrl,
  });

  return {
    external_id: `ashby-${board.slug}-${job.id}`,
    source_name: 'Ashby',
    company_name: board.name,
    company_logo: null,
    company_type: board.companyType,
    title: job.title.trim(),
    description,
    location,
    work_mode: workMode,
    employment_type: inferEmploymentType(job.title, job.employmentType),
    experience_level: inferExperienceLevel(job.title, description),
    salary_min: null,
    salary_max: null,
    salary_currency: null,
    graduation_batch: inferGraduationBatch(description),
    skills: extractSkillsFromText(`${job.title} ${description} ${job.department || ''} ${job.team || ''}`).slice(0, 12),
    apply_url: applyUrl,
    official_portal: true,
    ats_platform: 'ashby',
    posted_at: postedAt,
    deadline_at: null,
    scam_risk_score: scam.score,
    scam_warnings: scam.warnings,
    is_active: true,
  };
}

const lastFetchBySource = new Map<string, number>();

async function markSourceSynced(sourceName: string): Promise<void> {
  const source = await dbStore.findOne<{ id: string } & Record<string, unknown>>('job_sources', { name: sourceName });
  if (!source?.id) return;
  await dbStore.update('job_sources', String(source.id), { last_synced_at: new Date().toISOString() });
}

export interface FirecrawlSearchResult {
  title?: string;
  url?: string;
  description?: string;
  markdown?: string;
}

/**
 * Firecrawl v2 groups search results by source type:
 * { success: true, data: { web: [...] } }.
 * Accept the direct SDK shape and the older flat-array shape defensively.
 */
export function extractFirecrawlWebResults(payload: unknown): FirecrawlSearchResult[] {
  if (!payload || typeof payload !== 'object') return [];
  const root = payload as Record<string, unknown>;
  const data = root.data && typeof root.data === 'object'
    ? root.data as Record<string, unknown>
    : null;
  const candidates = [data?.web, root.web, root.data];
  const results = candidates.find(Array.isArray);
  return Array.isArray(results)
    ? results.filter((item): item is FirecrawlSearchResult => Boolean(item) && typeof item === 'object')
    : [];
}

async function respectRateLimit(source: string): Promise<void> {
  const last = lastFetchBySource.get(source) || 0;
  const elapsed = Date.now() - last;
  const wait = Math.max(0, config.rateLimit.jobDiscoveryMs - elapsed);
  if (wait > 0 && last > 0) {
    await new Promise((r) => setTimeout(r, Math.min(wait, 2500)));
  }
  lastFetchBySource.set(source, Date.now());
}

export interface DiscoveryResult {
  fetched: number;
  saved: number;
  sourcesQueried: string[];
  errors: string[];
  jobs: JobRecord[];
}

export async function discoverJobsFromPublicSources(options: {
  query?: string;
  location?: string;
  limitPerSource?: number;
  includeMockPortal?: boolean;
}): Promise<DiscoveryResult> {
  const query = (options.query || '').trim().toLowerCase();
  const locFilter = (options.location || '').trim().toLowerCase();
  const limit = Math.min(options.limitPerSource || 25, 50);
  const sourcesQueried: string[] = [];
  const errors: string[] = [];
  const discovered: Array<Omit<JobRecord, 'id' | 'created_at' | 'updated_at'>> = [];

  const matchesQuery = (title: string, company: string, location: string, tags = '') => {
    const hay = `${title} ${company} ${tags}`.toLowerCase();
    const okQ = !query || hay.includes(query);
    const okL = !locFilter || location.toLowerCase().includes(locFilter);
    return okQ && okL;
  };

  // 1. Arbeitnow public job board API
  try {
    await respectRateLimit('Arbeitnow');
    sourcesQueried.push('Arbeitnow');
    const res = await fetch('https://www.arbeitnow.com/api/job-board-api', {
      headers: { 'User-Agent': 'JobPilotAI/1.0 (official job discovery)' },
      signal: AbortSignal.timeout(10000),
    });
    if (res.ok) {
      const json = (await res.json()) as {
        data?: Array<{
          slug: string; company_name: string; title: string; description: string;
          remote: boolean; url: string; tags?: string[]; job_types?: string[]; location: string; created_at?: number;
        }>;
      };
      const items = (json.data || []).filter((j) => matchesQuery(j.title, j.company_name, j.location || '', (j.tags || []).join(' ')));
      for (const j of items.slice(0, limit)) {
        if (!isSafeHttpUrl(j.url)) continue;
        const desc = stripHtml(j.description);
        const skills = Array.from(new Set([...(j.tags || []).slice(0, 8), ...extractSkillsFromText(`${j.title} ${desc}`)])).slice(0, 12);
        const scam = analyzeJobScamRisk({ title: j.title, companyName: j.company_name, description: desc, applyUrl: j.url });
        discovered.push({
          external_id: j.slug,
          source_name: 'Arbeitnow',
          company_name: j.company_name,
          company_logo: null,
          company_type: 'startup',
          title: j.title,
          description: desc.slice(0, 6000),
          location: j.location || (j.remote ? 'Remote' : 'Unspecified'),
          work_mode: inferWorkMode(j.location || '', j.remote),
          employment_type: inferEmploymentType(j.title, (j.job_types || []).join(' ')),
          experience_level: inferExperienceLevel(j.title, desc),
          salary_min: null,
          salary_max: null,
          salary_currency: null,
          graduation_batch: inferGraduationBatch(desc),
          skills,
          apply_url: j.url,
          official_portal: true,
          ats_platform: 'custom',
          posted_at: j.created_at ? new Date(j.created_at * 1000).toISOString() : new Date().toISOString(),
          deadline_at: null,
          scam_risk_score: scam.score,
          scam_warnings: scam.warnings,
          is_active: true,
        });
      }
      await markSourceSynced('Arbeitnow');
    } else {
      errors.push(`Arbeitnow returned HTTP ${res.status}`);
    }
  } catch (err) {
    errors.push(`Arbeitnow unavailable: ${err instanceof Error ? err.message : 'network error'}`);
  }

  // 2. Remotive public remote jobs API
  try {
    await respectRateLimit('Remotive');
    sourcesQueried.push('Remotive');
    const url = query
      ? `https://remotive.com/api/remote-jobs?search=${encodeURIComponent(query)}&limit=${limit}`
      : `https://remotive.com/api/remote-jobs?limit=${limit}`;
    const res = await fetch(url, {
      headers: { 'User-Agent': 'JobPilotAI/1.0 (official job discovery)' },
      signal: AbortSignal.timeout(10000),
    });
    if (res.ok) {
      const json = (await res.json()) as {
        jobs?: Array<{
          id: number; url: string; title: string; company_name: string; company_logo?: string;
          job_type?: string; publication_date?: string; candidate_required_location?: string; description: string; tags?: string[];
        }>;
      };
      for (const j of (json.jobs || []).slice(0, limit)) {
        if (!isSafeHttpUrl(j.url)) continue;
        const desc = stripHtml(j.description);
        const skills = Array.from(new Set([...(j.tags || []).slice(0, 8), ...extractSkillsFromText(`${j.title} ${desc}`)])).slice(0, 12);
        const scam = analyzeJobScamRisk({ title: j.title, companyName: j.company_name, description: desc, applyUrl: j.url });
        discovered.push({
          external_id: String(j.id),
          source_name: 'Remotive',
          company_name: j.company_name,
          company_logo: j.company_logo || null,
          company_type: 'startup',
          title: j.title,
          description: desc.slice(0, 6000),
          location: j.candidate_required_location || 'Remote',
          work_mode: 'remote',
          employment_type: inferEmploymentType(j.title, j.job_type),
          experience_level: inferExperienceLevel(j.title, desc),
          salary_min: null,
          salary_max: null,
          salary_currency: null,
          graduation_batch: inferGraduationBatch(desc),
          skills,
          apply_url: j.url,
          official_portal: true,
          ats_platform: 'custom',
          posted_at: j.publication_date ? new Date(j.publication_date).toISOString() : new Date().toISOString(),
          deadline_at: null,
          scam_risk_score: scam.score,
          scam_warnings: scam.warnings,
          is_active: true,
        });
      }
      await markSourceSynced('Remotive');
    } else {
      errors.push(`Remotive returned HTTP ${res.status}`);
    }
  } catch (err) {
    errors.push(`Remotive unavailable: ${err instanceof Error ? err.message : 'network error'}`);
  }

  // 3. Greenhouse public read-only boards (MNCs & tech companies hiring globally & in India)
  const greenhouseBoards = [
    { token: 'gitlab', name: 'GitLab', type: 'mnc' as const },
    { token: 'cloudflare', name: 'Cloudflare', type: 'mnc' as const },
    { token: 'stripe', name: 'Stripe', type: 'mnc' as const },
  ];
  for (const board of greenhouseBoards) {
    try {
      await respectRateLimit(`Greenhouse:${board.token}`);
      if (!sourcesQueried.includes('Greenhouse')) sourcesQueried.push('Greenhouse');
      const res = await fetch(`https://boards-api.greenhouse.io/v1/boards/${board.token}/jobs?content=true`, {
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) continue;
      const json = (await res.json()) as {
        jobs?: Array<{ id: number; title: string; absolute_url: string; location?: { name?: string }; content?: string; updated_at?: string }>;
      };
      const filtered = (json.jobs || []).filter((j) =>
        matchesQuery(j.title, board.name, j.location?.name || '')
      );
      for (const j of filtered.slice(0, 6)) {
        if (!isSafeHttpUrl(j.absolute_url)) continue;
        const desc = stripHtml(j.content || '');
        const loc = j.location?.name || 'Unspecified';
        const scam = analyzeJobScamRisk({ title: j.title, companyName: board.name, description: desc, applyUrl: j.absolute_url });
        discovered.push({
          external_id: `${board.token}-${j.id}`,
          source_name: 'Greenhouse',
          company_name: board.name,
          company_logo: null,
          company_type: board.type,
          title: j.title,
          description: desc.slice(0, 6000),
          location: loc,
          work_mode: inferWorkMode(loc),
          employment_type: inferEmploymentType(j.title),
          experience_level: inferExperienceLevel(j.title, desc),
          salary_min: null,
          salary_max: null,
          salary_currency: null,
          graduation_batch: inferGraduationBatch(desc),
          skills: extractSkillsFromText(`${j.title} ${desc}`).slice(0, 12),
          apply_url: j.absolute_url,
          official_portal: true,
          ats_platform: 'greenhouse',
          posted_at: j.updated_at || new Date().toISOString(),
          deadline_at: null,
          scam_risk_score: scam.score,
          scam_warnings: scam.warnings,
          is_active: true,
        });
      }
      await markSourceSynced('Greenhouse');
    } catch {
      // Non-fatal per board
    }
  }

  // 4. Lever public read-only postings API
  const leverBoards = [{ token: 'netflix', name: 'Netflix' }, { token: 'palantir', name: 'Palantir' }];
  for (const board of leverBoards) {
    try {
      await respectRateLimit(`Lever:${board.token}`);
      if (!sourcesQueried.includes('Lever')) sourcesQueried.push('Lever');
      const res = await fetch(`https://api.lever.co/v0/postings/${board.token}?mode=json`, {
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) continue;
      const items = (await res.json()) as Array<{
        id: string; text: string; hostedUrl: string; descriptionPlain?: string;
        categories?: { location?: string; commitment?: string }; createdAt?: number;
      }>;
      const filtered = (Array.isArray(items) ? items : []).filter((j) =>
        matchesQuery(j.text, board.name, j.categories?.location || '')
      );
      for (const j of filtered.slice(0, 5)) {
        if (!isSafeHttpUrl(j.hostedUrl)) continue;
        const desc = (j.descriptionPlain || '').slice(0, 6000);
        const loc = j.categories?.location || 'Unspecified';
        const scam = analyzeJobScamRisk({ title: j.text, companyName: board.name, description: desc, applyUrl: j.hostedUrl });
        discovered.push({
          external_id: `${board.token}-${j.id}`,
          source_name: 'Lever',
          company_name: board.name,
          company_logo: null,
          company_type: 'mnc',
          title: j.text,
          description: desc,
          location: loc,
          work_mode: inferWorkMode(loc),
          employment_type: inferEmploymentType(j.text, j.categories?.commitment),
          experience_level: inferExperienceLevel(j.text, desc),
          salary_min: null,
          salary_max: null,
          salary_currency: null,
          graduation_batch: inferGraduationBatch(desc),
          skills: extractSkillsFromText(`${j.text} ${desc}`).slice(0, 12),
          apply_url: j.hostedUrl,
          official_portal: true,
          ats_platform: 'lever',
          posted_at: j.createdAt ? new Date(j.createdAt).toISOString() : new Date().toISOString(),
          deadline_at: null,
          scam_risk_score: scam.score,
          scam_warnings: scam.warnings,
          is_active: true,
        });
      }
      await markSourceSynced('Lever');
    } catch {
      // Non-fatal
    }
  }

    // 5. Ashby public read-only job-board API (one unauthenticated feed per organization).
  // Ashby requires the public job-board slug; override the small verified default list
  // with ASHBY_JOB_BOARDS="slug:Company,slug2:Company Two" when adding organizations.
  const configuredAshbyBoards = (process.env.ASHBY_JOB_BOARDS || 'openai:OpenAI,linear:Linear,notion:Notion')
    .split(',')
    .map((entry) => {
      const [slug, ...nameParts] = entry.trim().split(':');
      const cleanSlug = slug?.trim();
      return cleanSlug ? {
        slug: cleanSlug,
        name: nameParts.join(':').trim() || cleanSlug,
        companyType: 'startup' as JobRecord['company_type'],
      } : null;
    })
    .filter((board): board is AshbyBoard => board !== null);
  let ashbySyncSucceeded = false;
  let ashbySaved = 0;
  if (configuredAshbyBoards.length > 0) {
    sourcesQueried.push('Ashby');
  }
  for (const board of configuredAshbyBoards) {
    if (ashbySaved >= limit) break;
    try {
      await respectRateLimit(`Ashby:${board.slug}`);
      const url = `https://api.ashbyhq.com/posting-api/job-board/${encodeURIComponent(board.slug)}?includeCompensation=true`;
      const res = await fetch(url, {
        headers: { 'User-Agent': 'JobPilotAI/1.0 (official public Ashby job discovery)' },
        signal: AbortSignal.timeout(10000),
      });
      if (!res.ok) {
        errors.push(`Ashby (${board.slug}) returned HTTP ${res.status}`);
        continue;
      }
      const payload = await res.json() as { jobs?: AshbyPublicJob[] };
      ashbySyncSucceeded = true;
      const items = Array.isArray(payload.jobs) ? payload.jobs : [];
      for (const item of items) {
        const mapped = mapAshbyPublicJob(board, item);
        if (!mapped || !matchesQuery(mapped.title, board.name, mapped.location, `${item.department || ''} ${item.team || ''}`)) continue;
        discovered.push(mapped);
        ashbySaved += 1;
        if (ashbySaved >= limit) break;
      }
    } catch (err) {
      errors.push(`Ashby (${board.slug}) unavailable: ${err instanceof Error ? err.message : 'network error'}`);
    }
  }
  if (ashbySyncSucceeded) await markSourceSynced('Ashby');

  // 6. SmartRecruiters public read-only postings API
  const srCompanies = [{ id: 'Cisco', name: 'Cisco' }, { id: 'BoschGroup', name: 'Bosch' }];
  for (const company of srCompanies) {
    try {
      await respectRateLimit(`SmartRecruiters:${company.id}`);
      if (!sourcesQueried.includes('SmartRecruiters')) sourcesQueried.push('SmartRecruiters');
      const res = await fetch(
        `https://api.smartrecruiters.com/v1/companies/${company.id}/postings?limit=15`,
        { signal: AbortSignal.timeout(8000) }
      );
      if (!res.ok) continue;
      const json = (await res.json()) as {
        content?: Array<{
          id: string; name: string; releasedDate?: string;
          location?: { city?: string; country?: string; remote?: boolean };
        }>;
      };
      const items = (json.content || []).filter((j) => {
        const loc = [j.location?.city, j.location?.country].filter(Boolean).join(', ');
        return matchesQuery(j.name, company.name, loc);
      });
      for (const j of items.slice(0, 5)) {
        const loc = [j.location?.city, j.location?.country].filter(Boolean).join(', ') || (j.location?.remote ? 'Remote' : 'Unspecified');
        const applyUrl = `https://jobs.smartrecruiters.com/${company.id}/${j.id}`;
        const scam = analyzeJobScamRisk({ title: j.name, companyName: company.name, description: '', applyUrl });
        discovered.push({
          external_id: `${company.id}-${j.id}`,
          source_name: 'SmartRecruiters',
          company_name: company.name,
          company_logo: null,
          company_type: 'mnc',
          title: j.name,
          description: `Official ${company.name} opening discovered via SmartRecruiters public postings API.`,
          location: loc,
          work_mode: inferWorkMode(loc, j.location?.remote),
          employment_type: inferEmploymentType(j.name),
          experience_level: inferExperienceLevel(j.name, ''),
          salary_min: null,
          salary_max: null,
          salary_currency: null,
          graduation_batch: [],
          skills: extractSkillsFromText(j.name),
          apply_url: applyUrl,
          official_portal: true,
          ats_platform: 'smartrecruiters',
          posted_at: j.releasedDate || new Date().toISOString(),
          deadline_at: null,
          scam_risk_score: scam.score,
          scam_warnings: scam.warnings,
          is_active: true,
        });
      }
    } catch {
      // Non-fatal
    }
  }

  // 6. Firecrawl Search API — supplemental public job discovery.
  // Search results are treated as leads; only safe HTTPS URLs are retained.
  if (config.firecrawl.isConfigured) {
    try {
      await respectRateLimit('Firecrawl');
      sourcesQueried.push('Firecrawl');
      const searchQuery = [options.query || 'software developer', options.location || 'India', 'jobs careers hiring'].join(' ');
      const response = await fetch('https://api.firecrawl.dev/v2/search', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${config.firecrawl.apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ query: searchQuery, limit: Math.min(limit, 20), scrapeOptions: { formats: ['markdown'] } }),
        signal: AbortSignal.timeout(20000),
      });
      if (!response.ok) {
        errors.push(`Firecrawl returned HTTP ${response.status}`);
      } else {
        const payload: unknown = await response.json();
        const searchResults = extractFirecrawlWebResults(payload);
        for (const item of searchResults) {
          const url = item.url || '';
          const title = (item.title || '').trim();
          if (!title || !isSafeHttpUrl(url) || !/https:\/\//i.test(url)) continue;
          const description = stripHtml(item.markdown || item.description || '').slice(0, 6000);
          const company = (() => {
            try { return new URL(url).hostname.replace(/^www\./, '').split('.')[0].replace(/[-_]/g, ' '); }
            catch { return 'Unknown employer'; }
          })();
          // Location is already part of the Firecrawl search query. Search snippets often omit
          // location metadata, so do not reject otherwise relevant results for that reason.
          const searchable = `${title} ${company} ${description}`.toLowerCase();
          const queryTerms = query.split(/\s+/).filter((term) => term.length > 2);
          if (queryTerms.length && !queryTerms.some((term) => searchable.includes(term))) continue;
          const scam = analyzeJobScamRisk({ title, companyName: company, description, applyUrl: url });
          discovered.push({
            external_id: url,
            source_name: 'Firecrawl',
            company_name: company,
            company_logo: null,
            company_type: 'other',
            title: title.slice(0, 240),
            description,
            location: options.location || 'See employer listing',
            work_mode: inferWorkMode(options.location || ''),
            employment_type: inferEmploymentType(title),
            experience_level: inferExperienceLevel(title, description),
            salary_min: null,
            salary_max: null,
            salary_currency: null,
            graduation_batch: inferGraduationBatch(description),
            skills: extractSkillsFromText(`${title} ${description}`).slice(0, 12),
            apply_url: url,
            official_portal: false,
            ats_platform: 'custom',
            posted_at: new Date().toISOString(),
            deadline_at: null,
            scam_risk_score: scam.score,
            scam_warnings: [...scam.warnings, 'Aggregated search result — verify employer and vacancy on the destination site.'],
            is_active: true,
          });
          if (discovered.filter(j => j.source_name === 'Firecrawl').length >= limit) break;
        }
      }
    } catch (err) {
      errors.push(`Firecrawl unavailable: ${err instanceof Error ? err.message : 'network error'}`);
    }
  } else {
    errors.push('Firecrawl skipped: FIRECRAWL_API_KEY is not configured.');
  }

  // Optional strictly-labeled test portal entry for safe Playwright E2E testing (never in production)
  if (options.includeMockPortal && config.playwright.enableMockPortal && config.nodeEnv !== 'production') {
    discovered.push({
      external_id: 'mock-swe-portal-v1',
      source_name: 'Mock Career Portal',
      company_name: 'JobPilot Test Sandbox (Mock Portal)',
      company_logo: null,
      company_type: 'other',
      title: 'Software Engineer Intern (Local E2E Test Portal)',
      description: 'TEST ONLY: Local mock career portal provided strictly to test Playwright form filling, resume upload, CAPTCHA pause/resume, and confirmation verification without submitting to real employers.',
      location: 'Remote, India',
      work_mode: 'remote',
      employment_type: 'internship',
      experience_level: 'fresher',
      salary_min: null,
      salary_max: null,
      salary_currency: null,
      graduation_batch: [],
      skills: ['javascript', 'typescript', 'react', 'node.js', 'sql'],
      apply_url: `${config.apiBaseUrl}/api/mock-portal/apply`,
      official_portal: false,
      ats_platform: 'mock',
      posted_at: new Date().toISOString(),
      deadline_at: null,
      scam_risk_score: 0,
      scam_warnings: ['Test sandbox portal — not a real employer vacancy.'],
      is_active: true,
    });
  }

  const savedJobs: JobRecord[] = [];
  for (const job of discovered) {
    try {
      const saved = await dbStore.upsert<JobRecord & Record<string, unknown>>(
        'jobs',
        job as unknown as Record<string, unknown>,
        ['source_name', 'external_id']
      );
      savedJobs.push(saved);
    } catch {
      // Skip duplicate or DB error for single item
    }
  }

  return {
    fetched: discovered.length,
    saved: savedJobs.length,
    sourcesQueried,
    errors,
    jobs: savedJobs,
  };
}

const GLOBAL_SOURCE_SYNC_INTERVAL_MS = 6 * 60 * 60 * 1000;
const SCHEDULER_CHECK_INTERVAL_MS = 60 * 60 * 1000;
const PUBLIC_SOURCE_NAMES = new Set(['Arbeitnow', 'Remotive', 'Greenhouse', 'Lever', 'Ashby']);
let globalSourceSyncInFlight = false;

/** Returns true when a public feed has never synced or its last successful sync is stale. */
export function isSourceSyncDue(
  lastSyncedAt: string | null | undefined,
  now = Date.now(),
  intervalMs = GLOBAL_SOURCE_SYNC_INTERVAL_MS
): boolean {
  if (!lastSyncedAt) return true;
  const lastSynced = new Date(lastSyncedAt).getTime();
  return !Number.isFinite(lastSynced) || now - lastSynced >= intervalMs;
}

async function runGlobalSourceSync(): Promise<void> {
  if (globalSourceSyncInFlight) return;
  globalSourceSyncInFlight = true;
  try {
    const sources = await dbStore.list<{ name: string; last_synced_at?: string | null } & Record<string, unknown>>('job_sources');
    const publicSources = sources.filter((source) => PUBLIC_SOURCE_NAMES.has(source.name));
    const syncDue = publicSources.length === 0 || publicSources.some((source) => isSourceSyncDue(source.last_synced_at));
    if (!syncDue) return;

    console.info('[JobDiscovery] Starting global public-source refresh.');
    const result = await discoverJobsFromPublicSources({ limitPerSource: 25 });
    console.info(
      `[JobDiscovery] Global refresh finished: fetched=${result.fetched}, saved=${result.saved}, sources=${result.sourcesQueried.join(', ') || 'none'}.`
    );
    if (result.errors.length > 0) {
      console.warn('[JobDiscovery] Source refresh warnings:', result.errors);
    }
  } catch (err) {
    console.error('[JobDiscovery] Global source refresh failed:', err);
  } finally {
    globalSourceSyncInFlight = false;
  }
}

/**
 * Keeps public ATS feeds fresh even when a user has not created a saved search.
 * User-specific saved searches still honor their daily/weekly/manual schedule.
 */
export function startDiscoveryScheduler(): void {
  void runGlobalSourceSync();

  setInterval(() => {
    void runGlobalSourceSync();
    void runSavedSearchSync();
  }, SCHEDULER_CHECK_INTERVAL_MS).unref();
}

async function runSavedSearchSync(): Promise<void> {
  try {
    const prefs = await dbStore.list<SearchPreferenceRecord & Record<string, unknown>>('search_preferences', { is_active: true });
    const now = Date.now();
    for (const p of prefs) {
      if (p.frequency === 'manual') continue;
      const interval = p.frequency === 'weekly' ? 7 * 86400000 : 86400000;
      const last = p.last_run_at ? new Date(p.last_run_at).getTime() : 0;
      if (now - last < interval) continue;
      const roleQuery = p.roles[0] || '';
      const locQuery = p.locations[0] || '';
      const result = await discoverJobsFromPublicSources({ query: roleQuery, location: locQuery, limitPerSource: 15 });
      if (result.errors.length > 0) {
        console.warn(`[JobDiscovery] Saved search ${p.id} completed with warnings:`, result.errors);
      }
      await dbStore.update('search_preferences', p.id, { last_run_at: new Date().toISOString() });
    }
  } catch (err) {
    console.error('[JobDiscovery] Saved-search scheduler failed:', err);
  }
}
