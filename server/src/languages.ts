export interface LanguageOption {
  code: string;
  label: string;
}

// The supported languages. Any two can be paired in a call — nothing else in
// the app hardcodes specific languages.
//
// Kept in sync by hand with web/lib/languages.ts, since the frontend and this
// server are separate deployables with no shared package.
export const LANGUAGE_OPTIONS: LanguageOption[] = [
  { code: "en", label: "English" },
  { code: "it", label: "Italian" },
  { code: "ru", label: "Russian" },
];

export function getLanguageLabel(code: string): string | undefined {
  return LANGUAGE_OPTIONS.find((lang) => lang.code === code)?.label;
}

export function isSupportedLanguage(code: string): boolean {
  return LANGUAGE_OPTIONS.some((lang) => lang.code === code);
}
