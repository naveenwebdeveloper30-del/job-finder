import { useEffect, useState } from 'react';
import { ShieldCheck, Database, Activity, Users } from 'lucide-react';
import { toast } from 'sonner';
import { apiRequest } from '../lib/api';
import { Card, Badge, Button } from '../components/ui/primitives';

interface AdminOverview {
  health: {
    database: string;
    ai: { provider: string; model: string; configured: boolean };
    queue: { engine: string; pendingCount: number };
    activeBrowserSessions: number;
    uptimeSeconds: number;
  };
  counts: { users: number; jobs: number; applications: number; failedApplications: number; openScamReports: number };
  sources: Array<{ id: string; name: string; source_type: string; enabled: boolean; rate_limit_ms: number }>;
  auditLogs: Array<{ id: string; action: string; entity_type: string; created_at: string }>;
  users: Array<{ id: string; email: string; role: string; application_mode: string }>;
}

export function AdminPage() {
  const [data, setData] = useState<AdminOverview | null>(null);
  const [error, setError] = useState('');

  const load = async () => {
    try {
      const res = await apiRequest<AdminOverview>('/api/admin/overview');
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Admin access denied');
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const toggleSource = async (id: string, enabled: boolean) => {
    await apiRequest(`/api/admin/sources/${id}`, { method: 'PATCH', body: JSON.stringify({ enabled: !enabled }) });
    toast.success('Job source updated');
    await load();
  };

  if (error) {
    return (
      <Card className="p-8 text-center">
        <ShieldCheck className="mx-auto mb-3 h-8 w-8 text-rose-500" />
        <h2 className="text-lg font-semibold">Protected Admin Area</h2>
        <p className="mt-1 text-sm text-muted-foreground">{error}</p>
      </Card>
    );
  }

  if (!data) return <div className="text-sm text-muted-foreground">Loading admin overview...</div>;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Admin Monitoring Panel</h1>
        <p className="text-sm text-muted-foreground">System health, job sources, rate limits, and audit logs. Passwords and browser credentials are never accessible.</p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card className="p-4"><p className="text-xs text-muted-foreground flex items-center gap-1"><Users className="h-3.5 w-3.5" /> Users</p><p className="mt-1 text-2xl font-bold">{data.counts.users}</p></Card>
        <Card className="p-4"><p className="text-xs text-muted-foreground flex items-center gap-1"><Database className="h-3.5 w-3.5" /> Jobs</p><p className="mt-1 text-2xl font-bold">{data.counts.jobs}</p></Card>
        <Card className="p-4"><p className="text-xs text-muted-foreground flex items-center gap-1"><Activity className="h-3.5 w-3.5" /> Applications</p><p className="mt-1 text-2xl font-bold">{data.counts.applications}</p></Card>
        <Card className="p-4"><p className="text-xs text-muted-foreground">Failed / Scam Reports</p><p className="mt-1 text-2xl font-bold">{data.counts.failedApplications} / {data.counts.openScamReports}</p></Card>
      </div>

      <Card className="p-5">
        <h2 className="mb-3 text-sm font-semibold">Job Source Management</h2>
        <div className="space-y-2">
          {data.sources.map((s) => (
            <div key={s.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border p-3 text-sm">
              <div>
                <p className="font-medium">{s.name}</p>
                <p className="text-xs text-muted-foreground">{s.source_type} · Rate limit: {s.rate_limit_ms}ms</p>
              </div>
              <Button size="sm" variant={s.enabled ? 'success' : 'secondary'} onClick={() => toggleSource(s.id, s.enabled)}>
                {s.enabled ? 'Enabled' : 'Disabled'}
              </Button>
            </div>
          ))}
        </div>
      </Card>

      <Card className="p-5">
        <h2 className="mb-3 text-sm font-semibold">Recent Audit Logs</h2>
        <div className="max-h-60 space-y-1.5 overflow-y-auto text-xs">
          {data.auditLogs.map((log) => (
            <div key={log.id} className="flex items-center justify-between rounded border border-border bg-secondary/20 px-3 py-2">
              <span className="font-mono">{log.action}</span>
              <Badge variant="outline">{log.entity_type}</Badge>
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}
