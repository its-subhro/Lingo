import * as deepl from "deepl-node";
import { toDeeplSourceCode, toDeeplTargetCode } from "./languages.js";

if (!process.env.DEEPL_API_KEY) {
  console.warn("DEEPL_API_KEY is not set — translation will not work.");
}

const client = new deepl.DeepLClient(process.env.DEEPL_API_KEY ?? "");

// spokenCode/targetCode are our own simple language codes (e.g. "en"), mapped
// to DeepL's specific source/target codes internally.
export async function translateText(
  text: string,
  targetCode: string,
  spokenCode?: string,
): Promise<string> {
  const target = toDeeplTargetCode(targetCode);
  if (!target) throw new Error(`Unknown target language code: ${targetCode}`);

  const source = toDeeplSourceCode(spokenCode) ?? null;
  const result = await client.translateText(text, source, target);
  return result.text;
}
