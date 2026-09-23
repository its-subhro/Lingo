// The active language pair. Change these two entries to support a different
// pair — nothing else in the app hardcodes English/Italian. Each user picks
// which of these two they speak, and which they want translations in, at
// call setup (see LanguageSetupModal) — so this list only needs to name the
// two languages in play, not assign them to anyone.
//
// Kept in sync by hand with server/src/languages.ts, since the frontend and
// signaling server are separate deployables with no shared package.

export interface LanguageOption {
  code: string;
  label: string;
}

export const LANGUAGE_OPTIONS: LanguageOption[] = [
  { code: "en", label: "English" },
  { code: "it", label: "Italian" },
];

export function getLanguageLabel(code: string): string {
  return LANGUAGE_OPTIONS.find((lang) => lang.code === code)?.label ?? code;
}

export function complementLanguageCode(code: string): string {
  return LANGUAGE_OPTIONS.find((lang) => lang.code !== code)?.code ?? LANGUAGE_OPTIONS[0].code;
}
