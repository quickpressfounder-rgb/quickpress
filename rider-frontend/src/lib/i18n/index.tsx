import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { en, type TranslationKey } from "./locales/en";
import { SUPPORTED_LANGUAGES, type LanguageCode, type LanguageOption, type TranslationParams } from "./types";

export { SUPPORTED_LANGUAGES, type LanguageCode, type LanguageOption, type TranslationParams, type TranslationKey };

type LocaleDict = Record<string, string>;

const LOCALE_LOADERS: Record<Exclude<LanguageCode, "en">, () => Promise<{ default: LocaleDict }>> = {
  hi: () => import("./locales/hi"),
  mr: () => import("./locales/mr"),
  bn: () => import("./locales/bn"),
  ta: () => import("./locales/ta"),
  te: () => import("./locales/te"),
  kn: () => import("./locales/kn"),
  ml: () => import("./locales/ml"),
  gu: () => import("./locales/gu"),
  pa: () => import("./locales/pa"),
};

const LOADED_LOCALES: Partial<Record<LanguageCode, LocaleDict>> = {
  en: en as unknown as LocaleDict,
};

export const RIDER_LANG_STORAGE_KEY = "qp.captain.selected_language";
export const RIDER_LANG_FIRST_TIME_KEY = "qp_has_selected_language";

function isSupportedLanguage(code: string | null | undefined): code is LanguageCode {
  return SUPPORTED_LANGUAGES.some((l) => l.code === code);
}

function interpolateParams(template: string, params?: TranslationParams): string {
  if (!params) return template;
  let out = template;
  for (const [k, v] of Object.entries(params)) {
    out = out.replaceAll(`{${k}}`, String(v));
  }
  return out;
}

export async function preloadLanguage(lang: LanguageCode): Promise<LocaleDict> {
  if (LOADED_LOCALES[lang]) {
    return LOADED_LOCALES[lang]!;
  }
  if (lang === "en") {
    LOADED_LOCALES.en = en as unknown as LocaleDict;
    return LOADED_LOCALES.en;
  }
  const loader = LOCALE_LOADERS[lang];
  const mod = await loader();
  const dict = mod.default;
  LOADED_LOCALES[lang] = dict;
  return dict;
}

interface SetLanguageOptions {
  markConfirmed?: boolean;
}

interface LanguageContextType {
  language: LanguageCode;
  setLanguage: (lang: LanguageCode, options?: SetLanguageOptions) => void;
  confirmLanguageSelection: (lang?: LanguageCode) => void;
  t: (key: string, paramsOrFallback?: TranslationParams | string, fallback?: string) => string;
  selectedLanguageObj: LanguageOption;
  isLanguageModalOpen: boolean;
  openLanguageModal: () => void;
  closeLanguageModal: () => void;
  formatLocaleDate: (value: Date | string | number, options?: Intl.DateTimeFormatOptions) => string;
  formatLocaleNumber: (value: number) => string;
}

const DEFAULT_LANG_OBJ: LanguageOption = {
  code: "en",
  nativeName: "English",
  englishName: "English",
  subtext: "Continue in English",
  scriptBadge: "A",
};

const LanguageContext = createContext<LanguageContextType>({
  language: "en",
  setLanguage: () => {},
  confirmLanguageSelection: () => {},
  t: (key, paramsOrFallback, fallback) => {
    const raw =
      typeof paramsOrFallback === "string"
        ? paramsOrFallback
        : (fallback || (en as LocaleDict)[key] || key);
    return typeof paramsOrFallback === "object" ? interpolateParams(raw, paramsOrFallback) : raw;
  },
  selectedLanguageObj: DEFAULT_LANG_OBJ,
  isLanguageModalOpen: false,
  openLanguageModal: () => {},
  closeLanguageModal: () => {},
  formatLocaleDate: (val, options) => new Date(val).toLocaleDateString("en-IN", options),
  formatLocaleNumber: (val) => val.toLocaleString("en-IN"),
});

const originalTextMap = new WeakMap<Node, string>();

