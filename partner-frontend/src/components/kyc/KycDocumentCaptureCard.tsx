import React, { useRef, useState } from "react";
import {
  AlertCircle,
  Camera,
  Check,
  CheckCircle2,
  Eye,
  Loader2,
  QrCode,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
} from "lucide-react";
import { toast } from "sonner";
import {
  analyzePartnerKycDocument,
  uploadPartnerDocument,
  type KycDocType,
  type KycDocumentAnalysisResult,
} from "@/api/partner/partner-auth-api";
import { scanDataUrlQr } from "@/lib/kyc-frame-analyzer";
import { DocumentLightboxModal } from "./DocumentLightboxModal";
import {
  SmartDocumentCameraModal,
  type SmartDocumentCaptureOutput,
} from "./SmartDocumentCameraModal";
import { useLanguage } from "@/lib/i18n";

interface KycDocumentCaptureCardProps {
  label: string;
  sublabel?: string | undefined;
  docType: KycDocType;
  value: string;
  onChange: (url: string) => void;
  isVerified?: boolean;
  onVerifiedChange?: (verified: boolean, analysis?: KycDocumentAnalysisResult | null) => void;
  expectedNumber?: string;
  partnerId?: string | undefined;
  required?: boolean;
  error?: string | undefined;
  compressImage: (file: File) => Promise<string>;
}

function DocumentIllustration({ docType }: { docType: KycDocType }) {
  if (docType === "aadhaar_front") {
    return (
      <div className="w-16 h-10 rounded-lg border border-sky-200 bg-white p-1.5 flex items-center gap-1.5 shadow-2xs shrink-0">
        <div className="w-4 h-5 rounded-xs bg-sky-100 border border-sky-200 shrink-0" />
        <div className="flex-1 space-y-1">
          <div className="h-1 w-full rounded bg-orange-300" />
          <div className="h-1 w-3/4 rounded bg-neutral-200" />
          <div className="h-1.5 w-full rounded bg-sky-200" />
        </div>
      </div>
    );
  }
  if (docType === "aadhaar_back") {
    return (
      <div className="w-16 h-10 rounded-lg border border-emerald-200 bg-white p-1.5 flex items-center justify-between gap-1.5 shadow-2xs shrink-0">
        <div className="flex-1 space-y-1">
          <div className="h-1 w-full rounded bg-emerald-400" />
          <div className="h-1 w-5/6 rounded bg-neutral-200" />
          <div className="h-1 w-2/3 rounded bg-neutral-200" />
        </div>
        <QrCode className="w-5 h-5 text-emerald-700 shrink-0" />
      </div>
    );
  }
  if (docType === "pan_card") {
    return (
      <div className="w-16 h-10 rounded-lg border border-purple-200 bg-purple-50/40 p-1.5 flex items-center justify-between gap-1.5 shadow-2xs shrink-0">
        <div className="flex-1 space-y-1">
          <div className="h-1 w-full rounded bg-purple-400" />
          <div className="h-1 w-2/3 rounded bg-purple-200" />
          <div className="h-1.5 w-4/5 rounded bg-purple-300" />
        </div>
        <div className="w-4 h-5 rounded-xs bg-purple-200/70 shrink-0" />
      </div>
    );
  }
  return (
    <div className="w-16 h-10 rounded-lg border border-amber-200 bg-amber-50/40 p-1.5 flex flex-col justify-between shadow-2xs shrink-0">
      <div className="h-1 w-2/3 rounded bg-amber-400" />
      <div className="h-1 w-full rounded bg-neutral-200" />
      <div className="h-1 w-1/2 rounded bg-amber-300 self-end" />
    </div>
  );
}

