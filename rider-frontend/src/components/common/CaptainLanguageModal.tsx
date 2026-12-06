import { Globe, Check, X } from "lucide-react";
import { toast } from "sonner";
import { SUPPORTED_LANGUAGES, type LanguageCode, useLanguage } from "../../lib/i18n";
import { triggerHaptic } from "../../lib/captain-audio";

export function CaptainLanguageModal() {
  const {
    language,
    setLanguage,
    confirmLanguageSelection,
    selectedLanguageObj,
    isLanguageModalOpen,
    closeLanguageModal,
    t,
  } = useLanguage();

  if (!isLanguageModalOpen) return null;

  const currentObj = selectedLanguageObj;

  const handleSelect = (code: LanguageCode) => {
    try {
      triggerHaptic(15);
    } catch {
      /* ignore */
    }
    setLanguage(code, { markConfirmed: false });
  };

  const handleConfirm = () => {
    try {
      triggerHaptic(25);
    } catch {
      /* ignore */
    }
    confirmLanguageSelection(language);
    toast.success(`${t("lang.updated", "Language updated!")} (${currentObj.nativeName})`);
  };

  return (
    <div
      className="fixed inset-0 z-[90] flex items-end sm:items-center justify-center bg-black/55 backdrop-blur-xs p-0 sm:p-4 animate-in fade-in duration-200"
      role="dialog"
      aria-modal="true"
      aria-labelledby="captain-lang-modal-title"
    >
      <div className="w-full max-w-md rounded-t-3xl sm:rounded-3xl bg-white shadow-2xl border border-zinc-200 overflow-hidden flex flex-col max-h-[90dvh]">
        <div className="flex items-center justify-between px-5 pt-5 pb-3 border-b border-zinc-100">
          <div className="flex items-center gap-3">
            <div className="flex size-10 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-700 border border-emerald-200">
              <Globe className="size-5" />
            </div>
            <div>
              <h2 id="captain-lang-modal-title" className="text-lg font-black text-zinc-950 tracking-tight">
                {t("lang.selectTitle", "Select language")}
              </h2>
              <p className="text-[11px] font-semibold text-zinc-500">
                {t("lang.selectSub", "Select your preferred Captain app language")}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={closeLanguageModal}
            aria-label={t("common.close", "Close")}
            className="flex size-9 items-center justify-center rounded-full bg-zinc-100 hover:bg-zinc-200 text-zinc-700 cursor-pointer"
          >
            <X className="size-4" />
          </button>
        </div>

        <div className="grid grid-cols-2 gap-2.5 p-4 overflow-y-auto">
          {SUPPORTED_LANGUAGES.map((lang) => {
            const isSelected = language === lang.code;
            return (
              <button
                key={lang.code}
                type="button"
                onClick={() => handleSelect(lang.code)}
                className={`flex items-center justify-between gap-2 rounded-2xl border-2 p-3 text-left transition-all cursor-pointer active:scale-97 ${
                  isSelected
                    ? "bg-[#E6F8EE] border-[#00C853] shadow-xs"
                    : "bg-white border-zinc-200 hover:border-zinc-300"
                }`}
              >
                <div className="min-w-0">
                  <p data-no-i18n className="text-sm font-black text-zinc-950 truncate leading-tight">
                    {lang.nativeName}
                  </p>
                  <p data-no-i18n className="text-[10px] font-semibold text-zinc-500 truncate mt-0.5">
                    {lang.englishName}
                  </p>
                </div>
                <div
                  className={`flex size-5 shrink-0 items-center justify-center rounded-full border-2 ${
                    isSelected ? "border-[#00C853] bg-[#00C853] text-white" : "border-zinc-300 bg-white"
                  }`}
                >
                  {isSelected && <Check className="size-3 stroke-[3]" />}
                </div>
              </button>
            );
          })}
        </div>

        <div
          className="px-4 pt-3 border-t border-zinc-100 bg-white"
          style={{ paddingBottom: "max(env(safe-area-inset-bottom, 0px) + 14px, 16px)" }}
        >
          <button
            type="button"
            onClick={handleConfirm}
            className="w-full h-12 rounded-2xl bg-[#00C853] hover:bg-[#00B248] text-white font-black text-sm shadow-lg shadow-emerald-500/25 active:scale-98 transition-all cursor-pointer"
          >
            {t("lang.proceedIn", { lang: currentObj.nativeName }, `Proceed in ${currentObj.nativeName}`)}
          </button>
        </div>
      </div>
    </div>
  );
}

