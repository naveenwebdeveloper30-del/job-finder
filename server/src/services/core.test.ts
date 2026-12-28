import { describe, expect, it } from 'vitest';
import { analyzeJobScamRisk } from './scamDetector.js';
import { buildOpenAIRequest, buildOpenRouterRequest } from './aiEngine.js';
import { isDuplicateApplicationStatus, isInterruptedSessionStatus, isUserOwnedResumePath } from './playwrightAgent.js';
import { extractFirecrawlWebResults, isSourceSyncDue } from './jobDiscovery.js';
import { evaluateJobMatch } from './eligibilityEngine.js';
import { analyzeResumeText } from './resumeParser.js';
import { classifyJobEmail } from './emailSync.js';
import { csvEscape, isUrlAllowedForBrowser, signOAuthState, verifyOAuthState } from '../utils/crypto.js';
import type { CandidateProfile, JobRecord, SkillItem } from '../types.js';

describe('scamDetector', () => {
  it('flags upfront registration fees and Telegram-only instructions', () => {
    const result = analyzeJobScamRisk({
      title: 'Remote Data Entry',
      companyName: 'QuickCash',
      description: 'Guaranteed job! Pay a registration fee and DM on Telegram only.',
      applyUrl: 'http://bit.ly/fake-form',
    });
    expect(result.score).toBeGreaterThanOrEqual(60);
    expect(result.warnings.length).toBeGreaterThanOrEqual(2);
  });

  it('gives low risk to official HTTPS career portals with clean descriptions', () => {
    const result = analyzeJobScamRisk({
      title: 'Software Engineer',
      companyName: 'GitLab',
      description: 'Build reliable distributed systems with TypeScript, Go, and PostgreSQL.',
      applyUrl: 'https://boards.greenhouse.io/gitlab/jobs/12345',
    });
    expect(result.score).toBe(0);
    expect(result.warnings).toHaveLength(0);
  });
});

describe('eligibilityEngine', () => {
  const baseJob: JobRecord = {
    id: 'job-1',
    external_id: 'ext-1',
    source_name: 'Greenhouse',
    company_name: 'Example Corp',
    company_logo: null,
    company_type: 'mnc',
    title: 'Software Engineer',
    description: 'React, TypeScript, Node.js, PostgreSQL',
    location: 'Remote',
    work_mode: 'remote',
    employment_type: 'full_time',
    experience_level: 'fresher',
    salary_min: null,
    salary_max: null,
    salary_currency: null,
    graduation_batch: ['2026'],
    skills: ['react', 'typescript', 'node.js', 'postgresql'],
    apply_url: 'https://example.com/apply',
    official_portal: true,
    ats_platform: 'greenhouse',
    posted_at: new Date().toISOString(),
    deadline_at: null,
    scam_risk_score: 0,
    scam_warnings: [],
    is_active: true,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  };

  const baseProfile: CandidateProfile = {
    id: 'cp-1',
    user_id: 'u-1',
    full_name: 'Test Candidate',
    email: 'test@example.com',
    phone: '+1 555 0100',
    current_location: 'Bengaluru',
    preferred_locations: ['Bengaluru'],
    headline: 'CS Graduate',
    summary: null,
    graduation_year: 2026,
    cgpa: 8.5,
    percentage: null,
    github_url: null,
    linkedin_url: null,
    portfolio_url: null,
    expected_salary_min: null,
    expected_salary_max: null,
    salary_currency: 'USD',
    preferred_roles: ['Software Engineer'],
    certifications: [],
    projects: [],
    notice_period_days: 0,
    work_authorization: 'Authorized',
    work_mode_preferences: ['remote', 'hybrid'],
    willing_to_relocate: true,
    internship_available: true,
    active_backlogs: 0,
    years_of_experience: 0,
    updated_at: new Date().toISOString(),
  };

  const skills: SkillItem[] = [
    { id: '1', user_id: 'u-1', name: 'React', category: 'technical', proficiency: 'advanced', years: 1 },
    { id: '2', user_id: 'u-1', name: 'TypeScript', category: 'technical', proficiency: 'intermediate', years: 1 },
    { id: '3', user_id: 'u-1', name: 'Node.js', category: 'technical', proficiency: 'intermediate', years: 1 },
    { id: '4', user_id: 'u-1', name: 'PostgreSQL', category: 'technical', proficiency: 'intermediate', years: 1 },
  ];

  it('classifies strong eligible match as Highly Recommended', () => {
    const match = evaluateJobMatch('u-1', baseJob, baseProfile, skills);
    expect(match.overall_score).toBeGreaterThanOrEqual(80);
    expect(match.classification).toBe('Highly Recommended');
    expect(match.graduation_eligible).toBe(true);
  });

  it('marks mismatched graduation batch as Not Eligible', () => {
    const match = evaluateJobMatch('u-1', { ...baseJob, graduation_batch: ['2024'] }, baseProfile, skills);
    expect(match.classification).toBe('Not Eligible');
    expect(match.graduation_eligible).toBe(false);
  });

  it('rewards a preferred work mode and preferred location', () => {
    const match = evaluateJobMatch('u-1', {
      ...baseJob,
      location: 'Hyderabad, India',
      work_mode: 'hybrid',
      graduation_batch: [],
    }, { ...baseProfile, preferred_locations: ['Hyderabad'], work_mode_preferences: ['hybrid'] }, skills);
    expect(match.location_score).toBe(100);
    expect(match.explanation).toContain('Matches a preferred location');
    expect(match.explanation).toContain('Matches preferred work mode: hybrid');
  });

  it('compares salary only when job and candidate currencies match', () => {
    const job = { ...baseJob, salary_max: 900000, salary_currency: 'INR', graduation_batch: [] };
    const candidate = { ...baseProfile, expected_salary_min: 1000000, salary_currency: 'INR' };
    const mismatch = evaluateJobMatch('u-1', job, candidate, skills);
    expect(mismatch.salary_compatible).toBe(false);
    expect(mismatch.missing_requirements.join(' ')).toContain('INR');

    const otherCurrency = evaluateJobMatch('u-1', job, { ...candidate, salary_currency: 'USD' }, skills);
    expect(otherCurrency.salary_compatible).toBeNull();

    const unknownCurrency = evaluateJobMatch('u-1', { ...job, salary_currency: null }, candidate, skills);
    expect(unknownCurrency.salary_compatible).toBeNull();
  });
});

