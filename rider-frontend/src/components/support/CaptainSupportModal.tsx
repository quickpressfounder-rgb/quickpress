import React, { useEffect, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { AlertTriangle, ChevronRight, Headphones, Mail, MapPin, MessageSquare, Phone, PhoneCall, ShieldAlert, X } from "lucide-react";
import { toast } from "sonner";
import { fetchCaptainSupport, type CaptainSupportResponse } from "../../api/rider/rider-support-api";
import { useLanguage } from "../../lib/i18n";

interface CaptainSupportModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const CaptainSupportModal: React.FC<CaptainSupportModalProps> = ({ isOpen, onClose }) => {
  const navigate = useNavigate();
  const { t } = useLanguage();
  const [data, setData] = useState<CaptainSupportResponse>({
    ok: true,
    helplinePhone: "",
    supportEmail: "official.quickpress@gmail.com",
    whatsappUrl: "",
    emergencySosNumber: "112",
    workingHours: "24 Hours · 7 Days a Week (24/7)",
    hubAddress: "QuickPress Express Hub, Kasganj, Uttar Pradesh 207123",
  });
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setLoading(true);
    fetchCaptainSupport()
      .then((res) => {
        if (res && res.helplinePhone) setData(res);
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [isOpen]);

  if (!isOpen) return null;

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-60 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs select-none animate-in fade-in duration-200"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-sm bg-white rounded-3xl p-5 shadow-2xl space-y-4 animate-in zoom-in-95 duration-200 text-neutral-900"
      >
        {/* Header */}
        <div className="flex items-center justify-between pb-3 border-b border-neutral-100">
          <div className="flex items-center gap-2.5">
            <div className="flex items-center justify-center w-9 h-9 rounded-2xl bg-emerald-100 text-emerald-700">
              <Headphones className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm font-black text-neutral-950">{t("24/7 Captain Support")}</h3>
              <p className="text-[11px] font-medium text-emerald-700 font-mono">{t("Live Support Desk")}</p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label={t("Close")}
            className="w-8 h-8 rounded-full bg-neutral-100 hover:bg-neutral-200 flex items-center justify-center text-neutral-600"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Primary Helpline CTA */}
        <div className="p-4 bg-gradient-to-br from-emerald-50 via-white to-emerald-50/50 border border-emerald-200 rounded-2xl space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-black uppercase tracking-wider text-emerald-800">
              {t("Official Captain Helpline")}
            </span>
            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800">
              {t("24/7 Live")}
            </span>
          </div>
          <p className="text-lg font-black text-neutral-950 tracking-wide font-mono">
            {data.helplinePhone}
          </p>
          <a
            href={`tel:${data.helplinePhone.replace(/\s+/g, "")}`}
            className="w-full flex items-center justify-center gap-2 py-2.5 bg-[#00C853] hover:bg-[#00B248] text-white font-black text-xs rounded-xl shadow-md shadow-emerald-500/20 active:scale-98 transition-all"
          >
            <PhoneCall className="w-3.5 h-3.5" />
            <span>{t("Call Support Now (Free Call)")}</span>
          </a>
        </div>

        {/* Full Support Center & Ticket Desk CTA */}
        <button
          type="button"
          onClick={() => {
            onClose();
            navigate({ to: "/help" });
          }}
          className="w-full flex items-center justify-between p-3.5 bg-zinc-950 hover:bg-zinc-800 text-white rounded-2xl active:scale-98 transition-all cursor-pointer shadow-xs"
        >
          <div className="flex items-center gap-2.5">
            <div className="size-8 rounded-xl bg-[#FFC700] text-zinc-950 flex items-center justify-center font-black text-sm">
              
            </div>
            <div className="text-left">
              <p className="text-xs font-black">{t("Open Full Help & Ticket Desk")}</p>
              <p className="text-[10px] text-zinc-400">{t("Live AI Assistant, Raise Ticket & SOP")}</p>
            </div>
          </div>
          <ChevronRight className="size-4 text-zinc-400" />
        </button>

        {/* Action Buttons: Email Desk & SOS */}
        <div className="grid grid-cols-2 gap-2.5">
          <a
            href={`mailto:${data.supportEmail}?subject=Captain%20Support%20Request`}
            className="flex flex-col items-center justify-center p-3 rounded-2xl border border-emerald-200 bg-emerald-50/40 hover:bg-emerald-100/50 text-emerald-900 active:scale-95 transition-all text-center space-y-1"
          >
            <Mail className="w-5 h-5 text-emerald-600" />
            <span className="text-xs font-black">{t("Email Desk")}</span>
            <span className="text-[10px] text-emerald-700 font-medium">official.quickpress@gmail.com</span>
          </a>

          <a
            href={`tel:${data.emergencySosNumber}`}
            className="flex flex-col items-center justify-center p-3 rounded-2xl border border-red-200 bg-red-50/40 hover:bg-red-100/50 text-red-900 active:scale-95 transition-all text-center space-y-1"
          >
            <ShieldAlert className="w-5 h-5 text-red-600" />
            <span className="text-xs font-black">{t("Emergency SOS")}</span>
            <span className="text-[10px] text-red-700 font-medium">{t("Police / 112")}</span>
          </a>
        </div>

        {/* Support Meta */}
        <div className="space-y-2 pt-2 border-t border-neutral-100 text-xs text-neutral-600">
          <div className="flex items-center gap-2">
            <Mail className="w-3.5 h-3.5 text-neutral-400 shrink-0" />
            <span className="font-mono text-[11px] truncate">{data.supportEmail}</span>
          </div>
          <div className="flex items-start gap-2">
            <MapPin className="w-3.5 h-3.5 text-neutral-400 shrink-0 mt-0.5" />
            <span className="text-[11px] text-neutral-500 leading-tight">{data.hubAddress}</span>
          </div>
        </div>
      </div>
    </div>
  );
};
