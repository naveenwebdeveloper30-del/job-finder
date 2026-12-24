import { useEffect, useState } from 'react';
import { GraduationCap, Calendar, Download, Sparkles, ShieldCheck } from 'lucide-react';
import { toast } from 'sonner';
import { apiDownload, apiRequest } from '../lib/api';
import { formatDate } from '../lib/utils';
import { Button, Card, Input, Badge } from '../components/ui/primitives';

interface InterviewEvent {
  id: string;
  company_name: string;
  role_title: string;
  round_type: string;
  scheduled_at: string | null;
  duration_minutes: number;
}

interface PrepResult {
  roadmap: string[];
  questions: Array<{ category: string; question: string; guidance: string }>;
  ethicsNote: string;
}

export function InterviewPrepPage() {
  const [company, setCompany] = useState('Google');
  const [role, setRole] = useState('Software Engineer');
  const [prep, setPrep] = useState<PrepResult | null>(null);
  const [events, setEvents] = useState<InterviewEvent[]>([]);
  const [scheduledAt, setScheduledAt] = useState('');

  const loadEvents = async () => {
    const data = await apiRequest<{ events: InterviewEvent[] }>('/api/interviews/events');
    setEvents(data.events);
  };

  useEffect(() => {
    void loadEvents();
  }, []);

  const generatePrep = async () => {
    try {
      const res = await apiRequest<PrepResult>('/api/interviews/prep', {
        method: 'POST',
        body: JSON.stringify({ company, role }),
      });
      setPrep(res);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to generate prep');
    }
  };

  const addEvent = async () => {
    try {
      await apiRequest('/api/interviews/events', {
        method: 'POST',
        body: JSON.stringify({ company_name: company, role_title: role, round_type: 'technical', scheduled_at: scheduledAt || null }),
      });
      toast.success('Interview reminder added');
      await loadEvents();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to add event');
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Interview & Assessment Center</h1>
        <p className="text-sm text-muted-foreground">Company-specific practice questions, roadmaps, and calendar reminders (.ics export).</p>
      </div>

      <Card className="flex items-center gap-3 border-emerald-500/30 bg-emerald-500/10 p-4 text-xs text-emerald-700 dark:text-emerald-300">
        <ShieldCheck className="h-4 w-4 shrink-0" />
        JobPilot AI assists exclusively with ethical interview preparation before your round — never during live employer assessments.
      </Card>

      <Card className="p-5">
        <div className="grid gap-3 md:grid-cols-4">
          <Input value={company} onChange={(e) => setCompany(e.target.value)} placeholder="Company (e.g. Microsoft)" />
          <Input value={role} onChange={(e) => setRole(e.target.value)} placeholder="Role (e.g. Backend Engineer)" />
          <Input type="datetime-local" value={scheduledAt} onChange={(e) => setScheduledAt(e.target.value)} />
          <div className="flex gap-2">
            <Button onClick={generatePrep} className="flex-1"><Sparkles className="h-4 w-4" /> Prep</Button>
            <Button variant="outline" onClick={addEvent}><Calendar className="h-4 w-4" /> Save</Button>
          </div>
        </div>
      </Card>

      {prep && (
        <div className="grid gap-6 lg:grid-cols-2">
          <Card className="p-5">
            <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold">
              <GraduationCap className="h-4 w-4 text-primary" /> Preparation Roadmap
            </h2>
            <ul className="space-y-2.5 text-sm text-muted-foreground">
              {prep.roadmap.map((step, idx) => (
                <li key={idx} className="rounded-lg border border-border bg-secondary/30 p-3">{step}</li>
              ))}
            </ul>
          </Card>

          <Card className="p-5">
            <h2 className="mb-3 text-sm font-semibold">Practice Questions</h2>
            <div className="space-y-3">
              {prep.questions.map((q, idx) => (
                <div key={idx} className="rounded-lg border border-border p-3">
                  <Badge variant="outline" className="mb-1.5 capitalize">{q.category.replace('_', ' ')}</Badge>
                  <p className="text-sm font-medium">{q.question}</p>
                  <p className="mt-1 whitespace-pre-wrap text-xs text-muted-foreground">{q.guidance}</p>
                </div>
              ))}
            </div>
          </Card>
        </div>
      )}

      <Card className="p-5">
        <h2 className="mb-3 text-sm font-semibold">Upcoming Interviews & Reminders</h2>
        {events.length === 0 ? (
          <p className="text-sm text-muted-foreground">No interviews scheduled yet.</p>
        ) : (
          <div className="space-y-2">
            {events.map((ev) => (
              <div key={ev.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border p-3">
                <div>
                  <p className="text-sm font-semibold">{ev.company_name} — {ev.role_title}</p>
                  <p className="text-xs text-muted-foreground capitalize">{ev.round_type} · {formatDate(ev.scheduled_at)}</p>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => apiDownload(`/api/interviews/events/${ev.id}/ics`, `interview-${ev.company_name}.ics`)}
                >
                  <Download className="h-3.5 w-3.5" /> Add to Calendar (.ics)
                </Button>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}
