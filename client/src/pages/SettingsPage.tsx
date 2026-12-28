import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Download, Trash2, ShieldCheck, Sparkles } from 'lucide-react';
import { toast } from 'sonner';
import { apiDownload, apiRequest } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { Button, Card, Badge } from '../components/ui/primitives';

export function SettingsPage() {
  const { user, signOut, refreshProfile } = useAuth();
  const navigate = useNavigate();
  const [consent, setConsent] = useState(Boolean(user?.privacy_consent));
  const [sysStatus, setSysStatus] = useState<{ supabaseConfigured: boolean; ai: { provider: string; model: string; configured: boolean; lastRequestStatus?: 'not_tested' | 'success' | 'failed'; lastErrorCode?: string | null }; queue: string } | null>(null);
  const [aiTestLoading, setAiTestLoading] = useState(false);

  useEffect(() => {
    apiRequest<typeof sysStatus>('/api/auth/status').then(setSysStatus).catch(() => {});
  }, []);

  const saveConsent = async () => {
    await apiRequest('/api/auth/settings', {
      method: 'PATCH',
      body: JSON.stringify({ privacy_consent: consent }),
    });
    await refreshProfile();
    toast.success('Privacy consent updated');
  };

  const testAIConnection = async () => {
    setAiTestLoading(true);
    try {
      const result = await apiRequest<{ ok: boolean; provider: string; model: string; ai: NonNullable<typeof sysStatus>['ai'] }>('/api/auth/ai-test', {
        method: 'POST',
        body: JSON.stringify({}),
      });
      setSysStatus((current) => current ? { ...current, ai: result.ai } : current);
      toast.success(`AI connected: ${result.model}`);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'AI connection test failed';
      apiRequest<typeof sysStatus>('/api/auth/status').then(setSysStatus).catch(() => {});
      toast.error(message);
    } finally {
      setAiTestLoading(false);
    }
  };

  const deleteAccount = async () => {
    if (!window.confirm('Permanently delete your account and all stored application data?')) return;
    await apiRequest('/api/auth/account', { method: 'DELETE' });
    await signOut();
    toast.success('Account deleted');
    navigate('/');
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Settings & Privacy</h1>
        <p className="text-sm text-muted-foreground">Manage consent, data export, connected integrations, and account deletion.</p>
      </div>

      <Card className="p-6 space-y-4">
        <h2 className="text-sm font-semibold">System & Free-Tier Integration Status</h2>
        <div className="flex flex-wrap gap-2 text-xs">
          <Badge variant={sysStatus?.supabaseConfigured ? 'success' : 'warning'}>
            Database: {sysStatus?.supabaseConfigured ? 'Supabase PostgreSQL' : 'Local Dev JSON Store'}
          </Badge>
          <Badge variant={sysStatus?.ai.configured ? 'success' : 'secondary'}>
            AI Engine: {sysStatus?.ai.provider} ({sysStatus?.ai.model})
          </Badge>
          <Badge variant="info">Queue: {sysStatus?.queue || 'in_process'}</Badge>
        </div>
      </Card>

      <Card className="p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold">AI Provider Connection</h2>
            <p className="text-xs text-muted-foreground">Send one short live request to verify the configured model. This uses your provider quota.</p>
          </div>
          <Button onClick={testAIConnection} disabled={!sysStatus?.ai.configured || aiTestLoading}>
            <Sparkles className="h-4 w-4" /> {aiTestLoading ? 'Testing…' : 'Test AI Connection'}
          </Button>
        </div>
        <div className="flex flex-wrap gap-2 text-xs">
          <Badge variant={sysStatus?.ai.lastRequestStatus === 'success' ? 'success' : sysStatus?.ai.lastRequestStatus === 'failed' ? 'warning' : 'secondary'}>
            Last request: {sysStatus?.ai.lastRequestStatus || 'not tested'}
          </Badge>
          {sysStatus?.ai.lastErrorCode && <Badge variant="warning">Error: {sysStatus.ai.lastErrorCode}</Badge>}
        </div>
      </Card>

      <Card className="p-6 space-y-4">
        <h2 className="text-sm font-semibold">Privacy & Consent</h2>
        <label className="flex items-start gap-3 text-sm">
          <input type="checkbox" className="mt-1" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
          <span>
            I consent to JobPilot AI storing my verified candidate profile, uploaded resumes, and application logs solely to assist with my job search. JobPilot AI will never invent credentials, bypass CAPTCHAs, or store third-party portal passwords.
          </span>
        </label>
        <Button onClick={saveConsent}><ShieldCheck className="h-4 w-4" /> Save Consent Preferences</Button>
      </Card>

      <Card className="flex flex-wrap items-center justify-between gap-4 p-6">
        <div>
          <h2 className="text-sm font-semibold">Export My Data</h2>
          <p className="text-xs text-muted-foreground">Download a complete JSON copy of your profile, skills, applications, and preferences.</p>
        </div>
        <Button variant="outline" onClick={() => apiDownload('/api/auth/export', 'jobpilot-data-export.json')}>
          <Download className="h-4 w-4" /> Export JSON
        </Button>
      </Card>

      <Card className="flex flex-wrap items-center justify-between gap-4 border-rose-500/30 p-6">
        <div>
          <h2 className="text-sm font-semibold text-rose-500">Danger Zone — Delete Account</h2>
          <p className="text-xs text-muted-foreground">Permanently removes your account and all associated records.</p>
        </div>
        <Button variant="destructive" onClick={deleteAccount}>
          <Trash2 className="h-4 w-4" /> Delete Account
        </Button>
      </Card>
    </div>
  );
}
