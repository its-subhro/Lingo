import type { TargetLanguageCode } from "deepl-node";

export interface LanguageOption {
  code: string;
  label: string;
  // DeepL requires a regional variant for some target languages (e.g. "en-US")
  // even though the plain code works fine as a *source* language.
  deeplTargetCode: TargetLanguageCode;
}

// The supported languages. Any two can be paired in a call — nothing else in
// the app hardcodes specific languages.
//
// Kept in sync by hand with web/lib/languages.ts, since the frontend and this
// server are separate deployables with no shared package.
export const LANGUAGE_OPTIONS: LanguageOption[] = [
  { code: "en", label: "English", deeplTargetCode: "en-US" },
  { code: "it", label: "Italian", deeplTargetCode: "it" },
  { code: "ru", label: "Russian", deeplTargetCode: "ru" },
];

export function toDeeplTargetCode(code: string): TargetLanguageCode | undefined {
  return LANGUAGE_OPTIONS.find((lang) => lang.code === code)?.deeplTargetCode;
}
