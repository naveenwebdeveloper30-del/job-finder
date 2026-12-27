import { useEffect, useState, type FormEvent } from 'react';
import { Save, Plus, X } from 'lucide-react';
import { toast } from 'sonner';
import { apiRequest } from '../lib/api';
import { Button, Card, Input, Textarea, Badge } from '../components/ui/primitives';

interface CandidateForm {
  full_name: string;
  email: string;
  phone: string;
  current_location: string;
  headline: string;
  summary: string;
  graduation_year: string;
  cgpa: string;
  percentage: string;
  github_url: string;
  linkedin_url: string;
  portfolio_url: string;
  expected_salary_min: string;
  expected_salary_max: string;
  salary_currency: string;
  work_mode_preferences_csv: string;
  notice_period_days: string;
  work_authorization: string;
  years_of_experience: string;
  active_backlogs: string;
  willing_to_relocate: boolean;
  internship_available: boolean;
  preferred_locations_csv: string;
  preferred_roles_csv: string;
}

interface SkillRow { id: string; name: string; category: string }
interface ScreeningRow { id: string; question_pattern: string; answer: string }
interface EducationRow { id: string; institution: string; degree: string; field_of_study: string | null; start_year: number | null; end_year: number | null; grade: string | null; is_current: boolean }
interface ExperienceRow { id: string; company: string; title: string; experience_type: string; location: string | null; start_date: string | null; end_date: string | null; is_current: boolean; description: string | null }

