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
}

export function getAIStatus(): AIStatus {
  if (config.ai.provider === 'gemini' && config.ai.geminiApiKey) {
    return { provider: 'gemini', model: config.ai.geminiModel, configured: true };
  }
  if (config.ai.provider === 'openai' && config.ai.openaiApiKey) {
    return { provider: 'openai', model: config.ai.openaiModel, configured: true };
  }
  if (config.ai.provider === 'openrouter' && config.ai.openrouterApiKey) {
    return { provider: 'openrouter', model: config.ai.openrouterModel, configured: true };
  }
  if (config.ai.provider === 'ollama') {
    return { provider: 'ollama', model: config.ai.ollamaModel, configured: true };
  }
  return { provider: 'deterministic_fallback', model: 'rule-based-v1', configured: false };
}

/**
 * Calls the configured LLM provider (Gemini, OpenAI, or Ollama).
 * Returns null when no API key is configured so callers fall back honestly to deterministic logic.
 */
export async function generateAIText(opts: AIRequestOptions): Promise<string | null> {
  const status = getAIStatus();
  if (!status.configured) return null;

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
      if (!res.ok) return null;
      const data = (await res.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      };
      return data.candidates?.[0]?.content?.parts?.[0]?.text?.trim() || null;
    }

    if (status.provider === 'openai') {
      const res = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${config.ai.openaiApiKey}`,
        },
        body: JSON.stringify({
          model: status.model,
          temperature: opts.temperature ?? 0.3,
          max_tokens: opts.maxTokens ?? 1200,
          messages: [
            { role: 'system', content: opts.systemPrompt },
            { role: 'user', content: opts.userPrompt },
          ],
        }),
        signal: AbortSignal.timeout(20000),
      });
      if (!res.ok) return null;
      const data = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
      return data.choices?.[0]?.message?.content?.trim() || null;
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
        body: JSON.stringify({
          model: status.model,
          temperature: opts.temperature ?? 0.3,
          max_tokens: opts.maxTokens ?? 1200,
          messages: [
            { role: 'system', content: opts.systemPrompt },
            { role: 'user', content: opts.userPrompt },
          ],
        }),
        signal: AbortSignal.timeout(30000),
      });
      if (!res.ok) return null;
      const data = await res.json() as { choices?: Array<{ message?: { content?: string } }> };
      return data.choices?.[0]?.message?.content?.trim() || null;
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
      if (!res.ok) return null;
      const data = (await res.json()) as { message?: { content?: string } };
      return data.message?.content?.trim() || null;
    }
  } catch {
    return null;
  }

  return null;
}
