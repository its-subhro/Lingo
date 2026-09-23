import type { SourceLanguageCode, TargetLanguageCode } from "deepl-node";

export interface LanguageOption {
  code: string;
  label: string;
  // DeepL requires a regional variant for some target languages (e.g. "en-US")
  // even though the plain code works fine as a *source* language.
  deeplTargetCode: TargetLanguageCode;
}

// The active language pair. Change these two entries to support a different
// pair — nothing else in the app hardcodes English/Italian.
//
// Kept in sync by hand with web/lib/languages.ts, since the frontend and this
// server are separate deployables with no shared package.
export const LANGUAGE_OPTIONS: LanguageOption[] = [
  { code: "en", label: "English", deeplTargetCode: "en-US" },
  { code: "it", label: "Italian", deeplTargetCode: "it" },
];

export function toDeeplSourceCode(code: string | undefined): SourceLanguageCode | undefined {
  return LANGUAGE_OPTIONS.find((lang) => lang.code === code)?.code as
    | SourceLanguageCode
    | undefined;
}

export function toDeeplTargetCode(code: string): TargetLanguageCode | undefined {
  return LANGUAGE_OPTIONS.find((lang) => lang.code === code)?.deeplTargetCode;
}