export function ProfilePage() {
  const [form, setForm] = useState<CandidateForm>({
    full_name: '', email: '', phone: '', current_location: '', headline: '', summary: '',
    graduation_year: '', cgpa: '', percentage: '', github_url: '', linkedin_url: '', portfolio_url: '',
    expected_salary_min: '', expected_salary_max: '', salary_currency: 'INR', work_mode_preferences_csv: 'remote, hybrid, onsite', notice_period_days: '', work_authorization: '', years_of_experience: '0',
    active_backlogs: '0', willing_to_relocate: false, internship_available: false,
    preferred_locations_csv: '', preferred_roles_csv: '',
  });
  const [skills, setSkills] = useState<SkillRow[]>([]);
  const [education, setEducation] = useState<EducationRow[]>([]);
  const [experience, setExperience] = useState<ExperienceRow[]>([]);
  const [screening, setScreening] = useState<ScreeningRow[]>([]);
  const [educationForm, setEducationForm] = useState({ institution: '', degree: '', field_of_study: '', start_year: '', end_year: '', grade: '', is_current: false });
  const [experienceForm, setExperienceForm] = useState({ company: '', title: '', experience_type: 'internship', location: '', start_date: '', end_date: '', is_current: false, description: '' });
  const [newSkill, setNewSkill] = useState('');
  const [newQ, setNewQ] = useState('');
  const [newA, setNewA] = useState('');
  const [saving, setSaving] = useState(false);

  const load = async () => {
    const data = await apiRequest<{
      candidate: Record<string, unknown> | null;
      skills: SkillRow[];
      education: EducationRow[];
      experience: ExperienceRow[];
      screeningAnswers: ScreeningRow[];
    }>('/api/profile');
    const c = data.candidate;
    if (c) {
      setForm({
        full_name: String(c.full_name || ''),
        email: String(c.email || ''),
        phone: String(c.phone || ''),
        current_location: String(c.current_location || ''),
        headline: String(c.headline || ''),
        summary: String(c.summary || ''),
        graduation_year: c.graduation_year ? String(c.graduation_year) : '',
        cgpa: c.cgpa ? String(c.cgpa) : '',
        percentage: c.percentage ? String(c.percentage) : '',
        github_url: String(c.github_url || ''),
        linkedin_url: String(c.linkedin_url || ''),
        portfolio_url: String(c.portfolio_url || ''),
        expected_salary_min: c.expected_salary_min != null ? String(c.expected_salary_min) : '',
        expected_salary_max: c.expected_salary_max != null ? String(c.expected_salary_max) : '',
        salary_currency: String(c.salary_currency || 'INR'),
        work_mode_preferences_csv: Array.isArray(c.work_mode_preferences) ? c.work_mode_preferences.join(', ') : 'remote, hybrid, onsite',
        notice_period_days: c.notice_period_days != null ? String(c.notice_period_days) : '',
        work_authorization: String(c.work_authorization || ''),
        years_of_experience: String(c.years_of_experience ?? 0),
        active_backlogs: String(c.active_backlogs ?? 0),
        willing_to_relocate: Boolean(c.willing_to_relocate),
        internship_available: Boolean(c.internship_available),
        preferred_locations_csv: Array.isArray(c.preferred_locations) ? c.preferred_locations.join(', ') : '',
        preferred_roles_csv: Array.isArray(c.preferred_roles) ? c.preferred_roles.join(', ') : '',
      });
    }
    setSkills(data.skills || []);
    setEducation(data.education || []);
    setExperience(data.experience || []);
    setScreening(data.screeningAnswers || []);
  };

  useEffect(() => {
    void load().catch((err) => toast.error(err instanceof Error ? err.message : 'Could not load candidate profile'));
  }, []);

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    const minSalary = form.expected_salary_min === '' ? null : Number(form.expected_salary_min);
    const maxSalary = form.expected_salary_max === '' ? null : Number(form.expected_salary_max);
    if (minSalary !== null && (!Number.isInteger(minSalary) || minSalary < 0)) {
      toast.error('Minimum salary must be a valid non-negative whole number');
      return;
    }
    if (maxSalary !== null && (!Number.isInteger(maxSalary) || maxSalary < 0)) {
      toast.error('Maximum salary must be a valid non-negative whole number');
      return;
    }
    if (minSalary !== null && maxSalary !== null && maxSalary < minSalary) {
      toast.error('Maximum salary cannot be lower than minimum salary');
      return;
    }
    if (form.cgpa !== '' && (Number(form.cgpa) < 0 || Number(form.cgpa) > 10)) {
      toast.error('CGPA must be between 0 and 10');
      return;
    }
    if (form.percentage !== '' && (!Number.isFinite(Number(form.percentage)) || Number(form.percentage) < 0 || Number(form.percentage) > 100)) {
      toast.error('Percentage must be between 0 and 100');
      return;
    }
    const graduationYear = form.graduation_year === '' ? null : Number(form.graduation_year);
    if (graduationYear !== null && (!Number.isInteger(graduationYear) || graduationYear < 1970 || graduationYear > 2035)) {
      toast.error('Enter a valid graduation year');
      return;
    }
    const experienceYears = Number(form.years_of_experience);
    if (!Number.isFinite(experienceYears) || experienceYears < 0 || experienceYears > 60) {
      toast.error('Years of experience must be between 0 and 60');
      return;
    }
    const backlogs = Number(form.active_backlogs);
    if (!Number.isInteger(backlogs) || backlogs < 0 || backlogs > 50) {
      toast.error('Active backlogs must be a whole number from 0 to 50');
      return;
    }
    const noticeDays = form.notice_period_days === '' ? null : Number(form.notice_period_days);
    if (noticeDays !== null && (!Number.isInteger(noticeDays) || noticeDays < 0 || noticeDays > 365)) {
      toast.error('Notice period must be between 0 and 365 days');
      return;
    }
    for (const [label, value] of [['GitHub', form.github_url], ['LinkedIn', form.linkedin_url], ['Portfolio', form.portfolio_url]] as const) {
      if (!value.trim()) continue;
      try {
        const parsed = new URL(value.trim());
        if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') throw new Error('Invalid protocol');
      } catch {
        toast.error(`${label} URL must be a valid http(s) link`);
        return;
      }
    }
    setSaving(true);
    try {
      await apiRequest('/api/profile', {
        method: 'PUT',
        body: JSON.stringify({
          full_name: form.full_name,
          email: form.email,
          phone: form.phone || null,
          current_location: form.current_location || null,
          headline: form.headline || null,
          summary: form.summary || null,
          graduation_year: graduationYear,
          cgpa: form.cgpa ? Number(form.cgpa) : null,
          percentage: form.percentage ? Number(form.percentage) : null,
          github_url: form.github_url || null,
          linkedin_url: form.linkedin_url || null,
          portfolio_url: form.portfolio_url || null,
          expected_salary_min: minSalary,
          expected_salary_max: maxSalary,
          salary_currency: form.salary_currency.trim().toUpperCase() || 'INR',
          work_mode_preferences: form.work_mode_preferences_csv.split(',').map((s) => s.trim().toLowerCase()).filter((s) => ['remote', 'hybrid', 'onsite'].includes(s)),
          notice_period_days: noticeDays,
          work_authorization: form.work_authorization || null,
          years_of_experience: experienceYears,
          active_backlogs: backlogs,
          willing_to_relocate: form.willing_to_relocate,
          internship_available: form.internship_available,
          preferred_locations: form.preferred_locations_csv.split(',').map((s) => s.trim()).filter(Boolean),
          preferred_roles: form.preferred_roles_csv.split(',').map((s) => s.trim()).filter(Boolean),
        }),
      });
      toast.success('Candidate profile saved!');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setSaving(false);
    }
  };

  const addSkill = async () => {
    if (!newSkill.trim()) return;
    try {
      await apiRequest('/api/profile/skills', { method: 'POST', body: JSON.stringify({ name: newSkill.trim() }) });
      setNewSkill('');
      await load();
      toast.success('Skill added');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not add skill');
    }
  };

  const removeSkill = async (id: string) => {
    await apiRequest(`/api/profile/skills/${id}`, { method: 'DELETE' });
    await load();
  };

  const addEducation = async () => {
    if (!educationForm.institution.trim() || !educationForm.degree.trim()) {
      toast.error('Institution and degree are required');
      return;
    }
    const startYear = educationForm.start_year ? Number(educationForm.start_year) : null;
    const endYear = educationForm.end_year ? Number(educationForm.end_year) : null;
    if (startYear !== null && (!Number.isInteger(startYear) || startYear < 1970 || startYear > 2035)) {
      toast.error('Enter a valid education start year');
      return;
    }
    if (endYear !== null && (!Number.isInteger(endYear) || endYear < 1970 || endYear > 2035 || (startYear !== null && endYear < startYear))) {
      toast.error('End year must be valid and cannot be before start year');
      return;
    }
    try {
      await apiRequest('/api/profile/education', {
        method: 'POST',
        body: JSON.stringify({
          ...educationForm,
          institution: educationForm.institution.trim(),
          degree: educationForm.degree.trim(),
          field_of_study: educationForm.field_of_study.trim() || null,
          start_year: startYear,
          end_year: educationForm.is_current ? null : endYear,
          grade: educationForm.grade.trim() || null,
        }),
      });
      setEducationForm({ institution: '', degree: '', field_of_study: '', start_year: '', end_year: '', grade: '', is_current: false });
      await load();
      toast.success('Education added');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not add education');
    }
  };

  const removeEducation = async (id: string) => {
    try {
      await apiRequest(`/api/profile/education/${id}`, { method: 'DELETE' });
      await load();
      toast.success('Education removed');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not remove education');
    }
  };

  const addExperience = async () => {
    if (!experienceForm.company.trim() || !experienceForm.title.trim()) {
      toast.error('Company and role are required');
      return;
    }
    if (experienceForm.start_date && experienceForm.end_date && experienceForm.end_date < experienceForm.start_date) {
      toast.error('Experience end date cannot be before start date');
      return;
    }
    try {
      await apiRequest('/api/profile/experience', {
        method: 'POST',
        body: JSON.stringify({
          ...experienceForm,
          company: experienceForm.company.trim(),
          title: experienceForm.title.trim(),
          location: experienceForm.location.trim() || null,
          start_date: experienceForm.start_date || null,
          end_date: experienceForm.is_current || !experienceForm.end_date ? null : experienceForm.end_date,
          description: experienceForm.description.trim() || null,
        }),
      });
      setExperienceForm({ company: '', title: '', experience_type: 'internship', location: '', start_date: '', end_date: '', is_current: false, description: '' });
      await load();
      toast.success('Experience added');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not add experience');
    }
  };

  const removeExperience = async (id: string) => {
    try {
      await apiRequest(`/api/profile/experience/${id}`, { method: 'DELETE' });
      await load();
      toast.success('Experience removed');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not remove experience');
    }
  };

  const addScreening = async () => {
    if (!newQ.trim() || !newA.trim()) return;
    try {
      await apiRequest('/api/profile/screening-answers', {
        method: 'POST',
        body: JSON.stringify({ question_pattern: newQ.trim(), answer: newA.trim(), confirmed_by_user: true }),
      });
      setNewQ('');
      setNewA('');
      await load();
      toast.success('Confirmed answer saved');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not save answer');
    }
  };

  const field = (label: string, key: keyof CandidateForm, type = 'text', placeholder = '') => (
    <div>
      <label className="mb-1 block text-xs font-medium text-muted-foreground">{label}</label>
      <Input
        type={type}
        value={String(form[key])}
        onChange={(e) => setForm((f) => ({ ...f, [key]: e.target.value }))}
        placeholder={placeholder}
      />
    </div>
  );

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Smart Candidate Profile</h1>
        <p className="text-sm text-muted-foreground">Enter verified details once and reuse across applications. JobPilot AI never invents missing fields.</p>
      </div>

      <form onSubmit={handleSave}>
        <Card className="p-6 space-y-5">
          <div className="grid gap-4 md:grid-cols-3">
            {field('Full Name', 'full_name', 'text', 'Jane Doe')}
            {field('Email', 'email', 'email', 'jane@example.com')}
            {field('Mobile Number', 'phone', 'tel', '+91 9876543210')}
            {field('Current Location', 'current_location', 'text', 'Bengaluru, India')}
            {field('Preferred Locations (comma-sep)', 'preferred_locations_csv', 'text', 'Bengaluru, Hyderabad, Remote')}
            {field('Preferred Roles (comma-sep)', 'preferred_roles_csv', 'text', 'Software Engineer, Frontend')}
            {field('Graduation Year', 'graduation_year', 'number', '2026')}
            {field('CGPA (0–10)', 'cgpa', 'number', '8.5')}
            {field('Percentage (0–100)', 'percentage', 'number', '85')}
            {field('Years of Experience', 'years_of_experience', 'number', '0')}
            {field('Active Backlogs', 'active_backlogs', 'number', '0')}
            {field('Notice Period (days)', 'notice_period_days', 'number', '0')}
            {field('GitHub URL', 'github_url', 'url', 'https://github.com/username')}
            {field('LinkedIn URL', 'linkedin_url', 'url', 'https://linkedin.com/in/username')}
            {field('Portfolio URL', 'portfolio_url', 'url', 'https://yoursite.dev')}
            {field('Expected Min Salary', 'expected_salary_min', 'number', '60000')}
            {field('Expected Max Salary', 'expected_salary_max', 'number', '120000')}
            {field('Salary Currency', 'salary_currency', 'text', 'INR')}
            {field('Work Modes (remote, hybrid, onsite)', 'work_mode_preferences_csv', 'text', 'remote, hybrid')}
            {field('Work Authorization', 'work_authorization', 'text', 'Authorized to work')}
            {field('Headline', 'headline', 'text', 'Full-Stack Developer')}
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-muted-foreground">Professional Summary</label>
            <Textarea value={form.summary} onChange={(e) => setForm((f) => ({ ...f, summary: e.target.value }))} placeholder="Brief factual summary..." />
          </div>

          <div className="flex flex-wrap gap-6 text-sm">
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={form.willing_to_relocate} onChange={(e) => setForm((f) => ({ ...f, willing_to_relocate: e.target.checked }))} />
              Willing to relocate
            </label>
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={form.internship_available} onChange={(e) => setForm((f) => ({ ...f, internship_available: e.target.checked }))} />
              Available for internships
            </label>
          </div>

          <Button type="submit" disabled={saving}><Save className="h-4 w-4" /> {saving ? 'Saving...' : 'Save Candidate Profile'}</Button>
        </Card>
      </form>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card className="p-5 space-y-3">
          <h2 className="text-sm font-semibold">Education</h2>
          <div className="grid gap-2 sm:grid-cols-2">
            <Input value={educationForm.institution} onChange={(e) => setEducationForm((v) => ({ ...v, institution: e.target.value }))} placeholder="Institution / College" />
            <Input value={educationForm.degree} onChange={(e) => setEducationForm((v) => ({ ...v, degree: e.target.value }))} placeholder="Degree (e.g. B.Tech)" />
            <Input value={educationForm.field_of_study} onChange={(e) => setEducationForm((v) => ({ ...v, field_of_study: e.target.value }))} placeholder="Field of study" />
            <Input type="number" min="1970" max="2035" value={educationForm.start_year} onChange={(e) => setEducationForm((v) => ({ ...v, start_year: e.target.value }))} placeholder="Start year" />
            <Input type="number" min="1970" max="2035" value={educationForm.end_year} disabled={educationForm.is_current} onChange={(e) => setEducationForm((v) => ({ ...v, end_year: e.target.value }))} placeholder="End year" />
            <Input value={educationForm.grade} onChange={(e) => setEducationForm((v) => ({ ...v, grade: e.target.value }))} placeholder="Grade / CGPA / Percentage" />
          </div>
          <label className="flex items-center gap-2 text-xs text-muted-foreground"><input type="checkbox" checked={educationForm.is_current} onChange={(e) => setEducationForm((v) => ({ ...v, is_current: e.target.checked, end_year: '' }))} /> Currently studying here</label>
          <Button type="button" onClick={addEducation}><Plus className="h-4 w-4" /> Add Education</Button>
          <div className="space-y-2">
            {education.map((item) => <div key={item.id} className="flex items-start justify-between gap-2 rounded-lg border border-border p-3 text-sm"><div><p className="font-medium">{item.degree} · {item.institution}</p><p className="text-xs text-muted-foreground">{item.field_of_study || 'Field not specified'} · {item.start_year || '—'}–{item.is_current ? 'Present' : item.end_year || '—'}</p></div><button type="button" aria-label="Remove education" onClick={() => removeEducation(item.id)} className="text-muted-foreground hover:text-rose-500"><X className="h-4 w-4" /></button></div>)}
            {!education.length && <p className="text-xs text-muted-foreground">No education added yet.</p>}
          </div>
        </Card>

        <Card className="p-5 space-y-3">
          <h2 className="text-sm font-semibold">Experience & Internships</h2>
          <div className="grid gap-2 sm:grid-cols-2">
            <Input value={experienceForm.company} onChange={(e) => setExperienceForm((v) => ({ ...v, company: e.target.value }))} placeholder="Company / Organization" />
            <Input value={experienceForm.title} onChange={(e) => setExperienceForm((v) => ({ ...v, title: e.target.value }))} placeholder="Role / Job title" />
            <select className="h-10 rounded-md border border-border bg-background px-3 text-sm" value={experienceForm.experience_type} onChange={(e) => setExperienceForm((v) => ({ ...v, experience_type: e.target.value }))}><option value="internship">Internship</option><option value="full_time">Full-time</option><option value="part_time">Part-time</option><option value="freelance">Freelance</option></select>
            <Input value={experienceForm.location} onChange={(e) => setExperienceForm((v) => ({ ...v, location: e.target.value }))} placeholder="Location (optional)" />
            <Input type="date" value={experienceForm.start_date} onChange={(e) => setExperienceForm((v) => ({ ...v, start_date: e.target.value }))} />
            <Input type="date" value={experienceForm.end_date} disabled={experienceForm.is_current} onChange={(e) => setExperienceForm((v) => ({ ...v, end_date: e.target.value }))} />
          </div>
          <label className="flex items-center gap-2 text-xs text-muted-foreground"><input type="checkbox" checked={experienceForm.is_current} onChange={(e) => setExperienceForm((v) => ({ ...v, is_current: e.target.checked, end_date: '' }))} /> Currently working here</label>
          <Textarea value={experienceForm.description} onChange={(e) => setExperienceForm((v) => ({ ...v, description: e.target.value }))} placeholder="Responsibilities and achievements (optional)" />
          <Button type="button" onClick={addExperience}><Plus className="h-4 w-4" /> Add Experience</Button>
          <div className="space-y-2">
            {experience.map((item) => <div key={item.id} className="flex items-start justify-between gap-2 rounded-lg border border-border p-3 text-sm"><div><p className="font-medium">{item.title} · {item.company}</p><p className="text-xs text-muted-foreground">{item.experience_type.replace('_', ' ')} · {item.start_date || '—'}–{item.is_current ? 'Present' : item.end_date || '—'}</p>{item.description && <p className="mt-1 text-xs text-muted-foreground">{item.description}</p>}</div><button type="button" aria-label="Remove experience" onClick={() => removeExperience(item.id)} className="text-muted-foreground hover:text-rose-500"><X className="h-4 w-4" /></button></div>)}
            {!experience.length && <p className="text-xs text-muted-foreground">No experience added yet.</p>}
          </div>
        </Card>

        <Card className="p-5">
          <h2 className="mb-3 text-sm font-semibold">Verified Skills</h2>
          <div className="mb-3 flex gap-2">
            <Input value={newSkill} onChange={(e) => setNewSkill(e.target.value)} placeholder="Add skill (e.g. TypeScript)" onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), addSkill())} />
            <Button type="button" onClick={addSkill}><Plus className="h-4 w-4" /></Button>
          </div>
          <div className="flex flex-wrap gap-2">
            {skills.map((s) => (
              <Badge key={s.id} variant="secondary" className="pr-1.5">
                {s.name}
                <button type="button" onClick={() => removeSkill(s.id)} className="ml-1 hover:text-rose-500"><X className="h-3 w-3" /></button>
              </Badge>
            ))}
          </div>
        </Card>

        <Card className="p-5">
          <h2 className="mb-3 text-sm font-semibold">Confirmed Screening Question Answers</h2>
          <div className="mb-3 space-y-2">
            <Input value={newQ} onChange={(e) => setNewQ(e.target.value)} placeholder="Field/question keyword (e.g. sponsorship)" />
            <div className="flex gap-2">
              <Input value={newA} onChange={(e) => setNewA(e.target.value)} placeholder="Your confirmed answer" />
              <Button type="button" onClick={addScreening}><Plus className="h-4 w-4" /></Button>
            </div>
          </div>
          <div className="space-y-2">
            {screening.map((sa) => (
              <div key={sa.id} className="rounded-lg border border-border bg-secondary/30 p-2.5 text-xs">
                <p className="font-semibold">{sa.question_pattern}</p>
                <p className="text-muted-foreground">{sa.answer}</p>
              </div>
            ))}
          </div>
        </Card>
      </div>
    </div>
  );
}
