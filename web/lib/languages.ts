// The supported languages. Any two can be paired in a call — nothing else in
// the app hardcodes specific languages. Each user picks which of these they
// speak, and which they want translations in, at call setup (see
// LanguageSetupModal) — so this list only names the languages, it doesn't
// assign them to anyone.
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
  { code: "ru", label: "Russian" },
];

export function getLanguageLabel(code: string): string {
  return LANGUAGE_OPTIONS.find((lang) => lang.code === code)?.label ?? code;
}

// Default for the second person to join: the first supported language that
// differs from the peer's, so the two start on different languages.
export function complementLanguageCode(code: string): string {
  return LANGUAGE_OPTIONS.find((lang) => lang.code !== code)?.code ?? LANGUAGE_OPTIONS[0].code;
}
