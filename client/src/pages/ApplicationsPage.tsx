import { useEffect, useState } from 'react';
import { Download, ExternalLink, Trash2, Briefcase, History, X } from 'lucide-react';
import { toast } from 'sonner';
import { apiDownload, apiRequest } from '../lib/api';
import { formatDate } from '../lib/utils';
import { Button, Card, Badge, EmptyState, Skeleton } from '../components/ui/primitives';
import type { ApplicationItem, ApplicationStatus } from '../types';

const STATUS_OPTIONS: ApplicationStatus[] = [
  'Discovered', 'Eligible', 'Saved', 'In Progress', 'Verification Required',
  'Pending Approval', 'Applied', 'Assessment Received', 'Interview Scheduled',
  'Shortlisted', 'Rejected', 'Offer Received', 'Failed', 'Expired',
];

function badgeVariant(status: ApplicationStatus) {
  if (['Offer Received', 'Applied', 'Shortlisted'].includes(status)) return 'success' as const;
  if (['Interview Scheduled', 'Assessment Received'].includes(status)) return 'info' as const;
  if (['Verification Required', 'Pending Approval', 'In Progress'].includes(status)) return 'warning' as const;
  if (['Failed', 'Rejected', 'Expired'].includes(status)) return 'destructive' as const;
  return 'secondary' as const;
}

export function ApplicationsPage() {
  const [apps, setApps] = useState<ApplicationItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState('ALL');
  const [timelineId, setTimelineId] = useState<string | null>(null);
  const [events, setEvents] = useState<Array<{ id: string; event_type: string; message: string; created_at: string }>>([]);
  const [eventsLoading, setEventsLoading] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const data = await apiRequest<{ applications: ApplicationItem[] }>('/api/applications');
      setApps(data.applications);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not load applications');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const updateStatus = async (id: string, status: ApplicationStatus) => {
    try {
      await apiRequest(`/api/applications/${id}`, { method: 'PATCH', body: JSON.stringify({ status }) });
      setApps((prev) => prev.map((a) => (a.id === id ? { ...a, status } : a)));
      toast.success(`Updated status to ${status}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Update failed');
    }
  };

  const showTimeline = async (id: string) => {
    setTimelineId(id);
    setEventsLoading(true);
    try {
      const data = await apiRequest<{ events: Array<{ id: string; event_type: string; message: string; created_at: string }> }>(`/api/applications/${id}/events`);
      setEvents(data.events);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not load application history');
      setTimelineId(null);
    } finally {
      setEventsLoading(false);
    }
  };

  const remove = async (id: string) => {
    try {
      await apiRequest(`/api/applications/${id}`, { method: 'DELETE' });
      setApps((prev) => prev.filter((a) => a.id !== id));
      toast.success('Application removed');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not remove application');
    }
  };

  const shown = filter === 'ALL' ? apps : apps.filter((a) => a.status === filter);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">My Applications</h1>
          <p className="text-sm text-muted-foreground">Track every status, confirmation ID, failure reason, and export CSV history.</p>
        </div>
        <Button variant="outline" onClick={() => apiDownload('/api/applications/export/csv', 'jobpilot-applications.csv').catch((e) => toast.error(e.message))}>
          <Download className="h-4 w-4" /> Export CSV
        </Button>
      </div>

      <div className="flex flex-wrap gap-2">
        {['ALL', 'Saved', 'Pending Approval', 'Applied', 'Interview Scheduled', 'Offer Received', 'Rejected', 'Failed'].map((s) => (
          <button
            key={s}
            type="button"
            onClick={() => setFilter(s)}
            className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors ${filter === s ? 'border-primary bg-primary/15 text-primary' : 'border-border text-muted-foreground hover:bg-secondary'}`}
          >
            {s === 'ALL' ? `All (${apps.length})` : s}
          </button>
        ))}
      </div>

      {timelineId && (
        <Card className="p-4">
          <div className="mb-3 flex items-center justify-between">
            <div><h2 className="font-semibold">Application history</h2><p className="text-xs text-muted-foreground">Status changes and recorded events</p></div>
            <Button variant="ghost" size="icon" aria-label="Close history" onClick={() => setTimelineId(null)}><X className="h-4 w-4" /></Button>
          </div>
          {eventsLoading ? <Skeleton className="h-16" /> : events.length === 0 ? <p className="text-sm text-muted-foreground">No history events recorded yet.</p> : (
            <ol className="space-y-3">
              {events.map((event) => <li key={event.id} className="border-l-2 border-primary/30 pl-3">
                <p className="text-sm">{event.message}</p>
                <p className="text-xs text-muted-foreground">{event.event_type} · {formatDate(event.created_at)}</p>
              </li>)}
            </ol>
          )}
        </Card>
      )}

      {loading ? (
        <div className="space-y-3">{[1, 2, 3].map((i) => <Skeleton key={i} className="h-24" />)}</div>
      ) : shown.length === 0 ? (
        <EmptyState
          icon={<Briefcase className="h-5 w-5" />}
          title="No applications yet"
          description="Apply to jobs via Find Jobs or AI Auto Apply to see real confirmation history here."
        />
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-border bg-secondary/40 text-xs text-muted-foreground">
                <tr>
                  <th className="px-4 py-3">Role & Company</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Confirmation ID</th>
                  <th className="px-4 py-3">Date</th>
                  <th className="px-4 py-3">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {shown.map((a) => (
                  <tr key={a.id} className="hover:bg-secondary/20">
                    <td className="px-4 py-3">
                      <p className="font-semibold">{a.job_title}</p>
                      <p className="text-xs text-muted-foreground">{a.company_name} · {a.location || 'Remote'}</p>
                      {a.failure_reason && <p className="mt-1 text-xs text-rose-500">{a.failure_reason}</p>}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-col gap-1.5">
                        <Badge variant={badgeVariant(a.status)}>{a.status}</Badge>
                        <select
                          value={a.status}
                          onChange={(e) => updateStatus(a.id, e.target.value as ApplicationStatus)}
                          className="h-7 rounded border border-input bg-background px-1.5 text-[11px]"
                        >
                          {STATUS_OPTIONS.map((opt) => <option key={opt} value={opt}>{opt}</option>)}
                        </select>
                      </div>
                    </td>
                    <td className="px-4 py-3 font-mono text-xs">{a.external_application_id || '—'}</td>
                    <td className="px-4 py-3 text-xs text-muted-foreground">{formatDate(a.applied_at || a.created_at)}</td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-1">
                        <a href={a.apply_url} target="_blank" rel="noreferrer">
                          <Button variant="ghost" size="icon"><ExternalLink className="h-4 w-4" /></Button>
                        </a>
                        <Button variant="ghost" size="icon" aria-label="View application history" onClick={() => void showTimeline(a.id)}><History className="h-4 w-4" /></Button>
                        <Button variant="ghost" size="icon" onClick={() => void remove(a.id)}>
                          <Trash2 className="h-4 w-4 text-rose-500" />
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </div>
  );
}
