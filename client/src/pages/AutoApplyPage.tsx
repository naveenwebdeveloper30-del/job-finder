import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bot, ShieldCheck, Play, Square, Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { apiRequest } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { Button, Card, Input, Badge } from '../components/ui/primitives';
import type { ApplicationMode, JobItem } from '../types';

interface SearchPref {
  id: string;
  name: string;
  frequency: 'daily' | 'weekly' | 'manual';
  is_active: boolean;
  roles: string[];
  min_match_score: number;
  max_apps_per_day: number;
}

export function AutoApplyPage() {
  const { user, refreshProfile } = useAuth();
  const navigate = useNavigate();
  const [mode, setMode] = useState<ApplicationMode>(user?.application_mode || 'semi_auto');
  const [maxApps, setMaxApps] = useState(user?.max_apps_per_day || 10);
  const [jobs, setJobs] = useState<JobItem[]>([]);
  const [prefs, setPrefs] = useState<SearchPref[]>([]);
  const [newPrefName, setNewPrefName] = useState('');
  const [newPrefRoles, setNewPrefRoles] = useState('');

  useEffect(() => {
    apiRequest<{ jobs: JobItem[] }>('/api/jobs?minScore=50').then((d) => setJobs(d.jobs.slice(0, 10))).catch(() => {});
    apiRequest<{ preferences: SearchPref[] }>('/api/jobs/preferences').then((d) => setPrefs(d.preferences)).catch(() => {});
  }, []);

  const saveModeSettings = async () => {
    try {
      await apiRequest('/api/auth/settings', {
        method: 'PATCH',
        body: JSON.stringify({ privacy_consent: true, application_mode: mode, max_apps_per_day: maxApps }),
      });
      await refreshProfile();
      toast.success('Application mode saved');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to save settings');
    }
  };

  const launchJob = async (jobId: string) => {
    try {
      await apiRequest('/api/agent/start', { method: 'POST', body: JSON.stringify({ jobId, mode }) });
      toast.success('Agent session started');
      navigate('/live-agent');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to launch agent');
    }
  };

  const stopAll = async () => {
    const res = await apiRequest<{ stopped: number }>('/api/agent/stop-all', { method: 'POST' });
    toast.success(`Stopped ${res.stopped} active session(s)`);
  };

  const createPref = async () => {
    if (!newPrefName.trim()) return;
    try {
      const res = await apiRequest<{ preference: SearchPref }>('/api/jobs/preferences', {
        method: 'POST',
        body: JSON.stringify({
          name: newPrefName,
          roles: newPrefRoles.split(',').map((s) => s.trim()).filter(Boolean),
          frequency: 'daily',
          min_match_score: 70,
          max_apps_per_day: maxApps,
        }),
      });
      setPrefs((p) => [res.preference, ...p]);
      setNewPrefName('');
      setNewPrefRoles('');
      toast.success('Scheduled search preference saved');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to create preference');
    }
  };

  const deletePref = async (id: string) => {
    await apiRequest(`/api/jobs/preferences/${id}`, { method: 'DELETE' });
    setPrefs((p) => p.filter((x) => x.id !== id));
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">AI Auto Apply Control</h1>
          <p className="text-sm text-muted-foreground">Configure application mode, daily safety limits, and recurring discovery preferences.</p>
        </div>
        <Button variant="destructive" onClick={stopAll}>
          <Square className="h-4 w-4" /> Stop All Applications
        </Button>
      </div>

      <Card className="p-6">
        <h2 className="mb-4 text-sm font-semibold">Application Mode</h2>
        <div className="grid gap-4 md:grid-cols-3">
          {([
            { id: 'manual', title: 'Manual Mode', desc: 'Discover and rank jobs, then apply directly on official portals.' },
            { id: 'semi_auto', title: 'Semi-Automatic (Recommended)', desc: 'Auto-fill verified fields and pause for your approval before clicking submit.' },
            { id: 'auto', title: 'Automatic Mode', desc: 'Submit eligible jobs within daily limits. Still pauses on CAPTCHA, OTP, or unknown fields.' },
          ] as const).map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => setMode(m.id)}
              className={`rounded-xl border p-4 text-left transition-all ${mode === m.id ? 'border-primary bg-primary/10' : 'border-border hover:bg-secondary/50'}`}
            >
              <p className="font-semibold text-sm">{m.title}</p>
              <p className="mt-1 text-xs text-muted-foreground">{m.desc}</p>
            </button>
          ))}
        </div>

        <div className="mt-5 flex flex-wrap items-end gap-4">
          <div className="w-48">
            <label className="mb-1.5 block text-xs font-medium">Max Applications / Day</label>
            <Input type="number" min={1} max={100} value={maxApps} onChange={(e) => setMaxApps(Number(e.target.value))} />
          </div>
          <Button onClick={saveModeSettings}><ShieldCheck className="h-4 w-4" /> Save Safety Settings</Button>
        </div>
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card className="p-5">
          <h2 className="mb-3 text-sm font-semibold">Eligible Jobs Queue</h2>
          {jobs.length === 0 ? (
            <p className="text-sm text-muted-foreground">No eligible jobs in queue. Sync jobs in Find Jobs first.</p>
          ) : (
            <div className="space-y-2.5">
              {jobs.map((j) => (
                <div key={j.id} className="flex items-center justify-between gap-2 rounded-lg border border-border p-3">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium">{j.title}</p>
                    <p className="truncate text-xs text-muted-foreground">{j.company_name} · {j.match?.overall_score ?? 0}% match</p>
                  </div>
                  <Button size="sm" onClick={() => launchJob(j.id)}>
                    <Play className="h-3.5 w-3.5" /> Start
                  </Button>
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card className="p-5">
          <h2 className="mb-3 text-sm font-semibold">Scheduled Job Discovery</h2>
          <div className="mb-4 space-y-2">
            <Input placeholder="Preference name (e.g. Remote React Roles)" value={newPrefName} onChange={(e) => setNewPrefName(e.target.value)} />
            <div className="flex gap-2">
              <Input placeholder="Roles (comma-separated)" value={newPrefRoles} onChange={(e) => setNewPrefRoles(e.target.value)} />
              <Button onClick={createPref}><Plus className="h-4 w-4" /> Add</Button>
            </div>
          </div>
          <div className="space-y-2">
            {prefs.map((p) => (
              <div key={p.id} className="flex items-center justify-between rounded-lg border border-border bg-secondary/30 p-3">
                <div>
                  <p className="text-sm font-medium">{p.name}</p>
                  <p className="text-xs text-muted-foreground">{p.frequency} · min {p.min_match_score}% · max {p.max_apps_per_day}/day</p>
                </div>
                <div className="flex items-center gap-2">
                  <Badge variant={p.is_active ? 'success' : 'secondary'}>{p.is_active ? 'Active' : 'Paused'}</Badge>
                  <Button variant="ghost" size="icon" onClick={() => deletePref(p.id)}><Trash2 className="h-4 w-4" /></Button>
                </div>
              </div>
            ))}
          </div>
        </Card>
      </div>
    </div>
  );
}
