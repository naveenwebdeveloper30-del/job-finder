import { Router } from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { v4 as uuidv4 } from 'uuid';
import multer from 'multer';
import { z } from 'zod';
import { dbStore } from '../db/store.js';
import { requireAuth } from '../middleware/auth.js';
import {
  analyzeResumeText,
  extractTextFromResumeBuffer,
  generateTailoredResumeAndCoverLetter,
} from '../services/resumeParser.js';
import type { CandidateProfile, JobRecord, ResumeRecord, SkillItem } from '../types.js';
import { getSupabaseAdmin } from '../db/supabase.js';
import { config } from '../config.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const UPLOADS_ROOT = path.resolve(__dirname, '../../uploads');

function hasValidResumeSignature(file: Express.Multer.File): boolean {
  const ext = path.extname(file.originalname).toLowerCase();
  if (ext === '.pdf') return file.buffer.subarray(0, 5).toString('ascii') === '%PDF-';
  if (ext === '.docx') return file.buffer.length >= 4 && file.buffer[0] === 0x50 && file.buffer[1] === 0x4b;
  if (ext === '.txt') return !file.buffer.includes(0);
  return false;
}

export const resumesRouter = Router();
resumesRouter.use(requireAuth);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 8 * 1024 * 1024 }, // 8 MB max
  fileFilter(_req, file, cb) {
    const ext = path.extname(file.originalname).toLowerCase();
    const expectedMime: Record<string, string> = {
      '.pdf': 'application/pdf',
      '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      '.txt': 'text/plain',
    };
    if (!expectedMime[ext] || file.mimetype !== expectedMime[ext]) {
      cb(new Error('Resume extension and MIME type must match PDF, DOCX, or TXT.'));
      return;
    }
    cb(null, true);
  },
});

resumesRouter.get('/', async (req, res, next) => {
  try {
    const [resumes, versions] = await Promise.all([
      dbStore.list('resumes', { user_id: req.user!.id }, { column: 'created_at', ascending: false }),
      dbStore.list('resume_versions', { user_id: req.user!.id }, { column: 'created_at', ascending: false }),
    ]);
    res.json({ resumes, versions });
  } catch (err) {
    next(err);
  }
});

resumesRouter.post('/upload', upload.single('resume'), async (req, res, next) => {
  try {
    if (!req.file) {
      res.status(400).json({ error: 'Please attach a PDF, DOCX, or TXT file in the "resume" field.' });
      return;
    }
    if (!hasValidResumeSignature(req.file)) {
      res.status(415).json({ error: 'The uploaded file content does not match a supported PDF, DOCX, or TXT format.' });
      return;
    }

    const rawText = await extractTextFromResumeBuffer(req.file.buffer, req.file.mimetype, req.file.originalname);
    if (!rawText.trim()) {
      res.status(422).json({ error: 'No readable text found. Please upload a text-based PDF or DOCX (not a scanned image).'});
      return;
    }
    const analysis = analyzeResumeText(rawText);

    // Read existing records before writing any file so a DB read failure cannot orphan an object.
    const existing = await dbStore.list('resumes', { user_id: req.user!.id });

    // Private cloud storage in production; local disk is development-only.
    const safeUserDir = req.user!.id.replace(/[^a-zA-Z0-9_-]/g, '');
    const ext = (path.extname(req.file.originalname) || '.pdf').toLowerCase().replace(/[^.a-z0-9]/g, '');
    const storedFileName = `${uuidv4()}${ext}`;
    const storagePath = `${safeUserDir}/${storedFileName}`;
    const storage = getSupabaseAdmin();
    let localStoragePath: string | null = null;
    if (storage) {
      const { error } = await storage.storage.from('resumes').upload(storagePath, req.file.buffer, {
        contentType: req.file.mimetype,
        cacheControl: '3600',
        upsert: false,
      });
      if (error) throw new Error(`Resume storage upload failed: ${error.message}`);
    } else if (config.nodeEnv === 'production') {
      throw new Error('Private resume storage is not configured. Upload is unavailable until Supabase Storage is configured.');
    } else {
      const userUploadDir = path.join(UPLOADS_ROOT, safeUserDir);
      fs.mkdirSync(userUploadDir, { recursive: true });
      localStoragePath = path.join(userUploadDir, storedFileName);
      fs.writeFileSync(localStoragePath, req.file.buffer);
    }

    let record: ResumeRecord & Record<string, unknown>;
    try {
      record = await dbStore.insert<ResumeRecord & Record<string, unknown>>('resumes', {
      user_id: req.user!.id,
      file_name: req.file.originalname,
      mime_type: req.file.mimetype,
      file_size_bytes: req.file.size,
      storage_path: localStoragePath || storagePath,
      raw_text: rawText.slice(0, 40000),
      parsed_data: {
        extractedEmail: analysis.extractedEmail,
        extractedPhone: analysis.extractedPhone,
        extractedLinkedin: analysis.extractedLinkedin,
        extractedGithub: analysis.extractedGithub,
        extractedPortfolio: analysis.extractedPortfolio,
        technicalSkills: analysis.technicalSkills,
        softSkills: analysis.softSkills,
        educationMentions: analysis.educationMentions,
        experienceMentions: analysis.experienceMentions,
        projectMentions: analysis.projectMentions,
      },
      ats_score: analysis.atsScore,
      ats_feedback: analysis.atsFeedback,
      is_primary: true,
      });
    } catch (insertError) {
      if (storage) await storage.storage.from('resumes').remove([storagePath]);
      if (localStoragePath && fs.existsSync(localStoragePath)) fs.unlinkSync(localStoragePath);
      throw insertError;
    }

    // A newly uploaded resume becomes the active primary resume.
    // Demote older records only after the new file and database row are safely stored.
    for (const previous of existing) {
      if (previous.is_primary) {
        await dbStore.update('resumes', String(previous.id), { is_primary: false });
      }
    }

    // Auto-import newly discovered technical skills if user opts in
    if (req.body?.importSkills === 'true') {
      for (const name of analysis.technicalSkills.slice(0, 20)) {
        await dbStore.upsert('skills', {
          user_id: req.user!.id,
          name,
          category: 'technical',
          proficiency: 'intermediate',
          years: null,
        }, ['user_id', 'name']);
      }
      for (const name of analysis.softSkills.slice(0, 8)) {
        await dbStore.upsert('skills', {
          user_id: req.user!.id,
          name,
          category: 'soft',
          proficiency: 'intermediate',
          years: null,
        }, ['user_id', 'name']);
      }
    }

    await dbStore.logAudit(req.user!.id, 'resume_uploaded', 'resumes', record.id, { fileName: req.file.originalname, atsScore: analysis.atsScore });
    res.status(201).json({ resume: record, analysis });
  } catch (err) {
    next(err);
  }
});

