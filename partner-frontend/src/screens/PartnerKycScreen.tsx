import { useNavigate, useSearch } from "@tanstack/react-router";
import {
  ArrowLeft,
  Clock,
  CreditCard,
  Download,
  Eye,
  FileText,
  Fingerprint,
  Landmark,
  Loader2,
  RefreshCw,
  RotateCw,
  Scale,
  ShieldCheck,
  Store,
  UploadCloud,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { fetchPartnerProfile, getCachedPartnerProfile } from "@/api/partner/partner-profile-api";
import { Toaster } from "@/shared/ui/sonner";
import {
  fetchBankDetails,
  fetchPartnerApprovalRequests,
  submitKycChangeRequest,
  type PartnerApprovalRequest,
  type PartnerBankAccount,
} from "../api/partner/partner-operations-api";
import { PartnerLayout } from "../components/layout/PartnerLayout";
import { usePartnerContext } from "../context/PartnerContext";
import { BottomSelect } from "../components/common/MobileSelectSheet";
import { usePartnerResource } from "../hooks/use-partner-resource";
import { formatPartnerId } from "../lib/format-ids";
import { useLanguage } from "../lib/i18n";
import { compressImage } from "../lib/image-compression";
import { partnerRoutes } from "../navigation/partner-routes";

export type KycTabKey = "documents" | "update" | "history";

export function PartnerKycScreen() {
  const navigate = useNavigate();
  const search = useSearch({ strict: false }) as { tab?: KycTabKey } | undefined;
  const { session } = usePartnerContext();
  const { data: profile, reload: reloadProfile } = usePartnerResource(fetchPartnerProfile);
  const { t } = useLanguage();

  const initialTab: KycTabKey =
    search?.tab === "update" || search?.tab === "history" ? search.tab : "documents";

  const [activeTab, setActiveTab] = useState<KycTabKey>(initialTab);
  const [docFilter, setDocFilter] = useState<"all" | "identity" | "finance" | "legal" | "attention">("all");
  const [auditStatusFilter, setAuditStatusFilter] = useState<"all" | "pending" | "approved" | "rejected">("all");

  const [approvalRequests, setApprovalRequests] = useState<PartnerApprovalRequest[]>([]);
  const [loadingApprovals, setLoadingApprovals] = useState(true);
  const [bankData, setBankData] = useState<PartnerBankAccount>({
    bankName: "",
    accountNumber: "",
    ifscCode: "",
    accountHolderName: "",
    upiId: "",
    isVerified: false,
  });

  const [showAadhaarNumber, setShowAadhaarNumber] = useState(false);
  const [showPanNumber, setShowPanNumber] = useState(false);
  const [submittingKyc, setSubmittingKyc] = useState(false);
  const [uploadingDocField, setUploadingDocField] = useState<
    "chequePhoto" | "aadhaarFront" | "aadhaarBack" | "panCard" | null
  >(null);
  const kycUploadTargetRef = useRef<"chequePhoto" | "aadhaarFront" | "aadhaarBack" | "panCard">("chequePhoto");
  const kycFileInputRef = useRef<HTMLInputElement>(null);

  const [docPreview, setDocPreview] = useState<{
    isOpen: boolean;
    title: string;
    subtitle?: string;
    imageUrl: string;
    backImageUrl?: string;
    activeSide?: "front" | "back";
  } | null>(null);
  const [docZoom, setDocZoom] = useState(1);
  const [docRotation, setDocRotation] = useState(0);

  const [kycForm, setKycForm] = useState({
    businessName: "",
    ownerName: "",
    phone: "",
    email: "",
    pan: "",
    panCard: "",
    aadhaar: "",
    aadhaarFront: "",
    aadhaarBack: "",
    gstRegistrationType: "unregistered",
    gstin: "",
    bankName: "",
    accountHolder: "",
    accountNumber: "",
    ifsc: "",
    upiId: "",
    address: "",
    pincode: "",
    chequePhoto: "",
    reason: "",
  });

  useEffect(() => {
    if (search?.tab === "documents" || search?.tab === "update" || search?.tab === "history") {
      setActiveTab(search.tab);
    }
  }, [search?.tab]);

  useEffect(() => {
    let active = true;
    setLoadingApprovals(true);
    Promise.all([
      fetchPartnerApprovalRequests().catch(() => [] as PartnerApprovalRequest[]),
      fetchBankDetails().catch(() => null),
    ])
      .then(([reqs, bank]) => {
        if (!active) return;
        setApprovalRequests(reqs);
        if (bank) setBankData(bank);
      })
      .finally(() => {
        if (active) setLoadingApprovals(false);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (profile || bankData.accountNumber || bankData.bankName) {
      setKycForm((prev) => ({
        ...prev,
        businessName: profile?.businessName || prev.businessName,
        ownerName: profile?.ownerName || prev.ownerName,
        phone: profile?.phone || prev.phone,
        email: profile?.email || prev.email,
        pan: profile?.pan || prev.pan,
        panCard: profile?.panCard || prev.panCard,
        aadhaar: profile?.aadhaar || prev.aadhaar,
        aadhaarFront: profile?.aadhaarFront || prev.aadhaarFront,
        aadhaarBack: profile?.aadhaarBack || prev.aadhaarBack,
        gstRegistrationType:
          (profile as any)?.gstRegistrationType === "composition"
            ? "unregistered"
            : ((profile as any)?.gstRegistrationType || (profile?.gstin ? "regular" : prev.gstRegistrationType)),
        gstin: profile?.gstin || prev.gstin,
        bankName: bankData.bankName || profile?.bankName || prev.bankName,
        accountHolder:
          bankData.accountHolderName || profile?.accountHolder || profile?.businessName || prev.accountHolder,
        accountNumber: bankData.accountNumber || profile?.accountNumber || prev.accountNumber,
        ifsc: bankData.ifscCode || profile?.ifsc || prev.ifsc,
        upiId: bankData.upiId || (profile as any)?.upiId || prev.upiId,
        address: profile?.address || prev.address,
        pincode: profile?.pincode || prev.pincode,
        chequePhoto: profile?.chequePhoto || prev.chequePhoto,
      }));
    }
  }, [profile, bankData]);

  const cachedProfile = getCachedPartnerProfile();
  const effectiveProfile = profile || cachedProfile;

  const storeName =
    effectiveProfile?.businessName ||
    effectiveProfile?.name ||
    session?.businessName ||
    effectiveProfile?.ownerName ||
    session?.ownerName ||
    "";
  const city = effectiveProfile?.city || session?.city || "";
  const partnerId = formatPartnerId(
    effectiveProfile?.partnerId || (effectiveProfile as any)?.id || session?.partnerId || ""
  );

  const kycStatusRaw = String(
    effectiveProfile?.kycStatus ||
      session?.kycStatus ||
      (effectiveProfile?.isVerified || session?.isVerified ? "verified" : "pending")
  ).toLowerCase();
  const isKycVerified = kycStatusRaw === "verified" || kycStatusRaw === "active" || kycStatusRaw === "approved";
  const isKycPending = kycStatusRaw === "pending" || kycStatusRaw === "under_review" || kycStatusRaw === "submitted";

  const aadhaarValue = effectiveProfile?.aadhaar || "";
  const panValue = effectiveProfile?.pan || "";
  const bankNameValue = bankData.bankName || effectiveProfile?.bankName || "";
  const bankAccountValue = bankData.accountNumber || effectiveProfile?.accountNumber || "";
  const bankIfscValue = bankData.ifscCode || effectiveProfile?.ifsc || "";
  const bankHolderValue =
    bankData.accountHolderName || effectiveProfile?.accountHolder || effectiveProfile?.ownerName || "";
  const bankUpiValue = bankData.upiId || (effectiveProfile as any)?.upiId || "";
  const gstinValue = effectiveProfile?.gstin || "";
  const gstType =
    (effectiveProfile as any)?.gstRegistrationType || (gstinValue ? "regular" : "unregistered");
  const logoImg =
    effectiveProfile?.logo ||
    effectiveProfile?.logoUrl ||
    effectiveProfile?.image ||
    effectiveProfile?.storeImage ||
    (session as any)?.storeImage ||
    (session as any)?.logoUrl ||
    (session as any)?.logo ||
    "";
  const storePhotoUrl =
    effectiveProfile?.banner ||
    effectiveProfile?.bannerUrl ||
    effectiveProfile?.cover ||
    effectiveProfile?.gallery?.[0] ||
    logoImg;

  const hasAadhaarScan = Boolean(effectiveProfile?.aadhaarFront || effectiveProfile?.aadhaarBack);
  const hasPanScan = Boolean(effectiveProfile?.panCard);
  const hasChequeScan = Boolean(kycForm.chequePhoto || effectiveProfile?.chequePhoto);
  const needsUploadCount =
    (!hasAadhaarScan && !aadhaarValue ? 1 : 0) +
    (!hasPanScan ? 1 : 0) +
    (!hasChequeScan && !bankAccountValue ? 1 : 0);

  const checklistItems = [
    { label: t("Aadhaar", "Aadhaar"), done: Boolean(aadhaarValue || hasAadhaarScan) },
    { label: t("PAN ID", "PAN ID"), done: Boolean(panValue) },
    { label: t("PAN Scan", "PAN Scan"), done: Boolean(hasPanScan) },
    { label: t("Bank & IFSC", "Bank & IFSC"), done: Boolean(bankAccountValue && bankIfscValue) },
    { label: t("Store Address", "Store Address"), done: Boolean(effectiveProfile?.address || city) },
    {
      label: t("Signed SLA", "Signed SLA"),
      done: Boolean(effectiveProfile?.signatureUrl || effectiveProfile?.signedAt || isKycVerified),
    },
  ];
  const kycReadinessPct = Math.round((checklistItems.filter((c) => c.done).length / 6) * 100);

  const pendingRequest = approvalRequests.find(
    (r) =>
      r.status === "pending" &&
      (r.requestType === "kyc_update" ||
        r.requestType === "bank_update" ||
        r.requestType === "pan_update" ||
        r.requestType === "profile_update")
  );

  const kycChangeDiff = (() => {
    const diffs: Array<{ label: string; from: string; to: string }> = [];
    const baseHolder = profile?.accountHolder || profile?.businessName || "";
    const textPairs: Array<[string, string, string]> = [
      ["Bank Name", profile?.bankName || "", kycForm.bankName],
      ["Account Holder", baseHolder, kycForm.accountHolder],
      ["Account Number", profile?.accountNumber || "", kycForm.accountNumber],
      ["IFSC Code", (profile?.ifsc || "").toUpperCase(), kycForm.ifsc.toUpperCase()],
      ["UPI ID", (bankData.upiId || (profile as any)?.upiId || ""), kycForm.upiId],
      ["PAN Number", (profile?.pan || "").toUpperCase(), kycForm.pan.toUpperCase()],
      ["Aadhaar Number", profile?.aadhaar || "", kycForm.aadhaar],
      [
        "GST Mode",
        (profile as any)?.gstRegistrationType || (profile?.gstin ? "regular" : "unregistered"),
        kycForm.gstRegistrationType,
      ],
      ["GSTIN", (profile?.gstin || "").toUpperCase(), kycForm.gstin.toUpperCase()],
      ["Pincode", profile?.pincode || "", kycForm.pincode],
      ["Address", profile?.address || "", kycForm.address],
      ["Audit Note", "", kycForm.reason],
    ];
    for (const [label, fromVal, toVal] of textPairs) {
      if (toVal.trim() && toVal !== fromVal) {
        diffs.push({ label, from: fromVal || "Empty", to: toVal });
      }
    }
    if (kycForm.chequePhoto && kycForm.chequePhoto !== (profile?.chequePhoto || "")) {
      diffs.push({
        label: "Cancelled Cheque Photo",
        from: profile?.chequePhoto ? "Existing" : "Empty",
        to: "New Scan Attached",
      });
    }
    if (kycForm.aadhaarFront && kycForm.aadhaarFront !== (profile?.aadhaarFront || "")) {
      diffs.push({
        label: "Aadhaar Front Scan",
        from: profile?.aadhaarFront ? "Existing" : "Empty",
        to: "New Scan Attached",
      });
    }
    if (kycForm.aadhaarBack && kycForm.aadhaarBack !== (profile?.aadhaarBack || "")) {
      diffs.push({
        label: "Aadhaar Back Scan",
        from: profile?.aadhaarBack ? "Existing" : "Empty",
        to: "New Scan Attached",
      });
    }
    if (kycForm.panCard && kycForm.panCard !== (profile?.panCard || "")) {
      diffs.push({
        label: "PAN Card Photo",
        from: profile?.panCard ? "Existing" : "Empty",
        to: "New Scan Attached",
      });
    }
    return diffs;
  })();

  const triggerKycFileUpload = (field: "chequePhoto" | "aadhaarFront" | "aadhaarBack" | "panCard") => {
    kycUploadTargetRef.current = field;
    kycFileInputRef.current?.click();
  };

  const handleKycDocSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const targetField = kycUploadTargetRef.current;
    const labelMap: Record<typeof targetField, string> = {
      chequePhoto: t("Cancelled Cheque / Passbook", "Cancelled Cheque / Passbook"),
      aadhaarFront: t("Aadhaar Front Scan", "Aadhaar Front Scan"),
      aadhaarBack: t("Aadhaar Back Scan", "Aadhaar Back Scan"),
      panCard: t("PAN Card Scan", "PAN Card Scan"),
    };
    setUploadingDocField(targetField);
    try {
      const dataUrl = await compressImage(file, { maxWidth: 1200, maxHeight: 1200, quality: 0.85 });
      setKycForm((prev) => ({ ...prev, [targetField]: dataUrl }));
      toast.success(`${labelMap[targetField]} ${t("Attached", "attached!")}`);
    } catch {
      toast.error(t("Failed to process document image.", "Failed to process document image."));
    } finally {
      setUploadingDocField(null);
      if (kycFileInputRef.current) kycFileInputRef.current.value = "";
    }
  };

  const openDocumentLightbox = (opts: {
    title: string;
    subtitle?: string;
    imageUrl: string;
    backImageUrl?: string;
  }) => {
    setDocZoom(1);
    setDocRotation(0);
    setDocPreview({
      isOpen: true,
      activeSide: "front",
      ...opts,
    });
  };

  const copyKycValue = async (val: string, label: string) => {
    if (!val) {
      toast.error(`${t("No", "No")} ${t(label, label)}`);
      return;
    }
    try {
      await navigator.clipboard.writeText(val);
      toast.success(`${t(label, label)} ${t("copied", "copied")}`);
    } catch {
      toast.error(t("Failed to copy to clipboard", "Failed to copy to clipboard"));
    }
  };

  const handleSubmitKycEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!kycForm.bankName || !kycForm.accountNumber || !kycForm.ifsc) {
      toast.error(
        t(
          "Bank Name, Account Number and IFSC Code are required.",
          "Bank Name, Account Number and IFSC Code are required."
        )
      );
      return;
    }
    setSubmittingKyc(true);
    try {
      const res = await submitKycChangeRequest({
        ...kycForm,
        reason: kycForm.reason || "Partner submitted KYC & Bank details update",
      });
      toast.success(
        res.message || "Change request submitted to Admin! Review typically takes 12-24 hours."
      );
      const reqs = await fetchPartnerApprovalRequests();
      setApprovalRequests(reqs);
      setActiveTab("history");
      await reloadProfile();
    } catch (err: any) {
      toast.error(err?.message || "Failed to submit KYC update request.");
    } finally {
      setSubmittingKyc(false);
    }
  };

  return (
    <PartnerLayout
      activeTab="profile"
      title={t("KYC & Documents", "KYC & Documents")}
      subtitle={storeName ? `${storeName} · ${partnerId}` : t("Compliance & Tax Vault", "Compliance & Tax Vault")}
    >
      <div className="min-h-full bg-[#F6F7F9] pb-24 md:pb-12 text-zinc-950">
        <input
          ref={kycFileInputRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={handleKycDocSelect}
        />

        {/* Sticky Clean Header */}
        <header className="sticky top-0 md:top-14 z-30 border-b border-zinc-200/80 bg-white/95 backdrop-blur-md app-header-safe">
          <div className="mx-auto flex h-14 max-w-4xl items-center justify-between gap-3 px-4 sm:px-6">
            <div className="flex items-center gap-2.5 min-w-0">
              <button
                type="button"
                onClick={() => {
                  if (window.history.length > 1) {
                    window.history.back();
                  } else {
                    navigate({ to: partnerRoutes.profile });
                  }
                }}
                aria-label="Go back"
                className="flex size-9 shrink-0 items-center justify-center rounded-xl border border-zinc-200 bg-[#F6F7F9] text-zinc-900 hover:bg-zinc-100 active:scale-95 transition-all cursor-pointer"
              >
                <ArrowLeft className="size-4" />
              </button>
              <div className="min-w-0">
                <h1 className="text-[15px] sm:text-base font-extrabold tracking-tight text-zinc-950 truncate">
                  {t("KYC & Documents", "KYC & Documents")}
                </h1>
                <p className="text-[11px] font-semibold text-zinc-500 tabular-nums truncate">
                  {[storeName || t("Merchant Store", "Merchant Store"), partnerId].filter(Boolean).join(" · ")}
                </p>
              </div>
            </div>

            <span
              className={`shrink-0 inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[11px] font-bold whitespace-nowrap ${
                isKycVerified
                  ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                  : "bg-amber-50 text-amber-800 border-amber-200"
              }`}
            >
              <span className={`size-1.5 rounded-full ${isKycVerified ? "bg-emerald-500" : "bg-amber-500"}`} />
              {isKycVerified ? t("Verified", "Verified") : isKycPending ? t("Under Review", "Under Review") : t("Action Needed", "Action Needed")}
            </span>
          </div>
        </header>

        {/* Main Page Content */}
        <div className="mx-auto w-full max-w-4xl px-4 py-4 sm:px-6 sm:py-6 space-y-4">
          {/* 1. Readiness Overview Card */}
          <section className="rounded-[22px] border border-zinc-200/90 bg-white p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-3.5 min-w-0">
                <div className="relative size-13 shrink-0 flex items-center justify-center">
                  <svg className="size-13 -rotate-90" viewBox="0 0 56 56">
                    <circle cx="28" cy="28" r="23" stroke="#E4E4E7" strokeWidth="5" fill="none" />
                    <circle
                      cx="28"
                      cy="28"
                      r="23"
                      stroke={isKycVerified ? "#059669" : "#0055FF"}
                      strokeWidth="5"
                      fill="none"
                      strokeDasharray="144.51"
                      strokeDashoffset={144.51 - (144.51 * kycReadinessPct) / 100}
                      strokeLinecap="round"
                    />
                  </svg>
                  <span className="absolute text-[11px] font-extrabold text-zinc-950 tabular-nums">
                    {kycReadinessPct}%
                  </span>
                </div>

                <div className="min-w-0">
                  <h2 className="text-sm sm:text-[15px] font-extrabold tracking-tight text-zinc-950">
                    {kycReadinessPct === 100
                      ? t("All Store Documents Verified", "All Store Documents Verified")
                      : `${needsUploadCount || 1} ${t("Document Updates Recommended", "Document Updates Recommended")}`}
                  </h2>
                  <p className="text-xs text-zinc-500 font-medium mt-0.5">
                    {t(
                      "Payouts settle directly into your verified bank account without interruption.",
                      "Payouts settle directly into your verified bank account without interruption."
                    )}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setActiveTab(activeTab === "update" ? "documents" : "update")}
                className="shrink-0 rounded-xl bg-[#0055FF] hover:bg-[#0044CC] text-white px-4 py-2 text-xs font-bold active:scale-95 transition-all cursor-pointer"
              >
                {activeTab === "update" ? t("View Vault", "View Vault") : t("Update Details", "Update Details")}
              </button>
            </div>

            {/* Clean Checklist Strip */}
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 pt-1 border-t border-zinc-100">
              {checklistItems.map((item) => (
                <div
                  key={item.label}
                  className="flex items-center gap-2 rounded-xl bg-[#F6F7F9] border border-zinc-200/70 px-2.5 py-2"
                >
                  <span
                    className={`size-2 rounded-full shrink-0 ${item.done ? "bg-emerald-500" : "bg-amber-500"}`}
                  />
                  <span className="text-[11px] font-bold text-zinc-800 truncate">{item.label}</span>
                </div>
              ))}
            </div>

            {pendingRequest && (
              <div className="rounded-xl border border-[#DBE4FF] bg-[#F4F7FF] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2 text-zinc-800 font-medium">
                  <Clock className="size-4 text-[#0055FF] shrink-0" />
                  <span>
                    <strong className="font-bold text-zinc-950">{pendingRequest.requestId}</strong>{" "}
                    is under Admin verification (12–24 hrs). Store stays live.
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveTab("history")}
                  className="font-bold text-[#0055FF] hover:underline cursor-pointer"
                >
                  Track Request →
                </button>
              </div>
            )}
          </section>

          {/* 2. Featured Registered Payout Bank Summary Card */}
          <section className="rounded-[20px] border border-[#DBE4FF] bg-white p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0 flex-1">
              <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600">
                <Landmark className="size-5" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="text-[10.5px] font-extrabold uppercase tracking-wider text-[#1E40AF]">
                    {t("Payout Bank", "Payout Bank")}
                  </span>
                  <span
                    className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${
                      bankNameValue && bankAccountValue
                        ? bankData.isVerified || isKycVerified
                          ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                          : "border-blue-200 bg-blue-50 text-[#0055FF]"
                        : "border-amber-200 bg-amber-50 text-amber-700"
                    }`}
                  >
                    {bankNameValue && bankAccountValue
                      ? bankData.isVerified || isKycVerified
                        ? t("Verified", "Verified")
                        : t("Saved", "Saved")
                      : t("Setup Required", "Setup Required")}
                  </span>
                </div>
                <p className="mt-0.5 truncate text-sm font-extrabold text-zinc-950 tabular-nums">
                  {bankNameValue || bankAccountValue
                    ? [
                        bankNameValue || "Bank Account",
                        bankAccountValue ? `•••• ${String(bankAccountValue).slice(-4)}` : "",
                      ]
                        .filter(Boolean)
                        .join(" · ")
                    : t("Add Registered Bank Account", "Add Registered Bank Account")}
                </p>
                <p className="mt-0.5 truncate text-[11px] font-medium text-zinc-500 tabular-nums">
                  {[bankHolderValue, bankIfscValue ? `IFSC ${bankIfscValue}` : "", bankUpiValue ? `UPI ${bankUpiValue}` : ""]
                    .filter(Boolean)
                    .join(" · ") || t("For automated 7-day weekly bank settlements", "For automated 7-day weekly bank settlements")}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setActiveTab("update")}
              className="shrink-0 rounded-xl border border-[#DBE4FF] bg-[#F4F7FF] hover:bg-[#E7EEFF] px-3.5 py-2 text-xs font-bold text-[#0055FF] cursor-pointer transition-colors"
            >
              {bankAccountValue ? t("Edit Bank", "Edit Bank") : t("Add Bank", "Add Bank")}
            </button>
          </section>

          {/* 3. Clean Segmented Tab Switcher */}
          <div className="flex flex-nowrap overflow-x-auto no-scrollbar gap-1.5 p-1.5 rounded-[18px] bg-white border border-zinc-200/90">
            <button
              type="button"
              onClick={() => setActiveTab("documents")}
              className={`flex-1 shrink-0 whitespace-nowrap flex items-center justify-center gap-1.5 py-2.5 px-4 rounded-xl text-xs transition-all cursor-pointer ${
                activeTab === "documents"
                  ? "bg-[#0055FF] text-white shadow-xs font-bold"
                  : "text-zinc-600 hover:text-zinc-950 font-semibold"
              }`}
            >
              <FileText className="size-3.5 shrink-0" />
              <span>{t("Documents (6)", "Documents (6)")}</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("update")}
              className={`flex-1 shrink-0 whitespace-nowrap flex items-center justify-center gap-1.5 py-2.5 px-4 rounded-xl text-xs transition-all cursor-pointer ${
                activeTab === "update"
                  ? "bg-[#0055FF] text-white shadow-xs font-bold"
                  : "text-zinc-600 hover:text-zinc-950 font-semibold"
              }`}
            >
              <UploadCloud className="size-3.5 shrink-0" />
              <span>{t("Upload & Edit", "Upload & Edit")}</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("history")}
              className={`flex-1 shrink-0 whitespace-nowrap flex items-center justify-center gap-1.5 py-2.5 px-4 rounded-xl text-xs transition-all cursor-pointer ${
                activeTab === "history"
                  ? "bg-[#0055FF] text-white shadow-xs font-bold"
                  : "text-zinc-600 hover:text-zinc-950 font-semibold"
              }`}
            >
              <Clock className="size-3.5 shrink-0" />
              <span>
                {t("Approvals", "Approvals")} ({approvalRequests.length})
              </span>
              {approvalRequests.filter((r) => r.status === "pending").length > 0 && (
                <span className="size-1.5 rounded-full bg-amber-400" />
              )}
            </button>
          </div>

          {/* ==================== TAB 1: DOCUMENTS VAULT ==================== */}
          {activeTab === "documents" && (
            <div className="space-y-3.5">
              {/* Filter Pills */}
              <div className="flex flex-nowrap items-center gap-2 overflow-x-auto no-scrollbar pb-0.5">
                {(
                  [
                    { id: "all", label: "All (6)" },
                    { id: "identity", label: "Identity (2)" },
                    { id: "finance", label: "Bank & Tax (2)" },
                    { id: "legal", label: "Store & SLA (2)" },
                    ...(needsUploadCount > 0 ? [{ id: "attention", label: `Needs Upload (${needsUploadCount})`, warn: true }] : []),
                  ] as Array<{ id: typeof docFilter; label: string; warn?: boolean }>
                ).map((pill) => (
                  <button
                    key={pill.id}
                    type="button"
                    onClick={() => setDocFilter(pill.id)}
                    className={`shrink-0 whitespace-nowrap rounded-full px-3.5 py-1.5 text-[11.5px] border transition-colors cursor-pointer ${
                      docFilter === pill.id
                        ? pill.warn
                          ? "bg-amber-600 text-white border-amber-600 font-bold"
                          : "bg-[#0055FF] text-white border-[#0055FF] font-bold"
                        : pill.warn
                          ? "bg-amber-50 text-amber-800 border-amber-200 font-semibold hover:bg-amber-100"
                          : "bg-white text-zinc-600 border-zinc-200 font-semibold hover:text-zinc-950"
                    }`}
                  >
                    {pill.label}
                  </button>
                ))}
              </div>

              {/* 2-Column Document Cards */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                {/* 1. Aadhaar Card */}
                {(docFilter === "all" ||
                  docFilter === "identity" ||
                  (docFilter === "attention" && !hasAadhaarScan && !aadhaarValue)) && (
                  <div className="rounded-[20px] border border-zinc-200/90 bg-white p-4 flex flex-col justify-between space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="flex size-9 items-center justify-center rounded-xl bg-[#0055FF]/10 text-[#0055FF] shrink-0">
                          <Fingerprint className="size-4.5" />
                        </div>
                        <div className="min-w-0">
                          <h3 className="text-[13px] font-bold text-zinc-950 truncate">Aadhaar Card</h3>
                          <p className="text-[11px] text-zinc-500 truncate">
                            {hasAadhaarScan ? "Front & Back Scans" : "National ID"}
                          </p>
                        </div>
                      </div>
                      <span
                        className={`shrink-0 rounded-full px-2.5 py-0.5 text-[10.5px] font-bold border ${
                          aadhaarValue || hasAadhaarScan
                            ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                            : "bg-amber-50 text-amber-800 border-amber-200"
                        }`}
                      >
                        {aadhaarValue || hasAadhaarScan ? "Verified" : "Pending"}
                      </span>
                    </div>

                    <div className="rounded-xl bg-[#F6F7F9] border border-zinc-200/80 px-3 py-2 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-[10px] font-bold uppercase text-zinc-400">Aadhaar Number</p>
                        <p className="font-mono text-xs font-bold text-zinc-950 tracking-wider mt-0.5 truncate tabular-nums">
                          {aadhaarValue
                            ? showAadhaarNumber
                              ? aadhaarValue
                              : `XXXX XXXX ${String(aadhaarValue).slice(-4)}`
                            : "Not provided"}
                        </p>
                      </div>
                      {aadhaarValue && (
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => setShowAadhaarNumber(!showAadhaarNumber)}
                            className="rounded-lg border border-zinc-200 bg-white px-2 py-1 text-[11px] font-semibold text-zinc-700 hover:bg-zinc-50 cursor-pointer"
                          >
                            {showAadhaarNumber ? "Mask" : "Reveal"}
                          </button>
                          <button
                            type="button"
                            onClick={() => copyKycValue(aadhaarValue, "Aadhaar")}
                            className="rounded-lg border border-zinc-200 bg-white px-2 py-1 text-[11px] font-semibold text-zinc-700 hover:bg-zinc-50 cursor-pointer"
                          >
                            Copy
                          </button>
                        </div>
                      )}
                    </div>

                    <div className="flex items-center justify-between pt-2.5 border-t border-zinc-100 text-[11.5px]">
                      <button
                        type="button"
                        onClick={() =>
                          openDocumentLightbox({
                            title: "Aadhaar Card (UIDAI)",
                            subtitle: `Owner: ${effectiveProfile?.ownerName || storeName}`,
                            imageUrl: effectiveProfile?.aadhaarFront || "",
                            backImageUrl: effectiveProfile?.aadhaarBack || "",
                          })
                        }
                        className="inline-flex items-center gap-1.5 font-bold text-[#0055FF] hover:underline cursor-pointer"
                      >
                        <Eye className="size-3.5" />
                        <span>Inspect Scans</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setActiveTab("update")}
                        className="font-semibold text-zinc-500 hover:text-zinc-950 cursor-pointer"
                      >
                        Update
                      </button>
                    </div>
                  </div>
                )}

                {/* 2. PAN Card */}
                {(docFilter === "all" ||
                  docFilter === "identity" ||
                  (docFilter === "attention" && !hasPanScan)) && (
                  <div
                    className={`rounded-[20px] border bg-white p-4 flex flex-col justify-between space-y-3 ${
                      !hasPanScan ? "border-amber-300" : "border-zinc-200/90"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div
                          className={`flex size-9 items-center justify-center rounded-xl shrink-0 ${
                            !hasPanScan ? "bg-amber-50 text-amber-700" : "bg-[#0055FF]/10 text-[#0055FF]"
                          }`}
                        >
                          <CreditCard className="size-4.5" />
                        </div>
                        <div className="min-w-0">
                          <h3 className="text-[13px] font-bold text-zinc-950 truncate">PAN Card</h3>
                          <p
                            className={`text-[11px] truncate ${
                              !hasPanScan ? "text-amber-700 font-semibold" : "text-zinc-500"
                            }`}
                          >
                            {hasPanScan ? "PAN Scan Attached" : panValue ? "Photo Missing" : "Tax ID"}
                          </p>
                        </div>
                      </div>
                      <span
                        className={`shrink-0 rounded-full px-2.5 py-0.5 text-[10.5px] font-bold border ${
                          !hasPanScan
                            ? "bg-amber-50 text-amber-800 border-amber-200"
                            : "bg-emerald-50 text-emerald-700 border-emerald-200"
                        }`}
                      >
                        {!hasPanScan ? "Scan Missing" : "Verified"}
                      </span>
                    </div>

                    <div className="rounded-xl bg-[#F6F7F9] border border-zinc-200/80 px-3 py-2 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-[10px] font-bold uppercase text-zinc-400">PAN Number</p>
                        <p className="font-mono text-xs font-bold text-zinc-950 tracking-wider mt-0.5 truncate tabular-nums">
                          {panValue
                            ? showPanNumber
                              ? panValue
                              : `${String(panValue).slice(0, 2)}XXXXX${String(panValue).slice(-2)}`
                            : "Not provided"}
                        </p>
                      </div>
                      {panValue && (
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => setShowPanNumber(!showPanNumber)}
                            className="rounded-lg border border-zinc-200 bg-white px-2 py-1 text-[11px] font-semibold text-zinc-700 hover:bg-zinc-50 cursor-pointer"
                          >
                            {showPanNumber ? "Mask" : "Reveal"}
                          </button>
                          <button
                            type="button"
                            onClick={() => copyKycValue(panValue, "PAN Number")}
                            className="rounded-lg border border-zinc-200 bg-white px-2 py-1 text-[11px] font-semibold text-zinc-700 hover:bg-zinc-50 cursor-pointer"
                          >
                            Copy
                          </button>
                        </div>
                      )}
                    </div>

                    <div className="flex items-center justify-between pt-2.5 border-t border-zinc-100 text-[11.5px]">
                      {!hasPanScan ? (
                        <button
                          type="button"
                          onClick={() => setActiveTab("update")}
                          className="inline-flex items-center gap-1.5 font-bold text-amber-700 hover:underline cursor-pointer"
                        >
                          <UploadCloud className="size-3.5" />
                          <span>Upload PAN</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() =>
                            openDocumentLightbox({
                              title: "Permanent Account Number (PAN)",
                              subtitle: storeName || "Income Tax Record",
                              imageUrl: effectiveProfile?.panCard || "",
                            })
                          }
                          className="inline-flex items-center gap-1.5 font-bold text-[#0055FF] hover:underline cursor-pointer"
                        >
                          <Eye className="size-3.5" />
                          <span>Inspect Copy</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setActiveTab("update")}
                        className="font-semibold text-zinc-500 hover:text-zinc-950 cursor-pointer"
                      >
                        Update
                      </button>
                    </div>
                  </div>
                )}

                {/* 3. Payout Bank & Cheque */}
                {(docFilter === "all" ||
                  docFilter === "finance" ||
                  (docFilter === "attention" && !hasChequeScan && !bankAccountValue)) && (
                  <div className="rounded-[20px] border border-zinc-200/90 bg-white p-4 flex flex-col justify-between space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="flex size-9 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600 shrink-0">
                          <Landmark className="size-4.5" />
                        </div>
                        <div className="min-w-0">
                          <h3 className="text-[13px] font-bold text-zinc-950 truncate">Payout Bank &amp; Cheque</h3>
                          <p className="text-[11px] text-zinc-500 truncate">{bankNameValue || "Registered Bank"}</p>
                        </div>
                      </div>
                      <span
                        className={`shrink-0 rounded-full px-2.5 py-0.5 text-[10.5px] font-bold border ${
                          bankAccountValue
                            ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                            : "bg-amber-50 text-amber-800 border-amber-200"
                        }`}
                      >
                        {bankAccountValue ? "Verified" : "Pending"}
                      </span>
                    </div>

                    <div className="rounded-xl bg-[#F6F7F9] border border-zinc-200/80 p-2.5 space-y-1.5 text-[11.5px]">
                      {bankHolderValue && (
                        <div className="flex justify-between items-center gap-2">
                          <span className="text-zinc-500">Account Holder</span>
                          <strong className="text-zinc-950 truncate">{bankHolderValue}</strong>
                        </div>
                      )}
                      <div className="flex justify-between items-center">
                        <span className="text-zinc-500">Account No</span>
                        <strong className="font-mono text-zinc-950 tabular-nums">
                          {bankAccountValue ? `•••• •••• ${String(bankAccountValue).slice(-4)}` : "Not linked"}
                        </strong>
                      </div>
                      <div className="flex justify-between items-center">
                        <span className="text-zinc-500">IFSC Code</span>
                        <div className="flex items-center gap-1.5">
                          <strong className="font-mono text-zinc-950 tabular-nums">{bankIfscValue || "—"}</strong>
                          {bankIfscValue && (
                            <button
                              type="button"
                              onClick={() => copyKycValue(bankIfscValue, "IFSC")}
                              className="rounded-md border border-zinc-200 bg-white px-1.5 py-0.5 text-[10px] font-semibold text-zinc-600 hover:bg-zinc-50 cursor-pointer"
                            >
                              Copy
                            </button>
                          )}
                        </div>
                      </div>
                      {bankUpiValue && (
                        <div className="flex justify-between items-center gap-2">
                          <span className="text-zinc-500">UPI ID</span>
                          <strong className="font-mono text-zinc-950 truncate">{bankUpiValue}</strong>
                        </div>
                      )}
                    </div>

                    <div className="flex items-center justify-between pt-2.5 border-t border-zinc-100 text-[11.5px]">
                      <button
                        type="button"
                        onClick={() =>
                          openDocumentLightbox({
                            title: "Cancelled Cheque / Passbook",
                            subtitle: bankNameValue
                              ? `${bankNameValue} ••${String(bankAccountValue).slice(-4)}`
                              : "Bank Proof",
                            imageUrl: kycForm.chequePhoto || effectiveProfile?.chequePhoto || "",
                          })
                        }
                        className="inline-flex items-center gap-1.5 font-bold text-[#0055FF] hover:underline cursor-pointer"
                      >
                        <Eye className="size-3.5" />
                        <span>Inspect Cheque</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setActiveTab("update")}
                        className="font-semibold text-zinc-500 hover:text-zinc-950 cursor-pointer"
                      >
                        Switch Bank
                      </button>
                    </div>
                  </div>
                )}

                {/* 4. GSTIN & Tax Mode */}
                {(docFilter === "all" || docFilter === "finance") && (
                  <div className="rounded-[20px] border border-zinc-200/90 bg-white p-4 flex flex-col justify-between space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="flex size-9 items-center justify-center rounded-xl bg-zinc-100 text-zinc-900 shrink-0">
                          <FileText className="size-4.5" />
                        </div>
                        <div className="min-w-0">
                          <h3 className="text-[13px] font-bold text-zinc-950 truncate">GST &amp; Tax Mode</h3>
                          <p className="text-[11px] text-zinc-500 truncate">
                            {gstType === "regular"
                              ? "Regular GSTIN (18% Item GST)"
                              : gstType === "composition"
                                ? "Blocked Sec 10(2A) — Switch to Unregistered or Regular"
                                : "Unregistered (0% Item GST)"}
                          </p>
                        </div>
                      </div>
                      <span className="shrink-0 rounded-full bg-[#0055FF]/10 text-[#0055FF] border border-[#0055FF]/20 px-2.5 py-0.5 text-[10.5px] font-bold capitalize">
                        {gstType}
                      </span>
                    </div>

                    <div className="rounded-xl bg-[#F6F7F9] border border-zinc-200/80 px-3 py-2 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-[10px] font-bold uppercase text-zinc-400">GSTIN Number</p>
                        <p className="font-mono text-xs font-bold text-zinc-950 mt-0.5 truncate tabular-nums">
                          {gstinValue || "Not Registered (< ₹20L Exempt)"}
                        </p>
                      </div>
                      {gstinValue && (
                        <button
                          type="button"
                          onClick={() => copyKycValue(gstinValue, "GSTIN")}
                          className="rounded-lg border border-zinc-200 bg-white px-2 py-1 text-[11px] font-semibold text-zinc-700 hover:bg-zinc-50 cursor-pointer shrink-0"
                        >
                          Copy
                        </button>
                      )}
                    </div>

                    <div className="flex items-center justify-between pt-2.5 border-t border-zinc-100 text-[11.5px]">
                      <span className="text-zinc-500 font-medium">SAC 9997 Active</span>
                      <button
                        type="button"
                        onClick={() => setActiveTab("update")}
                        className="font-semibold text-[#0055FF] hover:underline cursor-pointer"
                      >
                        Update Tax Info
                      </button>
                    </div>
                  </div>
                )}

                {/* 5. Store Frontage & Address */}
                {(docFilter === "all" || docFilter === "legal") && (
                  <div className="rounded-[20px] border border-zinc-200/90 bg-white p-4 flex flex-col justify-between space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="flex size-9 items-center justify-center rounded-xl bg-zinc-100 text-zinc-900 shrink-0">
                          <Store className="size-4.5" />
                        </div>
                        <div className="min-w-0">
                          <h3 className="text-[13px] font-bold text-zinc-950 truncate">Store Address</h3>
                          <p className="text-[11px] text-zinc-500 truncate tabular-nums">
                            {city || "City"}
                            {effectiveProfile?.pincode ? ` · ${effectiveProfile.pincode}` : ""}
                          </p>
                        </div>
                      </div>
                      <span className="shrink-0 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 px-2.5 py-0.5 text-[10.5px] font-bold">
                        Inspected
                      </span>
                    </div>

                    <div className="rounded-xl bg-[#F6F7F9] border border-zinc-200/80 p-2.5 text-[11.5px] text-zinc-600 line-clamp-2">
                      {effectiveProfile?.address || city || "Registered store location verified"}
                    </div>

                    <div className="flex items-center justify-between pt-2.5 border-t border-zinc-100 text-[11.5px]">
                      <button
                        type="button"
                        onClick={() =>
                          openDocumentLightbox({
                            title: "Store Frontage Photo",
                            subtitle: `${city || "Outlet"}${
                              effectiveProfile?.pincode ? ` (${effectiveProfile.pincode})` : ""
                            }`,
                            imageUrl: storePhotoUrl || "",
                          })
                        }
                        className="inline-flex items-center gap-1.5 font-bold text-[#0055FF] hover:underline cursor-pointer"
                      >
                        <Eye className="size-3.5" />
                        <span>View Photo</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setActiveTab("update")}
                        className="font-semibold text-zinc-500 hover:text-zinc-950 cursor-pointer"
                      >
                        Edit Address
                      </button>
                    </div>
                  </div>
                )}

                {/* 6. Bilateral Franchise SLA Agreement */}
                {(docFilter === "all" || docFilter === "legal") && (
                  <div className="rounded-[20px] border border-[#DBE4FF] bg-[#F4F7FF]/60 p-4 flex flex-col justify-between space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="flex size-9 items-center justify-center rounded-xl bg-[#0055FF] text-white shrink-0">
                          <Scale className="size-4.5" />
                        </div>
                        <div className="min-w-0">
                          <h3 className="text-[13px] font-bold text-zinc-950 truncate">Franchise SLA</h3>
                          <p className="text-[11px] text-zinc-500 truncate">
                            {effectiveProfile?.agreementVersion || "QP-SLA-2026.4"} · Executed
                          </p>
                        </div>
                      </div>
                      <span className="shrink-0 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 px-2.5 py-0.5 text-[10.5px] font-bold">
                        Signed
                      </span>
                    </div>

                    <div className="rounded-xl bg-white border border-[#DBE4FF] p-2.5 text-[11.5px] flex items-center justify-between gap-2">
                      <span className="text-zinc-600 truncate">
                        Signatory:{" "}
                        <strong className="text-zinc-950">
                          {effectiveProfile?.signedByName || effectiveProfile?.ownerName || "Proprietor"}
                        </strong>
                      </span>
                      {effectiveProfile?.signedAt && (
                        <span className="font-mono text-[11px] font-bold text-[#0055FF] shrink-0 tabular-nums">
                          {new Date(effectiveProfile.signedAt).toLocaleDateString("en-IN", {
                            day: "2-digit",
                            month: "short",
                            year: "numeric",
                          })}
                        </span>
                      )}
                    </div>

                    <div className="flex items-center justify-between pt-2.5 border-t border-[#DBE4FF] text-[11.5px]">
                      <button
                        type="button"
                        onClick={() =>
                          openDocumentLightbox({
                            title: "Signed SLA & Signature",
                            subtitle: effectiveProfile?.agreementVersion || "QP-SLA-2026.4",
                            imageUrl: effectiveProfile?.signatureUrl || "",
                          })
                        }
                        className="font-bold text-[#0055FF] hover:underline cursor-pointer"
                      >
                        View Signature
                      </button>
                      <a
                        href={`/api/admin/emails/agreements/${partnerId}/pdf`}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 rounded-lg bg-white border border-zinc-200 px-2.5 py-1 text-[11px] font-bold text-zinc-800 hover:bg-zinc-50"
                      >
                        <Download className="size-3" />
                        <span>PDF</span>
                      </a>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ==================== TAB 2: UPLOAD & EDIT KYC ==================== */}
          {activeTab === "update" && (
            <form onSubmit={handleSubmitKycEdit} className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-start">
              <div className="lg:col-span-2 space-y-3.5">
                {/* Step 1: Settlement Bank & Cancelled Cheque */}
                <div className="rounded-[20px] border border-zinc-200/90 bg-white p-4 sm:p-5 space-y-3.5">
                  <div className="flex items-center gap-2">
                    <span className="flex size-5.5 items-center justify-center rounded-lg bg-[#0055FF] text-[11px] font-extrabold text-white">
                      1
                    </span>
                    <h3 className="text-xs font-extrabold uppercase tracking-wider text-zinc-950">
                      Settlement Bank &amp; Cancelled Cheque
                    </h3>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                    <div>
                      <label className="font-semibold text-zinc-500 block mb-1">Bank Name *</label>
                      <input
                        type="text"
                        required
                        value={kycForm.bankName}
                        onChange={(e) => setKycForm({ ...kycForm, bankName: e.target.value })}
                        placeholder="e.g. HDFC Bank"
                        className="w-full rounded-xl border border-zinc-200 bg-[#F6F7F9] px-3 py-2.5 text-xs font-semibold text-zinc-950 focus:bg-white focus:border-[#0055FF] outline-none"
                      />
                    </div>
                    <div>
                      <label className="font-semibold text-zinc-500 block mb-1">Account Holder Name *</label>
                      <input
                        type="text"
                        required
                        value={kycForm.accountHolder}
                        onChange={(e) => setKycForm({ ...kycForm, accountHolder: e.target.value })}
                        placeholder="Name as per Passbook"
                        className="w-full rounded-xl border border-zinc-200 bg-[#F6F7F9] px-3 py-2.5 text-xs font-semibold text-zinc-950 focus:bg-white focus:border-[#0055FF] outline-none"
                      />
                    </div>
                    <div>
                      <label className="font-semibold text-zinc-500 block mb-1">Account Number *</label>
                      <input
                        type="text"
                        required
                        value={kycForm.accountNumber}
                        onChange={(e) => setKycForm({ ...kycForm, accountNumber: e.target.value })}
                        placeholder="e.g. 50200088194422"
                        className="w-full rounded-xl border border-zinc-200 bg-[#F6F7F9] px-3 py-2.5 text-xs font-mono font-bold text-zinc-950 focus:bg-white focus:border-[#0055FF] outline-none"
                      />
                    </div>
                    <div>
                      <label className="font-semibold text-zinc-500 block mb-1">IFSC Code *</label>
                      <input
                        type="text"
                        required
                        maxLength={11}
                        value={kycForm.ifsc}
                        onChange={(e) => setKycForm({ ...kycForm, ifsc: e.target.value.toUpperCase() })}
                        placeholder="e.g. HDFC0002733"
                        className="w-full rounded-xl border border-zinc-200 bg-[#F6F7F9] px-3 py-2.5 text-xs font-mono font-bold uppercase text-zinc-950 focus:bg-white focus:border-[#0055FF] outline-none"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="font-semibold text-zinc-500 block mb-1">UPI ID (Optional)</label>
                      <input
                        type="text"
                        value={kycForm.upiId}
                        onChange={(e) => setKycForm({ ...kycForm, upiId: e.target.value })}
                        placeholder="e.g. store@okaxis"
                        className="w-full rounded-xl border border-zinc-200 bg-[#F6F7F9] px-3 py-2.5 text-xs font-mono font-bold text-zinc-950 focus:bg-white focus:border-[#0055FF] outline-none"
                      />
                    </div>
                  </div>

                  <div className="rounded-xl border border-dashed border-zinc-300 bg-[#F6F7F9] p-3 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-zinc-950">Cancelled Cheque / Passbook Proof</p>
                      <p
                        className={`text-[10.5px] font-semibold ${
                          kycForm.chequePhoto ? "text-emerald-700" : "text-zinc-500"
                        }`}
                      >
                        {kycForm.chequePhoto ? "Cheque / passbook attached" : "Upload clear cheque or passbook photo"}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => triggerKycFileUpload("chequePhoto")}
                      disabled={uploadingDocField === "chequePhoto"}
                      className="shrink-0 inline-flex items-center gap-1.5 rounded-xl border border-zinc-200 bg-white px-3 py-1.5 text-[11px] font-bold text-[#0055FF] hover:bg-zinc-50 cursor-pointer"
                    >
                      {uploadingDocField === "chequePhoto" ? (
                        <Loader2 className="size-3 animate-spin" />
                      ) : (
                        <UploadCloud className="size-3.5" />
                      )}
                      <span>{kycForm.chequePhoto ? "Replace" : "Upload"}</span>
                    </button>
                  </div>
                </div>

                {/* Step 2: Identity Proofs & Scans */}
                <div className="rounded-[20px] border border-zinc-200/90 bg-white p-4 sm:p-5 space-y-3.5">
                  <div className="flex items-center gap-2">
                    <span className="flex size-5.5 items-center justify-center rounded-lg bg-[#0055FF] text-[11px] font-extrabold text-white">
                      2
                    </span>
                    <h3 className="text-xs font-extrabold uppercase tracking-wider text-zinc-950">
                      Identity Proofs &amp; Scans
                    </h3>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                    <div>
                      <label className="font-semibold text-zinc-500 block mb-1">PAN Number</label>
                      <input
                        type="text"
                        maxLength={10}
                        value={kycForm.pan}
                        onChange={(e) => setKycForm({ ...kycForm, pan: e.target.value.toUpperCase() })}
                        placeholder="e.g. ABCDE1234F"
                        className="w-full rounded-xl border border-zinc-200 bg-[#F6F7F9] px-3 py-2.5 text-xs font-mono font-bold uppercase text-zinc-950 focus:bg-white focus:border-[#0055FF] outline-none"
                      />
                    </div>
                    <div>
                      <label className="font-semibold text-zinc-500 block mb-1">Aadhaar Number</label>
                      <input
                        type="text"
                        maxLength={12}
                        value={kycForm.aadhaar}
                        onChange={(e) => setKycForm({ ...kycForm, aadhaar: e.target.value })}
                        placeholder="12 digit Aadhaar"
                        className="w-full rounded-xl border border-zinc-200 bg-[#F6F7F9] px-3 py-2.5 text-xs font-mono font-bold text-zinc-950 focus:bg-white focus:border-[#0055FF] outline-none"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    {(
                      [
                        { field: "aadhaarFront", label: "Aadhaar Front", attached: Boolean(kycForm.aadhaarFront) },
                        { field: "aadhaarBack", label: "Aadhaar Back", attached: Boolean(kycForm.aadhaarBack) },
                        { field: "panCard", label: "PAN Card Photo", attached: Boolean(kycForm.panCard) },
                      ] as const
                    ).map((slot) => (
                      <button
                        key={slot.field}
                        type="button"
                        onClick={() => triggerKycFileUpload(slot.field)}
                        disabled={uploadingDocField === slot.field}
                        className={`rounded-xl border border-dashed p-3 text-left transition-colors cursor-pointer ${
                          slot.attached
                            ? "border-[#DBE4FF] bg-[#F4F7FF]/70 hover:bg-[#F4F7FF]"
                            : "border-amber-300 bg-amber-50/70 hover:bg-amber-100/60"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className={`text-[11.5px] font-bold ${slot.attached ? "text-zinc-950" : "text-amber-950"}`}>
                            {slot.label}
                          </span>
                          {uploadingDocField === slot.field ? (
                            <Loader2 className="size-3 animate-spin text-[#0055FF]" />
                          ) : (
                            <span
                              className={`size-2 rounded-full ${slot.attached ? "bg-emerald-500" : "bg-amber-500"}`}
                            />
                          )}
                        </div>
                        <p className={`text-[10px] mt-1 ${slot.attached ? "text-zinc-500" : "text-amber-800 font-semibold"}`}>
                          {slot.attached ? "Attached · Replace" : "Tap to upload"}
                        </p>
                      </button>
                    ))}
                  </div>
                </div>

                {/* Step 3: GSTIN & Registered Address */}
                <div className="rounded-[20px] border border-zinc-200/90 bg-white p-4 sm:p-5 space-y-3.5 text-xs">
                  <div className="flex items-center gap-2">
                    <span className="flex size-5.5 items-center justify-center rounded-lg bg-[#0055FF] text-[11px] font-extrabold text-white">
                      3
                    </span>
                    <h3 className="text-xs font-extrabold uppercase tracking-wider text-zinc-950">
                      GSTIN &amp; Store Address
                    </h3>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="font-semibold text-zinc-500 block mb-1">GST Registration Type</label>
                      <BottomSelect
                        value={kycForm.gstRegistrationType === "composition" ? "unregistered" : kycForm.gstRegistrationType}
                        onChange={(val) => setKycForm({ ...kycForm, gstRegistrationType: val })}
                        options={[
                          { value: "unregistered", label: "Unregistered (0% Item GST)" },
                          { value: "regular", label: "Regular GSTIN (18% Item GST + 0.5% TCS)" },
                        ]}
                        placeholder="Select GST Type"
                        title="GST Registration Type"
                        searchable={false}
                        className="w-full min-h-[38px] rounded-xl border border-zinc-200 bg-[#F6F7F9] px-3 py-2 text-xs font-bold text-zinc-950 flex items-center justify-between gap-2 text-left cursor-pointer"
                      />
                      <p className="text-[10px] text-zinc-400 mt-1">
                        Sec 10(2A) Composition dealers cannot onboard on marketplace.
                      </p>
                    </div>
                    <div>
                      <label className="font-semibold text-zinc-500 block mb-1">
                        GSTIN (15-Char when Regular GSTIN)
                      </label>
                      <input
                        type="text"
                        maxLength={15}
                        value={kycForm.gstin}
                        onChange={(e) => setKycForm({ ...kycForm, gstin: e.target.value.toUpperCase() })}
                        placeholder="15 digit GSTIN"
                        className="w-full rounded-xl border border-zinc-200 bg-[#F6F7F9] px-3 py-2.5 text-xs font-mono font-bold uppercase text-zinc-950 focus:bg-white focus:border-[#0055FF] outline-none"
                      />
                    </div>
                    <div>
                      <label className="font-semibold text-zinc-500 block mb-1">Operating Pincode</label>
                      <input
                        type="text"
                        maxLength={6}
                        value={kycForm.pincode}
                        onChange={(e) => setKycForm({ ...kycForm, pincode: e.target.value })}
                        placeholder="e.g. 207123"
                        className="w-full rounded-xl border border-zinc-200 bg-[#F6F7F9] px-3 py-2.5 text-xs font-mono font-bold text-zinc-950 focus:bg-white focus:border-[#0055FF] outline-none"
                      />
                    </div>
                    <div>
                      <label className="font-semibold text-zinc-500 block mb-1">Reason for Change</label>
                      <input
                        type="text"
                        value={kycForm.reason}
                        onChange={(e) => setKycForm({ ...kycForm, reason: e.target.value })}
                        placeholder="e.g. Updated PAN scan or settlement account"
                        className="w-full rounded-xl border border-zinc-200 bg-[#F6F7F9] px-3 py-2.5 text-xs font-semibold text-zinc-950 focus:bg-white focus:border-[#0055FF] outline-none"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="font-semibold text-zinc-500 block mb-1">Registered Store Address</label>
                    <input
                      type="text"
                      value={kycForm.address}
                      onChange={(e) => setKycForm({ ...kycForm, address: e.target.value })}
                      placeholder="Shop address, street, landmark"
                      className="w-full rounded-xl border border-zinc-200 bg-[#F6F7F9] px-3 py-2.5 text-xs font-semibold text-zinc-950 focus:bg-white focus:border-[#0055FF] outline-none"
                    />
                  </div>
                </div>
              </div>

              {/* Sticky Review & Submit Card */}
              <div className="rounded-[20px] border border-zinc-200/90 bg-white p-4 sm:p-5 space-y-3.5 lg:sticky lg:top-32">
                <div className="flex items-center justify-between pb-2.5 border-b border-zinc-100">
                  <div>
                    <h3 className="text-[13px] font-extrabold text-zinc-950">Review Changes</h3>
                    <p className="text-[11px] text-zinc-500">Before → After</p>
                  </div>
                  <span className="rounded-full bg-[#0055FF]/10 px-2.5 py-0.5 text-[10.5px] font-bold text-[#0055FF] tabular-nums">
                    {kycChangeDiff.length} {kycChangeDiff.length === 1 ? "edit" : "edits"}
                  </span>
                </div>

                {kycChangeDiff.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-zinc-200 bg-[#F6F7F9] p-4 text-center text-[11.5px] text-zinc-500">
                    Modify any field or attach a document on the left to review changes before submitting.
                  </div>
                ) : (
                  <div className="space-y-2 max-h-64 overflow-y-auto pr-0.5">
                    {kycChangeDiff.map((item) => (
                      <div key={item.label} className="rounded-xl border border-zinc-200/80 bg-[#F6F7F9] p-2.5 text-[11px]">
                        <div className="text-[10px] font-bold uppercase text-zinc-400">{item.label}</div>
                        <div className="mt-0.5 flex items-center justify-between gap-2 font-mono">
                          <span className="text-zinc-400 line-through truncate">{item.from}</span>
                          <span className="font-bold text-[#0055FF] truncate">→ {item.to}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                <div className="rounded-xl border border-[#DBE4FF] bg-[#F4F7FF] p-3 text-[11px] text-zinc-700 leading-relaxed">
                  Payouts &amp; store operations stay active during Admin verification (12–24 hrs).
                </div>

                <button
                  type="submit"
                  disabled={submittingKyc}
                  className="w-full flex items-center justify-center gap-2 rounded-2xl bg-[#0055FF] hover:bg-[#0044CC] text-white py-3 text-xs font-bold shadow-xs active:scale-[0.985] transition-all cursor-pointer disabled:opacity-60"
                >
                  {submittingKyc && <Loader2 className="size-3.5 animate-spin" />}
                  <span>Submit for Approval</span>
                </button>
              </div>
            </form>
          )}

          {/* ==================== TAB 3: APPROVALS TIMELINE ==================== */}
          {activeTab === "history" && (
            <div className="space-y-3.5">
              <div className="flex flex-nowrap items-center justify-between gap-2 overflow-x-auto no-scrollbar pb-0.5">
                <div className="flex flex-nowrap items-center gap-1.5">
                  {(
                    [
                      { id: "all", label: `All (${approvalRequests.length})` },
                      {
                        id: "pending",
                        label: `Pending (${approvalRequests.filter((r) => r.status === "pending").length})`,
                      },
                      {
                        id: "approved",
                        label: `Approved (${approvalRequests.filter((r) => r.status === "approved").length})`,
                      },
                      {
                        id: "rejected",
                        label: `Rejected (${approvalRequests.filter((r) => r.status === "rejected").length})`,
                      },
                    ] as const
                  ).map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setAuditStatusFilter(f.id)}
                      className={`shrink-0 whitespace-nowrap rounded-full px-3 py-1.5 text-[11px] border transition-colors cursor-pointer ${
                        auditStatusFilter === f.id
                          ? "bg-[#0055FF] text-white border-[#0055FF] font-bold"
                          : "bg-white text-zinc-600 border-zinc-200 font-semibold hover:text-zinc-950"
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => setActiveTab("update")}
                  className="shrink-0 whitespace-nowrap rounded-xl bg-[#0055FF] hover:bg-[#0044CC] text-white px-3.5 py-1.5 text-xs font-bold cursor-pointer"
                >
                  + New Request
                </button>
              </div>

              {loadingApprovals ? (
                <div className="rounded-[20px] border border-zinc-200/90 bg-white py-12 text-center text-zinc-500 font-semibold text-xs">
                  <RefreshCw className="size-5 animate-spin mx-auto mb-2 text-[#0055FF]" />
                  Fetching live verification requests...
                </div>
              ) : approvalRequests.filter((r) => auditStatusFilter === "all" || r.status === auditStatusFilter)
                  .length === 0 ? (
                <div className="rounded-[20px] border border-zinc-200/90 p-10 text-center bg-white">
                  <ShieldCheck className="mx-auto size-9 text-emerald-600 mb-2" />
                  <h3 className="text-xs font-extrabold text-zinc-950">
                    {approvalRequests.length === 0 ? "All Store Documents Verified" : "No Requests in This Filter"}
                  </h3>
                  <p className="text-[11px] text-zinc-500 mt-1 max-w-xs mx-auto">
                    {approvalRequests.length === 0
                      ? "All verified KYC and banking records are active."
                      : "Switch filter pills above to view all approval records."}
                  </p>
                </div>
              ) : (
                approvalRequests
                  .filter((r) => auditStatusFilter === "all" || r.status === auditStatusFilter)
                  .map((req) => (
                    <div
                      key={req.requestId}
                      className={`rounded-[20px] border p-4 space-y-2.5 bg-white ${
                        req.status === "pending" ? "border-amber-300" : "border-zinc-200/90"
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-bold text-zinc-950 text-xs uppercase tracking-wide">
                              {req.requestType?.replace(/_/g, " ") || "KYC & Document Update"}
                            </span>
                            <span className="font-mono text-[10.5px] text-zinc-400">{req.requestId}</span>
                          </div>
                          <p className="text-[11px] text-zinc-500 mt-0.5 tabular-nums">
                            {new Date(req.submittedAt).toLocaleDateString("en-IN", {
                              day: "numeric",
                              month: "short",
                              year: "numeric",
                              hour: "2-digit",
                              minute: "2-digit",
                            })}
                          </p>
                        </div>
                        <span
                          className={`shrink-0 rounded-full px-2.5 py-0.5 text-[10.5px] font-bold border ${
                            req.status === "approved"
                              ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                              : req.status === "rejected"
                                ? "bg-rose-50 text-rose-700 border-rose-200"
                                : "bg-amber-50 text-amber-800 border-amber-200"
                          }`}
                        >
                          {req.status === "approved" ? "Approved" : req.status === "rejected" ? "Rejected" : "Pending"}
                        </span>
                      </div>

                      {req.requestedChanges && Object.keys(req.requestedChanges).length > 0 && (
                        <div className="rounded-xl bg-[#F6F7F9] border border-zinc-200/80 p-2.5 flex flex-wrap gap-x-4 gap-y-1 text-[11px]">
                          {Object.entries(req.requestedChanges)
                            .filter(([, v]) => typeof v === "string" && !v.startsWith("data:") && v.trim() !== "")
                            .slice(0, 4)
                            .map(([k, v]) => (
                              <span key={k} className="text-zinc-500">
                                {k}: <strong className="font-mono text-zinc-900">{String(v)}</strong>
                              </span>
                            ))}
                        </div>
                      )}

                      {req.reason && (
                        <p className="text-[11px] text-zinc-600">
                          <span className="font-semibold text-zinc-400">Note:</span> {req.reason}
                        </p>
                      )}

                      {req.rejectionReason && (
                        <div className="rounded-xl bg-rose-50 border border-rose-200 p-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-rose-800">
                          <span>
                            <strong>Rejection Reason:</strong> {req.rejectionReason}
                          </span>
                          <button
                            type="button"
                            onClick={() => setActiveTab("update")}
                            className="shrink-0 rounded-lg border border-rose-200 bg-white px-2.5 py-1 text-[11px] font-bold text-rose-700 hover:bg-rose-100 cursor-pointer"
                          >
                            Fix &amp; Resubmit
                          </button>
                        </div>
                      )}

                      {req.status === "approved" && (
                        <p className="text-[11px] text-emerald-700 font-semibold">
                          Approved by {req.reviewedBy || "Compliance Team"} on{" "}
                          {req.reviewedAt ? new Date(req.reviewedAt).toLocaleDateString("en-IN") : "Approval Date"}
                        </p>
                      )}
                    </div>
                  ))
              )}
            </div>
          )}
        </div>
      </div>

      {/* Document Image Lightbox (Zoom / Rotate / Front-Back Switch) */}
      {docPreview && docPreview.isOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-zinc-950/75 backdrop-blur-xs">
          <div className="relative w-full max-w-lg rounded-3xl bg-white border border-zinc-200 p-5 shadow-2xl space-y-3.5">
            <div className="flex items-center justify-between border-b border-zinc-100 pb-3">
              <div>
                <h3 className="text-sm font-extrabold text-zinc-950">{docPreview.title}</h3>
                {docPreview.subtitle && <p className="text-[11px] text-zinc-500">{docPreview.subtitle}</p>}
              </div>
              <button
                type="button"
                onClick={() => setDocPreview(null)}
                className="rounded-full size-8 bg-zinc-100 flex items-center justify-center text-zinc-500 hover:text-zinc-900 cursor-pointer"
              >
                <X className="size-4" />
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              {docPreview.backImageUrl !== undefined && (
                <div className="inline-flex rounded-xl bg-zinc-100 p-1 border border-zinc-200">
                  <button
                    type="button"
                    onClick={() => setDocPreview((prev) => (prev ? { ...prev, activeSide: "front" } : prev))}
                    className={`px-3 py-1 rounded-lg text-xs cursor-pointer ${
                      docPreview.activeSide !== "back"
                        ? "bg-white text-zinc-950 font-bold shadow-2xs"
                        : "text-zinc-500 font-semibold"
                    }`}
                  >
                    Front
                  </button>
                  <button
                    type="button"
                    onClick={() => setDocPreview((prev) => (prev ? { ...prev, activeSide: "back" } : prev))}
                    className={`px-3 py-1 rounded-lg text-xs cursor-pointer ${
                      docPreview.activeSide === "back"
                        ? "bg-white text-zinc-950 font-bold shadow-2xs"
                        : "text-zinc-500 font-semibold"
                    }`}
                  >
                    Back
                  </button>
                </div>
              )}

              <div className="flex items-center gap-1.5 ml-auto">
                <button
                  type="button"
                  onClick={() => setDocZoom((z) => Math.max(0.75, +(z - 0.25).toFixed(2)))}
                  className="rounded-lg border border-zinc-200 bg-white p-1.5 text-zinc-700 hover:bg-zinc-50 cursor-pointer"
                  aria-label="Zoom out"
                >
                  <ZoomOut className="size-3.5" />
                </button>
                <span className="font-mono text-[11px] font-bold text-zinc-600 min-w-[38px] text-center">
                  {Math.round(docZoom * 100)}%
                </span>
                <button
                  type="button"
                  onClick={() => setDocZoom((z) => Math.min(2, +(z + 0.25).toFixed(2)))}
                  className="rounded-lg border border-zinc-200 bg-white p-1.5 text-zinc-700 hover:bg-zinc-50 cursor-pointer"
                  aria-label="Zoom in"
                >
                  <ZoomIn className="size-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setDocRotation((r) => (r + 90) % 360)}
                  className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-zinc-700 hover:bg-zinc-50 cursor-pointer"
                >
                  <RotateCw className="size-3" />
                  90°
                </button>
              </div>
            </div>

            {(() => {
              const displayedUrl =
                docPreview.activeSide === "back" ? docPreview.backImageUrl || "" : docPreview.imageUrl || "";
              return (
                <div className="rounded-2xl bg-[#F6F7F9] border border-zinc-200 p-5 flex flex-col items-center justify-center min-h-60 overflow-hidden text-center">
                  {displayedUrl ? (
                    <img
                      src={displayedUrl}
                      alt={docPreview.title}
                      style={{ transform: `scale(${docZoom}) rotate(${docRotation}deg)` }}
                      className="max-h-72 w-auto rounded-xl object-contain transition-transform duration-200"
                    />
                  ) : (
                    <div
                      style={{ transform: `scale(${docZoom}) rotate(${docRotation}deg)` }}
                      className="space-y-3 p-4 transition-transform duration-200"
                    >
                      <div className="size-12 rounded-2xl bg-emerald-50 text-emerald-600 border border-emerald-200 mx-auto flex items-center justify-center">
                        <ShieldCheck className="size-6" />
                      </div>
                      <div>
                        <p className="text-xs font-bold text-zinc-950">
                          {docPreview.activeSide === "back"
                            ? "Back Side Scan Not Uploaded"
                            : "Verified Digital Record on File"}
                        </p>
                        <p className="text-[11px] text-zinc-500 max-w-xs mx-auto mt-1">
                          {docPreview.activeSide === "back"
                            ? "You can upload or replace this side from Upload & Edit."
                            : "Verified compliance record active on QuickPress Partner vault."}
                        </p>
                      </div>
                    </div>
                  )}
                </div>
              );
            })()}

            <div className="flex items-center justify-between gap-2.5">
              <button
                type="button"
                onClick={() => {
                  setDocPreview(null);
                  setActiveTab("update");
                }}
                className="rounded-xl border border-zinc-200 bg-white px-4 py-2 text-xs font-bold text-zinc-800 hover:bg-zinc-50 cursor-pointer"
              >
                Replace Document
              </button>
              <button
                type="button"
                onClick={() => setDocPreview(null)}
                className="rounded-xl bg-[#0055FF] hover:bg-[#0044CC] text-white px-5 py-2 text-xs font-bold cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      <Toaster />
    </PartnerLayout>
  );
}