function translateExactOnly(text: string, dict: LocaleDict, lang: LanguageCode): string {
  if (lang === "en" || !text) return text;
  const trimmed = text.trim();
  if (!trimmed || !/[A-Za-z]/.test(trimmed)) return text;

  const leading = text.match(/^\s*/)?.[0] || "";
  const trailing = text.match(/\s*$/)?.[0] || "";

  if (dict[trimmed]) {
    return leading + dict[trimmed] + trailing;
  }

  const countPatterns: Array<[RegExp, string]> = [
    [/^All\s*\((\d+)\)$/i, "All"],
    [/^Active\s*\((\d+)\)$/i, "Active"],
    [/^Completed\s*\((\d+)\)$/i, "Completed"],
    [/^Cancelled\s*\((\d+)\)$/i, "Cancelled"],
    [/^Pending\s*\((\d+)\)$/i, "Pending"],
    [/^Live\s*\((\d+)\)$/i, "Live"],
    [/^History\s*\((\d+)\)$/i, "History"],
  ];

  for (const [regex, dictKey] of countPatterns) {
    const match = trimmed.match(regex);
    if (match && dict[dictKey]) {
      return `${leading}${dict[dictKey]} (${match[1]})${trailing}`;
    }
  }

  return text;
}

export function LanguageProvider({ children }: { children: React.ReactNode }) {
  const [language, setLangState] = useState<LanguageCode>("en");
  const [localeVersion, setLocaleVersion] = useState(0);
  const [isLanguageModalOpen, setIsLanguageModalOpen] = useState(false);

  const ensureLoaded = useCallback((lang: LanguageCode) => {
    if (LOADED_LOCALES[lang]) return;
    preloadLanguage(lang)
      .then(() => setLocaleVersion((v) => v + 1))
      .catch(() => {
        /* fallback gracefully to en */
      });
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      const saved = window.localStorage.getItem(RIDER_LANG_STORAGE_KEY);
      const chosen = window.localStorage.getItem(RIDER_LANG_FIRST_TIME_KEY);
      if (isSupportedLanguage(saved)) {
        setLangState(saved);
        ensureLoaded(saved);
      }
      const pathname = window.location?.pathname || "/";
      // Open modal automatically ONLY once on very first launch when user is not already on /language or /
      if (!chosen && pathname !== "/language" && pathname !== "/") {
        setIsLanguageModalOpen(true);
      }
    } catch {
      /* ignore */
    }
  }, [ensureLoaded]);

  useEffect(() => {
    if (typeof document !== "undefined") {
      document.documentElement.lang = language;
    }
  }, [language]);

  const setLanguage = useCallback(
    (newLang: LanguageCode, options?: SetLanguageOptions) => {
      if (!isSupportedLanguage(newLang)) return;
      ensureLoaded(newLang);
      setLangState(newLang);
      if (typeof window !== "undefined") {
        try {
          window.localStorage.setItem(RIDER_LANG_STORAGE_KEY, newLang);
          if (options?.markConfirmed !== false) {
            window.localStorage.setItem(RIDER_LANG_FIRST_TIME_KEY, "true");
          }
          window.dispatchEvent(new CustomEvent("qp:language_changed", { detail: { language: newLang } }));
        } catch {
          /* ignore */
        }
      }
    },
    [ensureLoaded]
  );

  const confirmLanguageSelection = useCallback(
    (lang?: LanguageCode) => {
      const target = lang && isSupportedLanguage(lang) ? lang : language;
      ensureLoaded(target);
      setLangState(target);
      if (typeof window !== "undefined") {
        try {
          window.localStorage.setItem(RIDER_LANG_STORAGE_KEY, target);
          window.localStorage.setItem(RIDER_LANG_FIRST_TIME_KEY, "true");
          window.dispatchEvent(new CustomEvent("qp:language_changed", { detail: { language: target } }));
        } catch {
          /* ignore */
        }
      }
      setIsLanguageModalOpen(false);
    },
    [ensureLoaded, language]
  );

  const openLanguageModal = useCallback(() => setIsLanguageModalOpen(true), []);
  const closeLanguageModal = useCallback(() => {
    if (typeof window !== "undefined") {
      try {
        window.localStorage.setItem(RIDER_LANG_FIRST_TIME_KEY, "true");
      } catch {
        /* ignore */
      }
    }
    setIsLanguageModalOpen(false);
  }, []);

  const selectedLanguageObj = useMemo(() => {
    return SUPPORTED_LANGUAGES.find((l) => l.code === language) || DEFAULT_LANG_OBJ;
  }, [language]);

  const activeDict: LocaleDict = useMemo(() => {
    return LOADED_LOCALES[language] || (en as unknown as LocaleDict);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [language, localeVersion]);

  const t = useCallback(
    (key: string, paramsOrFallback?: TranslationParams | string, fallback?: string): string => {
      const params =
        typeof paramsOrFallback === "object" && paramsOrFallback !== null ? paramsOrFallback : undefined;
      const explicitFallback = typeof paramsOrFallback === "string" ? paramsOrFallback : fallback;

      const enDict = en as unknown as LocaleDict;
      if (language === "en") {
        const base = enDict[key] || explicitFallback || key;
        return interpolateParams(base, params);
      }

      const translated =
        activeDict[key] ||
        (explicitFallback ? activeDict[explicitFallback] : undefined) ||
        enDict[key] ||
        explicitFallback ||
        key;

      return interpolateParams(translated, params);
    },
    [language, activeDict]
  );

  const formatLocaleDate = useCallback(
    (value: Date | string | number, options?: Intl.DateTimeFormatOptions) => {
      try {
        return new Date(value).toLocaleDateString(`${language}-IN`, options);
      } catch {
        return String(value);
      }
    },
    [language]
  );

  const formatLocaleNumber = useCallback(
    (value: number) => {
      try {
        return Number(value).toLocaleString(`${language}-IN`);
      } catch {
        return String(value);
      }
    },
    [language]
  );

  // Exact-match-only DOM safety pass (zero partial substring replacement)
  useEffect(() => {
    if (typeof window === "undefined" || !document.body) return;

    let isTranslating = false;

    const translateAttr = (el: HTMLElement, attr: "placeholder" | "title" | "aria-label", dataKey: string) => {
      const val = el.getAttribute(attr);
      if (!val) return;
      if (!el.hasAttribute(dataKey)) {
        el.setAttribute(dataKey, val);
      }
      const orig = el.getAttribute(dataKey) || val;
      if (language === "en") {
        if (val !== orig) el.setAttribute(attr, orig);
        return;
      }
      const next = translateExactOnly(orig, activeDict, language);
      if (next !== orig && next !== val) {
        el.setAttribute(attr, next);
      }
    };

    const translateNode = (node: Node) => {
      if (node.nodeType === Node.TEXT_NODE) {
        const text = node.nodeValue || "";
        if (!text.trim()) return;

        if (!originalTextMap.has(node)) {
          originalTextMap.set(node, text);
        }
        const originalText = originalTextMap.get(node) || text;

        if (language === "en") {
          if (node.nodeValue !== originalText) {
            node.nodeValue = originalText;
          }
          return;
        }

        const translated = translateExactOnly(originalText, activeDict, language);
        if (translated !== originalText && translated !== node.nodeValue) {
          node.nodeValue = translated;
        }
      } else if (node.nodeType === Node.ELEMENT_NODE) {
        const el = node as HTMLElement;
        if (
          el.tagName === "SCRIPT" ||
          el.tagName === "STYLE" ||
          el.tagName === "CODE" ||
          el.hasAttribute("data-no-i18n")
        ) {
          return;
        }

        translateAttr(el, "placeholder", "data-orig-ph");
        translateAttr(el, "title", "data-orig-title");
        translateAttr(el, "aria-label", "data-orig-aria");

        const children = node.childNodes;
        for (let i = 0; i < children.length; i++) {
          const child = children[i];
          if (child) translateNode(child);
        }
      }
    };

    const runDOMTranslation = () => {
      if (isTranslating) return;
      isTranslating = true;
      try {
        translateNode(document.body);
      } finally {
        isTranslating = false;
      }
    };

    runDOMTranslation();

    const observer = new MutationObserver(() => {
      if (isTranslating) return;
      runDOMTranslation();
    });

    observer.observe(document.body, {
      childList: true,
      subtree: true,
      characterData: true,
    });

    return () => {
      observer.disconnect();
    };
  }, [language, activeDict]);

  return (
    <LanguageContext.Provider
      value={{
        language,
        setLanguage,
        confirmLanguageSelection,
        t,
        selectedLanguageObj,
        isLanguageModalOpen,
        openLanguageModal,
        closeLanguageModal,
        formatLocaleDate,
        formatLocaleNumber,
      }}
    >
      {children}
    </LanguageContext.Provider>
  );
}

export function useLanguage() {
  return useContext(LanguageContext);
}

