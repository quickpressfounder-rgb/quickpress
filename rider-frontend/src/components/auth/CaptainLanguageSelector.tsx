import React from "react";
import { ArrowLeft, Globe, Check } from "lucide-react";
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
    <div
      className="relative flex flex-col flex-1 w-full min-h-[100dvh] max-w-md mx-auto bg-white text-neutral-900 select-none justify-between px-5 overflow-y-auto"
      style={{
        paddingTop: "max(env(safe-area-inset-top, 0px) + 12px, 20px)",
        paddingBottom: "max(env(safe-area-inset-bottom, 0px) + 12px, 20px)",
      }}
    >
      {/* 1. Header with Back Arrow */}
      <div>
        <div className="flex items-center justify-between pb-3">
          {onBack ? (
            <button
              type="button"
              onClick={handleBackClick}
              className="flex items-center justify-center w-10 h-10 -ml-2 rounded-full hover:bg-neutral-100 text-neutral-900 active:scale-95 transition-transform cursor-pointer"
              aria-label={t("common.back", "Back")}
            >
              <ArrowLeft className="w-6 h-6 stroke-[2.4]" />
            </button>
          ) : (
            <div className="w-10 h-10" />
          )}
          <div className="flex items-center gap-1.5 rounded-full bg-emerald-50 border border-emerald-200 px-3 py-1 text-[11px] font-black text-emerald-800">
            <Globe className="w-3.5 h-3.5" />
            <span>{SUPPORTED_LANGUAGES.length} {t("lang.languagesBadge", "Languages")}</span>
          </div>
        </div>

        {/* Title & Subtitle */}
        <div className="text-center pb-5">
          <h1 className="text-2xl font-black text-neutral-900 tracking-tight">
            {t("lang.selectTitle", "Select language")}
          </h1>
          <p className="text-xs font-semibold text-neutral-500 mt-1">
            {t("lang.selectSub", "Select your preferred Captain app language")}
          </p>
        </div>

        {/* 2. 2-Column Grid of All 10 Languages */}
        <div className="grid grid-cols-2 gap-3 pb-6">
          {SUPPORTED_LANGUAGES.map((lang) => {
            const isSelected = language === lang.code;

            return (
              <button
                key={lang.code}
                type="button"
                onClick={() => handleSelect(lang.code)}
                className={`relative flex items-center justify-between gap-2 p-3.5 rounded-2xl border-2 text-left transition-all duration-200 active:scale-98 cursor-pointer ${
                  isSelected
                    ? "bg-[#E6F8EE] border-[#00C853] shadow-xs"
                    : "bg-white border-neutral-200 hover:border-neutral-300"
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span
                    data-no-i18n
                    className={`flex size-8 shrink-0 items-center justify-center rounded-xl text-xs font-black ${
                      isSelected
                        ? "bg-[#00C853] text-white"
                        : "bg-neutral-100 text-neutral-700"
                    }`}
                  >
                    {lang.scriptBadge}
                  </span>
                  <div className="min-w-0">
                    <h3
                      data-no-i18n
                      className={`text-sm font-black leading-snug truncate ${
                        isSelected ? "text-neutral-950" : "text-neutral-900"
                      }`}
                    >
                      {lang.nativeName}
                    </h3>
                    <p
                      data-no-i18n
                      className={`text-[11px] font-medium truncate mt-0.5 ${
                        isSelected ? "text-neutral-700 font-bold" : "text-neutral-500"
                      }`}
                    >
                      {lang.englishName}
                    </p>
                  </div>
                </div>

                {/* Custom Radio Indicator */}
                <div
                  className={`flex items-center justify-center w-5 h-5 shrink-0 rounded-full border-2 transition-all ${
                    isSelected
                      ? "border-[#00C853] bg-[#00C853] text-white"
                      : "border-neutral-300 bg-white"
                  }`}
                >
                  {isSelected && <Check className="w-3 h-3 stroke-[3]" />}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* 3. Bottom Action Button: Proceed */}
      <div className="pt-3 pb-2">
        <button
          type="button"
          onClick={handleProceedClick}
          className="w-full h-13.5 flex items-center justify-center bg-[#00C853] hover:bg-[#00B248] active:bg-[#009624] text-white font-black text-sm tracking-wide rounded-2xl shadow-lg shadow-emerald-500/25 active:scale-98 transition-all cursor-pointer"
        >
          {t("lang.proceedIn", { lang: selectedLanguageObj.nativeName }, t("lang.proceed", "Proceed"))}
        </button>
      </div>
    </div>
  );
};
