import { useEffect, useState } from 'react';
import { Mail, RefreshCw, Sparkles, Link2 } from 'lucide-react';
import { toast } from 'sonner';
import { apiRequest } from '../lib/api';
import { Button, Card, Input, Textarea, Badge } from '../components/ui/primitives';

export function EmailInboxPage() {
  const [status, setStatus] = useState<{ googleOAuthConfigured: boolean; connected: boolean; emailAddress: string | null } | null>(null);
  const [subject, setSubject] = useState('Interview Invitation — Software Engineer');
  const [body, setBody] = useState('We would like to invite you to a technical interview next week.');
  const [intent, setIntent] = useState<'accept_interview' | 'request_reschedule' | 'thank_you' | 'follow_up'>('accept_interview');
  const [draft, setDraft] = useState('');
  const [classification, setClassification] = useState<{ status: string | null; summary: string } | null>(null);

  useEffect(() => {
    apiRequest<{ googleOAuthConfigured: boolean; connected: boolean; emailAddress: string | null }>('/api/email/status')
      .then(setStatus)
      .catch(() => {});
  }, []);

  const connectGmail = async () => {
    try {
      const res = await apiRequest<{ url: string }>('/api/email/connect-url');
      window.location.href = res.url;
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gmail OAuth not configured');
    }
  };

  const generateDraft = async () => {
    try {
      const [cls, rep] = await Promise.all([
        apiRequest<{ status: string | null; summary: string }>('/api/email/classify', {
          method: 'POST',
          body: JSON.stringify({ subject, snippet: body }),
        }),
        apiRequest<{ draft: string }>('/api/email/draft-reply', {
          method: 'POST',
          body: JSON.stringify({ emailSubject: subject, emailBody: body, intent }),
        }),
      ]);
      setClassification(cls);
      setDraft(rep.draft);
      toast.success('Email classified and reply draft generated');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to generate reply');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Email Inbox & Gmail Sync</h1>
          <p className="text-sm text-muted-foreground">Read-only Google OAuth sync to detect confirmations, interviews, assessments, rejections, and offers.</p>
        </div>
        {status?.connected ? (
          <Badge variant="success"><Mail className="h-3.5 w-3.5" /> Connected: {status.emailAddress}</Badge>
        ) : (
          <Button onClick={connectGmail} variant="outline">
            <Link2 className="h-4 w-4" /> Connect Gmail (Read-Only)
          </Button>
        )}
      </div>

      {!status?.googleOAuthConfigured && (
        <Card className="border-amber-500/30 bg-amber-500/10 p-4 text-xs text-amber-700 dark:text-amber-300">
          Google OAuth is not configured on this server yet. Add <code>GOOGLE_CLIENT_ID</code> and <code>GOOGLE_CLIENT_SECRET</code> in <code>.env</code> to enable live Gmail sync. You can still test the email classifier & reply drafter below.
        </Card>
      )}

      <Card className="p-6 space-y-4">
        <h2 className="text-sm font-semibold">Email Status Classifier & Reply Draft Generator</h2>
        <Input value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="Email subject" />
        <Textarea value={body} onChange={(e) => setBody(e.target.value)} placeholder="Paste email snippet..." />
        <div className="flex flex-wrap gap-2">
          <select
            value={intent}
            onChange={(e) => setIntent(e.target.value as typeof intent)}
            className="h-10 rounded-lg border border-input bg-background px-3 text-sm"
          >
            <option value="accept_interview">Accept Interview</option>
            <option value="request_reschedule">Request Reschedule</option>
            <option value="thank_you">Thank You</option>
            <option value="follow_up">Application Follow-up</option>
          </select>
          <Button onClick={generateDraft}>
            <Sparkles className="h-4 w-4" /> Classify & Draft Reply
          </Button>
          {status?.connected && (
            <Button variant="secondary" onClick={() => apiRequest('/api/email/sync', { method: 'POST' }).then(() => toast.success('Synced Gmail'))}>
              <RefreshCw className="h-4 w-4" /> Sync Now
            </Button>
          )}
        </div>

        {classification && (
          <div className="rounded-lg border border-border bg-secondary/40 p-3 text-xs">
            Detected status: <Badge variant="info">{classification.status || 'No change'}</Badge> — {classification.summary}
          </div>
        )}

        {draft && (
          <div>
            <p className="mb-1 text-xs font-semibold text-muted-foreground">Draft Reply (Never sent automatically)</p>
            <Textarea value={draft} onChange={(e) => setDraft(e.target.value)} rows={6} />
          </div>
        )}
      </Card>
    </div>
  );
}
