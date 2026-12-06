import React from "react";
import { ShieldCheck, X } from "lucide-react";
import { useLanguage } from "@/lib/i18n";

interface DocumentLightboxModalProps {
  isOpen: boolean;
  title: string;
  imageUrl: string;
  badgeText?: string | undefined;
  onClose: () => void;
}

export function DocumentLightboxModal({
  isOpen,
  title,
  imageUrl,
  badgeText,
  onClose,
}: DocumentLightboxModalProps) {
  const { t } = useLanguage();
  if (!isOpen || !imageUrl) return null;

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 bg-black/90 backdrop-blur-sm flex flex-col items-center justify-center p-4 animate-in fade-in duration-150"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl bg-neutral-900 border border-white/15 rounded-3xl overflow-hidden shadow-2xl"
      >
        <div className="px-5 py-3.5 border-b border-white/10 flex items-center justify-between text-white">
          <div className="flex items-center gap-2 min-w-0">
            <h4 className="text-sm font-black truncate">{t(title, title)}</h4>
            {badgeText && (
              <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-400/30 text-emerald-300 text-[10px] font-bold flex items-center gap-1 shrink-0">
                <ShieldCheck className="w-3 h-3" />
                {t(badgeText, badgeText)}
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t("Close preview", "Close preview")}
            className="size-8 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-4 bg-black flex items-center justify-center max-h-[78vh]">
          <img
            src={imageUrl}
            alt={t(title, title)}
            className="max-w-full max-h-[70vh] object-contain rounded-xl"
          />
        </div>
      </div>
    </div>
  );
}
