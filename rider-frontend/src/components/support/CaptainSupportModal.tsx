import React, { useEffect, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import {
  ChevronRight,
  Headphones,
  Mail,
  MapPin,
  PhoneCall,
  ShieldAlert,
  X,
} from "lucide-react";
import {
  fetchCaptainSupport,
  type CaptainSupportResponse,
} from "../../api/rider/rider-support-api";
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
    helplinePhone: "+91 9258730561",
    supportEmail: "official.quickpress@gmail.com",
    whatsappUrl: "https://wa.me/919258730561",
    emergencySosNumber: "112",
    workingHours: "24 Hours · 7 Days a Week (24/7)",
    hubAddress: "Ground Floor, Nagla Baini, Kasganj, Uttar Pradesh 207123",
  });

  useEffect(() => {
    if (!isOpen) return;
    fetchCaptainSupport()
      .then((res) => {
        if (res && res.helplinePhone) setData(res);
      })
      .catch(() => {});
  }, [isOpen]);

  if (!isOpen) return null;

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-60 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs select-none"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-sm bg-white rounded-3xl border border-[#E4E7EC] p-5 space-y-4 text-[#0C0C0C]"
      >
        <div className="flex items-center justify-between pb-3 border-b border-[#F1F4F7]">
          <div className="flex items-center gap-2.5">
            <div className="flex items-center justify-center w-9 h-9 rounded-xl border border-[#DDE5ED] bg-[#ECFDF3] text-[#05AC5F]">
              <Headphones className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-[#0C0C0C]">{t("Captain Support Desk")}</h3>
              <p className="text-[11px] font-medium text-[#048A4C]">{t("24/7 Live Fleet Support")}</p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label={t("Close")}
            className="w-8 h-8 rounded-full border border-[#E4E7EC] bg-[#F8F9FB] hover:bg-[#F1F4F7] flex items-center justify-center text-[#475467] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Helpline */}
        <div className="p-4 bg-[#ECFDF3]/60 border border-[#A6F4C5] rounded-2xl space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold uppercase tracking-wider text-[#065F46]">
              {t("Official Captain Helpline")}
            </span>
            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-white border border-[#A6F4C5] text-[#048A4C]">
              {t("24/7 Online")}
            </span>
          </div>
          <p className="text-lg font-bold text-[#0C0C0C] tracking-wide font-mono">
            {data.helplinePhone}
          </p>
          <a
            href={`tel:${data.helplinePhone.replace(/\s+/g, "")}`}
            className="w-full flex items-center justify-center gap-2 py-2.5 bg-[#05AC5F] hover:bg-[#048A4C] text-white font-bold text-xs rounded-xl transition-colors"
          >
            <PhoneCall className="w-3.5 h-3.5" />
            <span>{t("Call Fleet Support Now")}</span>
          </a>
        </div>

        {/* Launch Full Zomato Captain Help Center */}
        <button
          type="button"
          onClick={() => {
            onClose();
            navigate({ to: "/help" });
          }}
          className="w-full flex items-center justify-between p-3.5 bg-[#F8F9FB] hover:bg-[#F1F4F7] border border-[#E4E7EC] text-[#0C0C0C] rounded-2xl transition-colors cursor-pointer"
        >
          <div className="flex items-center gap-2.5">
            <div className="size-8 rounded-xl border border-[#DDE5ED] bg-[#ECFDF3] text-[#05AC5F] flex items-center justify-center">
              <Headphones className="size-4" />
            </div>
            <div className="text-left">
              <p className="text-xs font-bold">{t("Open Help & Live Chat")}</p>
              <p className="text-[10px] text-[#667085]">{t("Instant Diagnosis, Payout Check & GPS Chat")}</p>
            </div>
          </div>
          <ChevronRight className="size-4 text-[#667085]" />
        </button>

        {/* Email & Emergency SOS */}
        <div className="grid grid-cols-2 gap-2.5">
          <a
            href={`mailto:${data.supportEmail}?subject=Captain%20Support%20Request`}
            className="flex flex-col items-center justify-center p-3 rounded-2xl border border-[#E4E7EC] bg-white hover:border-[#05AC5F] text-[#0C0C0C] transition-colors text-center space-y-1"
          >
            <Mail className="w-4.5 h-4.5 text-[#05AC5F]" />
            <span className="text-xs font-bold">{t("Email Desk")}</span>
            <span className="text-[10px] text-[#667085] truncate w-full">{data.supportEmail}</span>
          </a>

          <a
            href={`tel:${data.emergencySosNumber}`}
            className="flex flex-col items-center justify-center p-3 rounded-2xl border border-red-200 bg-red-50 hover:bg-red-100 text-[#DC2626] transition-colors text-center space-y-1"
          >
            <ShieldAlert className="w-4.5 h-4.5 text-[#DC2626]" />
            <span className="text-xs font-bold">{t("Emergency SOS")}</span>
            <span className="text-[10px] text-red-700 font-semibold">{t("Police / 112")}</span>
          </a>
        </div>

        <div className="space-y-1.5 pt-2 border-t border-[#F1F4F7] text-[11px] text-[#667085]">
          <div className="flex items-start gap-2">
            <MapPin className="w-3.5 h-3.5 text-[#98A2B3] shrink-0 mt-0.5" />
            <span className="leading-tight">{data.hubAddress}</span>
          </div>
        </div>
      </div>
    </div>
  );
};
