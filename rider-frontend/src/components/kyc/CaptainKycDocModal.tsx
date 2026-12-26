import React, { useState } from "react";
import {
  Bike,
  CheckCircle2,
  Copy,
  CreditCard,
  FileText,
  ShieldCheck,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { triggerHaptic } from "../../lib/captain-audio";
import { useLanguage } from "../../lib/i18n";
import type { RiderProfile } from "../../api/rider/rider-profile-api";

export type KycDocType = "aadhaar" | "pan" | "dl" | "rc";

interface CaptainKycDocModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialDoc?: KycDocType;
  profile: RiderProfile | null;
  fullName: string;
  displayPhoto?: string;
  phone: string;
  city: string;
  vehicleNumber?: string;
  dlNumber?: string;
  rcNumber?: string;
  aadhaarNumber?: string;
  panNumber?: string;
}

export const CaptainKycDocModal: React.FC<CaptainKycDocModalProps> = ({
  isOpen,
  onClose,
  initialDoc = "aadhaar",
  profile,
  fullName,
  phone,
  city,
  vehicleNumber,
  dlNumber,
  rcNumber,
  aadhaarNumber,
  panNumber,
}) => {
  const { t } = useLanguage();
  const [activeDoc, setActiveDoc] = useState<KycDocType>(initialDoc);

  React.useEffect(() => {
    if (initialDoc) {
      setActiveDoc(initialDoc);
    }
  }, [initialDoc, isOpen]);

  if (!isOpen) return null;

  const rawAadhaar = String(profile?.aadhaar || aadhaarNumber || "").trim();
  const cleanAadhaar = rawAadhaar
    ? rawAadhaar.includes("•") || rawAadhaar.includes("X")
      ? rawAadhaar
      : rawAadhaar.length >= 4
        ? `•••• •••• ${rawAadhaar.slice(-4)}`
        : rawAadhaar
    : t("Not Registered");

  const cleanPan = String(profile?.pan || panNumber || "").trim() || t("Not Registered");
  const cleanDl = String(dlNumber || profile?.dlNumber || "").trim() || t("Not Registered");
  const cleanRc =
    String(vehicleNumber || profile?.rcNumber || profile?.vehicleNumber || "").trim() ||
    t("Not Registered");

  const dlExpiry = String((profile as any)?.dlExpiry || "").trim() || "—";
  const vehicleBrandModel = [
    (profile as any)?.vehicleBrand,
    (profile as any)?.vehicleModel,
  ]
    .filter(Boolean)
    .join(" ");

  const activeConfig: Record<
    KycDocType,
    {
      title: string;
      numberLabel: string;
      numberValue: string;
      copyable: boolean;
      isVerified: boolean;
      rows: Array<{ label: string; value: string }>;
    }
  > = {
    aadhaar: {
      title: t("Aadhaar Card"),
      numberLabel: t("Aadhaar Number"),
      numberValue: cleanAadhaar,
      copyable: Boolean(rawAadhaar),
      isVerified: Boolean(rawAadhaar || profile?.aadhaarFront),
      rows: [
        { label: t("Holder Name"), value: fullName || "—" },
        { label: t("Date of Birth"), value: profile?.dob || "—" },
        { label: t("Mobile Linked"), value: phone || "—" },
        { label: t("City Hub"), value: city || "Kasganj" },
      ],
    },
    pan: {
      title: t("PAN Card"),
      numberLabel: t("PAN Number"),
      numberValue: cleanPan,
      copyable: Boolean(profile?.pan || panNumber),
      isVerified: Boolean(profile?.pan || panNumber || profile?.panCard),
      rows: [
        { label: t("Account Holder"), value: fullName || "—" },
        { label: t("TDS Tax Profile"), value: t("Section 194-O / PAN Linked") },
        { label: t("City Hub"), value: city || "Kasganj" },
      ],
    },
    dl: {
      title: t("Driving License"),
      numberLabel: t("DL Number"),
      numberValue: cleanDl,
      copyable: Boolean(dlNumber || profile?.dlNumber),
      isVerified: Boolean(dlNumber || profile?.dlNumber || profile?.dlFront),
      rows: [
        { label: t("License Holder"), value: fullName || "—" },
        { label: t("Valid Till"), value: dlExpiry },
        { label: t("RTO / Hub"), value: profile?.rto || city || "Kasganj" },
      ],
    },
    rc: {
      title: t("RC Certificate"),
      numberLabel: t("Registration Number"),
      numberValue: cleanRc,
      copyable: Boolean(vehicleNumber || profile?.rcNumber || profile?.vehicleNumber),
      isVerified: Boolean(vehicleNumber || profile?.rcNumber || profile?.rcFront),
      rows: [
        { label: t("Owner Name"), value: fullName || "—" },
        { label: t("Vehicle Type"), value: profile?.vehicleType || t("Two-Wheeler") },
        { label: t("Brand & Model"), value: vehicleBrandModel || "—" },
        { label: t("Registered Hub"), value: city || "Kasganj" },
      ],
    },
  };

  const docData = activeConfig[activeDoc];

  const handleCopyNumber = () => {
    if (!docData.copyable) return;
    navigator.clipboard?.writeText(docData.numberValue).catch(() => {});
    triggerHaptic(25);
    toast.success(t("{label} copied!", { label: docData.numberLabel }));
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/60 backdrop-blur-xs select-none animate-in fade-in duration-200"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="relative w-full max-w-md bg-white rounded-t-3xl sm:rounded-3xl overflow-hidden shadow-2xl flex flex-col border border-zinc-200"
      >
        {/* Top Bar */}
        <div className="px-5 py-4 bg-white border-b border-zinc-200 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="flex size-9 items-center justify-center rounded-xl bg-emerald-50 border border-emerald-200 text-[#048A4C]">
              <ShieldCheck className="size-5" />
            </div>
            <div>
              <h3 className="text-sm font-extrabold tracking-tight text-zinc-950">
                {t("Verified Document Numbers")}
              </h3>
              <p className="text-[11px] font-bold text-zinc-700">
                {t("Government & vehicle registration numbers")}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t("Close")}
            className="size-8 flex items-center justify-center rounded-full bg-zinc-100 hover:bg-zinc-200 text-zinc-900 transition-colors cursor-pointer"
          >
            <X className="size-4" />
          </button>
        </div>

        {/* Document Switcher Tabs */}
        <div className="p-2.5 bg-zinc-50 border-b border-zinc-200 shrink-0">
          <div className="grid grid-cols-4 gap-1.5">
            {[
              { id: "aadhaar" as const, label: t("Aadhaar"), icon: FileText },
              { id: "pan" as const, label: t("PAN"), icon: CreditCard },
              { id: "dl" as const, label: t("DL"), icon: Bike },
              { id: "rc" as const, label: t("RC"), icon: FileText },
            ].map((tab) => {
              const active = activeDoc === tab.id;
              const TabIcon = tab.icon;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    triggerHaptic(20);
                    setActiveDoc(tab.id);
                  }}
                  className={`py-2 px-1 rounded-xl text-xs font-extrabold flex items-center justify-center gap-1 transition-all cursor-pointer ${
                    active
                      ? "bg-[#0C0C0C] text-white"
                      : "bg-white text-zinc-900 border border-zinc-200 hover:bg-zinc-100"
                  }`}
                >
                  <TabIcon className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">{tab.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Numbers-Only Content (No Photos / Images) */}
        <div className="p-5 space-y-4 bg-white">
          <div className="rounded-2xl border border-[#DDE5ED] bg-[#F9FAFC] p-4 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-extrabold uppercase tracking-wider text-zinc-800">
                {docData.numberLabel}
              </span>
              <span
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-extrabold border ${
                  docData.isVerified
                    ? "bg-emerald-50 text-[#048A4C] border-emerald-200"
                    : "bg-amber-50 text-amber-800 border-amber-200"
                }`}
              >
                <CheckCircle2 className="size-3" />
                <span>{docData.isVerified ? t("Verified") : t("Pending")}</span>
              </span>
            </div>

            <div className="flex items-center justify-between gap-2 pt-0.5">
              <p className="font-mono text-lg font-extrabold tracking-wide text-[#0C0C0C] break-all">
                {docData.numberValue}
              </p>
              {docData.copyable && (
                <button
                  type="button"
                  onClick={handleCopyNumber}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-white border border-[#DDE5ED] hover:bg-zinc-100 text-xs font-extrabold text-[#0C0C0C] cursor-pointer shrink-0 active:scale-95 transition"
                >
                  <Copy className="size-3.5" />
                  <span>{t("Copy")}</span>
                </button>
              )}
            </div>
          </div>

          <div className="rounded-2xl border border-[#DDE5ED] bg-white divide-y divide-zinc-100 px-3.5 text-xs">
            {docData.rows.map((row) => (
              <div key={row.label} className="py-3 flex items-center justify-between gap-3">
                <span className="font-bold text-zinc-700">{row.label}</span>
                <span className="font-extrabold text-[#0C0C0C] text-right truncate">
                  {row.value}
                </span>
              </div>
            ))}
          </div>
        </div>

        {/* Footer */}
        <div
          className="px-5 py-3.5 bg-[#F9FAFC] border-t border-zinc-200 flex gap-2 shrink-0"
          style={{ paddingBottom: "max(1rem, env(safe-area-inset-bottom, 0px))" }}
        >
          {docData.copyable && (
            <button
              type="button"
              onClick={handleCopyNumber}
              className="flex-1 h-11 rounded-xl bg-[#05AC5F] hover:bg-[#048A4C] text-white font-extrabold text-xs flex items-center justify-center gap-1.5 active:scale-98 transition cursor-pointer"
            >
              <Copy className="size-4" />
              <span>{t("Copy Number")}</span>
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="h-11 px-5 rounded-xl bg-white border border-[#DDE5ED] hover:bg-zinc-100 text-[#0C0C0C] font-extrabold text-xs active:scale-98 transition cursor-pointer flex-1"
          >
            {t("Close")}
          </button>
        </div>
      </div>
    </div>
  );
};
