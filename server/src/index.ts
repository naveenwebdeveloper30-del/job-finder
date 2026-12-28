import express from 'express';
import http from 'http';
import { WebSocketServer } from 'ws';
import { config } from './config.js';
import { applySecurityMiddleware } from './middleware/security.js';
import { errorHandler } from './middleware/errorHandler.js';
import { attachWebSocketServer } from './services/notificationService.js';
import { initializeQueue } from './services/queueService.js';
import { startDiscoveryScheduler } from './services/jobDiscovery.js';
import { isUsingSupabase } from './db/store.js';
import { getAIStatus } from './services/aiEngine.js';
import { getBrowserRuntimeStatus, initializeBrowserRuntime, recoverInterruptedSessionsAtStartup } from './services/playwrightAgent.js';

import { authRouter } from './routes/auth.js';
import { profileRouter } from './routes/profile.js';
import { resumesRouter } from './routes/resumes.js';
import { jobsRouter } from './routes/jobs.js';
import { applicationsRouter } from './routes/applications.js';
import { agentRouter } from './routes/agent.js';
import { emailRouter } from './routes/email.js';
import { interviewsRouter } from './routes/interviews.js';
import { notificationsRouter } from './routes/notifications.js';
import { adminRouter } from './routes/admin.js';
import { mockPortalRouter } from './routes/mockPortal.js';

const app = express();
const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws' });

applySecurityMiddleware(app);
app.use(express.json({ limit: '2mb' }));
app.use(express.urlencoded({ extended: true, limit: '2mb' }));

// Health check
app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    service: 'JobPilot AI API',
    database: isUsingSupabase() ? 'supabase_postgresql' : 'local_json_dev',
    ai: getAIStatus(),
    browser: getBrowserRuntimeStatus(),
    uptimeSeconds: Math.round(process.uptime()),
  });
});

// Routes
app.use('/api/auth', authRouter);
app.use('/api/profile', profileRouter);
app.use('/api/resumes', resumesRouter);
app.use('/api/jobs', jobsRouter);
app.use('/api/applications', applicationsRouter);
app.use('/api/agent', agentRouter);
app.use('/api/email', emailRouter);
app.use('/api/interviews', interviewsRouter);
app.use('/api/notifications', notificationsRouter);
app.use('/api/admin', adminRouter);
app.use('/api/mock-portal', mockPortalRouter);

app.use(errorHandler);

attachWebSocketServer(wss);

async function bootstrap() {
  await initializeQueue();
  try {
    await recoverInterruptedSessionsAtStartup();
  } catch (err) {
    console.error('[AgentRecovery] Could not reconcile previous browser sessions:', err);
  }
  await initializeBrowserRuntime();
  if (config.nodeEnv !== 'test') startDiscoveryScheduler();
  server.listen(config.port, () => {
    const ai = getAIStatus();
    console.log(`\n🚀 JobPilot AI server listening on http://localhost:${config.port}`);
    console.log(`   Database : ${isUsingSupabase() ? 'Supabase PostgreSQL' : 'Local JSON dev store (set SUPABASE_URL to connect)'}`);
    console.log(`   AI Engine: ${ai.provider} (${ai.model})${ai.configured ? '' : ' — deterministic fallback'}`);
    console.log(`   Mock Portal: ${config.playwright.enableMockPortal ? 'Enabled at /api/mock-portal/apply (testing only)' : 'Disabled'}`);
    console.log(`   WebSocket: ws://localhost:${config.port}/ws\n`);
  });
}

void bootstrap();
