import { Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import {
  ArrowRight,
  Bot,
  CheckCircle2,
  FileSearch,
  Lock,
  MonitorPlay,
  ShieldAlert,
  Sparkles,
  Sun,
  Moon,
} from 'lucide-react';
import { Button, Card, Badge } from '../components/ui/primitives';
import { AuroraBackground, PulseDot } from '../components/ui/motion';
import { useTheme } from '../context/ThemeContext';

const features = [
  {
    icon: FileSearch,
    title: 'Real Resume Analyzer & ATS Score',
    desc: 'Upload PDF or DOCX resumes to extract verified skills, education, projects, and generate tailored summaries & cover letters without inventing facts.',
  },
  {
    icon: Bot,
    title: 'AI Eligibility & Scam Detection',
    desc: 'Scores every real job feed listing against your profile, flags unresolved eligibility criteria, and warns about suspicious domains or upfront fees.',
  },
  {
    icon: MonitorPlay,
    title: 'Human-in-the-Loop Playwright Agent',
    desc: 'Automates official portal form-filling with live screenshots and logs. Automatically pauses on CAPTCHAs, OTPs, logins, and final approval.',
  },
  {
    icon: ShieldAlert,
    title: 'Zero Fake Success Claims',
    desc: 'Marks an application Applied only when confirmation evidence is detected. Treats job descriptions and emails as untrusted input against prompt injection.',
  },
];

export function LandingPage() {
  const { theme, toggleTheme } = useTheme();
  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="sticky top-0 z-30 border-b border-border/70 bg-background/80 backdrop-blur-xl">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-6">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-500 to-violet-600 text-white shadow-lg shadow-indigo-500/20">
              <Sparkles className="h-5 w-5" />
            </div>
            <span className="text-base font-bold tracking-tight">JobPilot AI</span>
          </div>
          <div className="flex items-center gap-3">
            <Button variant="ghost" size="icon" onClick={toggleTheme} aria-label="Toggle theme">
              {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </Button>
            <Link to="/auth">
              <Button variant="outline" size="sm">Sign In</Button>
            </Link>
            <Link to="/auth">
              <Button size="sm">Get Started <ArrowRight className="h-4 w-4" /></Button>
            </Link>
          </div>
        </div>
      </header>

      <section className="relative overflow-hidden py-24 lg:py-32">
        <AuroraBackground />
        <div className="relative mx-auto max-w-5xl px-6 text-center">
          <motion.div initial={{ opacity: 0, y: 18 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}>
            <Badge variant="default" className="mb-6">
              <PulseDot color="bg-emerald-400" className="mr-1" /> Transparent · Human-in-the-Loop · Official Portals First
            </Badge>
            <h1 className="text-4xl font-extrabold tracking-tight sm:text-6xl">
              Your Intelligent AI Career Agent —{' '}
              <span className="bg-gradient-to-r from-indigo-400 to-violet-400 bg-clip-text text-transparent">
                Always Under Your Control
              </span>
            </h1>
            <p className="mx-auto mt-6 max-w-2xl text-base text-muted-foreground sm:text-lg">
              Discover real jobs from public ATS feeds, verify eligibility against your reusable candidate profile,
              analyze PDF/DOCX resumes, and automate applications with Playwright — pausing whenever human verification or approval is required.
            </p>
            <div className="mt-10 flex flex-wrap items-center justify-center gap-4">
              <Link to="/auth">
                <Button size="lg">Launch JobPilot AI <ArrowRight className="h-4 w-4" /></Button>
              </Link>
              <a href="#workflow">
                <Button variant="outline" size="lg">How It Works</Button>
              </a>
            </div>
          </motion.div>
        </div>
      </section>

      <section id="workflow" className="mx-auto max-w-6xl px-6 pb-24">
        <div className="grid gap-6 md:grid-cols-2">
          {features.map((f, i) => (
            <motion.div
              key={f.title}
              initial={{ opacity: 0, y: 18 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
              transition={{ delay: i * 0.08 }}
            >
              <Card className="h-full p-6 transition-colors hover:border-primary/40">
                <div className="mb-4 flex h-11 w-11 items-center justify-center rounded-xl bg-primary/10 text-primary">
                  <f.icon className="h-5 w-5" />
                </div>
                <h3 className="text-lg font-semibold">{f.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{f.desc}</p>
              </Card>
            </motion.div>
          ))}
        </div>

        <Card className="mt-10 p-8">
          <h2 className="text-xl font-bold">Three Flexible Application Modes</h2>
          <div className="mt-6 grid gap-5 md:grid-cols-3">
            {[
              { name: 'Manual Mode', desc: 'Discover, score, and redirect straight to official company career portals.' },
              { name: 'Semi-Automatic (Default)', desc: 'Auto-fill verified fields, prepare cover letters, and wait for your approval before submit.' },
              { name: 'Automatic Mode', desc: 'Apply within explicit preferences and daily caps. Always pauses on CAPTCHA, OTP, or unknown questions.' },
            ].map((m) => (
              <div key={m.name} className="rounded-xl border border-border bg-secondary/40 p-5">
                <p className="flex items-center gap-2 font-semibold">
                  <CheckCircle2 className="h-4 w-4 text-emerald-500" /> {m.name}
                </p>
                <p className="mt-2 text-sm text-muted-foreground">{m.desc}</p>
              </div>
            ))}
          </div>
        </Card>
      </section>

      <footer className="border-t border-border py-8 text-center text-xs text-muted-foreground">
        JobPilot AI — Built with React, TypeScript, Express, Supabase PostgreSQL, and Playwright. Never bypasses CAPTCHA, MFA, or portal access controls.
      </footer>
    </div>
  );
}
