import { config } from '../config.js';

export interface AIRequestOptions {
  systemPrompt: string;
  userPrompt: string;
  temperature?: number;
  maxTokens?: number;
}

export interface AIStatus {
  provider: string;
  model: string;
  configured: boolean;
  lastRequestStatus: 'not_tested' | 'success' | 'failed';
  lastErrorCode: string | null;
}

let lastRequestStatus: AIStatus['lastRequestStatus'] = 'not_tested';
let lastErrorCode: string | null = null;

export function buildOpenAIRequest(model: string, opts: AIRequestOptions) {
  return {
    model,
    temperature: opts.temperature ?? 0.3,
    max_tokens: opts.maxTokens ?? 1200,
    messages: [
      { role: 'system' as const, content: opts.systemPrompt },
      { role: 'user' as const, content: opts.userPrompt },
    ],
  };
}

export function buildOpenRouterRequest(model: string, opts: AIRequestOptions) {
  // GPT Astra currently does not accept temperature; omitting it is also safe
  // for other OpenRouter models and avoids provider-specific parameter errors.
  return {
    model,
    max_tokens: opts.maxTokens ?? 1200,
    messages: [
      { role: 'system' as const, content: opts.systemPrompt },
      { role: 'user' as const, content: opts.userPrompt },
    ],
  };
}

export function getAIStatus(): AIStatus {
  if (config.ai.provider === 'gemini' && config.ai.geminiApiKey) {
    return { provider: 'gemini', model: config.ai.geminiModel, configured: true, lastRequestStatus, lastErrorCode };
  }
  if (config.ai.provider === 'openai' && config.ai.openaiApiKey) {
    return { provider: 'openai', model: config.ai.openaiModel, configured: true, lastRequestStatus, lastErrorCode };
  }
  if (config.ai.provider === 'openrouter' && config.ai.openrouterApiKey) {
    return { provider: 'openrouter', model: config.ai.openrouterModel, configured: true, lastRequestStatus, lastErrorCode };
  }
  if (config.ai.provider === 'ollama') {
    return { provider: 'ollama', model: config.ai.ollamaModel, configured: true, lastRequestStatus, lastErrorCode };
  }
  return { provider: 'deterministic_fallback', model: 'rule-based-v1', configured: false, lastRequestStatus, lastErrorCode };
}

/**
 * Calls the configured LLM provider (Gemini, OpenAI, OpenRouter, or Ollama).
 * Returns null when no API key is configured so callers fall back honestly to deterministic logic.
 */
export async function generateAIText(opts: AIRequestOptions): Promise<string | null> {
  const status = getAIStatus();
  if (!status.configured) return null;
  lastAIRequestStart();

  try {
    if (status.provider === 'gemini') {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(status.model)}:generateContent?key=${encodeURIComponent(config.ai.geminiApiKey)}`;
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: opts.systemPrompt }] },
          contents: [{ role: 'user', parts: [{ text: opts.userPrompt }] }],
          generationConfig: {
            temperature: opts.temperature ?? 0.3,
            maxOutputTokens: opts.maxTokens ?? 1200,
          },
        }),
        signal: AbortSignal.timeout(20000),
      });
      if (!res.ok) return markFailure(`HTTP_${res.status}`);
      const data = (await res.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      };
      const text = data.candidates?.[0]?.content?.parts?.[0]?.text?.trim() || null;
      return text ? markSuccess(text) : markFailure('EMPTY_RESPONSE');
    }

    if (status.provider === 'openai') {
      const res = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${config.ai.openaiApiKey}`,
        },
        body: JSON.stringify(buildOpenAIRequest(status.model, opts)),
        signal: AbortSignal.timeout(20000),
      });
      if (!res.ok) return markFailure(`HTTP_${res.status}`);
      const data = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
      const text = data.choices?.[0]?.message?.content?.trim() || null;
      return text ? markSuccess(text) : markFailure('EMPTY_RESPONSE');
    }


    if (status.provider === 'openrouter') {
      const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${config.ai.openrouterApiKey}`,
          'HTTP-Referer': config.clientUrl,
          'X-Title': 'JobPilot AI',
        },
        body: JSON.stringify(buildOpenRouterRequest(status.model, opts)),
        signal: AbortSignal.timeout(30000),
      });
      if (!res.ok) return markFailure(`HTTP_${res.status}`);
      const data = await res.json() as { choices?: Array<{ message?: { content?: string } }> };
      const text = data.choices?.[0]?.message?.content?.trim() || null;
      return text ? markSuccess(text) : markFailure('EMPTY_RESPONSE');
    }

    if (status.provider === 'ollama') {
      const res = await fetch(`${config.ai.ollamaBaseUrl}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: status.model,
          stream: false,
          messages: [
            { role: 'system', content: opts.systemPrompt },
            { role: 'user', content: opts.userPrompt },
          ],
        }),
        signal: AbortSignal.timeout(30000),
      });
      if (!res.ok) return markFailure(`HTTP_${res.status}`);
      const data = (await res.json()) as { message?: { content?: string } };
      const text = data.message?.content?.trim() || null;
      return text ? markSuccess(text) : markFailure('EMPTY_RESPONSE');
    }
  } catch (err) {
    console.warn('[AI] Provider request failed:', err instanceof Error ? err.name : 'UnknownError');
    return markFailure('NETWORK_ERROR');
  }

  return null;
}

function lastAIRequestStart(): void {
  lastRequestStatus = 'not_tested';
  lastErrorCode = null;
}

function markFailure(code: string): null {
  lastRequestStatus = 'failed';
  lastErrorCode = code;
  console.warn(`[AI] Generation failed: ${code}`);
  return null;
}

function markSuccess<T extends string>(text: T): T {
  lastRequestStatus = 'success';
  lastErrorCode = null;
  return text;
}
