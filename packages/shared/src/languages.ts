/** Languages Speaklyt supports for transcription and AI output (ISO 639-1). */
export const LANGUAGES = [
  { code: "az", name: "Azerbaijani", nativeName: "Azərbaycanca" },
  { code: "en", name: "English", nativeName: "English" },
  { code: "tr", name: "Turkish", nativeName: "Türkçe" },
  { code: "ru", name: "Russian", nativeName: "Русский" },
] as const;

export type LanguageCode = (typeof LANGUAGES)[number]["code"];
export const LANGUAGE_CODES = LANGUAGES.map((l) => l.code) as [LanguageCode, ...LanguageCode[]];

/** Transcription language selection: a fixed language or automatic detection. */
export const TRANSCRIPTION_LANGUAGES = ["auto", "az", "en", "tr", "ru"] as const;
export type TranscriptionLanguage = (typeof TRANSCRIPTION_LANGUAGES)[number];

/** AI output language: "same" means the transcript's (detected) language. */
export const SUMMARY_LANGUAGES = ["same", "az", "en", "tr", "ru"] as const;
export type SummaryLanguage = (typeof SUMMARY_LANGUAGES)[number];

/** Interface languages (next-intl locales). */
export const UI_LOCALES = ["en", "az"] as const;
export type UiLocale = (typeof UI_LOCALES)[number];
export const DEFAULT_UI_LOCALE: UiLocale = "en";

export function isLanguageCode(value: string): value is LanguageCode {
  return (LANGUAGE_CODES as readonly string[]).includes(value);
}

export function languageName(code: string): string {
  return LANGUAGES.find((l) => l.code === code)?.name ?? code.toUpperCase();
}