resumesRouter.post('/:id/import-skills', async (req, res, next) => {
  try {
    const resume = await dbStore.findOne<ResumeRecord & Record<string, unknown>>('resumes', {
      id: req.params.id,
      user_id: req.user!.id,
    });
    if (!resume) {
      res.status(404).json({ error: 'Resume not found.' });
      return;
    }
    const parsed = (resume.parsed_data || {}) as { technicalSkills?: unknown; softSkills?: unknown };
    const technicalSkills = Array.isArray(parsed.technicalSkills)
      ? parsed.technicalSkills.filter((value): value is string => typeof value === 'string').slice(0, 20)
      : [];
    const softSkills = Array.isArray(parsed.softSkills)
      ? parsed.softSkills.filter((value): value is string => typeof value === 'string').slice(0, 8)
      : [];
    for (const name of technicalSkills) {
      await dbStore.upsert('skills', {
        user_id: req.user!.id,
        name,
        category: 'technical',
        proficiency: 'intermediate',
        years: null,
      }, ['user_id', 'name']);
    }
    for (const name of softSkills) {
      await dbStore.upsert('skills', {
        user_id: req.user!.id,
        name,
        category: 'soft',
        proficiency: 'intermediate',
        years: null,
      }, ['user_id', 'name']);
    }
    await dbStore.logAudit(req.user!.id, 'resume_skills_imported', 'resumes', resume.id, {
      technicalCount: technicalSkills.length,
      softCount: softSkills.length,
    });
    res.json({ imported: technicalSkills.length + softSkills.length });
  } catch (err) {
    next(err);
  }
});

