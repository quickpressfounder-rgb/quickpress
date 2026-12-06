import { Check, Globe } from "lucide-react";
import { toast } from "sonner";
import { SUPPORTED_LANGUAGES, type LanguageCode, useLanguage } from "../../lib/i18n";
import { triggerHaptic } from "../../lib/captain-audio";

interface RiderLanguageSettingsCardProps {
  id?: string;
  highlighted?: boolean;
  compact?: boolean;
  onLanguageChanged?: (code: LanguageCode) => void;
}

export function RiderLanguageSettingsCard({
  id = "app-language-settings",
  highlighted = false,
  compact = false,
  onLanguageChanged,
}: RiderLanguageSettingsCardProps) {
  const { language, setLanguage, selectedLanguageObj, t } = useLanguage();

  const handleSelect = (langCode: LanguageCode, nativeName: string) => {
    try {
      triggerHaptic(20);
    } catch {
      /* ignore */
    }
    setLanguage(langCode, { markConfirmed: true });
    onLanguageChanged?.(langCode);
    toast.success(`${t("lang.updated", "Language updated!")} (${nativeName})`);
  };

  return (
    <section
      id={id}
      className={`rounded-3xl border bg-white p-4 sm:p-5 shadow-xs space-y-4 transition-all ${
        highlighted ? "border-emerald-500 ring-2 ring-emerald-500/20" : "border-zinc-200/80"
      }`}
    >
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="flex size-10 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-700 border border-emerald-200 shrink-0">
            <Globe className="size-5" />
          </div>
          <div className="min-w-0">
            <h3 className="text-sm font-black text-zinc-950 truncate">
              {t("profile.changeLang", "App Language")}
            </h3>
            <p className="text-[11px] font-semibold text-zinc-500 truncate">
              {t("lang.settingsSub", "Choose from all 10 supported Indian languages")}
            </p>
          </div>
        </div>

        <span className="shrink-0 rounded-full bg-emerald-50 border border-emerald-200 px-3 py-1 text-[11px] font-black text-emerald-800">
          {selectedLanguageObj.nativeName}
        </span>
      </div>

      <div
        className={`grid gap-2.5 ${
          compact ? "grid-cols-2" : "grid-cols-2 sm:grid-cols-3 md:grid-cols-5"
        }`}
      >
        {SUPPORTED_LANGUAGES.map((lang) => {
          const isSelected = language === lang.code;
          return (
            <button
              key={lang.code}
              type="button"
              onClick={() => handleSelect(lang.code, lang.nativeName)}
              aria-pressed={isSelected}
              className={`group relative flex items-center justify-between gap-2 rounded-2xl border-2 px-3 py-2.5 text-left transition-all cursor-pointer active:scale-97 ${
                isSelected
                  ? "border-emerald-600 bg-emerald-50/70 shadow-xs"
                  : "border-zinc-200/80 bg-zinc-50/50 hover:border-emerald-300 hover:bg-white"
              }`}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <span
                  data-no-i18n
                  className={`flex size-8 shrink-0 items-center justify-center rounded-xl text-xs font-black ${
                    isSelected
                      ? "bg-emerald-700 text-white"
                      : "bg-white text-zinc-700 border border-zinc-200"
                  }`}
                >
                  {lang.scriptBadge}
                </span>
                <div className="min-w-0">
                  <p data-no-i18n className="text-xs font-black text-zinc-950 truncate leading-tight">
                    {lang.nativeName}
                  </p>
                  <p data-no-i18n className="text-[10px] font-semibold text-zinc-500 truncate mt-0.5">
                    {lang.englishName}
                  </p>
                </div>
              </div>

              {isSelected && (
                <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-emerald-600 text-white">
                  <Check className="size-3 stroke-[3]" />
                </span>
              )}
            </button>
          );
        })}
      </div>
    </section>
  );
}

