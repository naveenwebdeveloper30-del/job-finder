import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, AreaChart, Area, CartesianGrid } from 'recharts';
import { Briefcase, CheckCircle2, Clock, Award, Search, Bot, Sparkles, ArrowUpRight } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { formatTimeAgo } from '../lib/utils';
import { Card, Button, Badge, Skeleton, EmptyState } from '../components/ui/primitives';
import { AnimatedCounter, StaggerList, StaggerItem, PulseDot } from '../components/ui/motion';
import type { AgentSession, JobItem } from '../types';

interface DashboardStats {
  totalJobsDiscovered: number;
  eligibleJobs: number;
  totalApplications: number;
  appliedCount: number;
  pendingApplications: number;
  interviewsReceived: number;
  offersReceived: number;
  successRate: number;
  weeklyActivity: Array<{ day: string; applications: number }>;
  skillsDemand: Array<{ skill: string; demand: number; hasSkill: boolean }>;
  recentSessions: AgentSession[];
}

export function DashboardPage() {
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [recommended, setRecommended] = useState<JobItem[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    Promise.all([
      apiRequest<DashboardStats>('/api/applications/stats'),
      apiRequest<{ jobs: JobItem[] }>('/api/jobs'),
    ])
      .then(([s, j]) => {
        setStats(s);
        setRecommended(j.jobs.slice(0, 4));
      })
      .finally(() => setLoading(false));
  }, []);

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[1, 2, 3, 4].map((i) => <Skeleton key={i} className="h-28" />)}
        </div>
        <div className="grid gap-6 lg:grid-cols-2">
          <Skeleton className="h-72" />
          <Skeleton className="h-72" />
        </div>
      </div>
    );
  }

  const kpis = [
    { label: 'Jobs Discovered', value: stats?.totalJobsDiscovered ?? 0, sub: `${stats?.eligibleJobs ?? 0} low-risk eligible`, icon: Search, color: 'text-indigo-400' },
    { label: 'Total Applications', value: stats?.totalApplications ?? 0, sub: `${stats?.pendingApplications ?? 0} pending action`, icon: Briefcase, color: 'text-sky-400' },
    { label: 'Interviews Received', value: stats?.interviewsReceived ?? 0, sub: `${stats?.successRate ?? 0}% response rate`, icon: Clock, color: 'text-amber-400' },
    { label: 'Offers Received', value: stats?.offersReceived ?? 0, sub: `${stats?.appliedCount ?? 0} submitted`, icon: Award, color: 'text-emerald-400' },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Career Command Center</h1>
          <p className="text-sm text-muted-foreground">Real-time metrics computed directly from your database records.</p>
        </div>
        <div className="flex gap-2">
          <Link to="/jobs"><Button variant="outline"><Search className="h-4 w-4" /> Discover Jobs</Button></Link>
          <Link to="/auto-apply"><Button><Bot className="h-4 w-4" /> Launch Agent</Button></Link>
        </div>
      </div>

      <StaggerList className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {kpis.map((k) => (
          <StaggerItem key={k.label}>
            <Card className="p-5 transition-all hover:border-primary/40 hover:shadow-md hover:shadow-primary/5">
              <div className="flex items-center justify-between">
                <p className="text-xs font-medium text-muted-foreground">{k.label}</p>
                <k.icon className={`h-4 w-4 ${k.color}`} />
              </div>
              <p className="mt-2 text-3xl font-bold"><AnimatedCounter value={k.value} /></p>
              <p className="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground">
                <PulseDot color="bg-indigo-400" className="h-1.5 w-1.5" /> {k.sub}
              </p>
            </Card>
          </StaggerItem>
        ))}
      </StaggerList>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card className="p-5">
          <h2 className="mb-4 text-sm font-semibold">Weekly Application Activity</h2>
          <div className="h-60">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={stats?.weeklyActivity || []}>
                <defs>
                  <linearGradient id="appGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#6366f1" stopOpacity={0.35} />
                    <stop offset="95%" stopColor="#6366f1" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                <XAxis dataKey="day" fontSize={12} stroke="hsl(var(--muted-foreground))" />
                <YAxis allowDecimals={false} fontSize={12} stroke="hsl(var(--muted-foreground))" />
                <Tooltip contentStyle={{ background: 'hsl(var(--card))', border: '1px solid hsl(var(--border))', borderRadius: 8 }} />
                <Area type="monotone" dataKey="applications" stroke="#6366f1" strokeWidth={2} fill="url(#appGrad)" />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card className="p-5">
          <h2 className="mb-4 text-sm font-semibold">Skills Demand (from Discovered Jobs)</h2>
          {stats?.skillsDemand?.length ? (
            <div className="h-60">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={stats.skillsDemand} layout="vertical">
                  <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                  <XAxis type="number" allowDecimals={false} fontSize={12} stroke="hsl(var(--muted-foreground))" />
                  <YAxis type="category" dataKey="skill" width={90} fontSize={11} stroke="hsl(var(--muted-foreground))" />
                  <Tooltip contentStyle={{ background: 'hsl(var(--card))', border: '1px solid hsl(var(--border))', borderRadius: 8 }} />
                  <Bar dataKey="demand" fill="#8b5cf6" radius={[0, 6, 6, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <EmptyState
              icon={<Sparkles className="h-5 w-5" />}
              title="No jobs synced yet"
              description="Run a live job discovery search to populate real skills demand analytics."
              action={<Link to="/jobs"><Button size="sm">Find Jobs</Button></Link>}
            />
          )}
        </Card>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card className="p-5">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-sm font-semibold">Top Matched Jobs</h2>
            <Link to="/jobs" className="text-xs font-medium text-primary hover:underline">View all</Link>
          </div>
          {recommended.length ? (
            <div className="space-y-3">
              {recommended.map((j) => (
                <div key={j.id} className="flex items-center justify-between rounded-lg border border-border bg-secondary/30 p-3">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold">{j.title}</p>
                    <p className="truncate text-xs text-muted-foreground">{j.company_name} · {j.location}</p>
                    {j.match?.explanation && <p className="mt-1 line-clamp-2 text-[11px] text-muted-foreground">{j.match.explanation}</p>}
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge variant={j.match && j.match.overall_score >= 75 ? 'success' : 'info'}>
                      {j.match?.overall_score ?? 0}% match
                    </Badge>
                    <a href={j.apply_url} target="_blank" rel="noreferrer" className="text-muted-foreground hover:text-foreground">
                      <ArrowUpRight className="h-4 w-4" />
                    </a>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">No jobs discovered yet. Visit Find Jobs to sync public ATS feeds.</p>
          )}
        </Card>

        <Card className="p-5">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-sm font-semibold">Recent AI Agent Activity</h2>
            <Link to="/live-agent" className="text-xs font-medium text-primary hover:underline">Open Live Agent</Link>
          </div>
          {stats?.recentSessions?.length ? (
            <div className="space-y-3">
              {stats.recentSessions.map((s) => (
                <div key={s.id} className="flex items-center justify-between rounded-lg border border-border bg-secondary/30 p-3">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium">{s.current_step || 'Agent session'}</p>
                    <p className="text-xs text-muted-foreground">{formatTimeAgo(s.updated_at)} · {s.mode}</p>
                  </div>
                  <Badge variant={s.status === 'completed' ? 'success' : s.status === 'failed' ? 'destructive' : 'warning'}>
                    <CheckCircle2 className="h-3 w-3" /> {s.status}
                  </Badge>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">No automation sessions run yet.</p>
          )}
        </Card>
      </div>
    </div>
  );
}
