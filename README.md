# JobPilot AI — Full-Stack AI Job Search & Auto Apply Platform

A production-oriented AI career assistant featuring real job discovery from authorized public ATS feeds, PDF/DOCX resume analysis, deterministic eligibility scoring, heuristic scam detection, and a human-in-the-loop Playwright browser automation agent.

## Core Principles

- **Zero Fabricated Success**: Applications are only marked `Applied` when confirmation text or an application ID is detected on the portal.
- **Zero Invented Candidate Facts**: Tailored summaries, cover letters, and form fills use only verified candidate profile data.
- **Human-in-the-Loop Safety**: Playwright automatically pauses on CAPTCHA, Email/Mobile OTP, login/password walls, unknown screening questions, mandatory consent, and final submission approval (in default Semi-Automatic Mode).
- **Prompt Injection Defense**: Job descriptions, external pages, and email bodies are wrapped in `<untrusted_*>` delimiters and treated strictly as data.
- **No Anti-Bot / Access Control Bypass**: Respects terms of service, API limits, and never solves CAPTCHAs or MFA challenges automatically.

---

## Architecture

- **`client/`**: React 18, TypeScript, Vite, Tailwind CSS, Framer Motion, Recharts, Lucide Icons, Sonner
- **`server/`**: Node.js, Express, TypeScript, WebSocket (`ws`), Zod, Multer, `pdf-parse`, `mammoth`, Playwright, optional BullMQ/Redis, optional `googleapis`
- **`supabase/migrations/`**: Complete 26-table PostgreSQL schema with foreign-key indexes, unique constraints (including duplicate application prevention), `updated_at` triggers, `private.is_admin()` helper, and strict Row Level Security (RLS) on every public table

---

## Quick Start (Local Development)

### 1. Install Dependencies

```bash
npm install
# Optional: install Playwright Chromium binary for live browser automation tests
npx playwright install chromium
```

### 2. Configure Environment

Copy `.env.example` to `.env` (for the server) and create `client/.env` with the `VITE_*` variables.

- **Without Supabase env vars**: The app runs cleanly in **Local Dev Mode** using an isolated JSON dev store (`server/data/store.json`). The first local user automatically gets the `admin` role for testing the Admin Panel.
- **With Supabase env vars**: Run the migration in `supabase/migrations/20261224000001_initial_schema.sql` inside your Supabase SQL Editor or via `supabase db push`.

### 3. Run Locally

```bash
npm run dev
```

- Frontend: `http://localhost:5173`
- Backend API: `http://localhost:4000`
- WebSocket: `ws://localhost:4000/ws`
- Test-Only Mock Career Portal: `http://localhost:4000/api/mock-portal/apply` (append `?captcha=true` to test HITL pause)

### 4. Build & Test

```bash
npm run typecheck
npm run test
npm run build
```

---

## API Keys & Free-Tier Services

| Service | Purpose | Cost / Free Tier | Env Variables |
| --- | --- | --- | --- |
| **Supabase** | PostgreSQL DB + Auth (Google, Email OTP, Password) | Free tier available | `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` |
| **Gemini API** | Tailored summaries, cover letters, reply drafts, interview prep | Free tier available via Google AI Studio | `AI_PROVIDER=gemini`, `GEMINI_API_KEY` |
| **OpenAI API** | Alternative LLM provider | Paid API | `AI_PROVIDER=openai`, `OPENAI_API_KEY` |
| **Ollama** | Local LLM option | Free (local hardware) | `AI_PROVIDER=ollama`, `OLLAMA_BASE_URL` |
| **Upstash Redis** | BullMQ distributed queue | Free tier available (optional — falls back to in-process async queue) | `REDIS_URL` |
| **Google Cloud OAuth** | Read-only Gmail sync for status detection | Free OAuth app (verification required for public production) | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI` |

---

## Deployment

- **Frontend (`client/`) → Vercel**:
  - Root Directory: `client`
  - Build Command: `npm run build`
  - Output Directory: `dist`
  - Env Vars: `VITE_API_URL`, `VITE_WS_URL`, `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`
- **Backend (`server/`) → Render (or Railway / Fly.io)**:
  - Root Directory: `server`
  - Build Command: `npm run build`
  - Start Command: `npm start`
  - Note: Playwright Chromium requires a container/service with sufficient RAM (512 MB+ recommended; Render free tier may sleep or hit memory limits during headless browser runs).

---

## Honest Limitations & Portal Support

- **Public Job Feeds Implemented Live**: Arbeitnow, Remotive, and public Greenhouse job boards.
- **Commercial Job Boards (LinkedIn, Indeed, Naukri, Internshala, Wellfound, Glassdoor, Foundit, Superset)**: Not scraped directly because their APIs are restricted or require partner authorization. Users can track and open those portals via Manual Mode.
- **Enterprise ATS Portals (Workday, SmartRecruiters, Lever, Ashby)**: Often require account creation, login, or CAPTCHAs; Playwright runs the universal form-detection engine and pauses for user assistance whenever login/verification appears.
- **Gmail Integration**: Configured with `gmail.readonly` only. JobPilot AI drafts replies for review and never sends emails automatically.
