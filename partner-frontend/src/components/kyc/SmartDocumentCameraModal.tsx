import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  Camera,
  CheckCircle2,
  FlipHorizontal,
  ImagePlus,
  Loader2,
  RotateCcw,
  ScanLine,
  ShieldCheck,
  Sparkles,
  X,
  Zap,
  ZapOff,
} from "lucide-react";
import { toast } from "sonner";
import { useLanguage } from "@/lib/i18n";
import {
  analyzePartnerKycDocument,
  type KycDocType,
  type KycDocumentAnalysisResult,
} from "@/api/partner/partner-auth-api";
import {
  analyzeVideoCardFrame,
  captureCroppedDocumentDataUrl,
} from "@/lib/kyc-frame-analyzer";

export interface SmartDocumentCaptureOutput {
  dataUrl: string;
  analysis: KycDocumentAnalysisResult;
}

interface SmartDocumentCameraModalProps {
  isOpen: boolean;
  docType: KycDocType;
  title: string;
  subtitle: string;
  expectedNumber?: string;
  onClose: () => void;
  onVerifiedCapture: (output: SmartDocumentCaptureOutput) => void;
  onFallbackUpload?: () => void;
}

const DOC_META: Record<
  KycDocType,
  { badge: string; aspectRatio: number; guideText: string; detectQr: boolean }
> = {
  aadhaar_front: {
    badge: "AADHAAR FRONT",
    aspectRatio: 1.586,
    guideText: "Show photo, name, DOB & 12-digit number inside frame",
    detectQr: true,
  },
  aadhaar_back: {
    badge: "AADHAAR BACK",
    aspectRatio: 1.586,
    guideText: "Show QR code & full address clearly inside frame",
    detectQr: true,
  },
  pan_card: {
    badge: "PAN CARD",
    aspectRatio: 1.586,
    guideText: "Align full Permanent Account Number card inside corners",
    detectQr: false,
  },
  cheque: {
    badge: "BANK CHEQUE",
    aspectRatio: 2.05,
    guideText: "Keep account number & IFSC code clearly readable",
    detectQr: false,
  },
};

