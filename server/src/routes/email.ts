import { Router } from 'express';
import { z } from 'zod';
import { google } from 'googleapis';
import { config } from '../config.js';
import { dbStore } from '../db/store.js';
import { requireAuth } from '../middleware/auth.js';
import { encryptSecret, decryptSecret, signOAuthState, verifyOAuthState } from '../utils/crypto.js';
import {
  classifyJobEmail,
  createOAuthClient,
  generateEmailReplyDraft,
  getGmailAuthUrl,
  GMAIL_SCOPES,
} from '../services/emailSync.js';

export const emailRouter = Router();

emailRouter.get('/status', requireAuth, async (req, res, next) => {
  try {
    const integration = await dbStore.findOne('email_integrations', { user_id: req.user!.id });
    res.json({
      googleOAuthConfigured: config.google.isConfigured,
      connected: Boolean(integration?.is_connected),
      emailAddress: integration?.email_address || null,
      lastSyncedAt: integration?.last_synced_at || null,
      scopes: GMAIL_SCOPES,
    });
  } catch (err) {
    next(err);
  }
});

emailRouter.get('/connect-url', requireAuth, (req, res) => {
  const url = getGmailAuthUrl(signOAuthState(req.user!.id));
  if (!url) {
    res.status(503).json({
      error: 'Google OAuth credentials (GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET) are not configured on the server yet.',
    });
    return;
  }
  res.json({ url });
});

emailRouter.get('/callback', async (req, res) => {
  const code = String(req.query.code || '');
  const stateRaw = String(req.query.state || '');
  const userId = verifyOAuthState(stateRaw);
  const client = createOAuthClient();
  if (!client || !code || !userId) {
    res.redirect(`${config.clientUrl}/email?error=oauth_invalid_state`);
    return;
  }
  try {
    const { tokens } = await client.getToken(code);
    client.setCredentials(tokens);
    const oauth2 = google.oauth2({ version: 'v2', auth: client });
    const me = await oauth2.userinfo.get();
    await dbStore.upsert('email_integrations', {
      user_id: userId,
      provider: 'gmail',
      email_address: me.data.email || null,
      scopes: GMAIL_SCOPES,
      encrypted_access_token: tokens.access_token ? encryptSecret(tokens.access_token) : null,
      encrypted_refresh_token: tokens.refresh_token ? encryptSecret(tokens.refresh_token) : null,
      token_expires_at: tokens.expiry_date ? new Date(tokens.expiry_date).toISOString() : null,
      is_connected: true,
      last_synced_at: null,
    }, ['user_id']);
    res.redirect(`${config.clientUrl}/email?connected=true`);
  } catch {
    res.redirect(`${config.clientUrl}/email?error=token_exchange_failed`);
  }
});

emailRouter.post('/sync', requireAuth, async (req, res, next) => {
  try {
    const integration = await dbStore.findOne('email_integrations', { user_id: req.user!.id });
    if (!integration?.is_connected || !integration.encrypted_access_token) {
      res.status(400).json({ error: 'Gmail is not connected. Connect your Google account first.' });
      return;
    }
    const client = createOAuthClient();
    if (!client) {
      res.status(503).json({ error: 'Google OAuth not configured on server.' });
      return;
    }
    client.setCredentials({
      access_token: decryptSecret(String(integration.encrypted_access_token)),
      refresh_token: integration.encrypted_refresh_token ? decryptSecret(String(integration.encrypted_refresh_token)) : undefined,
    });
    const gmail = google.gmail({ version: 'v1', auth: client });
    const list = await gmail.users.messages.list({
      userId: 'me',
      maxResults: 15,
      q: 'subject:(application OR interview OR assessment OR offer OR applying)',
    });
    const messages = [];
    for (const m of list.data.messages || []) {
      if (!m.id) continue;
      const detail = await gmail.users.messages.get({ userId: 'me', id: m.id, format: 'metadata', metadataHeaders: ['Subject', 'From', 'Date'] });
      const headers = detail.data.payload?.headers || [];
      const subject = headers.find((h) => h.name === 'Subject')?.value || '(No Subject)';
      const from = headers.find((h) => h.name === 'From')?.value || '';
      const date = headers.find((h) => h.name === 'Date')?.value || '';
      const snippet = detail.data.snippet || '';
      const classification = classifyJobEmail(subject, snippet);
      messages.push({ id: m.id, subject, from, date, snippet, classification });
    }
    await dbStore.update('email_integrations', String(integration.id), { last_synced_at: new Date().toISOString() });
    res.json({ messages });
  } catch (err) {
    next(err);
  }
});

emailRouter.post('/classify', requireAuth, async (req, res, next) => {
  try {
    const parsed = z.object({ subject: z.string(), snippet: z.string().default('') }).parse(req.body);
    res.json(classifyJobEmail(parsed.subject, parsed.snippet));
  } catch (err) {
    next(err);
  }
});

emailRouter.post('/draft-reply', requireAuth, async (req, res, next) => {
  try {
    const parsed = z.object({
      emailSubject: z.string().min(1),
      emailBody: z.string().default(''),
      intent: z.enum(['accept_interview', 'request_reschedule', 'thank_you', 'follow_up']),
    }).parse(req.body);

    const draft = await generateEmailReplyDraft({
      ...parsed,
      candidateName: req.user!.fullName || req.user!.email.split('@')[0],
    });
    res.json({ draft, note: 'Draft generated for your review. JobPilot AI never sends emails without explicit user authorization.' });
  } catch (err) {
    next(err);
  }
});

emailRouter.delete('/disconnect', requireAuth, async (req, res, next) => {
  try {
    await dbStore.remove('email_integrations', { user_id: req.user!.id });
    res.json({ disconnected: true });
  } catch (err) {
    next(err);
  }
});
