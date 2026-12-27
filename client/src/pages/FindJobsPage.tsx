import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Search, RefreshCw, Bookmark, ExternalLink, ShieldAlert, Bot, MapPin, Building2, FlaskConical } from 'lucide-react';
import { toast } from 'sonner';
import { apiRequest } from '../lib/api';
import { formatTimeAgo } from '../lib/utils';
import { Button, Card, Input, Badge, EmptyState, Skeleton } from '../components/ui/primitives';
import type { JobItem } from '../types';

export function FindJobsPage() {
  const navigate = useNavigate();
  const [jobs, setJobs] = useState<JobItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [query, setQuery] = useState('');
  const [location, setLocation] = useState('');
  const [discoverQuery, setDiscoverQuery] = useState('software engineer');
  const [workMode, setWorkMode] = useState('all');
  const [employmentType, setEmploymentType] = useState('all');
  const [minScore, setMinScore] = useState('0');
  const [includeMock, setIncludeMock] = useState(false);

  const loadJobs = async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ q: query, location, workMode, employmentType, minScore });
      const data = await apiRequest<{ jobs: JobItem[] }>(`/api/jobs?${params.toString()}`);
      setJobs(data.jobs);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load jobs');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadJobs();
  }, [workMode, employmentType, minScore]);

  const handleDiscover = async () => {
    setSyncing(true);
    try {
      const res = await apiRequest<{ fetched: number; saved: number; sourcesQueried: string[]; errors: string[] }>('/api/jobs/discover', {
        method: 'POST',
        body: JSON.stringify({ query: discoverQuery, location: location.trim() || undefined, limitPerSource: 20, includeMockPortal: includeMock }),
      });
      toast.success(`Synced ${res.saved} jobs from ${res.sourcesQueried.join(', ')}`);
      if (res.errors.length) toast.warning(res.errors[0]);
      await loadJobs();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Discovery failed');
    } finally {
      setSyncing(false);
    }
  };

  const toggleSave = async (jobId: string) => {
    try {
      const res = await apiRequest<{ saved: boolean }>(`/api/jobs/${jobId}/save`, { method: 'POST' });
      setJobs((prev) => prev.map((j) => (j.id === jobId ? { ...j, isSaved: res.saved } : j)));
      toast.success(res.saved ? 'Saved job' : 'Removed from saved jobs');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not update saved status');
    }
  };

  const startAgent = async (jobId: string) => {
    try {
      await apiRequest('/api/agent/start', { method: 'POST', body: JSON.stringify({ jobId, mode: 'semi_auto' }) });
      toast.success('Agent session launched in Semi-Automatic Mode');
      navigate('/live-agent');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not launch agent');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Find Real Jobs</h1>
          <p className="text-sm text-muted-foreground">
            Discovers live openings from authorized public feeds (Arbeitnow, Remotive, Greenhouse).
          </p>
        </div>
      </div>

      <Card className="p-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex-1 min-w-[200px]">
            <Input
              value={discoverQuery}
              onChange={(e) => setDiscoverQuery(e.target.value)}
              placeholder="Role keyword to fetch live (e.g. react, python, backend)"
            />
          </div>
          <label className="flex cursor-pointer items-center gap-2 text-xs text-muted-foreground">
            <input type="checkbox" checked={includeMock} onChange={(e) => setIncludeMock(e.target.checked)} className="rounded" />
            <FlaskConical className="h-3.5 w-3.5" /> Include Local Test Sandbox Portal
          </label>
          <Button onClick={handleDiscover} disabled={syncing}>
            <RefreshCw className={`h-4 w-4 ${syncing ? 'animate-spin' : ''}`} />
            {syncing ? 'Syncing Feeds...' : 'Sync Live Jobs'}
          </Button>
        </div>
      </Card>

      <div className="grid gap-3 md:grid-cols-5">
        <div className="relative md:col-span-2">
          <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
          <Input
            className="pl-9"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && loadJobs()}
            placeholder="Filter synced jobs by title, company, skill..."
          />
        </div>
        <Input value={location} onChange={(e) => setLocation(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && loadJobs()} placeholder="Location (e.g. Hyderabad, India)" />
        <select
          value={workMode}
          onChange={(e) => setWorkMode(e.target.value)}
          className="h-10 rounded-lg border border-input bg-background px-3 text-sm"
        >
          <option value="all">All Work Modes</option>
          <option value="remote">Remote</option>
          <option value="hybrid">Hybrid</option>
          <option value="onsite">Onsite</option>
        </select>
        <div className="flex gap-2">
          <select
            value={employmentType}
            onChange={(e) => setEmploymentType(e.target.value)}
            className="h-10 flex-1 rounded-lg border border-input bg-background px-2 text-sm"
          >
            <option value="all">All Types</option>
            <option value="full_time">Full-time</option>
            <option value="internship">Internship</option>
            <option value="part_time">Part-time</option>
          </select>
          <select
            value={minScore}
            onChange={(e) => setMinScore(e.target.value)}
            className="h-10 rounded-lg border border-input bg-background px-2 text-sm"
          >
            <option value="0">Any %</option>
            <option value="60">60%+</option>
            <option value="80">80%+</option>
          </select>
        </div>
      </div>

      {loading ? (
        <div className="space-y-3">{[1, 2, 3].map((i) => <Skeleton key={i} className="h-36" />)}</div>
      ) : jobs.length === 0 ? (
        <EmptyState
          icon={<Search className="h-5 w-5" />}
          title="No matching jobs found"
          description='Click "Sync Live Jobs" above to fetch real openings from public ATS APIs, or adjust your filters.'
          action={<Button onClick={handleDiscover} disabled={syncing}>Sync Live Jobs Now</Button>}
        />
      ) : (
        <div className="space-y-4">
          {jobs.map((job) => (
            <Card key={job.id} className="p-5 transition-colors hover:border-primary/40">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-base font-semibold">{job.title}</h3>
                    {job.source_name === 'Mock Career Portal' && (
                      <Badge variant="warning">TEST SANDBOX</Badge>
                    )}
                    {job.match && (
                      <Badge
                        variant={
                          job.match.classification === 'Highly Recommended'
                            ? 'success'
                            : job.match.classification === 'Not Eligible'
                              ? 'destructive'
                              : job.match.classification === 'Good Match'
                                ? 'info'
                                : 'secondary'
                        }
                      >
                        {job.match.overall_score}% · {job.match.classification}
                      </Badge>
                    )}
                    {job.scam_risk_score >= 30 && (
                      <Badge variant="destructive">
                        <ShieldAlert className="h-3 w-3" /> Risk {job.scam_risk_score}/100
                      </Badge>
                    )}
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
                    <span className="flex items-center gap-1"><Building2 className="h-3.5 w-3.5" /> {job.company_name}</span>
                    <span className="flex items-center gap-1"><MapPin className="h-3.5 w-3.5" /> {job.location}</span>
                    <span className="capitalize">{job.work_mode}</span>
                    <span>via {job.source_name}</span>
                    <span>{formatTimeAgo(job.posted_at)}</span>
                  </div>
                  {job.skills.length > 0 && (
                    <div className="mt-3 flex flex-wrap gap-1.5">
                      {job.skills.slice(0, 8).map((s) => (
                        <Badge key={s} variant="outline">{s}</Badge>
                      ))}
                    </div>
                  )}
                  {job.match?.explanation && (
                    <p className="mt-2.5 text-xs text-muted-foreground">{job.match.explanation}</p>
                  )}
                  {job.scam_warnings.length > 0 && job.source_name !== 'Mock Career Portal' && (
                    <p className="mt-1.5 text-xs text-rose-500">⚠ {job.scam_warnings.join(' ')}</p>
                  )}
                </div>

                <div className="flex shrink-0 flex-wrap gap-2">
                  <Button variant="outline" size="sm" onClick={() => toggleSave(job.id)}>
                    <Bookmark className={`h-3.5 w-3.5 ${job.isSaved ? 'fill-primary text-primary' : ''}`} />
                    {job.isSaved ? 'Saved' : 'Save'}
                  </Button>
                  <a href={job.apply_url} target="_blank" rel="noreferrer">
                    <Button variant="secondary" size="sm">
                      Portal <ExternalLink className="h-3.5 w-3.5" />
                    </Button>
                  </a>
                  <Button
                    size="sm"
                    disabled={job.match?.classification === 'Not Eligible'}
                    onClick={() => startAgent(job.id)}
                  >
                    <Bot className="h-3.5 w-3.5" /> Auto Apply
                  </Button>
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