export function KycDocumentCaptureCard({
  label,
  sublabel,
  docType,
  value,
  onChange,
  isVerified = false,
  onVerifiedChange,
  expectedNumber = "",
  partnerId,
  required = false,
  error,
  compressImage,
}: KycDocumentCaptureCardProps) {
  const { t } = useLanguage();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [isBusy, setIsBusy] = useState(false);
  const [busyLabel, setBusyLabel] = useState(t("Analyzing & Uploading...", "Analyzing & Uploading..."));
  const [rejectedMessage, setRejectedMessage] = useState<string | null>(null);
  const [extractedSummary, setExtractedSummary] = useState<string>("");

  const uploadVerifiedDataUrl = async (
    dataUrl: string,
    analysis: KycDocumentAnalysisResult
  ) => {
    setBusyLabel(t("Encrypting & saving to cloud...", "Encrypting & saving to cloud..."));
    setIsBusy(true);
    try {
      let finalUrl = dataUrl;
      try {
        const upRes = await uploadPartnerDocument(dataUrl, docType, partnerId);
        if (upRes?.url) {
          finalUrl = upRes.url;
        }
      } catch {
        // Retain local compressed data URL if offline/cloud retry needed
      }

      const tags: string[] = [];
      if (analysis.extracted.aadhaarLast4) {
        tags.push(`XXXX XXXX ${analysis.extracted.aadhaarLast4}`);
      }
      if (analysis.extracted.panNumber) {
        tags.push(`PAN ${analysis.extracted.panNumber}`);
      }
      if (analysis.extracted.hasQrCode) {
        tags.push("QR Checked");
      }
      setExtractedSummary(tags.join(" • "));
      setRejectedMessage(null);
      onChange(finalUrl);
      onVerifiedChange?.(true, analysis);
      toast.success(`${label} verified & saved ✓`);
    } finally {
      setIsBusy(false);
    }
  };

  const handleCameraVerified = async (output: SmartDocumentCaptureOutput) => {
    await uploadVerifiedDataUrl(output.dataUrl, output.analysis);
  };

  const handleGalleryFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (fileInputRef.current) fileInputRef.current.value = "";

    setRejectedMessage(null);
    setBusyLabel("AI scanning document authenticity...");
    setIsBusy(true);
    try {
      const compressed = await compressImage(file);
      const qrScan =
        docType === "aadhaar_front" || docType === "aadhaar_back"
          ? await scanDataUrlQr(compressed)
          : { qrDetected: false, qrText: "" };

      const analysis = await analyzePartnerKycDocument({
        image: compressed,
        expectedDocType: docType,
        expectedNumber,
        clientQrDetected: qrScan.qrDetected,
        clientQrText: qrScan.qrText,
      });

      if (!analysis.verified) {
        const msg =
          analysis.message ||
          `This image could not be verified as ${label}. Please scan using live camera.`;
        setRejectedMessage(msg);
        onVerifiedChange?.(false, analysis);
        toast.error(msg);
        return;
      }

      await uploadVerifiedDataUrl(compressed, analysis);
    } catch (err: any) {
      const msg = err?.message || "Could not inspect uploaded photo. Try live camera scan.";
      setRejectedMessage(msg);
      toast.error(msg);
    } finally {
      setIsBusy(false);
    }
  };

  const handleClear = () => {
    onChange("");
    setExtractedSummary("");
    setRejectedMessage(null);
    onVerifiedChange?.(false, null);
  };

  return (
    <div className="space-y-1.5">
      {/* Header Row */}
      <div className="flex items-center justify-between gap-2">
        <label className="text-[11px] font-bold text-neutral-800 tracking-wide flex items-center gap-1">
          <span>{label}</span>
          {required && <span className="text-red-500 font-black">*</span>}
        </label>

        {value ? (
          <span
            className={`text-[10px] font-bold px-2 py-0.5 rounded-full border flex items-center gap-1 ${
              isVerified
                ? "text-emerald-800 bg-emerald-50 border-emerald-200"
                : "text-sky-800 bg-sky-50 border-sky-200"
            }`}
          >
            <Check className="w-3 h-3 stroke-[3]" />
            {isVerified ? t("AI Verified", "AI Verified") : t("Attached", "Attached")}
          </span>
        ) : (
          <span className="text-[10px] font-semibold text-neutral-400">
            {required ? t("Required", "Required") : t("Optional", "Optional")}
          </span>
        )}
      </div>

      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={handleGalleryFile}
      />

      {/* Busy / Analyzing State */}
      {isBusy ? (
        <div className="p-4 rounded-2xl border border-emerald-200 bg-emerald-50/40 flex items-center gap-3">
          <div className="size-10 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
            <Loader2 className="w-5 h-5 animate-spin" />
          </div>
            <div className="min-w-0">
              <p className="text-xs font-black text-emerald-950">{busyLabel}</p>
              <p className="text-[11px] text-emerald-700/80">
                {t("Verifying clarity, corners & document match", "Verifying clarity, corners & document match")}
              </p>
            </div>
        </div>
      ) : value ? (
        /* Verified / Attached Spacious FinTech Card */
        <div className="p-3 rounded-2xl border border-emerald-200/80 bg-gradient-to-br from-emerald-50/40 via-white to-white shadow-2xs space-y-2.5">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setLightboxOpen(true)}
              className="group relative w-24 h-15 rounded-xl overflow-hidden border border-neutral-300 bg-neutral-100 shrink-0 cursor-pointer"
              title="Tap to inspect fullscreen"
            >
              <img src={value} alt={label} className="w-full h-full object-cover" />
              <div className="absolute inset-0 bg-black/0 group-hover:bg-black/35 flex items-center justify-center transition-colors">
                <Eye className="w-4 h-4 text-white opacity-0 group-hover:opacity-100 transition-opacity" />
              </div>
            </button>

            <div className="flex-1 min-w-0 space-y-1">
              <div className="flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                <p className="text-xs font-black text-neutral-900 truncate">{label}</p>
              </div>
              {extractedSummary ? (
                <p className="text-[10px] font-mono font-bold text-emerald-800 truncate">
                  {extractedSummary}
                </p>
              ) : (
                <p className="text-[10px] text-neutral-500 truncate">
                  {value.startsWith("http") ? t("Encrypted in cloud vault", "Encrypted in cloud vault") : t("Document ready", "Document ready")}
                </p>
              )}
              <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                <button
                  type="button"
                  onClick={() => setCameraOpen(true)}
                  className="px-2.5 py-1 rounded-lg bg-neutral-900 hover:bg-neutral-800 text-white text-[10px] font-bold flex items-center gap-1 transition cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>{t("Rescan", "Rescan")}</span>
                </button>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="px-2.5 py-1 rounded-lg bg-white hover:bg-neutral-100 border border-neutral-200 text-neutral-700 text-[10px] font-bold transition cursor-pointer"
                >
                  {t("Gallery", "Gallery")}
                </button>
                <button
                  type="button"
                  onClick={handleClear}
                  className="p-1 rounded-lg text-neutral-400 hover:text-red-600 hover:bg-red-50 transition cursor-pointer ml-auto"
                  title="Remove document"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : (
        /* Empty FinTech Scanner Card with Live Camera + Upload Actions */
        <div
          className={`p-3.5 rounded-2xl border transition-all space-y-3 ${
            error || rejectedMessage
              ? "border-red-300 bg-red-50/25 ring-2 ring-red-400/15"
              : "border-neutral-200 bg-neutral-50/70 hover:border-emerald-300/80"
          }`}
        >
          <div className="flex items-center gap-3">
            <DocumentIllustration docType={docType} />
            <div className="min-w-0 flex-1 space-y-0.5">
              <p className="text-xs font-black text-neutral-900">{label}</p>
              <p className="text-[11px] text-neutral-500 leading-snug">
                {sublabel || t("Align inside camera frame — auto-captures when sharp", "Align inside camera frame — auto-captures when sharp")}
              </p>
              <div className="flex items-center gap-2 pt-0.5 text-[10px] font-semibold text-emerald-700">
                <span className="flex items-center gap-1">
                  <Sparkles className="w-3 h-3" />
                  {t("AI Verified", "AI Verified")}
                </span>
                <span className="text-neutral-300">•</span>
                <span className="text-neutral-500">{t("All 4 corners clear", "All 4 corners clear")}</span>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-5 gap-2">
            <button
              type="button"
              onClick={() => setCameraOpen(true)}
              className="col-span-3 py-2.5 px-3 rounded-xl bg-neutral-900 hover:bg-neutral-800 text-white font-bold text-xs flex items-center justify-center gap-1.5 shadow-2xs active:scale-[0.98] transition cursor-pointer"
            >
              <Camera className="w-3.5 h-3.5 text-emerald-400" />
              <span>{t("Scan Camera", "Scan Camera")}</span>
            </button>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="col-span-2 py-2.5 px-2.5 rounded-xl bg-white hover:bg-neutral-100 border border-neutral-200 text-neutral-700 font-bold text-xs flex items-center justify-center gap-1.5 shadow-2xs active:scale-[0.98] transition cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>{t("Upload", "Upload")}</span>
            </button>
          </div>
        </div>
      )}

      {/* Diagnostic Rejection Alert */}
      {rejectedMessage && (
        <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 flex items-start gap-2 text-[11px] text-amber-900 animate-in fade-in">
          <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
          <div className="flex-1 space-y-1">
            <p className="font-bold leading-snug">{rejectedMessage}</p>
            <button
              type="button"
              onClick={() => setCameraOpen(true)}
              className="text-[10px] font-black text-amber-950 underline flex items-center gap-1 cursor-pointer"
            >
              <ShieldCheck className="w-3 h-3" />
              <span>{t("Open Smart Camera to retake", "Open Smart Camera to retake")}</span>
            </button>
          </div>
        </div>
      )}

      {error && !rejectedMessage && (
        <p className="text-[11px] font-bold text-red-600 flex items-center gap-1">
          <AlertCircle className="w-3.5 h-3.5 text-red-500 shrink-0" />
          <span>{error}</span>
        </p>
      )}

      <SmartDocumentCameraModal
        isOpen={cameraOpen}
        docType={docType}
        title={`${t("Scan", "Scan")} ${t(label, label)}`}
        subtitle={sublabel || t("Hold card flat inside frame for automatic capture", "Hold card flat inside frame for automatic capture")}
        expectedNumber={expectedNumber}
        onClose={() => setCameraOpen(false)}
        onVerifiedCapture={handleCameraVerified}
        onFallbackUpload={() => fileInputRef.current?.click()}
      />

      <DocumentLightboxModal
        isOpen={lightboxOpen}
        title={t(label, label)}
        imageUrl={value}
        badgeText={isVerified ? t("AI Verified", "AI Verified") : undefined}
        onClose={() => setLightboxOpen(false)}
      />
    </div>
  );
}
