import type {
  CandidateProfile,
  JobMatchRecord,
  JobRecord,
  MatchClassification,
  SkillItem,
} from '../types.js';
import { v4 as uuidv4 } from 'uuid';

function normalizeSkill(s: string): string {
  return s.toLowerCase().trim().replace(/[^a-z0-9+#.]/g, '');
}

const KNOWN_SKILLS = [
  'javascript', 'typescript', 'react', 'next.js', 'node.js', 'express', 'python', 'django', 'flask', 'fastapi',
  'java', 'spring boot', 'c++', 'c#', '.net', 'go', 'rust', 'sql', 'postgresql', 'mysql', 'mongodb', 'redis',
  'docker', 'kubernetes', 'aws', 'azure', 'gcp', 'git', 'graphql', 'rest', 'tailwind', 'html', 'css',
  'machine learning', 'deep learning', 'tensorflow', 'pytorch', 'pandas', 'numpy', 'nlp', 'llm', 'playwright',
  'cypress', 'jest', 'vitest', 'ci/cd', 'terraform', 'linux', 'spark', 'kafka', 'airflow', 'power bi', 'tableau',
  'figma', 'agile', 'scrum', 'communication', 'leadership', 'problem solving',
];

export function extractSkillsFromText(text: string): string[] {
  const lower = (text || '').toLowerCase();
  const found = new Set<string>();
  for (const skill of KNOWN_SKILLS) {
    const escaped = skill.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(`(^|[^a-z0-9])${escaped}([^a-z0-9]|$)`, 'i');
    if (regex.test(lower)) {
      found.add(skill);
    }
  }
  return Array.from(found);
}

export function evaluateJobMatch(
  userId: string,
  job: JobRecord,
  profile: CandidateProfile | null,
  skills: SkillItem[]
): JobMatchRecord {
  const jobSkills = job.skills.length > 0 ? job.skills : extractSkillsFromText(`${job.title} ${job.description}`);
  const candidateSkills = new Set(skills.map((s) => normalizeSkill(s.name)));

  const matchedSkills: string[] = [];
  const missingRequirements: string[] = [];

  for (const s of jobSkills) {
    if (candidateSkills.has(normalizeSkill(s))) {
      matchedSkills.push(s);
    } else {
      missingRequirements.push(s);
    }
  }

  const skillsScore =
    jobSkills.length === 0
      ? candidateSkills.size > 0 ? 60 : 40
      : Math.round((matchedSkills.length / jobSkills.length) * 100);

  // Education & graduation eligibility check
  let educationScore = 70;
  let graduationEligible: boolean | null = true;
  if (job.graduation_batch.length > 0) {
    if (!profile?.graduation_year) {
      graduationEligible = null;
      educationScore = 50;
      missingRequirements.push(`Graduation year not set (job mentions batch: ${job.graduation_batch.join(', ')})`);
    } else if (job.graduation_batch.includes(String(profile.graduation_year))) {
      graduationEligible = true;
      educationScore = 100;
    } else {
      graduationEligible = false;
      educationScore = 20;
      missingRequirements.push(`Graduation batch mismatch (expected ${job.graduation_batch.join('/')}, profile: ${profile.graduation_year})`);
    }
  }

  // Experience match
  const yoe = profile?.years_of_experience ?? 0;
  let experienceScore = 75;
  if (job.experience_level === 'fresher' || job.experience_level === 'entry') {
    experienceScore = yoe <= 2.5 ? 95 : 70;
  } else if (job.experience_level === 'mid') {
    experienceScore = yoe >= 2 && yoe <= 6 ? 95 : yoe < 2 ? 50 : 80;
  } else if (job.experience_level === 'senior' || job.experience_level === 'lead') {
    experienceScore = yoe >= 5 ? 95 : yoe >= 3 ? 60 : 30;
    if (yoe < 3) missingRequirements.push(`Senior-level role (${job.experience_level}); profile lists ${yoe} yrs experience`);
  }

  // Location & work mode match
  let locationScore = 75;
  const preferredModes = profile?.work_mode_preferences || ['remote', 'hybrid', 'onsite'];
  const preferredLocations = (profile?.preferred_locations || []).map((l) => l.toLowerCase());
  const jobLoc = (job.location || '').toLowerCase();

  const modeMatches = preferredModes.includes(job.work_mode);
  const locationMatches = preferredLocations.some((l) => jobLoc.includes(l));
  if (locationMatches && modeMatches) {
    locationScore = 100;
  } else if (locationMatches || modeMatches) {
    locationScore = 88;
  } else if (profile?.willing_to_relocate && job.work_mode !== 'remote') {
    locationScore = 78;
  } else if (preferredLocations.length > 0 || preferredModes.length > 0) {
    locationScore = 45;
  }

  // Compare salary only when both sides use the same currency; never compare unlike currencies.
  let salaryCompatible: boolean | null = null;
  const candidateCurrency = (profile?.salary_currency || 'INR').toUpperCase();
  const jobCurrency = (job.salary_currency || '').toUpperCase();
  if (job.salary_max != null && profile?.expected_salary_min != null
    && (!jobCurrency || jobCurrency === candidateCurrency)) {
    salaryCompatible = job.salary_max >= profile.expected_salary_min;
    if (!salaryCompatible) {
      missingRequirements.push(`Salary range is below the expected minimum (${profile.expected_salary_min} ${candidateCurrency})`);
    }
  }

  const overallScore = Math.round(
    skillsScore * 0.45 + experienceScore * 0.2 + educationScore * 0.15 + locationScore * 0.2
  );

  let classification: MatchClassification;
  if (graduationEligible === false || (job.experience_level === 'senior' && yoe < 1 && overallScore < 45)) {
    classification = 'Not Eligible';
  } else if (graduationEligible === null || !profile) {
    classification = 'Eligibility Uncertain';
  } else if (overallScore >= 80) {
    classification = 'Highly Recommended';
  } else if (overallScore >= 60) {
    classification = 'Good Match';
  } else if (overallScore >= 40) {
    classification = 'Partial Match';
  } else {
    classification = 'Eligibility Uncertain';
  }

  const explanationParts: string[] = [];
  if (matchedSkills.length > 0) explanationParts.push(`Matched ${matchedSkills.length}/${Math.max(jobSkills.length, matchedSkills.length)} skills (${matchedSkills.slice(0, 5).join(', ')})`);
  if (modeMatches) explanationParts.push(`Matches preferred work mode: ${job.work_mode}`);
  if (locationMatches) explanationParts.push('Matches a preferred location');
  if (salaryCompatible === true) explanationParts.push('Salary range meets your expected minimum');
  if (salaryCompatible === false) explanationParts.push('Salary range is below your expected minimum');
  if (graduationEligible === false) explanationParts.push('Graduation batch does not match');
  if (graduationEligible === null) explanationParts.push('Complete graduation year in profile to verify eligibility');
  if (job.scam_risk_score >= 40) explanationParts.push('Warning: review scam detection alerts before applying');

  return {
    id: uuidv4(),
    user_id: userId,
    job_id: job.id,
    overall_score: overallScore,
    skills_score: skillsScore,
    education_score: educationScore,
    experience_score: experienceScore,
    location_score: locationScore,
    graduation_eligible: graduationEligible,
    salary_compatible: salaryCompatible,
    missing_requirements: missingRequirements.slice(0, 8),
    matched_skills: matchedSkills.slice(0, 15),
    explanation: explanationParts.join('. ') || 'Match computed from available job description and candidate profile.',
    classification,
    computed_at: new Date().toISOString(),
  };
}