describe('resumeParser & emailSync & csvEscape', () => {
  it('extracts skills, contact info, and ATS score from resume text', () => {
    const res = analyzeResumeText(`
      Alex Student
      alex@example.com | +1 555-234-5678
      https://github.com/alexstudent | https://linkedin.com/in/alexstudent
      Education: B.Tech Computer Science, 2026
      Skills: TypeScript, React, Node.js, PostgreSQL, Docker, AWS, Git, Communication
      Experience: Software Engineer Intern — improved API latency by 35%
      Projects: Built a real-time dashboard serving 500+ users
    `);
    expect(res.extractedEmail).toBe('alex@example.com');
    expect(res.technicalSkills).toContain('typescript');
    expect(res.atsScore).toBeGreaterThan(70);
  });

  it('classifies interview and offer emails accurately', () => {
    expect(classifyJobEmail('Interview Invitation — SWE Role', 'We would like to invite you to interview on 2026-12-28').status).toBe('Interview Scheduled');
    expect(classifyJobEmail('Thank you for applying', 'We received your application').status).toBe('Applied');
    expect(classifyJobEmail('Application update', 'Unfortunately, we are not moving forward').status).toBe('Rejected');
  });

  it('neutralizes CSV formula injection', () => {
    expect(csvEscape('=SUM(A1:A10)')).toBe(`"'=SUM(A1:A10)"`);
  });

  it('blocks SSRF private/metadata URLs while allowing HTTPS & local mock portal', () => {
    expect(isUrlAllowedForBrowser('http://169.254.169.254/latest/meta-data/')).toBe(false);
    expect(isUrlAllowedForBrowser('http://127.0.0.1:4000/api/admin/overview')).toBe(false);
    expect(isUrlAllowedForBrowser('http://10.0.0.5/internal')).toBe(false);
    expect(isUrlAllowedForBrowser('file:///etc/passwd')).toBe(false);
    expect(isUrlAllowedForBrowser('https://boards.greenhouse.io/gitlab/jobs/123')).toBe(true);
    expect(isUrlAllowedForBrowser('http://localhost:4000/api/mock-portal/apply')).toBe(true);
  });

  it('signs and verifies HMAC OAuth state tokens securely', () => {
    const state = signOAuthState('user-123');
    expect(verifyOAuthState(state)).toBe('user-123');
    expect(verifyOAuthState(`${state}tampered`)).toBeNull();
  });
});


describe('job discovery scheduler', () => {
  const now = Date.parse('2026-12-28T00:00:00.000Z');

  it('refreshes never-synced public sources immediately', () => {
    expect(isSourceSyncDue(null, now)).toBe(true);
    expect(isSourceSyncDue(undefined, now)).toBe(true);
  });

  it('does not refresh a recently successful source', () => {
    expect(isSourceSyncDue('2026-12-27T23:00:00.000Z', now)).toBe(false);
  });

  it('refreshes a source after the six-hour freshness window', () => {
    expect(isSourceSyncDue('2026-12-27T17:59:59.000Z', now)).toBe(true);
  });

  it('treats invalid timestamps as stale', () => {
    expect(isSourceSyncDue('not-a-date', now)).toBe(true);
  });
});


