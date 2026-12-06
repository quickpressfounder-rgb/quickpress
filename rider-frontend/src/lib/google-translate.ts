/**
 * Native QuickPress Multi-Language Compatibility Helper.
 * Keeps legacy helper imports working without injecting external Google Translate iframes.
 */
import { RIDER_LANG_STORAGE_KEY, SUPPORTED_LANGUAGES, type LanguageOption } from "./i18n";

export type SupportedLanguage = LanguageOption;
export { SUPPORTED_LANGUAGES };

export function getActiveLanguage(): string {
  if (typeof window === "undefined") return "en";
  try {
    const saved = window.localStorage.getItem(RIDER_LANG_STORAGE_KEY);
    if (saved) return saved;
  } catch {
    /* ignore */
  }
  return "en";
}

export function initGoogleTranslateScript() {
  // Handled natively via LanguageProvider without third-party DOM mutation.
}

export function switchGoogleLanguage(langCode: string) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(RIDER_LANG_STORAGE_KEY, langCode);
    document.documentElement.lang = langCode;
    window.dispatchEvent(new CustomEvent("qp:language_changed", { detail: { language: langCode } }));
  } catch {
    /* ignore */
  }
}
