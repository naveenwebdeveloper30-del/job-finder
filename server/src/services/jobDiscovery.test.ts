import { describe, expect, it } from 'vitest';
import { mapAshbyPublicJob, type AshbyBoard, type AshbyPublicJob } from './jobDiscovery.js';

const board: AshbyBoard = { slug: 'openai', name: 'OpenAI', companyType: 'startup' };

describe('Ashby public job feed mapping', () => {
  it('maps public listed postings to official job records', () => {
    const job: AshbyPublicJob = {
      id: 'posting-123',
      title: 'Software Engineer Intern',
      department: 'Engineering',
      team: 'Platform',
      employmentType: 'Intern',
      location: 'San Francisco, CA',
      isListed: true,
      isRemote: true,
      workplaceType: 'Hybrid',
      publishedAt: '2026-11-05T02:20:02.702Z',
      jobUrl: 'https://jobs.ashbyhq.com/openai/posting-123',
      applyUrl: 'https://jobs.ashbyhq.com/openai/posting-123/application',
      descriptionPlain: 'Build reliable APIs using TypeScript and PostgreSQL.',
    };
    const result = mapAshbyPublicJob(board, job);
    expect(result).not.toBeNull();
    expect(result?.source_name).toBe('Ashby');
    expect(result?.ats_platform).toBe('ashby');
    expect(result?.company_name).toBe('OpenAI');
    expect(result?.employment_type).toBe('internship');
    expect(result?.work_mode).toBe('hybrid');
    expect(result?.apply_url).toBe(job.applyUrl);
    expect(result?.external_id).toBe('ashby-openai-posting-123');
  });

  it('ignores unlisted postings and unsafe application URLs', () => {
    expect(mapAshbyPublicJob(board, {
      id: 'hidden',
      title: 'Hidden Job',
      isListed: false,
      jobUrl: 'https://jobs.ashbyhq.com/openai/hidden',
    })).toBeNull();

    expect(mapAshbyPublicJob(board, {
      id: 'unsafe',
      title: 'Unsafe Job',
      isListed: true,
      applyUrl: 'javascript:alert(1)',
    })).toBeNull();
  });

  it('uses jobUrl when applyUrl is omitted and tolerates an invalid published date', () => {
    const result = mapAshbyPublicJob(board, {
      id: 'posting-456',
      title: 'Backend Engineer',
      isListed: true,
      jobUrl: 'https://jobs.ashbyhq.com/openai/posting-456',
      publishedAt: 'not-a-date',
    });
    expect(result).not.toBeNull();
    expect(result?.apply_url).toBe('https://jobs.ashbyhq.com/openai/posting-456');
    expect(Number.isNaN(Date.parse(result!.posted_at))).toBe(false);
  });
});
