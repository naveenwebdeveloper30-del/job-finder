import { useEffect, useRef, useState, type MouseEvent } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  MonitorPlay, Play, SkipForward, Pause, XCircle, Square, AlertTriangle,
  Maximize2, Minimize2, ArrowLeft, ArrowRight, RotateCw, ArrowUp, ArrowDown,
  Keyboard, MousePointerClick,
} from 'lucide-react';
import { toast } from 'sonner';
import { apiRequest } from '../lib/api';
import { supabase } from '../lib/supabase';
import { useAuth } from '../context/AuthContext';
import { formatTimeAgo } from '../lib/utils';
import { Button, Card, Badge, Progress, EmptyState, Input } from '../components/ui/primitives';
import { PulseDot } from '../components/ui/motion';
import type { AgentSession, VerificationRequest } from '../types';

export function LiveAgentPage() {
  const { user } = useAuth();
  const [sessions, setSessions] = useState<AgentSession[]>([]);
  const [verifications, setVerifications] = useState<VerificationRequest[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [queueEngine, setQueueEngine] = useState('in_process');
  const [queueDurable, setQueueDurable] = useState(false);
  const [controlActive, setControlActive] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [typeText, setTypeText] = useState('');
  const [ripple, setRipple] = useState<{ x: number; y: number; key: number } | null>(null);
  const [wsConnected, setWsConnected] = useState(false);
  const imgRef = useRef<HTMLImageElement | null>(null);

  const fetchSessions = async () => {
    try {
      const data = await apiRequest<{
        sessions: AgentSession[];
        pendingVerifications: VerificationRequest[];
        queue: { engine: string; durable: boolean };
      }>('/api/agent/sessions');
      setSessions(data.sessions);
      setVerifications(data.pendingVerifications);
      setQueueEngine(data.queue.engine);
      setQueueDurable(data.queue.durable);
      if (!selectedId && data.sessions[0]) setSelectedId(data.sessions[0].id);
    } catch {
      // Ignore transient poll errors
    }
  };

  useEffect(() => {
    void fetchSessions();
    const timer = setInterval(fetchSessions, 3000);

    let ws: WebSocket | null = null;
    const connectWs = async () => {
      const wsBase =
        (import.meta.env.VITE_WS_URL as string | undefined) ||
        `${window.location.protocol === 'https:' ? 'wss' : 'ws'}://${window.location.host}/ws`;
      let token = '';
      if (supabase) {
        const { data } = await supabase.auth.getSession();
        token = data.session?.access_token || '';
      } else {
        const localEmail = localStorage.getItem('jobpilot_local_email') || user?.email || '';
        if (localEmail) token = `local:${localEmail}`;
      }
      try {
        ws = new WebSocket(`${wsBase}?token=${encodeURIComponent(token)}`);
        ws.onopen = () => setWsConnected(true);
        ws.onclose = () => setWsConnected(false);
        ws.onmessage = (ev) => {
          try {
            const msg = JSON.parse(ev.data) as {
              type: string;
              payload: { sessionId?: string; screenshot?: string; url?: string };
            };
            if (msg.type === 'agent_screenshot' && msg.payload.sessionId && msg.payload.screenshot) {
              setSessions((prev) =>
                prev.map((s) =>
                  s.id === msg.payload.sessionId
                    ? { ...s, last_screenshot_base64: msg.payload.screenshot!, portal_url: msg.payload.url || s.portal_url }
                    : s
                )
              );
            } else if (msg.type === 'agent_session' || msg.type === 'verification_request') {
              void fetchSessions();
            }
          } catch {
            // Ignore malformed WS frame
          }
        };
      } catch {
        setWsConnected(false);
      }
    };
    void connectWs();

    return () => {
      clearInterval(timer);
      ws?.close();
    };
  }, [user?.id, user?.email]);

  const sendControl = async (sessionId: string, command: 'resume' | 'skip' | 'hold' | 'cancel') => {
    try {
      await apiRequest(`/api/agent/sessions/${sessionId}/control`, {
        method: 'POST',
        body: JSON.stringify({ command }),
      });
      toast.success(`Sent "${command}" command`);
      if (command === 'resume') setControlActive(false);
      void fetchSessions();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Control command failed');
    }
  };

  const sendInteract = async (sessionId: string, body: Record<string, unknown>) => {
    try {
      const res = await apiRequest<{ ok: boolean; screenshot: string | null; url: string | null }>(
        `/api/agent/sessions/${sessionId}/interact`,
        { method: 'POST', body: JSON.stringify(body) }
      );
      if (res.screenshot) {
        setSessions((prev) =>
          prev.map((s) =>
            s.id === sessionId ? { ...s, last_screenshot_base64: res.screenshot, portal_url: res.url || s.portal_url } : s
          )
        );
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Interactive command unavailable');
    }
  };

  const handleViewportClick = (e: MouseEvent<HTMLImageElement>, sessionId: string) => {
    if (!controlActive || !imgRef.current) return;
    const rect = imgRef.current.getBoundingClientRect();
    const relX = (e.clientX - rect.left) / rect.width;
    const relY = (e.clientY - rect.top) / rect.height;
    const viewportX = Math.round(relX * 1280);
    const viewportY = Math.round(relY * 800);
    setRipple({ x: relX * 100, y: relY * 100, key: Date.now() });
    void sendInteract(sessionId, { type: 'click', x: viewportX, y: viewportY });
  };

  const stopAll = async () => {
    await apiRequest('/api/agent/stop-all', { method: 'POST' });
    toast.success('All active sessions stopped');
    setControlActive(false);
    void fetchSessions();
  };

  const active = sessions.find((s) => s.id === selectedId) || sessions[0];
  const pendingForActive = verifications.find((v) => v.session_id === active?.id);

  const viewportBlock = active && (
    <div className="space-y-3">
      {/* Interactive browser toolbar */}
      <div className="flex flex-wrap items-center gap-2 rounded-lg border border-border bg-secondary/40 p-2">
        <Button size="icon" variant="ghost" disabled={!controlActive} onClick={() => sendInteract(active.id, { type: 'navigate', action: 'back' })} title="Back">
          <ArrowLeft className="h-4 w-4" />
        </Button>
        <Button size="icon" variant="ghost" disabled={!controlActive} onClick={() => sendInteract(active.id, { type: 'navigate', action: 'forward' })} title="Forward">
          <ArrowRight className="h-4 w-4" />
        </Button>
        <Button size="icon" variant="ghost" disabled={!controlActive} onClick={() => sendInteract(active.id, { type: 'navigate', action: 'reload' })} title="Reload">
          <RotateCw className="h-4 w-4" />
        </Button>
        <Button size="icon" variant="ghost" disabled={!controlActive} onClick={() => sendInteract(active.id, { type: 'scroll', deltaY: -450 })} title="Scroll Up">
          <ArrowUp className="h-4 w-4" />
        </Button>
        <Button size="icon" variant="ghost" disabled={!controlActive} onClick={() => sendInteract(active.id, { type: 'scroll', deltaY: 450 })} title="Scroll Down">
          <ArrowDown className="h-4 w-4" />
        </Button>

        <Button
          size="sm"
          variant={controlActive ? 'success' : 'outline'}
          onClick={() => setControlActive((v) => !v)}
        >
          <MousePointerClick className="h-3.5 w-3.5" />
          {controlActive ? 'Control Active' : 'Take Control'}
        </Button>

        <Button size="icon" variant="ghost" className="ml-auto" onClick={() => setFullscreen((f) => !f)} title="Toggle Fullscreen">
          {fullscreen ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
        </Button>
      </div>

      {/* Live Screenshot Canvas */}
      <div className="relative overflow-hidden rounded-lg border border-border bg-slate-950">
        {active.last_screenshot_base64 ? (
          <img
            ref={imgRef}
            src={`data:image/jpeg;base64,${active.last_screenshot_base64}`}
            alt="Live Playwright browser viewport"
            onClick={(e) => handleViewportClick(e, active.id)}
            className={`w-full select-none object-contain ${controlActive ? 'cursor-crosshair ring-2 ring-emerald-500/70' : ''}`}
          />
        ) : (
          <div className="flex h-56 items-center justify-center text-xs text-muted-foreground">
            No browser screenshot captured yet for this session.
          </div>
        )}
        <AnimatePresence>
          {ripple && (
            <motion.span
              key={ripple.key}
              initial={{ scale: 0.2, opacity: 0.9 }}
              animate={{ scale: 2.6, opacity: 0 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.45 }}
              style={{ left: `${ripple.x}%`, top: `${ripple.y}%` }}
              className="pointer-events-none absolute h-6 w-6 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-emerald-400"
            />
          )}
        </AnimatePresence>
      </div>

      {/* Remote Keyboard Bar */}
      {controlActive && (
        <div className="flex flex-wrap gap-2">
          <div className="relative flex-1 min-w-[180px]">
            <Keyboard className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
            <Input
              className="pl-9"
              placeholder="Type text into focused browser field..."
              value={typeText}
              onChange={(e) => setTypeText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && typeText) {
                  void sendInteract(active.id, { type: 'type', text: typeText });
                  setTypeText('');
                }
              }}
            />
          </div>
          <Button
            size="sm"
            onClick={() => {
              if (!typeText) return;
              void sendInteract(active.id, { type: 'type', text: typeText });
              setTypeText('');
            }}
          >
            Type
          </Button>
          <Button size="sm" variant="secondary" onClick={() => sendInteract(active.id, { type: 'press', key: 'Tab' })}>Tab</Button>
          <Button size="sm" variant="secondary" onClick={() => sendInteract(active.id, { type: 'press', key: 'Enter' })}>Enter</Button>
          <Button size="sm" variant="secondary" onClick={() => sendInteract(active.id, { type: 'press', key: 'Backspace' })}>Backspace</Button>
        </div>
      )}
    </div>
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="flex items-center gap-2.5 text-2xl font-bold tracking-tight">
            Live AI Agent Viewer
            <PulseDot color={wsConnected ? 'bg-emerald-500' : 'bg-amber-500'} />
          </h1>
          <p className="text-sm text-muted-foreground">
            Interactive Playwright control, live WebSocket frames, and human-in-the-loop pause controls · Session runtime: <code>{queueEngine}</code>{!queueDurable && <span className="ml-1 text-amber-500">(process-local, not durable)</span>}
          </p>
        </div>
        <Button variant="destructive" onClick={stopAll}>
          <Square className="h-4 w-4" /> Stop All
        </Button>
      </div>

      {!active ? (
        <EmptyState
          icon={<MonitorPlay className="h-6 w-6" />}
          title="No automation sessions yet"
          description="Launch an application agent from Find Jobs or AI Auto Apply to monitor and control real browser progress here."
        />
      ) : (
        <div className="grid gap-6 lg:grid-cols-3">
          <div className="space-y-4 lg:col-span-2">
            <AnimatePresence>
              {pendingForActive && (
                <motion.div initial={{ opacity: 0, scale: 0.98 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.98 }}>
                  <Card className="border-amber-500/40 bg-amber-500/10 p-5">
                    <div className="flex items-start gap-3">
                      <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-500" />
                      <div className="flex-1">
                        <p className="text-sm font-semibold text-amber-600 dark:text-amber-300">
                          Human Action Required: {pendingForActive.reason.replace(/_/g, ' ')}
                        </p>
                        <p className="mt-1 text-xs text-foreground/80">{pendingForActive.prompt_message}</p>
                        <div className="mt-4 flex flex-wrap gap-2">
                          <Button size="sm" variant="outline" onClick={() => setControlActive(true)}>
                            <MousePointerClick className="h-3.5 w-3.5" /> Take Browser Control
                          </Button>
                          <Button size="sm" variant="success" onClick={() => sendControl(active.id, 'resume')}>
                            <Play className="h-3.5 w-3.5" /> Complete & Resume Agent
                          </Button>
                          <Button size="sm" variant="secondary" onClick={() => sendControl(active.id, 'skip')}>
                            <SkipForward className="h-3.5 w-3.5" /> Skip
                          </Button>
                          <Button size="sm" variant="outline" onClick={() => sendControl(active.id, 'hold')}>
                            <Pause className="h-3.5 w-3.5" /> Hold
                          </Button>
                          <Button size="sm" variant="destructive" onClick={() => sendControl(active.id, 'cancel')}>
                            <XCircle className="h-3.5 w-3.5" /> Cancel
                          </Button>
                        </div>
                      </div>
                    </div>
                  </Card>
                </motion.div>
              )}
            </AnimatePresence>

            <Card className="p-5">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-sm font-semibold">{active.current_step || 'Session'}</p>
                  <p className="truncate text-xs text-muted-foreground">{active.portal_url}</p>
                </div>
                <Badge variant={active.status === 'completed' ? 'success' : active.status === 'failed' ? 'destructive' : 'warning'}>
                  {active.status}
                </Badge>
              </div>
              <Progress value={active.progress} className="mb-4" />
              {!fullscreen && viewportBlock}
            </Card>

            <Card className="p-5">
              <h2 className="mb-3 text-sm font-semibold">Live Execution Logs</h2>
              <div className="max-h-64 space-y-1.5 overflow-y-auto rounded-lg bg-secondary/40 p-3 font-mono text-xs">
                {(active.logs || []).map((log, idx) => (
                  <div key={idx} className="flex gap-2">
                    <span className="shrink-0 text-muted-foreground">{new Date(log.timestamp).toLocaleTimeString()}</span>
                    <span
                      className={
                        log.level === 'error'
                          ? 'text-rose-500'
                          : log.level === 'warn'
                            ? 'text-amber-500'
                            : log.level === 'success'
                              ? 'text-emerald-500'
                              : 'text-foreground'
                      }
                    >
                      {log.message}
                    </span>
                  </div>
                ))}
              </div>
            </Card>
          </div>

          <Card className="p-4">
            <h2 className="mb-3 text-sm font-semibold">Session History</h2>
            <div className="space-y-2">
              {sessions.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setSelectedId(s.id)}
                  className={`w-full rounded-lg border p-3 text-left transition-colors ${s.id === active.id ? 'border-primary bg-primary/10' : 'border-border hover:bg-secondary/50'}`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-xs font-semibold">{s.current_step || s.mode}</span>
                    <Badge variant={s.status === 'completed' ? 'success' : s.status === 'failed' ? 'destructive' : 'secondary'}>
                      {s.status}
                    </Badge>
                  </div>
                  <p className="mt-1 text-[11px] text-muted-foreground">{formatTimeAgo(s.updated_at)} · {s.progress}%</p>
                </button>
              ))}
            </div>
          </Card>
        </div>
      )}

      {/* Fullscreen Interactive Modal */}
      <AnimatePresence>
        {fullscreen && active && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex flex-col bg-background/95 p-4 backdrop-blur-xl"
          >
            <div className="mb-3 flex items-center justify-between">
              <p className="text-sm font-semibold">Fullscreen Live Browser — {active.portal_url}</p>
              <Button size="sm" variant="outline" onClick={() => setFullscreen(false)}>
                <Minimize2 className="h-4 w-4" /> Exit Fullscreen
              </Button>
            </div>
            <div className="flex-1 overflow-auto">{viewportBlock}</div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
