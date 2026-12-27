import { useEffect, useState, type ChangeEvent } from 'react';
import { Upload, FileText, CheckCircle2, Sparkles, Trash2, Download } from 'lucide-react';
import { toast } from 'sonner';
import { apiDownload, apiRequest } from '../lib/api';
import { Button, Card, Badge, Progress, EmptyState } from '../components/ui/primitives';
import type { JobItem } from '../types';

interface ResumeRow {
  id: string;
  file_name: string;
  ats_score: number | null;
  ats_feedback: { strengths?: string[]; improvements?: string[]; missingSections?: string[]; disclaimer?: string };
  parsed_data: { technicalSkills?: string[]; softSkills?: string[]; extractedEmail?: string };
  created_at: string;\n  is_primary?: boolean;
}

interface ResumeVersion {
  id: string;
  resume_id: string;
  version_name: string;
  tailored_summary: string;
  highlighted_skills: string[];
  missing_keywords: string[];
  cover_letter: string;
  user_approved: boolean;
}

export function ResumeBuilderPage() {
  const [resumes, setResumes] = useState<ResumeRow[]>([]);
  const [versions, setVersions] = useState<ResumeVersion[]>([]);
  const [jobs, setJobs] = useState<JobItem[]>([]);
  const [selectedJobId, setSelectedJobId] = useState('');
  const [uploading, setUploading] = useState(false);
  const [tailoring, setTailoring] = useState(false);
  const [importingResumeId, setImportingResumeId] = useState<string | null>(null);

  const load = async () => {
    const [r, j] = await Promise.all([
      apiRequest<{ resumes: ResumeRow[]; versions: ResumeVersion[] }>('/api/resumes'),
      apiRequest<{ jobs: JobItem[] }>('/api/jobs'),
    ]);
    setResumes(r.resumes);
    setVersions(r.versions);
    setJobs(j.jobs);
    if (!selectedJobId && j.jobs[0]) setSelectedJobId(j.jobs[0].id);
  };

  useEffect(() => {
    void load();
  }, []);

  const handleUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    try {
      const form = new FormData();
      form.append('resume', file);
      form.append('importSkills', 'false');
      await apiRequest('/api/resumes/upload', { method: 'POST', body: form });
      toast.success('Resume parsed and ATS analyzed. Review detected skills before adding them to your profile.');
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Upload failed');
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  };

  const importDetectedSkills = async (resumeId: string) => {
    setImportingResumeId(resumeId);
    try {
      const result = await apiRequest<{ imported: number }>(`/api/resumes/${resumeId}/import-skills`, { method: 'POST' });
      toast.success(`${result.imported} detected skills added to your profile.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not import detected skills');
    } finally {
      setImportingResumeId(null);
    }
  };

  const handleTailor = async (resumeId: string) => {
    if (!selectedJobId) return toast.error('Select a target job first');
    setTailoring(true);
    try {
      await apiRequest(`/api/resumes/${resumeId}/tailor`, {
        method: 'POST',
        body: JSON.stringify({ jobId: selectedJobId }),
      });
      toast.success('Tailored version & cover letter created for your review');
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Tailoring failed');
    } finally {
      setTailoring(false);
    }
  };

  const approveVersion = async (versionId: string) => {
    await apiRequest(`/api/resumes/versions/${versionId}/approve`, { method: 'POST' });
    toast.success('Tailored resume version approved');
    await load();
  };

  const downloadResume = async (resume: ResumeRow) => {
    try {
      await apiDownload(`/api/resumes/${resume.id}/download`, resume.file_name || 'resume.pdf');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Resume download failed. Please upload the original file again.');
    }
  };

  const deleteResume = async (id: string) => {
    await apiRequest(`/api/resumes/${id}`, { method: 'DELETE' });
    await load();
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">AI Resume Analyzer & Builder</h1>
          <p className="text-sm text-muted-foreground">Upload PDF or DOCX resumes to compute estimated ATS scores and generate truthful tailored versions.</p>
        </div>
        <label className="cursor-pointer">
          <input type="file" accept=".pdf,.docx,.txt" className="hidden" onChange={handleUpload} />
          <span className="inline-flex h-10 items-center gap-2 rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground shadow-sm hover:bg-primary/90">
            <Upload className="h-4 w-4" /> {uploading ? 'Analyzing...' : 'Upload PDF / DOCX'}
          </span>
        </label>
      </div>

      {resumes.length === 0 ? (
        <EmptyState
          icon={<FileText className="h-6 w-6" />}
          title="No resumes uploaded yet"
          description="Upload your PDF or DOCX resume to extract skills, education, projects, and generate an estimated ATS compatibility report."
        />
      ) : (
        <div className="space-y-4">
          {resumes.map((r) => (
            <Card key={r.id} className="p-6">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="flex-1">
                  <div className="flex items-center gap-2">
                    <FileText className="h-5 w-5 text-primary" />
                    <h3 className="font-semibold">{r.file_name}</h3>
                    {r.is_primary && <Badge variant="success">Primary</Badge>}
                    <Badge variant={(r.ats_score || 0) >= 75 ? 'success' : 'warning'}>
                      Est. ATS Score: {r.ats_score ?? 0}/100
                    </Badge>
                  </div>
                  <Progress value={r.ats_score || 0} className="mt-3 max-w-md" />
                  <p className="mt-2 text-[11px] text-muted-foreground">{r.ats_feedback?.disclaimer}</p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={selectedJobId}
                    onChange={(e) => setSelectedJobId(e.target.value)}
                    className="h-9 max-w-[240px] rounded-lg border border-input bg-background px-2 text-xs"
                  >
                    <option value="">Select target job...</option>
                    {jobs.map((j) => (
                      <option key={j.id} value={j.id}>{j.company_name} — {j.title}</option>
                    ))}
                  </select>
                  <Button size="sm" variant="outline" onClick={() => downloadResume(r)}>
                    <Download className="h-3.5 w-3.5" /> Download
                  </Button>
                  <Button size="sm" onClick={() => handleTailor(r.id)} disabled={tailoring || !selectedJobId}>
                    <Sparkles className="h-3.5 w-3.5" /> Tailor & Cover Letter
                  </Button>
                  <Button variant="ghost" size="icon" onClick={() => deleteResume(r.id)}>
                    <Trash2 className="h-4 w-4 text-rose-500" />
                  </Button>
                </div>
              </div>

              <div className="mt-4 grid gap-4 md:grid-cols-2">
                <div>
                  <p className="text-xs font-semibold text-emerald-500">Detected Skills</p>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {[...(r.parsed_data?.technicalSkills || []), ...(r.parsed_data?.softSkills || [])].map((s) => <Badge key={s} variant="secondary">{s}</Badge>)}
                  </div>
                  <p className="mt-2 text-[11px] text-muted-foreground">Detected skills are suggestions. Review the list above before importing them.</p>
                  <Button
                    size="sm"
                    variant="outline"
                    className="mt-2"
                    onClick={() => importDetectedSkills(r.id)}
                    disabled={importingResumeId === r.id || (!r.parsed_data?.technicalSkills?.length && !r.parsed_data?.softSkills?.length)}
                  >
                    {importingResumeId === r.id ? 'Importing...' : 'Confirm & Import Skills'}
                  </Button>
                </div>
                <div>
                  <p className="text-xs font-semibold text-amber-500">Suggested Improvements</p>
                  <ul className="mt-2 list-disc space-y-1 pl-4 text-xs text-muted-foreground">
                    {(r.ats_feedback?.improvements || []).map((imp, idx) => <li key={idx}>{imp}</li>)}
                  </ul>
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}

      {versions.length > 0 && (
        <div className="space-y-4">
          <h2 className="text-lg font-bold">Tailored Versions & Cover Letters</h2>
          {versions.map((v) => (
            <Card key={v.id} className="p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-semibold text-sm">{v.version_name}</h3>
                {v.user_approved ? (
                  <Badge variant="success"><CheckCircle2 className="h-3 w-3" /> Approved</Badge>
                ) : (
                  <Button size="sm" onClick={() => approveVersion(v.id)}>Approve Version</Button>
                )}
              </div>
              <p className="mt-3 text-xs font-semibold text-muted-foreground">Tailored Summary (Verified Facts Only)</p>
              <p className="mt-1 text-sm">{v.tailored_summary}</p>
              {v.missing_keywords.length > 0 && (
                <p className="mt-2 text-xs text-amber-500">Missing keywords: {v.missing_keywords.join(', ')}</p>
              )}
              <p className="mt-4 text-xs font-semibold text-muted-foreground">Generated Cover Letter</p>
              <pre className="mt-1 whitespace-pre-wrap rounded-lg bg-secondary/40 p-3 font-sans text-xs leading-relaxed">
                {v.cover_letter}
              </pre>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
