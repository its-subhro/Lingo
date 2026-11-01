import { getLanguageLabel, isSupportedLanguage } from "./languages.js";

const NVIDIA_URL = "https://integrate.api.nvidia.com/v1/chat/completions";
const NVIDIA_MODEL = "nvidia/riva-translate-4b-instruct-v2";
const GROQ_URL = "https://api.groq.com/openai/v1/chat/completions";
const GROQ_MODEL = "openai/gpt-oss-20b";
const REQUEST_TIMEOUT_MS = 8_000;
const PIVOT = "en";

// After NVIDIA fails, go straight to Groq for this long before trying
// NVIDIA again, so a rate limit or outage doesn't add a delay to every caption.
const NVIDIA_COOLDOWN_MS = 30_000;
let nvidiaSkipUntil = 0;

if (!process.env.NVIDIA_API_KEY) {
  console.warn("NVIDIA_API_KEY is not set — translation will fall back to Groq.");
}
if (!process.env.GROQ_API_KEY) {
  console.warn("GROQ_API_KEY is not set — there is no translation fallback.");
}

async function chatCompletion(url: string, apiKey: string | undefined, body: object): Promise<string> {
  const response = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey ?? ""}`,
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });

  if (!response.ok) {
    throw new Error(`HTTP ${response.status} ${await response.text()}`);
  }

  const data = (await response.json()) as {
    choices?: { message?: { content?: string | null } }[];
  };
  const content = data.choices?.[0]?.message?.content?.trim();
  if (!content) throw new Error("empty response");
  return content;
}

// One Riva Translate call. The system message is the "<source>-<target>"
// language pair; the user message is the text to translate.
function nvidiaTranslate(text: string, source: string, target: string): Promise<string> {
  return chatCompletion(NVIDIA_URL, process.env.NVIDIA_API_KEY, {
    model: NVIDIA_MODEL,
    messages: [
      { role: "system", content: `${source}-${target}` },
      { role: "user", content: text },
    ],
    temperature: 0,
    max_tokens: 512,
    stream: false,
  });
}

// Riva Translate works to/from English, so a pair with neither side English
// (e.g. Italian -> Russian) is translated through English.
async function nvidiaTranslatePair(text: string, source: string, target: string): Promise<string> {
  if (source === PIVOT || target === PIVOT) return nvidiaTranslate(text, source, target);
  const english = await nvidiaTranslate(text, source, PIVOT);
  return nvidiaTranslate(english, PIVOT, target);
}

// Groq is a general chat model, so the language pair goes in a prompt, and
// reasoning is kept low to keep captions fast. Any pair works directly.
function groqTranslate(text: string, source: string, target: string): Promise<string> {
  return chatCompletion(GROQ_URL, process.env.GROQ_API_KEY, {
    model: GROQ_MODEL,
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
    reasoning_effort: "low",
    max_completion_tokens: 1024,
    stream: false,
  });
}

// sourceCode / targetCode are our own simple language codes (e.g. "en").
// NVIDIA first, Groq if NVIDIA fails; throws only if both fail.
export async function translateText(
  text: string,
  sourceCode: string,
  targetCode: string,
): Promise<string> {
  if (!isSupportedLanguage(sourceCode)) throw new Error(`Unknown source language code: ${sourceCode}`);
  if (!isSupportedLanguage(targetCode)) throw new Error(`Unknown target language code: ${targetCode}`);
  if (sourceCode === targetCode) return text;

  if (Date.now() >= nvidiaSkipUntil) {
    try {
      return await nvidiaTranslatePair(text, sourceCode, targetCode);
    } catch (error) {
      nvidiaSkipUntil = Date.now() + NVIDIA_COOLDOWN_MS;
      console.warn("NVIDIA translate failed, falling back to Groq:", error);
    }
  }

  return groqTranslate(text, sourceCode, targetCode);
}
