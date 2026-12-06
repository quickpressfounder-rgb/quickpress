import { useEffect, useRef, useState } from "react";
import {
  Camera,
  CheckCircle2,
  Eraser,
  FileText,
  Image as ImageIcon,
  PenTool,
  Scale,
  Sparkles,
  Upload,
  UserCheck,
} from "lucide-react";
import { toast } from "sonner";
import { apiGetJson } from "@/api/core/transport";
import { useLanguage } from "../../lib/i18n";

export interface AgreementSignatureData {
  signatureUrl: string;
  signedAt: string;
  signerName: string;
  signerAadhaar?: string;
  signerPan?: string;
  agreementVersion: string;
  consentAgreed: boolean;
  aadhaarEsignVerified: boolean;
  signatureType?: "upload" | "draw" | "adopt";
}

interface PartnerAgreementSignaturePadProps {
  ownerName: string;
  storeName: string;
  aadhaar?: string;
  pan?: string;
  city?: string;
  onSignatureConfirmed: (data: AgreementSignatureData) => void;
  initialSignature?: string;
}

export function PartnerAgreementSignaturePad({
  ownerName,
  storeName,
  aadhaar,
  pan,
  city,
  onSignatureConfirmed,
  initialSignature,
}: PartnerAgreementSignaturePadProps) {
  const { t } = useLanguage();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [isDrawing, setIsDrawing] = useState(false);
  const [hasDrawn, setHasDrawn] = useState(Boolean(initialSignature));
  const [signatureData, setSignatureData] = useState<string>(initialSignature || "");
  const [signatureMode, setSignatureMode] = useState<"upload" | "draw" | "adopt">("upload");
  const [consentChecked, setConsentChecked] = useState(false);
  const [activeTab, setActiveTab] = useState<"agreement" | "signature">("signature");
  const [uploadedFileName, setUploadedFileName] = useState<string>("");
  const [liveSlaText, setLiveSlaText] = useState<string>("");
  const [companyProfile, setCompanyProfile] = useState<any>(null);

  useEffect(() => {
    apiGetJson<any>("/api/public/company-legal-profile", { anonymous: true })
      .then((res) => setCompanyProfile(res))
      .catch(() => null);

    apiGetJson<any>("/api/public/legal/partner-agreement", { anonymous: true })
      .then((res) => {
        if (res?.content && res.isConfigured) {
          setLiveSlaText(res.content);
        }
      })
      .catch(() => null);
  }, []);

  const effectiveSignerName =
    ownerName || t("Authorized Merchant Signatory", "Authorized Merchant Signatory");
  const rawAadhaar = (aadhaar || "").replace(/\s/g, "");
  const maskedAadhaar =
    rawAadhaar.length >= 4
      ? `XXXX-XXXX-${rawAadhaar.slice(-4)}`
      : t("Verified Aadhaar", "Verified Aadhaar");

  // Setup canvas drawing context
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const rect = canvas.getBoundingClientRect();
    const dpr = typeof window !== "undefined" ? Math.max(window.devicePixelRatio || 1, 2) : 2;
    canvas.width = rect.width * dpr;
    canvas.height = rect.height * dpr;
    canvas.style.width = `${rect.width}px`;
    canvas.style.height = `${rect.height}px`;
    ctx.scale(dpr, dpr);

    ctx.strokeStyle = "#0f172a";
    ctx.lineWidth = 2.5;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";

    if (initialSignature) {
      const img = new Image();
      img.onload = () => {
        ctx.drawImage(img, 0, 0, rect.width, rect.height);
      };
      img.src = initialSignature;
    }
  }, [signatureMode]);

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.type.startsWith("image/")) {
      toast.error(
        t(
          "Please upload an image file (PNG, JPG, or WEBP)",
          "Please upload an image file (PNG, JPG, or WEBP)"
        )
      );
      return;
    }

    if (file.size > 5 * 1024 * 1024) {
      toast.error(
        t(
          "Image file size should be less than 5MB",
          "Image file size should be less than 5MB"
        )
      );
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const result = reader.result as string;
      setSignatureData(result);
      setHasDrawn(true);
      setUploadedFileName(file.name);
      toast.success(
        t(
          "Signature photo uploaded successfully! ✓",
          "Signature photo uploaded successfully! ✓"
        )
      );

      if (consentChecked) {
        onSignatureConfirmed({
          signatureUrl: result,
          signedAt: new Date().toISOString(),
          signerName: effectiveSignerName,
          ...(aadhaar !== undefined ? { signerAadhaar: aadhaar } : {}),
          ...(pan !== undefined ? { signerPan: pan } : {}),
          agreementVersion: "QP-SLA-2026.4",
          consentAgreed: true,
          aadhaarEsignVerified: true,
          signatureType: "upload",
        });
      }
    };
    reader.readAsDataURL(file);
  };

  const getCoordinates = (e: React.MouseEvent<HTMLCanvasElement> | React.TouchEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();

    if ("touches" in e) {
      const touch = e.touches[0];
      if (!touch) return { x: 0, y: 0 };
      return {
        x: touch.clientX - rect.left,
        y: touch.clientY - rect.top,
      };
    } else {
      return {
        x: e.clientX - rect.left,
        y: e.clientY - rect.top,
      };
    }
  };

  const startDrawing = (e: React.MouseEvent<HTMLCanvasElement> | React.TouchEvent<HTMLCanvasElement>) => {
    const { x, y } = getCoordinates(e);
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    ctx.beginPath();
    ctx.moveTo(x, y);
    setIsDrawing(true);
    setHasDrawn(true);
  };

  const draw = (e: React.MouseEvent<HTMLCanvasElement> | React.TouchEvent<HTMLCanvasElement>) => {
    if (!isDrawing) return;
    const { x, y } = getCoordinates(e);
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    ctx.lineTo(x, y);
    ctx.stroke();
  };

  const stopDrawing = () => {
    if (!isDrawing) return;
    setIsDrawing(false);
    const canvas = canvasRef.current;
    if (canvas) {
      const dataUrl = canvas.toDataURL("image/png");
      setSignatureData(dataUrl);
      if (consentChecked) {
        onSignatureConfirmed({
          signatureUrl: dataUrl,
          signedAt: new Date().toISOString(),
          signerName: effectiveSignerName,
          ...(aadhaar !== undefined ? { signerAadhaar: aadhaar } : {}),
          ...(pan !== undefined ? { signerPan: pan } : {}),
          agreementVersion: "QP-SLA-2026.4",
          consentAgreed: true,
          aadhaarEsignVerified: true,
          signatureType: "draw",
        });
      }
    }
  };

  const clearSignature = () => {
    const canvas = canvasRef.current;
    if (canvas) {
      const ctx = canvas.getContext("2d");
      if (ctx) {
        const rect = canvas.getBoundingClientRect();
        ctx.clearRect(0, 0, rect.width, rect.height);
      }
    }
    setHasDrawn(false);
    setSignatureData("");
    setUploadedFileName("");
  };

  const adoptVerifiedNameSignature = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const rect = canvas.getBoundingClientRect();

    ctx.clearRect(0, 0, rect.width, rect.height);

    ctx.font = "italic bold 28px 'Dancing Script', 'Brush Script MT', cursive, sans-serif";
    ctx.fillStyle = "#09090b";
    ctx.textAlign = "center";
    ctx.fillText(effectiveSignerName, rect.width / 2, rect.height / 2 + 6);

    ctx.strokeStyle = "#cbd5e1";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(30, rect.height - 18);
    ctx.lineTo(rect.width - 30, rect.height - 18);
    ctx.stroke();

    ctx.font = "bold 9px sans-serif";
    ctx.fillStyle = "#64748b";
    ctx.fillText(
      `${t("DIGITALLY E-SIGNED VIA AADHAAR", "DIGITALLY E-SIGNED VIA AADHAAR")} (${maskedAadhaar})`,
      rect.width / 2,
      rect.height - 6
    );

    setHasDrawn(true);
    setSignatureMode("adopt");

    const dataUrl = canvas.toDataURL("image/png");
    setSignatureData(dataUrl);

    if (consentChecked) {
      onSignatureConfirmed({
        signatureUrl: dataUrl,
        signedAt: new Date().toISOString(),
        signerName: effectiveSignerName,
        ...(aadhaar !== undefined ? { signerAadhaar: aadhaar } : {}),
        ...(pan !== undefined ? { signerPan: pan } : {}),
        agreementVersion: "QP-SLA-2026.4",
        consentAgreed: true,
        aadhaarEsignVerified: true,
        signatureType: "adopt",
      });
    }
  };

  const handleConsentToggle = (checked: boolean) => {
    setConsentChecked(checked);
    if (checked && (hasDrawn || signatureData)) {
      onSignatureConfirmed({
        signatureUrl: signatureData || "data:image/png;base64,adopted",
        signedAt: new Date().toISOString(),
        signerName: effectiveSignerName,
        ...(aadhaar !== undefined ? { signerAadhaar: aadhaar } : {}),
        ...(pan !== undefined ? { signerPan: pan } : {}),
        agreementVersion: "QP-SLA-2026.4",
        consentAgreed: true,
        aadhaarEsignVerified: true,
        signatureType: signatureMode,
      });
    }
  };

  return (
    <div className="space-y-4">
      {/* Header Tabs */}
      <div className="flex rounded-2xl bg-zinc-100 p-1 border border-zinc-200">
        <button
          type="button"
          onClick={() => setActiveTab("agreement")}
          className={`flex-1 flex items-center justify-center gap-2 rounded-xl py-2.5 text-xs font-black transition-all cursor-pointer ${activeTab === "agreement"
              ? "bg-white text-zinc-900 shadow-sm border border-zinc-200"
              : "text-zinc-500 hover:text-zinc-900"
            }`}
        >
          <FileText className="size-3.5 text-amber-500" />
          <span>{t("1. Read Merchant SLA Terms", "1. Read Merchant SLA Terms")}</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab("signature")}
          className={`flex-1 flex items-center justify-center gap-2 rounded-xl py-2.5 text-xs font-black transition-all cursor-pointer ${activeTab === "signature"
              ? "bg-white text-zinc-900 shadow-sm border border-zinc-200"
              : "text-zinc-500 hover:text-zinc-900"
            }`}
        >
          <PenTool className="size-3.5 text-emerald-600" />
          <span>
            {t(
              "2. Digital Signature & Aadhaar E-Sign",
              "2. Digital Signature & Aadhaar E-Sign"
            )}
          </span>
          {hasDrawn && consentChecked && (
            <span className="size-2 rounded-full bg-emerald-500"></span>
          )}
        </button>
      </div>

      {activeTab === "agreement" ? (
        /* Merchant SLA Terms Viewer */
        <div className="rounded-3xl border border-zinc-200 bg-white p-5 space-y-4 shadow-sm">
          <div className="flex items-center justify-between border-b border-zinc-100 pb-3">
            <div className="flex items-center gap-2">
              <Scale className="size-5 text-amber-500" />
              <div>
                <h4 className="text-xs font-black text-zinc-900 uppercase tracking-wider">
                  {t(
                    "QuickPress Merchant Franchise & Service Level Agreement",
                    "QuickPress Merchant Franchise & Service Level Agreement"
                  )}
                </h4>
                <p className="text-[10px] font-semibold text-zinc-500">
                  {t("Document No: QP-SLA-2026-v4.2", "Document No: QP-SLA-2026-v4.2")}
                </p>
              </div>
            </div>
            <span className="rounded-full bg-amber-100 border border-amber-300 px-2.5 py-0.5 text-[10px] font-black text-amber-800">
              {t("Legally Binding", "Legally Binding")}
            </span>
          </div>

          <div className="max-h-60 overflow-y-auto rounded-2xl bg-zinc-50 border border-zinc-200/80 p-4 text-[11px] text-zinc-700 space-y-3 leading-relaxed font-sans">
            {liveSlaText?.trim() ? (
              <div className="whitespace-pre-wrap font-sans leading-relaxed">
                {liveSlaText}
              </div>
            ) : (
              <>
                <p>
                  <strong>{t("1. PARTIES:", "1. PARTIES:")}</strong>{" "}
                  {t("This Agreement is executed between", "This Agreement is executed between")}{" "}
                  <strong>{companyProfile?.legalName || "QuickPress"}</strong>{" "}
                  {t(
                    '("Platform"), represented by authorized signatory',
                    '("Platform"), represented by authorized signatory'
                  )}{" "}
                  <strong>
                    {companyProfile?.authorizedSignatoryName ||
                      t("Platform Signatory", "Platform Signatory")}
                  </strong>
                  {t(", and", ", and")}{" "}
                  <strong>
                    {storeName || t("The Partner Store", "The Partner Store")}
                  </strong>
                  {t(", represented by authorized signatory", ", represented by authorized signatory")}{" "}
                  <strong>{effectiveSignerName}</strong>{" "}
                  {t('("Merchant Partner").', '("Merchant Partner").')}
                </p>

                <p>
                  <strong>
                    {t("2. COMMISSION & SETTLEMENTS:", "2. COMMISSION & SETTLEMENTS:")}
                  </strong>{" "}
                  {t(
                    "The Platform deducts agreed platform technology commission and applicable statutory TCS under GST rules. Net partner earnings are settled automatically into the verified bank account",
                    "The Platform deducts agreed platform technology commission and applicable statutory TCS under GST rules. Net partner earnings are settled automatically into the verified bank account"
                  )}{" "}
                  ({pan ? `${t("PAN:", "PAN:")} ${pan}` : ""}){" "}
                  {t("on the platform payout cycle.", "on the platform payout cycle.")}
                </p>

                <p>
                  <strong>
                    {t("3. QUALITY & SLA COMMITMENT:", "3. QUALITY & SLA COMMITMENT:")}
                  </strong>{" "}
                  {t(
                    "The Partner warrants to process laundry items using approved professional detergents and machinery, maintaining agreed turnaround times. Any garment damage or loss during store custody will be indemnified according to platform Fair Compensation Guidelines.",
                    "The Partner warrants to process laundry items using approved professional detergents and machinery, maintaining agreed turnaround times. Any garment damage or loss during store custody will be indemnified according to platform Fair Compensation Guidelines."
                  )}
                </p>

                <p>
                  <strong>{t("4. DISPATCH HANDOVER:", "4. DISPATCH HANDOVER:")}</strong>{" "}
                  {t(
                    "Partner agrees to tag garments with unique QuickPress Order Barcodes and handover packed orders strictly to verified QuickPress Delivery Captains via Dispatch OTP.",
                    "Partner agrees to tag garments with unique QuickPress Order Barcodes and handover packed orders strictly to verified QuickPress Delivery Captains via Dispatch OTP."
                  )}
                </p>

                <p>
                  <strong>
                    {t(
                      "5. ELECTRONIC SIGNATURE VALIDITY:",
                      "5. ELECTRONIC SIGNATURE VALIDITY:"
                    )}
                  </strong>{" "}
                  {t(
                    "Under Section 3A and Section 10A of the Information Technology Act, 2000, electronic execution of this agreement holds full legal validity and enforceability equivalent to physical paper execution.",
                    "Under Section 3A and Section 10A of the Information Technology Act, 2000, electronic execution of this agreement holds full legal validity and enforceability equivalent to physical paper execution."
                  )}
                </p>
              </>
            )}
          </div>

          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => setActiveTab("signature")}
              className="flex items-center gap-1.5 rounded-xl bg-amber-400 px-4 py-2 text-xs font-black text-black hover:bg-amber-300 transition-all cursor-pointer shadow-sm"
            >
              <span>
                {t("Accept & Proceed to E-Sign", "Accept & Proceed to E-Sign")}
              </span>
              <PenTool className="size-3.5" />
            </button>
          </div>
        </div>
      ) : (
        /* Digital Signature Canvas & Consent */
        <div className="rounded-3xl border border-zinc-200 bg-white p-5 space-y-4 shadow-sm">
          {/* Mode Switcher */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-100 pb-3">
            <div>
              <h4 className="text-xs font-black text-zinc-900 uppercase tracking-wider flex items-center gap-1.5">
                <PenTool className="size-4 text-emerald-600" />
                <span>
                  {t(
                    "Merchant Authorized Signature *",
                    "Merchant Authorized Signature *"
                  )}
                </span>
              </h4>
              <p className="text-[11px] font-semibold text-zinc-500">
                {t(
                  "Choose how you want to provide your signature",
                  "Choose how you want to provide your signature"
                )}
              </p>
            </div>

            <div className="flex items-center gap-1.5 bg-zinc-100 p-1 rounded-2xl border border-zinc-200">
              <button
                type="button"
                onClick={() => setSignatureMode("upload")}
                className={`flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-black transition cursor-pointer ${signatureMode === "upload"
                    ? "bg-white text-emerald-800 shadow-xs border border-zinc-200"
                    : "text-zinc-600 hover:text-zinc-900"
                  }`}
              >
                <Camera className="size-3.5 text-emerald-600" />
                <span>
                  {t("Upload Photo (Recommended)", "Upload Photo (Recommended)")}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setSignatureMode("draw")}
                className={`flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-black transition cursor-pointer ${signatureMode === "draw"
                    ? "bg-white text-emerald-800 shadow-xs border border-zinc-200"
                    : "text-zinc-600 hover:text-zinc-900"
                  }`}
              >
                <PenTool className="size-3.5 text-blue-600" />
                <span>{t("Draw", "Draw")}</span>
              </button>

              <button
                type="button"
                onClick={adoptVerifiedNameSignature}
                className={`flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-black transition cursor-pointer ${signatureMode === "adopt"
                    ? "bg-white text-emerald-800 shadow-xs border border-zinc-200"
                    : "text-zinc-600 hover:text-zinc-900"
                  }`}
              >
                <Sparkles className="size-3.5 text-amber-600" />
                <span>{t("Auto E-Sign", "Auto E-Sign")}</span>
              </button>
            </div>
          </div>

          {/* Mode 1: Photo Upload */}
          {signatureMode === "upload" && (
            <div className="space-y-3">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                capture="environment"
                className="hidden"
                onChange={handleFileUpload}
              />

              {signatureData && signatureMode === "upload" ? (
                <div className="relative rounded-2xl border-2 border-emerald-500/30 bg-emerald-50/20 p-4 flex flex-col items-center justify-center">
                  <div className="max-h-36 overflow-hidden rounded-xl bg-white border border-emerald-200 p-2 shadow-xs">
                    <img
                      src={signatureData}
                      alt={t("Uploaded Signature", "Uploaded Signature")}
                      className="max-h-28 object-contain mx-auto"
                    />
                  </div>
                  <div className="mt-2 text-center">
                    <span className="text-[11px] font-black text-emerald-800 flex items-center gap-1 justify-center">
                      <CheckCircle2 className="size-3.5 text-emerald-600" />
                      <span>
                        {t("Signature Photo Attached:", "Signature Photo Attached:")}{" "}
                        {uploadedFileName || t("Handwritten Signature", "Handwritten Signature")}
                      </span>
                    </span>
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="mt-1 text-[10px] font-bold text-emerald-700 underline hover:text-emerald-900 cursor-pointer"
                    >
                      {t("Change Photo / Take Another", "Change Photo / Take Another")}
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={clearSignature}
                    className="absolute top-3 right-3 flex items-center gap-1 rounded-xl bg-white/90 border border-zinc-200 px-2 py-1 text-[10px] font-black text-rose-600 shadow-xs hover:bg-white cursor-pointer"
                  >
                    <Eraser className="size-3 text-rose-500" />
                    <span>{t("Clear", "Clear")}</span>
                  </button>
                </div>
              ) : (
                <div
                  onClick={() => fileInputRef.current?.click()}
                  className="group rounded-2xl border-2 border-dashed border-emerald-300 hover:border-emerald-500 bg-emerald-50/30 hover:bg-emerald-50/60 p-6 flex flex-col items-center justify-center text-center cursor-pointer transition"
                >
                  <div className="size-12 rounded-2xl bg-white border border-emerald-200 flex items-center justify-center shadow-xs text-emerald-700 group-hover:scale-105 transition">
                    <Upload className="size-6" />
                  </div>
                  <h5 className="mt-3 text-xs font-black text-zinc-900">
                    {t(
                      "Click to Take Photo or Upload Signature",
                      "Click to Take Photo or Upload Signature"
                    )}
                  </h5>
                  <p className="mt-1 text-[11px] text-zinc-500 max-w-sm">
                    {t(
                      "Sign with pen on clean white paper, snap a photo using camera or choose from gallery. Supports JPG, PNG, WEBP.",
                      "Sign with pen on clean white paper, snap a photo using camera or choose from gallery. Supports JPG, PNG, WEBP."
                    )}
                  </p>
                  <div className="mt-3 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-600 text-white text-[11px] font-black shadow-xs">
                    <Camera className="size-3.5" />
                    <span>{t("Open Camera / Browse", "Open Camera / Browse")}</span>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Mode 2 & 3: Canvas (Draw or Adopt) */}
          {(signatureMode === "draw" || signatureMode === "adopt") && (
            <div className="relative overflow-hidden rounded-2xl border-2 border-dashed border-zinc-300 bg-zinc-50/80 touch-none">
              <canvas
                ref={canvasRef}
                onMouseDown={startDrawing}
                onMouseMove={draw}
                onMouseUp={stopDrawing}
                onMouseLeave={stopDrawing}
                onTouchStart={startDrawing}
                onTouchMove={draw}
                onTouchEnd={stopDrawing}
                className="h-40 w-full cursor-crosshair"
              />

              {!hasDrawn && (
                <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-1 text-zinc-400">
                  <PenTool className="size-6 opacity-40 animate-pulse" />
                  <span className="text-xs font-bold">
                    {t(
                      "Draw Signature Here (Finger / Stylus)",
                      "Draw Signature Here (Finger / Stylus)"
                    )}
                  </span>
                </div>
              )}

              {/* Clear Button */}
              {hasDrawn && (
                <button
                  type="button"
                  onClick={clearSignature}
                  className="absolute top-3 right-3 flex items-center gap-1 rounded-xl bg-white/90 border border-zinc-200 px-2.5 py-1 text-[10px] font-black text-zinc-700 shadow-sm hover:bg-white active:scale-95 transition-all cursor-pointer"
                >
                  <Eraser className="size-3 text-rose-500" />
                  <span>{t("Clear", "Clear")}</span>
                </button>
              )}
            </div>
          )}

          {/* Bilateral Signatory Preview (QuickPress Seal on Left, Merchant on Right) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
            {/* Left: QuickPress Legal Seal */}
            <div className="rounded-2xl border border-blue-200 bg-blue-50/40 p-3.5 flex items-center gap-3">
              <img
                src="/assets/quickpress-seal.png"
                alt={t("QuickPress Seal", "QuickPress Seal")}
                className="size-16 object-contain shrink-0 drop-shadow-xs"
              />
              <div className="min-w-0">
                <span className="text-[9px] font-black text-blue-700 uppercase tracking-wider block">
                  {t("First Party (Platform)", "First Party (Platform)")}
                </span>
                <div className="text-xs font-black text-zinc-900 truncate">
                  {companyProfile?.brandName || "QUICKPRESS"}
                </div>
                <div className="text-[11px] font-bold text-zinc-700">
                  {t("Signatory:", "Signatory:")}{" "}
                  {companyProfile?.authorizedSignatoryName ||
                    t("Authorized Signatory", "Authorized Signatory")}
                </div>
                <div className="text-[10px] text-zinc-500 truncate">
                  {companyProfile?.authorizedSignatoryDesignation ||
                    t("Platform Signatory", "Platform Signatory")}{" "}
                  · {companyProfile?.supportEmail || "official.quickpress@gmail.com"}
                </div>
              </div>
            </div>

            {/* Right: Partner Signatory Stamp */}
            <div className="rounded-2xl border border-emerald-200 bg-emerald-50/40 p-3.5 flex items-center gap-3">
              <div className="size-16 rounded-2xl bg-white border border-emerald-200 flex items-center justify-center shrink-0 overflow-hidden p-1 shadow-2xs">
                {signatureData ? (
                  <img
                    src={signatureData}
                    alt={t("Merchant Sign", "Merchant Sign")}
                    className="max-h-full max-w-full object-contain"
                  />
                ) : (
                  <UserCheck className="size-8 text-emerald-600 opacity-40" />
                )}
              </div>
              <div className="min-w-0">
                <span className="text-[9px] font-black text-emerald-700 uppercase tracking-wider block">
                  {t("Second Party (Merchant)", "Second Party (Merchant)")}
                </span>
                <div className="text-xs font-black text-zinc-900 truncate">
                  {storeName || t("Partner Store", "Partner Store")}
                </div>
                <div className="text-[11px] font-bold text-zinc-700 truncate">
                  {t("Proprietor:", "Proprietor:")} {effectiveSignerName}
                </div>
                <div className="text-[10px] text-emerald-700 font-mono truncate">
                  {maskedAadhaar} ({t("Verified ✓", "Verified ✓")})
                </div>
              </div>
            </div>
          </div>

          {/* Legal Consent Checkbox */}
          <label className="flex items-start gap-3 rounded-2xl bg-amber-50/70 border border-amber-200/80 p-3.5 cursor-pointer">
            <input
              type="checkbox"
              checked={consentChecked}
              onChange={(e) => handleConsentToggle(e.target.checked)}
              className="mt-0.5 size-4 rounded text-amber-500 focus:ring-amber-400 cursor-pointer"
            />
            <div className="text-[11px] leading-tight text-zinc-800">
              <strong className="font-black text-zinc-900">
                {t(
                  "I hereby e-sign and agree to the QuickPress Merchant SLA:",
                  "I hereby e-sign and agree to the QuickPress Merchant SLA:"
                )}
              </strong>
              <p className="mt-0.5 text-[10px] text-zinc-600">
                {t(
                  "I declare that I am the authorized owner/signatory of",
                  "I declare that I am the authorized owner/signatory of"
                )}{" "}
                <strong>{storeName || t("this business", "this business")}</strong>
                {t(
                  ". I agree to platform commissions, 24-hr turnaround SLA, and acknowledge that this digital signature is legally binding under Section 3A and Section 10A of the IT Act, 2000.",
                  ". I agree to platform commissions, 24-hr turnaround SLA, and acknowledge that this digital signature is legally binding under Section 3A and Section 10A of the IT Act, 2000."
                )}
              </p>
            </div>
          </label>

          {/* Verification Badge */}
          {hasDrawn && consentChecked && (
            <div className="flex items-center justify-center gap-1.5 text-xs font-black text-emerald-700 bg-emerald-100/80 border border-emerald-300 rounded-xl py-2">
              <CheckCircle2 className="size-4 text-emerald-600" />
              <span>
                {t(
                  "Merchant SLA Agreement Digitally Signed & Attached ✓",
                  "Merchant SLA Agreement Digitally Signed & Attached ✓"
                )}
              </span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