resumesRouter.get('/:id/download', async (req, res, next) => {
  try {
    const resume = await dbStore.findOne<ResumeRecord & Record<string, unknown>>('resumes', {
      id: req.params.id,
      user_id: req.user!.id,
    });
    if (!resume) {
      res.status(404).json({ error: 'Resume not found.' });
      return;
    }
    if (!resume.storage_path) {
      res.status(410).json({ error: 'This resume has no stored file. Please upload the original PDF or DOCX again.' });
      return;
    }

    const filename = path.basename(resume.file_name || 'resume.pdf').replace(/[\r\n"]/g, '_');
    const storage = getSupabaseAdmin();
    if (path.isAbsolute(resume.storage_path)) {
      const resolved = path.resolve(resume.storage_path);
      const relative = path.relative(UPLOADS_ROOT, resolved);
      if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) {
        res.status(403).json({ error: 'Resume file path is outside the private uploads directory.' });
        return;
      }
      if (!fs.existsSync(resolved)) {
        res.status(410).json({ error: 'This legacy resume file is no longer available on the server. Please upload the original PDF or DOCX again.' });
        return;
      }
      res.download(resolved, filename);
      return;
    }

    const safeUserDir = req.user!.id.replace(/[^a-zA-Z0-9_-]/g, '');
    if (!resume.storage_path.startsWith(`${safeUserDir}/`) || resume.storage_path.includes('..')) {
      res.status(403).json({ error: 'Resume storage path does not belong to this account.' });
      return;
    }
    if (!storage) {
      res.status(503).json({ error: 'Private resume storage is temporarily unavailable.' });
      return;
    }
    const { data, error } = await storage.storage.from('resumes').download(resume.storage_path);
    if (error || !data) {
      res.status(410).json({ error: 'The stored resume file is missing. Please upload the original PDF or DOCX again.' });
      return;
    }
    res.setHeader('Content-Type', resume.mime_type || 'application/octet-stream');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(Buffer.from(await data.arrayBuffer()));
  } catch (err) {
    next(err);
  }
});

resumesRouter.post('/:id/tailor', async (req, res, next) => {
  try {
    const parsed = z.object({ jobId: z.string().min(1) }).parse(req.body);
    const resume = await dbStore.findOne<ResumeRecord & Record<string, unknown>>('resumes', { id: req.params.id, user_id: req.user!.id });
    if (!resume) {
      res.status(404).json({ error: 'Resume not found.' });
      return;
    }
    const job = await dbStore.findOne<JobRecord & Record<string, unknown>>('jobs', { id: parsed.jobId });
    if (!job) {
      res.status(404).json({ error: 'Job not found.' });
      return;
    }
    const profile = await dbStore.findOne<CandidateProfile & Record<string, unknown>>('candidate_profiles', { user_id: req.user!.id });
    const skills = await dbStore.list<SkillItem & Record<string, unknown>>('skills', { user_id: req.user!.id });

    const tailored = await generateTailoredResumeAndCoverLetter({
      profile,
      skills,
      resumeText: resume.raw_text || '',
      job,
    });

    const version = await dbStore.insert('resume_versions', {
      user_id: req.user!.id,
      resume_id: resume.id,
      job_id: job.id,
      version_name: `${job.company_name} — ${job.title}`.slice(0, 120),
      tailored_summary: tailored.tailoredSummary,
      highlighted_skills: tailored.highlightedSkills,
      missing_keywords: tailored.missingKeywords,
      suggestions: tailored.suggestions,
      cover_letter: tailored.coverLetter,
      user_approved: false,
      approved_at: null,
    });

    res.status(201).json({ version });
  } catch (err) {
    next(err);
  }
});

resumesRouter.post('/versions/:versionId/approve', async (req, res, next) => {
  try {
    const existing = await dbStore.findOne('resume_versions', { id: req.params.versionId, user_id: req.user!.id });
    if (!existing) {
      res.status(404).json({ error: 'Resume version not found.' });
      return;
    }
    const updated = await dbStore.update('resume_versions', req.params.versionId, {
      user_approved: true,
      approved_at: new Date().toISOString(),
    });
    res.json({ version: updated });
  } catch (err) {
    next(err);
  }
});

resumesRouter.delete('/:id', async (req, res, next) => {
  try {
    const resume = await dbStore.findOne<ResumeRecord & Record<string, unknown>>('resumes', { id: req.params.id, user_id: req.user!.id });
    if (!resume) {
      res.status(404).json({ error: 'Resume not found.' });
      return;
    }
    const storage = getSupabaseAdmin();
    if (resume.storage_path && !path.isAbsolute(resume.storage_path) && !storage) {
      throw new Error('Private resume storage is unavailable; the resume record was not deleted.');
    }
    if (storage && resume.storage_path && !path.isAbsolute(resume.storage_path)) {
      const { error } = await storage.storage.from('resumes').remove([resume.storage_path]);
      if (error) throw new Error(`Resume storage delete failed: ${error.message}`);
    } else if (resume.storage_path && path.isAbsolute(resume.storage_path)) {
      // Clean up legacy local files created by earlier deployments.
      if (fs.existsSync(resume.storage_path)) fs.unlinkSync(resume.storage_path);
    }
    await dbStore.remove('resumes', { id: req.params.id, user_id: req.user!.id });
    res.json({ deleted: true });
  } catch (err) {
    next(err);
  }
});
