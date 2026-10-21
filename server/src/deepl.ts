import * as deepl from "deepl-node";
import { toDeeplTargetCode } from "./languages.js";

if (!process.env.DEEPL_API_KEY) {
  console.warn("DEEPL_API_KEY is not set — translation will not work.");
}

const client = new deepl.DeepLClient(process.env.DEEPL_API_KEY ?? "");

// targetCode is our own simple language code (e.g. "en"), mapped to DeepL's
// target code internally. The source language is left to DeepL to detect, so
// speech in any supported language translates correctly even if it differs
// from what the speaker declared at setup.
export async function translateText(text: string, targetCode: string): Promise<string> {
  const target = toDeeplTargetCode(targetCode);
  if (!target) throw new Error(`Unknown target language code: ${targetCode}`);

  const result = await client.translateText(text, null, target);
  return result.text;
}