export function SmartDocumentCameraModal({
  isOpen,
  docType,
  title,
  subtitle,
  expectedNumber = "",
  onClose,
  onVerifiedCapture,
  onFallbackUpload,
}: SmartDocumentCameraModalProps) {
  const { t } = useLanguage();
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const prevSampleRef = useRef<Uint8ClampedArray | null>(null);
  const stableStreakRef = useRef<number>(0);

  const [facingMode, setFacingMode] = useState<"environment" | "user">("environment");
  const [isStarting, setIsStarting] = useState(true);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);

  const [statusHint, setStatusHint] = useState(
    t("Position document inside frame", "Position document inside frame")
  );
  const [frameReady, setFrameReady] = useState(false);
  const [autoProgress, setAutoProgress] = useState(0);
  const [qrLocked, setQrLocked] = useState(false);

  // Captured + Verification stage inside modal
  const [capturedDataUrl, setCapturedDataUrl] = useState<string | null>(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [analysis, setAnalysis] = useState<KycDocumentAnalysisResult | null>(null);
  const [analysisError, setAnalysisError] = useState<string | null>(null);

  const meta = DOC_META[docType];

  const stopStream = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    setTorchSupported(false);
    setTorchOn(false);
  }, []);

  const startCamera = useCallback(async () => {
    stopStream();
    prevSampleRef.current = null;
    stableStreakRef.current = 0;
    setAutoProgress(0);
    setFrameReady(false);
    setQrLocked(false);
    setIsStarting(true);
    setCameraError(null);

    try {
      const nativeBridge = (window as any)?.QuickPressNativeBridge;
      if (nativeBridge && typeof nativeBridge.isCameraGranted === "function") {
        if (!nativeBridge.isCameraGranted() && typeof nativeBridge.requestCameraPermission === "function") {
          nativeBridge.requestCameraPermission();
        }
      }

      if (!navigator?.mediaDevices?.getUserMedia) {
        throw new Error(
          t(
            "Live camera is unavailable in this browser. Please upload from gallery.",
            "Live camera is unavailable in this browser. Please upload from gallery."
          )
        );
      }

      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: facingMode },
          width: { ideal: 1920 },
          height: { ideal: 1080 },
        },
        audio: false,
      });

      streamRef.current = stream;
      const track = stream.getVideoTracks()[0];
      if (track && typeof track.getCapabilities === "function") {
        const caps = track.getCapabilities() as any;
        setTorchSupported(Boolean(caps?.torch));
      }

      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      setIsStarting(false);
    } catch (err: any) {
      setIsStarting(false);
      setCameraError(
        err?.message ||
          t(
            "Camera permission denied. Allow camera access or upload photo from gallery.",
            "Camera permission denied. Allow camera access or upload photo from gallery."
          )
      );
    }
  }, [facingMode, stopStream, t]);

  useEffect(() => {
    if (!isOpen) {
      stopStream();
      setCapturedDataUrl(null);
      setAnalysis(null);
      setAnalysisError(null);
      return;
    }
    if (!capturedDataUrl) {
      void startCamera();
    }
    return () => {
      stopStream();
    };
  }, [isOpen, capturedDataUrl, startCamera, stopStream]);

  const runVerification = useCallback(
    async (dataUrl: string, qrDetected: boolean, qrText: string) => {
      setIsAnalyzing(true);
      setAnalysisError(null);
      setAnalysis(null);
      try {
        const res = await analyzePartnerKycDocument({
          image: dataUrl,
          expectedDocType: docType,
          expectedNumber,
          clientQrDetected: qrDetected,
          clientQrText: qrText,
        });
        setAnalysis(res);
        if (!res.verified) {
          setAnalysisError(
            res.message ||
              t("Document could not be verified. Please retake clearly.", "Document could not be verified. Please retake clearly.")
          );
        }
      } catch (err: any) {
        setAnalysisError(
          err?.message || t("Document check failed. Please try again.", "Document check failed. Please try again.")
        );
      } finally {
        setIsAnalyzing(false);
      }
    },
    [docType, expectedNumber, t]
  );

  const performCapture = useCallback(() => {
    if (!videoRef.current) return;
    const shot = captureCroppedDocumentDataUrl(videoRef.current, meta.aspectRatio);
    if (!shot) {
      toast.error(t("Unable to capture frame. Try again.", "Unable to capture frame. Try again."));
      return;
    }
    if (navigator.vibrate) {
      try {
        navigator.vibrate(35);
      } catch {
        // ignore vibration failure
      }
    }
    stopStream();
    setCapturedDataUrl(shot.dataUrl);
    void runVerification(shot.dataUrl, shot.qrDetected, shot.qrText);
  }, [meta.aspectRatio, runVerification, stopStream, t]);

  // Real-time auto-capture quality scanner (runs every 250ms while viewfinder active)
  useEffect(() => {
    if (!isOpen || isStarting || Boolean(cameraError) || Boolean(capturedDataUrl)) {
      return;
    }

    const timer = window.setInterval(() => {
      const video = videoRef.current;
      if (!video || video.readyState < 2) return;

      const metrics = analyzeVideoCardFrame(video, prevSampleRef.current, {
        targetAspectRatio: meta.aspectRatio,
        detectQr: meta.detectQr,
      });
      if (!metrics) return;

      prevSampleRef.current = metrics.nextSample;
      setStatusHint(metrics.statusHint);
      setFrameReady(metrics.readyForCapture);
      if (metrics.qrDetected) setQrLocked(true);

      if (metrics.readyForCapture) {
        stableStreakRef.current = Math.min(4, stableStreakRef.current + 1);
      } else {
        stableStreakRef.current = Math.max(0, stableStreakRef.current - 1);
      }
      setAutoProgress(Math.round((stableStreakRef.current / 4) * 100));

      if (stableStreakRef.current >= 4) {
        stableStreakRef.current = 0;
        performCapture();
      }
    }, 250);

    return () => window.clearInterval(timer);
  }, [isOpen, isStarting, cameraError, capturedDataUrl, meta.aspectRatio, meta.detectQr, performCapture]);

  const toggleTorch = async () => {
    const track = streamRef.current?.getVideoTracks()[0];
    if (!track || !torchSupported) return;
    const next = !torchOn;
    try {
      await (track as any).applyConstraints({ advanced: [{ torch: next }] });
      setTorchOn(next);
    } catch {
      toast.error(t("Flashlight is unavailable on this camera", "Flashlight is unavailable on this camera"));
    }
  };

  const handleRetake = () => {
    setCapturedDataUrl(null);
    setAnalysis(null);
    setAnalysisError(null);
  };

  const handleConfirmUse = () => {
    if (!capturedDataUrl || !analysis) return;
    onVerifiedCapture({ dataUrl: capturedDataUrl, analysis });
    onClose();
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 bg-neutral-950/95 backdrop-blur-md flex flex-col justify-between text-white select-none animate-in fade-in duration-150">
      {/* Top Bar */}
      <div className="px-4 sm:px-6 py-4 flex items-center justify-between border-b border-white/10 bg-black/40">
        <div className="flex items-center gap-3 min-w-0">
          <div className="size-9 rounded-xl bg-emerald-500/20 border border-emerald-400/30 text-emerald-400 flex items-center justify-center shrink-0">
            <ScanLine className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h3 className="text-sm font-black tracking-tight truncate">{t(title, title)}</h3>
              <span className="text-[9px] font-mono font-black uppercase px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-400/30 shrink-0">
                {t(meta.badge, meta.badge)}
              </span>
            </div>
            <p className="text-[11px] text-neutral-400 truncate">{t(subtitle, subtitle)}</p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => {
            stopStream();
            onClose();
          }}
          className="size-9 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-white transition cursor-pointer shrink-0"
          aria-label={t("Close scanner", "Close scanner")}
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Main Viewport */}
      <div className="flex-1 flex flex-col items-center justify-center p-4 overflow-y-auto">
        {!capturedDataUrl ? (
          <div className="w-full max-w-lg space-y-4">
            {/* Live Camera Container */}
            <div className="relative w-full aspect-[4/3] sm:aspect-[16/11] rounded-3xl overflow-hidden bg-black border border-white/15 shadow-2xl">
              {isStarting && (
                <div className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-2 bg-neutral-950/90">
                  <Loader2 className="w-7 h-7 animate-spin text-emerald-400" />
                  <span className="text-xs font-semibold text-neutral-300">
                    {t("Starting HD Scanner...", "Starting HD Scanner...")}
                  </span>
                </div>
              )}

              {cameraError ? (
                <div className="absolute inset-0 z-20 p-6 flex flex-col items-center justify-center text-center gap-3 bg-neutral-900">
                  <AlertCircle className="w-9 h-9 text-amber-400" />
                  <p className="text-xs font-bold text-neutral-100 max-w-xs leading-relaxed">
                    {t(cameraError, cameraError)}
                  </p>
                  <div className="flex items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => void startCamera()}
                      className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-bold cursor-pointer"
                    >
                      {t("Retry Camera", "Retry Camera")}
                    </button>
                    {onFallbackUpload && (
                      <button
                        type="button"
                        onClick={() => {
                          stopStream();
                          onClose();
                          onFallbackUpload();
                        }}
                        className="px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-neutral-950 text-xs font-black cursor-pointer"
                      >
                        {t("Upload Photo Instead", "Upload Photo Instead")}
                      </button>
                    )}
                  </div>
                </div>
              ) : (
                <>
                  <video
                    ref={videoRef}
                    autoPlay
                    playsInline
                    muted
                    className={`w-full h-full object-cover ${facingMode === "user" ? "-scale-x-100" : ""}`}
                  />

                  {/* Dimmed Vignette + Crisp CR80 / Cheque Card Frame */}
                  <div className="absolute inset-0 pointer-events-none flex items-center justify-center p-5 sm:p-7">
                    <div
                      style={{ aspectRatio: `${meta.aspectRatio} / 1` }}
                      className={`relative w-full max-w-[92%] max-h-[82%] rounded-2xl transition-all duration-200 shadow-[0_0_0_9999px_rgba(0,0,0,0.56)] ${
                        frameReady
                          ? "border-2 border-emerald-400 shadow-[0_0_24px_rgba(52,211,153,0.45),0_0_0_9999px_rgba(0,0,0,0.56)]"
                          : "border-2 border-white/60"
                      }`}
                    >
                      {/* Glowing 4 Viewfinder Corners */}
                      <span
                        className={`absolute -top-0.5 -left-0.5 w-6 h-6 border-t-4 border-l-4 rounded-tl-xl transition-colors ${
                          frameReady ? "border-emerald-400" : "border-white"
                        }`}
                      />
                      <span
                        className={`absolute -top-0.5 -right-0.5 w-6 h-6 border-t-4 border-r-4 rounded-tr-xl transition-colors ${
                          frameReady ? "border-emerald-400" : "border-white"
                        }`}
                      />
                      <span
                        className={`absolute -bottom-0.5 -left-0.5 w-6 h-6 border-b-4 border-l-4 rounded-bl-xl transition-colors ${
                          frameReady ? "border-emerald-400" : "border-white"
                        }`}
                      />
                      <span
                        className={`absolute -bottom-0.5 -right-0.5 w-6 h-6 border-b-4 border-r-4 rounded-br-xl transition-colors ${
                          frameReady ? "border-emerald-400" : "border-white"
                        }`}
                      />

                      {/* Animated Auto-Capture Scan Progress Strip */}
                      <div className="absolute bottom-2 left-3 right-3 h-1 rounded-full bg-white/20 overflow-hidden">
                        <div
                          style={{ width: `${autoProgress}%` }}
                          className="h-full bg-emerald-400 transition-all duration-200"
                        />
                      </div>

                      {qrLocked && (
                        <span className="absolute top-2 right-2 px-2 py-0.5 rounded-md bg-emerald-500 text-neutral-950 text-[10px] font-black uppercase tracking-wide">
                          {t("QR Locked ✓", "QR Locked ✓")}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Top Live Guidance Pill */}
                  <div className="absolute top-3 inset-x-3 flex justify-center pointer-events-none">
                    <div
                      className={`px-3.5 py-1.5 rounded-full text-[11px] font-bold backdrop-blur-md border flex items-center gap-1.5 shadow-lg transition-colors ${
                        frameReady
                          ? "bg-emerald-500/90 text-neutral-950 border-emerald-300"
                          : "bg-black/70 text-white border-white/20"
                      }`}
                    >
                      <Sparkles className="w-3.5 h-3.5 shrink-0" />
                      <span>{t(statusHint, statusHint)}</span>
                    </div>
                  </div>
                </>
              )}
            </div>

            <p className="text-center text-xs text-neutral-400 font-medium">
              {t(meta.guideText, meta.guideText)}
            </p>
          </div>
        ) : (
          /* Verification Preview Stage */
          <div className="w-full max-w-md bg-neutral-900 border border-white/15 rounded-3xl p-4 sm:p-5 space-y-4 shadow-2xl">
            <div
              style={{ aspectRatio: `${meta.aspectRatio} / 1` }}
              className="relative w-full rounded-2xl overflow-hidden bg-black border border-white/15"
            >
              <img
                src={capturedDataUrl}
                alt={t(title, title)}
                className="w-full h-full object-cover"
              />
              {isAnalyzing && (
                <div className="absolute inset-0 bg-black/75 backdrop-blur-xs flex flex-col items-center justify-center gap-2.5 text-center p-4">
                  <Loader2 className="w-8 h-8 animate-spin text-emerald-400" />
                  <p className="text-xs font-black text-white">
                    {t("Analyzing & Identifying Document...", "Analyzing & Identifying Document...")}
                  </p>
                  <p className="text-[11px] text-neutral-400">
                    {t(
                      "Checking clarity, document side & authenticity",
                      "Checking clarity, document side & authenticity"
                    )}
                  </p>
                </div>
              )}
            </div>

            {!isAnalyzing && analysis?.verified && (
              <div className="p-3.5 rounded-2xl bg-emerald-500/15 border border-emerald-400/40 space-y-1.5">
                <div className="flex items-center gap-2 text-emerald-300 text-xs font-black">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>{t(analysis.message, analysis.message)}</span>
                </div>
                <div className="flex flex-wrap gap-1.5 pt-1 text-[10px] font-mono text-emerald-200/90">
                  <span className="px-2 py-0.5 rounded bg-emerald-500/20">
                    {t("Detected:", "Detected:")} {analysis.detectedDocType.replace("_", " ").toUpperCase()}
                  </span>
                  {analysis.extracted.aadhaarLast4 && (
                    <span className="px-2 py-0.5 rounded bg-emerald-500/20">
                      UIDAI: XXXX XXXX {analysis.extracted.aadhaarLast4}
                    </span>
                  )}
                  {analysis.extracted.panNumber && (
                    <span className="px-2 py-0.5 rounded bg-emerald-500/20">
                      PAN: {analysis.extracted.panNumber}
                    </span>
                  )}
                  {analysis.extracted.hasQrCode && (
                    <span className="px-2 py-0.5 rounded bg-emerald-500/20">
                      {t("QR Validated ✓", "QR Validated ✓")}
                    </span>
                  )}
                </div>
              </div>
            )}

            {!isAnalyzing && analysisError && (
              <div className="p-3.5 rounded-2xl bg-red-500/15 border border-red-400/40 flex items-start gap-2.5 text-xs">
                <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <p className="font-black text-red-200">{t("Verification Failed", "Verification Failed")}</p>
                  <p className="text-[11px] text-red-200/90 leading-relaxed">
                    {t(analysisError, analysisError)}
                  </p>
                </div>
              </div>
            )}

            <div className="grid grid-cols-2 gap-2.5 pt-1">
              <button
                type="button"
                onClick={handleRetake}
                disabled={isAnalyzing}
                className="py-3 rounded-xl bg-white/10 hover:bg-white/20 text-white font-bold text-xs flex items-center justify-center gap-1.5 transition cursor-pointer disabled:opacity-40"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>{t("Retake Photo", "Retake Photo")}</span>
              </button>
              <button
                type="button"
                disabled={isAnalyzing || !analysis?.verified}
                onClick={handleConfirmUse}
                className="py-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-neutral-950 font-black text-xs flex items-center justify-center gap-1.5 transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed shadow-lg shadow-emerald-500/20"
              >
                <ShieldCheck className="w-4 h-4" />
                <span>{t("Use Verified Photo", "Use Verified Photo")}</span>
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Bottom Camera Controls */}
      {!capturedDataUrl && !cameraError && (
        <div className="px-6 py-5 border-t border-white/10 bg-black/60 flex items-center justify-between max-w-lg w-full mx-auto">
          <button
            type="button"
            disabled={!torchSupported}
            onClick={toggleTorch}
            className="size-11 rounded-full bg-white/10 hover:bg-white/20 disabled:opacity-30 flex items-center justify-center transition cursor-pointer"
            title={
              torchSupported
                ? t("Toggle Flash", "Toggle Flash")
                : t("Flashlight not supported", "Flashlight not supported")
            }
          >
            {torchOn ? <Zap className="w-5 h-5 text-amber-300" /> : <ZapOff className="w-5 h-5 text-neutral-300" />}
          </button>

          <button
            type="button"
            disabled={isStarting}
            onClick={performCapture}
            className="group size-16 rounded-full border-4 border-white p-1 flex items-center justify-center active:scale-95 transition cursor-pointer disabled:opacity-40"
            title={t("Capture Now", "Capture Now")}
          >
            <div className="w-full h-full rounded-full bg-emerald-500 group-hover:bg-emerald-400 flex items-center justify-center">
              <Camera className="w-6 h-6 text-neutral-950" />
            </div>
          </button>

          <div className="flex items-center gap-2">
            {onFallbackUpload && (
              <button
                type="button"
                onClick={() => {
                  stopStream();
                  onClose();
                  onFallbackUpload();
                }}
                className="size-11 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center transition cursor-pointer"
                title={t("Upload from Gallery", "Upload from Gallery")}
              >
                <ImagePlus className="w-4 h-4 text-neutral-200" />
              </button>
            )}
            <button
              type="button"
              onClick={() => setFacingMode((m) => (m === "environment" ? "user" : "environment"))}
              className="size-11 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center transition cursor-pointer"
              title={t("Switch Camera", "Switch Camera")}
            >
              <FlipHorizontal className="w-4 h-4 text-neutral-200" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

