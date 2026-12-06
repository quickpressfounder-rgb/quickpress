import React from "react";
import { ArrowLeft, Check, Globe } from "lucide-react";
import { toast } from "sonner";
import { useLanguage, SUPPORTED_LANGUAGES, type LanguageCode } from "../../lib/i18n";
import { triggerHaptic } from "../../lib/captain-audio";

interface CaptainLanguageSelectorProps {
  onProceed?: () => void;
  onBack?: () => void;
}

export const CaptainLanguageSelector: React.FC<CaptainLanguageSelectorProps> = ({
  onProceed,
  onBack,
}) => {
  const { language, setLanguage, confirmLanguageSelection, selectedLanguageObj, t } = useLanguage();

  const handleSelect = (langCode: LanguageCode) => {
    try {
      triggerHaptic(15);
    } catch {
      /* ignore */
    }
    setLanguage(langCode, { markConfirmed: false });
  };

  const handleProceedClick = () => {
    try {
      triggerHaptic(25);
    } catch {
      /* ignore */
    }
    confirmLanguageSelection(language);
    toast.success(`${t("lang.updated", "Language updated!")} (${selectedLanguageObj.nativeName})`);
    onProceed?.();
  };

  const handleBackClick = () => {
    confirmLanguageSelection(language);
    onBack?.();
  };

  return (
    <div className="relative flex flex-col w-full h-[100dvh] max-w-md mx-auto bg-[#F8F9FA] text-zinc-900 select-none overflow-hidden font-sans">
      {/* 1. Sticky Header matching Smooth Rapido + Classic */}
      <header
        className="sticky top-0 z-30 bg-white border-b border-zinc-200/70 px-4 pb-3 flex items-center justify-between shrink-0"
        style={{ paddingTop: "max(calc(env(safe-area-inset-top, 0px) + 12px), 48px)" }}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          {onBack ? (
            <button
              type="button"
              onClick={handleBackClick}
              className="w-8 h-8 -ml-1 rounded-xl hover:bg-zinc-100 text-zinc-900 flex items-center justify-center active:scale-95 transition-all cursor-pointer shrink-0"
              aria-label={t("common.back", "Back")}
            >
              <ArrowLeft className="size-5 stroke-[2.2]" />
            </button>
          ) : null}
          <div className="min-w-0">
            <h1 className="text-[17px] font-extrabold text-zinc-950 tracking-tight truncate">
              {t("lang.selectTitle", "Select language")}
            </h1>
            <p className="text-[11px] font-semibold text-zinc-500 truncate">
              {t("lang.selectSub", "Select your preferred Captain app language")}
            </p>
          </div>
        </div>

        <div className="inline-flex items-center gap-1 rounded-full bg-[#E8F0FE] border border-[#D2E3FC] px-2.5 py-1 text-[11px] font-extrabold text-blue-900 shrink-0">
          <Globe className="size-3.5 text-blue-700" />
          <span>
            {SUPPORTED_LANGUAGES.length} {t("lang.languagesBadge", "Languages")}
          </span>
        </div>
      </header>

      {/* 2. Scrollable 10-Language Selector List */}
      <div className="flex-1 overflow-y-auto p-4 space-y-2.5">
        {SUPPORTED_LANGUAGES.map((lang) => {
          const isSelected = language === lang.code;

          return (
            <button
              key={lang.code}
              type="button"
              onClick={() => handleSelect(lang.code)}
              className={`w-full p-3.5 rounded-2xl border flex items-center justify-between gap-3 text-left transition-all active:scale-99 cursor-pointer ${
                isSelected
                  ? "bg-white border-zinc-950 ring-1 ring-zinc-950 shadow-2xs"
                  : "bg-white border-zinc-200/80 hover:border-zinc-300"
              }`}
            >
              <div className="flex items-center gap-3 min-w-0">
                <span
                  data-no-i18n
                  className={`flex size-10 shrink-0 items-center justify-center rounded-xl text-sm font-extrabold ${
                    isSelected
                      ? "bg-zinc-950 text-white"
                      : "bg-[#F8F9FA] text-zinc-800 border border-zinc-200/70"
                  }`}
                >
                  {lang.scriptBadge}
                </span>
                <div className="min-w-0">
                  <p
                    data-no-i18n
                    className="text-sm font-extrabold leading-snug text-zinc-950 truncate"
                  >
                    {lang.nativeName}
                  </p>
                  <p
                    data-no-i18n
                    className="text-[11px] font-semibold text-zinc-500 truncate mt-0.5"
                  >
                    {lang.englishName}
                  </p>
                </div>
              </div>

              {/* Clean Radio Checkmark */}
              <div
                className={`flex items-center justify-center w-5 h-5 shrink-0 rounded-full border-2 transition-all ${
                  isSelected
                    ? "border-emerald-600 bg-emerald-600 text-white"
                    : "border-zinc-300 bg-white"
                }`}
              >
                {isSelected && <Check className="size-3 stroke-[3]" />}
              </div>
            </button>
          );
        })}
      </div>

      {/* 3. Sticky Bottom Yellow Save & Apply Action */}
      <div
        className="px-4 pt-3 bg-white border-t border-zinc-100 shrink-0"
        style={{ paddingBottom: "max(env(safe-area-inset-bottom, 0px) + 12px, 16px)" }}
      >
        <button
          type="button"
          onClick={handleProceedClick}
          className="w-full h-12 flex items-center justify-center bg-[#FFC107] hover:bg-[#FBBF24] text-zinc-950 font-extrabold text-sm rounded-2xl shadow-xs active:scale-98 transition-all cursor-pointer"
        >
          {t("lang.proceedIn", { lang: selectedLanguageObj.nativeName }, t("lang.proceed", "Proceed"))}
        </button>
      </div>
    </div>
  );
};
