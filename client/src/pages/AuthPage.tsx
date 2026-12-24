import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { Sparkles, Mail, Lock, ShieldCheck } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '../context/AuthContext';
import { Button, Card, Input, Badge } from '../components/ui/primitives';

export function AuthPage() {
  const { supabaseMode, signInWithEmail, signUpWithEmail, signInWithGoogle, sendEmailOtp, verifyEmailOtp, resetPassword, signInLocalDev } = useAuth();
  const navigate = useNavigate();
  const [mode, setMode] = useState<'login' | 'signup' | 'otp' | 'forgot'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [busy, setBusy] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      if (!supabaseMode) {
        await signInLocalDev(email || 'candidate@jobpilot.local');
        toast.success('Signed into local dev workspace');
        navigate('/dashboard');
        return;
      }
      if (mode === 'login') {
        await signInWithEmail(email, password);
        toast.success('Welcome back!');
        navigate('/dashboard');
      } else if (mode === 'signup') {
        await signUpWithEmail(email, password, fullName);
        toast.success('Account created! Check your email to verify.');
        setMode('login');
      } else if (mode === 'otp') {
        if (!otpSent) {
          await sendEmailOtp(email);
          setOtpSent(true);
          toast.success('OTP code sent to your email.');
        } else {
          await verifyEmailOtp(email, otpCode);
          toast.success('Email verified!');
          navigate('/dashboard');
        }
      } else if (mode === 'forgot') {
        await resetPassword(email);
        toast.success('Password reset link sent to your email.');
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Authentication failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-background p-4">
      <div className="w-full max-w-md">
        <div className="mb-6 flex flex-col items-center text-center">
          <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-indigo-500 to-violet-600 text-white shadow-lg shadow-indigo-500/25">
            <Sparkles className="h-6 w-6" />
          </div>
          <h1 className="text-2xl font-bold">JobPilot AI</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {supabaseMode ? 'Sign in with Supabase Auth' : 'Local development workspace (Supabase optional)'}
          </p>
        </div>

        <Card className="p-6">
          {!supabaseMode && (
            <div className="mb-4 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-600 dark:text-amber-300">
              <p className="font-semibold flex items-center gap-1.5">
                <ShieldCheck className="h-4 w-4" /> Local Mode Active
              </p>
              <p className="mt-1">
                <code>VITE_SUPABASE_URL</code> is not set. Enter any email to test locally with the JSON dev store. Configure Supabase env vars for production OAuth, Email OTP, and PostgreSQL RLS.
              </p>
            </div>
          )}

          {supabaseMode && (
            <div className="mb-4 flex gap-1 rounded-lg bg-secondary p-1 text-xs font-medium">
              {(['login', 'signup', 'otp', 'forgot'] as const).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => { setMode(tab); setOtpSent(false); }}
                  className={`flex-1 rounded-md py-1.5 capitalize transition-colors ${mode === tab ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground'}`}
                >
                  {tab === 'otp' ? 'Email OTP' : tab}
                </button>
              ))}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            {supabaseMode && mode === 'signup' && (
              <div>
                <label className="mb-1.5 block text-xs font-medium">Full Name</label>
                <Input required value={fullName} onChange={(e) => setFullName(e.target.value)} placeholder="Alex Johnson" />
              </div>
            )}

            <div>
              <label className="mb-1.5 flex items-center gap-1.5 text-xs font-medium">
                <Mail className="h-3.5 w-3.5 text-muted-foreground" /> Email Address
              </label>
              <Input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
              />
            </div>

            {supabaseMode && (mode === 'login' || mode === 'signup') && (
              <div>
                <label className="mb-1.5 flex items-center gap-1.5 text-xs font-medium">
                  <Lock className="h-3.5 w-3.5 text-muted-foreground" /> Password
                </label>
                <Input
                  type="password"
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                />
              </div>
            )}

            {supabaseMode && mode === 'otp' && otpSent && (
              <div>
                <label className="mb-1.5 block text-xs font-medium">Verification Code (OTP)</label>
                <Input required value={otpCode} onChange={(e) => setOtpCode(e.target.value)} placeholder="123456" />
              </div>
            )}

            <Button type="submit" className="w-full" disabled={busy}>
              {busy
                ? 'Please wait...'
                : !supabaseMode
                  ? 'Continue to Local Workspace'
                  : mode === 'login'
                    ? 'Sign In'
                    : mode === 'signup'
                      ? 'Create Account'
                      : mode === 'otp'
                        ? otpSent ? 'Verify OTP' : 'Send OTP Code'
                        : 'Send Reset Link'}
            </Button>
          </form>

          {supabaseMode && (
            <>
              <div className="my-4 flex items-center gap-3 text-xs text-muted-foreground">
                <div className="h-px flex-1 bg-border" /> OR <div className="h-px flex-1 bg-border" />
              </div>
              <Button
                variant="outline"
                className="w-full"
                type="button"
                onClick={() => signInWithGoogle().catch((e) => toast.error(e.message))}
              >
                Continue with Google
              </Button>
            </>
          )}
        </Card>

        <div className="mt-4 flex justify-center">
          <Badge variant="outline">First local user automatically receives Admin role for testing</Badge>
        </div>
      </div>
    </div>
  );
}