describe('Firecrawl v2 search response parsing', () => {
  it('reads web results from the v2 data.web response shape', () => {
    const results = extractFirecrawlWebResults({
      success: true,
      data: { web: [{ title: 'Engineer', url: 'https://example.com/job', description: 'Role' }] },
    });
    expect(results).toHaveLength(1);
    expect(results[0].title).toBe('Engineer');
  });

  it('supports a direct web array and ignores non-array payloads', () => {
    expect(extractFirecrawlWebResults({ web: [{ title: 'Direct result' }] })).toHaveLength(1);
    expect(extractFirecrawlWebResults({ data: { web: { title: 'not an array' } } })).toHaveLength(0);
    expect(extractFirecrawlWebResults(null)).toHaveLength(0);
  });
});


describe('OpenRouter GPT Astra request payload', () => {
  it('omits unsupported temperature for OpenRouter GPT Astra and keeps chat messages', () => {
    const payload = buildOpenRouterRequest('openai/gpt-6-astra', {
      systemPrompt: 'You are a career assistant.',
      userPrompt: 'Write a short cover letter.',
      temperature: 0.2,
      maxTokens: 300,
    });
    expect(payload.model).toBe('openai/gpt-6-astra');
    expect(payload.max_tokens).toBe(300);
    expect(payload.messages).toHaveLength(2);
    expect('temperature' in payload).toBe(false);
  });
});


describe('OpenAI request payload', () => {
  it('preserves temperature for OpenAI chat completions', () => {
    const payload = buildOpenAIRequest('gpt-4o-mini', {
      systemPrompt: 'You are a career assistant.',
      userPrompt: 'Write a short cover letter.',
      temperature: 0.2,
      maxTokens: 300,
    });
    expect(payload.model).toBe('gpt-4o-mini');
    expect(payload.temperature).toBe(0.2);
    expect(payload.max_tokens).toBe(300);
  });
});


describe('agent session restart recovery', () => {
  it('recognizes sessions whose browser handles cannot survive a process restart', () => {
    expect(isInterruptedSessionStatus('running')).toBe(true);
    expect(isInterruptedSessionStatus('paused_user')).toBe(true);
    expect(isInterruptedSessionStatus('paused_approval')).toBe(true);
    expect(isInterruptedSessionStatus('paused_verification')).toBe(true);
  });

  it('keeps terminal sessions unchanged', () => {
    expect(isInterruptedSessionStatus('completed')).toBe(false);
    expect(isInterruptedSessionStatus('failed')).toBe(false);
    expect(isInterruptedSessionStatus('cancelled')).toBe(false);
    expect(isInterruptedSessionStatus('skipped')).toBe(false);
    expect(isInterruptedSessionStatus('idle')).toBe(false);
  });
});


describe('Live Agent application safety gates', () => {
  it('requires a resume path owned by the current user', () => {
    expect(isUserOwnedResumePath('user-1/resume.pdf', 'user-1')).toBe(true);
    expect(isUserOwnedResumePath('user-2/resume.pdf', 'user-1')).toBe(false);
    expect(isUserOwnedResumePath('user-1/../user-2/resume.pdf', 'user-1')).toBe(false);
    expect(isUserOwnedResumePath(null, 'user-1')).toBe(false);
  });

  it('requires legacy local resume files to exist within the user path', () => {
    expect(isUserOwnedResumePath('/tmp/uploads/user-1/resume.pdf', 'user-1', () => true)).toBe(true);
    expect(isUserOwnedResumePath('/tmp/uploads/user-1/resume.pdf', 'user-1', () => false)).toBe(false);
    expect(isUserOwnedResumePath('/tmp/uploads/user-2/resume.pdf', 'user-1', () => true)).toBe(false);
  });

  it('blocks retry while an earlier application is unresolved or already submitted', () => {
    expect(isDuplicateApplicationStatus('In Progress')).toBe(true);
    expect(isDuplicateApplicationStatus('Verification Required')).toBe(true);
    expect(isDuplicateApplicationStatus('Pending Approval')).toBe(true);
    expect(isDuplicateApplicationStatus('Applied')).toBe(true);
    expect(isDuplicateApplicationStatus('Saved')).toBe(false);
    expect(isDuplicateApplicationStatus('Failed')).toBe(false);
  });
});
