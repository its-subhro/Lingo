import { getLanguageLabel, isSupportedLanguage } from "./languages.js";

const GROQ_URL = "https://api.groq.com/openai/v1/chat/completions";

// Tried in this order. Groq counts each model's daily/per-minute allowance
// separately, so when one is used up the next one still has its full budget.
// Qwen is last: the two OpenAI models are the preferred translators.
interface ModelConfig {
  id: string;
  // Only the OpenAI gpt-oss models take reasoning_effort; keep it low there so
  // captions stay fast. Qwen replies without a reasoning step.
  lowReasoning: boolean;
}
const MODELS: ModelConfig[] = [
  { id: "openai/gpt-oss-20b", lowReasoning: true },
  { id: "openai/gpt-oss-120b", lowReasoning: true },
  { id: "qwen/qwen3.8-27b", lowReasoning: false },
];

// Captions are only useful if they arrive quickly, so a model that doesn't
// answer in this long is treated as failed and the next one is tried.
const REQUEST_TIMEOUT_MS = 4_000;

// How long to skip a model after it fails, so one outage or rate limit doesn't
// add a delay to every caption. A 429 uses Groq's own retry-after when given.
const DEFAULT_RATE_LIMIT_SKIP_MS = 30_000;
const ERROR_SKIP_MS = 15_000;

const skipUntil = new Map<string, number>();

if (!process.env.GROQ_API_KEY) {
  console.warn("GROQ_API_KEY is not set — translation will not work.");
}

class GroqError extends Error {
  constructor(
    message: string,
    readonly status?: number,
    readonly retryAfterMs?: number,
  ) {
    super(message);
  }
}

// retry-after is a number of seconds (Groq may send decimals).
function parseRetryAfterMs(header: string | null): number | undefined {
  if (!header) return undefined;
  const seconds = Number(header);
  return Number.isFinite(seconds) && seconds >= 0 ? Math.ceil(seconds * 1000) : undefined;
}

// Groq is a general chat model, so the language pair goes in a prompt. Any
// pair works directly, including ones with neither side English.
async function groqTranslate(
  model: ModelConfig,
  text: string,
  source: string,
  target: string,
): Promise<string> {
  const body: Record<string, unknown> = {
    model: model.id,
    messages: [
      {
        role: "system",
        content:
          `Translate the user's message from ${getLanguageLabel(source)} to ${getLanguageLabel(target)}. ` +
          "Keep names and words from other languages as they are. " +
          "Reply with only the translation, no notes or quotes.",
      },
      { role: "user", content: text },
    ],
    temperature: 0,
    max_completion_tokens: 1024,
    stream: false,
  };
  if (model.lowReasoning) body.reasoning_effort = "low";

  const response = await fetch(GROQ_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${process.env.GROQ_API_KEY ?? ""}`,
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });

  if (!response.ok) {
    throw new GroqError(
      `HTTP ${response.status} ${(await response.text()).slice(0, 200)}`,
      response.status,
      parseRetryAfterMs(response.headers.get("retry-after")),
    );
  }

  const data = (await response.json()) as {
    choices?: { message?: { content?: string | null } }[];
  };
  const content = data.choices?.[0]?.message?.content?.trim();
  if (!content) throw new Error("empty response");
  return content;
}

// Models that are not cooling down, in order. If every one is cooling down,
// still try the one that comes back soonest rather than fail outright.
function modelsToTry(now: number): ModelConfig[] {
  const available = MODELS.filter((m) => (skipUntil.get(m.id) ?? 0) <= now);
  if (available.length > 0) return available;
  return [[...MODELS].sort((a, b) => (skipUntil.get(a.id) ?? 0) - (skipUntil.get(b.id) ?? 0))[0]];
}

// sourceCode / targetCode are our own simple language codes (e.g. "en").
// Tries each Groq model in turn; throws only if every one fails.
export async function translateText(
  text: string,
  sourceCode: string,
  targetCode: string,
): Promise<string> {
  if (!isSupportedLanguage(sourceCode)) throw new Error(`Unknown source language code: ${sourceCode}`);
  if (!isSupportedLanguage(targetCode)) throw new Error(`Unknown target language code: ${targetCode}`);
  if (sourceCode === targetCode) return text;

  let lastError: unknown;
  for (const model of modelsToTry(Date.now())) {
    try {
      return await groqTranslate(model, text, sourceCode, targetCode);
    } catch (error) {
      lastError = error;
      const rateLimited = error instanceof GroqError && error.status === 429;
      const skipMs = rateLimited
        ? ((error as GroqError).retryAfterMs ?? DEFAULT_RATE_LIMIT_SKIP_MS)
        : ERROR_SKIP_MS;
      skipUntil.set(model.id, Date.now() + skipMs);
      console.warn(
        `Translate via ${model.id} failed (skipping it for ${Math.round(skipMs / 1000)}s):`,
        error instanceof Error ? error.message : error,
      );
    }
  }
  throw lastError ?? new Error("no translation model available");
}
