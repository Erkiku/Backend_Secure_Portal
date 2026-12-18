import type { AIProviderType } from '@/types';

export interface ProviderChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

export interface ProviderCallInput {
  provider: AIProviderType;
  model: string;
  prompt: string;
  context?: string;
  history?: ProviderChatMessage[];
  timeoutMs?: number;
}

export interface ProviderCallOutput {
  reply: string;
  promptTokens: number;
  completionTokens: number;
  provider: AIProviderType;
  model: string;
}

const SYSTEM_INSTRUCTION =
  'You are an engineering assistant in a Limited-AI Hackathon. Provide concise, accurate architectural and debugging guidance. Do not output fabricated test results.';

export async function callAIProvider(
  input: ProviderCallInput
): Promise<ProviderCallOutput> {
  const apiKey = process.env.AI_API_KEY;
  if (!apiKey) {
    throw new Error('Server AI_API_KEY is not configured.');
  }

  const timeoutMs =
    input.timeoutMs ?? Number(process.env.AI_REQUEST_TIMEOUT_MS ?? 25000);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    if (input.provider === 'openai') {
      return await callOpenAI(apiKey, input, controller.signal);
    }
    return await callGemini(apiKey, input, controller.signal);
  } finally {
    clearTimeout(timer);
  }
}

async function callGemini(
  apiKey: string,
  input: ProviderCallInput,
  signal: AbortSignal
): Promise<ProviderCallOutput> {
  const model = input.model || process.env.AI_MODEL || 'gemini-2.5-flash';
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    model
  )}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const contents = [
    ...(input.history ?? []).map((msg) => ({
      role: msg.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: msg.content }],
    })),
    {
      role: 'user',
      parts: [
        {
          text: input.context
            ? `Context:\n${input.context}\n\nQuestion:\n${input.prompt}`
            : input.prompt,
        },
      ],
    },
  ];

  const response = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal,
    body: JSON.stringify({
      systemInstruction: {
        parts: [{ text: SYSTEM_INSTRUCTION }],
      },
      contents,
      generationConfig: {
        temperature: 0.4,
        maxOutputTokens: 2048,
      },
    }),
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    throw new Error(`Gemini provider error (${response.status}): ${errText.slice(0, 200)}`);
  }

  const json = (await response.json()) as {
    candidates?: Array<{
      content?: { parts?: Array<{ text?: string }> };
    }>;
    usageMetadata?: {
      promptTokenCount?: number;
      candidatesTokenCount?: number;
    };
  };

  const reply =
    json.candidates?.[0]?.content?.parts
      ?.map((p) => p.text ?? '')
      .join('')
      .trim() ?? '';

  if (!reply) {
    throw new Error('Gemini provider returned an empty response.');
  }

  return {
    reply,
    promptTokens: json.usageMetadata?.promptTokenCount ?? 0,
    completionTokens: json.usageMetadata?.candidatesTokenCount ?? 0,
    provider: 'gemini',
    model,
  };
}

async function callOpenAI(
  apiKey: string,
  input: ProviderCallInput,
  signal: AbortSignal
): Promise<ProviderCallOutput> {
  const model = input.model || process.env.AI_MODEL || 'gpt-4o-mini';

  const messages = [
    { role: 'system', content: SYSTEM_INSTRUCTION },
    ...(input.history ?? []).map((m) => ({ role: m.role, content: m.content })),
    {
      role: 'user',
      content: input.context
        ? `Context:\n${input.context}\n\nQuestion:\n${input.prompt}`
        : input.prompt,
    },
  ];

  const response = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    signal,
    body: JSON.stringify({
      model,
      messages,
      temperature: 0.4,
      max_tokens: 2048,
    }),
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    throw new Error(`OpenAI provider error (${response.status}): ${errText.slice(0, 200)}`);
  }

  const json = (await response.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
    usage?: { prompt_tokens?: number; completion_tokens?: number };
  };

  const reply = json.choices?.[0]?.message?.content?.trim() ?? '';
  if (!reply) {
    throw new Error('OpenAI provider returned an empty response.');
  }

  return {
    reply,
    promptTokens: json.usage?.prompt_tokens ?? 0,
    completionTokens: json.usage?.completion_tokens ?? 0,
    provider: 'openai',
    model,
  };
}
