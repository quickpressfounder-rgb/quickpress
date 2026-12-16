import { Link, useNavigate } from "@tanstack/react-router";
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  BadgeCheck,
  Banknote,
  BarChart3,
  Bell,
  Bike,
  Building2,
  Calendar,
  Camera,
  Check,
  CheckCircle2,
  ChevronRight,
  Clock,
  Coins,
  Copy,
  CreditCard,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  FileCheck,
  FileCheck2,
  FileSpreadsheet,
  FileText,
  Fingerprint,
  Gift,
  Globe,
  Headphones,
  HelpCircle,
  History,
  Hourglass,
  Scale,
  IndianRupee,
  Info,
  Landmark,
  Layers,
  Loader2,
  Lock,
  LogOut,
  MapPin,
  Menu,
  MessageSquare,
  MessageSquareQuote,
  PenTool,
  Percent,
  Phone,
  PhoneCall,
  Printer,
  QrCode,
  Receipt,
  RefreshCw,
  RotateCcw,
  RotateCw,
  Search,
  Settings,
  Share2,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Shirt,
  ShoppingBag,
  Sliders,
  Sparkles,
  Star,
  Store,
  Timer,
  UploadCloud,
  User,
  UserCheck,
  Users,
  Utensils,
  Volume2,
  Wallet,
  X,
  Zap,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { Toaster } from "@/shared/ui/sonner";
import { PartnerLayout } from "../components/layout/PartnerLayout";
import { usePartnerContext } from "../context/PartnerContext";
import { usePartnerServices } from "../context/PartnerServicesContext";
import { usePartnerResource } from "../hooks/use-partner-resource";
import { partnerRoutes } from "../navigation/partner-routes";
import { fetchPartnerProfile, getCachedPartnerProfile, toggleStoreStatus, updatePartnerProfile } from "@/api/partner/partner-profile-api";
import { SUPPORTED_LANGUAGES, useLanguage } from "../lib/i18n";
import { compressImage } from "../lib/image-compression";
import { formatPartnerId } from "../lib/format-ids";
import {
  fetchOperationsConfig,
  updateOperationsConfig,
  fetchStaffList,
  addStaffMember,
  removeStaffMember,
  fetchBankDetails,
  updateBankDetails,
  fetchGstReport,
  fetchOffersList,
  createOffer,
  deleteOffer,
  fetchPartnerApprovalRequests,
  type PartnerApprovalRequest,
  type PartnerOperationsConfig,
  type PartnerStaffMember,
  type PartnerBankAccount,
  type PartnerGstReport,
  type PartnerOffer,
} from "../api/partner/partner-operations-api";
import {
  fetchPartnerReferralHub,
  type PartnerReferralHubResponse,
} from "@/api/partner/partner-referral-api";

function normalizeDisplayPhone(p?: string): string {
  if (!p) return "";
  const cleaned = p.replace(/\+91/g, "").replace(/\D/g, "");
  if (cleaned.length === 10) {
    return `+91 ${cleaned.slice(0, 5)} ${cleaned.slice(5)}`;
  }
  return p;
}

export function PartnerProfileScreen() {
  const navigate = useNavigate();
  const { session, signOut } = usePartnerContext();
  const { data: profile, reload: reloadProfile } = usePartnerResource(fetchPartnerProfile);
  const { services = [] } = usePartnerServices();
  const { t, language, openLanguageModal } = useLanguage();

  const activeServicesCount = services.filter((s) => s.enabled && !s.pendingApproval).length;
  const currentLanguageLabel =
    SUPPORTED_LANGUAGES.find((lang) => lang.code === language)?.nativeName || "English";

  // Modals state
  const [showTimingsModal, setShowTimingsModal] = useState(false);
  const [showRadiusModal, setShowRadiusModal] = useState(false);
  const [showStaffModal, setShowStaffModal] = useState(false);
  const [showBankModal, setShowBankModal] = useState(false);
  const [showGstModal, setShowGstModal] = useState(false);
  const [showOffersModal, setShowOffersModal] = useState(false);
  const [showQrStandeeModal, setShowQrStandeeModal] = useState(false);
  const [copiedStoreLink, setCopiedStoreLink] = useState(false);
  const [referralHub, setReferralHub] = useState<PartnerReferralHubResponse | null>(null);
  const [showLogoutModal, setShowLogoutModal] = useState(false);
  const [showAboutModal, setShowAboutModal] = useState(false);
  const [approvalRequests, setApprovalRequests] = useState<PartnerApprovalRequest[]>([]);

  useEffect(() => {
    fetchPartnerReferralHub()
      .then((res) => setReferralHub(res))
      .catch(() => undefined);
    fetchPartnerApprovalRequests()
      .then((reqs) => setApprovalRequests(reqs))
      .catch(() => undefined);
  }, []);

  const pendingRequest = approvalRequests.find(
    (r) =>
      r.status === "pending" &&
      (r.requestType === "kyc_update" ||
        r.requestType === "bank_update" ||
        r.requestType === "pan_update" ||
        r.requestType === "profile_update")
  );

  // Live Operations Config
  const [opsConfig, setOpsConfig] = useState<PartnerOperationsConfig>({
    rushHour: false,
    soundAlerts: true,
    autoAccept: true,
    pickupRadiusKm: 8.0,
    openingTime: "08:00",
    closingTime: "21:00",
    weeklyOff: "None",
    slotCapacity: 25,
  });

  // Sub-data states
  const [staffList, setStaffList] = useState<PartnerStaffMember[]>([]);
  const [newStaffName, setNewStaffName] = useState("");
  const [newStaffPhone, setNewStaffPhone] = useState("");
  const [newStaffRole, setNewStaffRole] = useState("Store Manager");

  const [bankData, setBankData] = useState<PartnerBankAccount>({
    bankName: "",
    accountNumber: "",
    ifscCode: "",
    accountHolderName: "",
    upiId: "",
    isVerified: false,
  });

  const [gstReport, setGstReport] = useState<PartnerGstReport | null>(null);

  const [offersList, setOffersList] = useState<PartnerOffer[]>([]);
  const [newOfferCode, setNewOfferCode] = useState("");
  const [newOfferDiscount, setNewOfferDiscount] = useState("15");
  const [newOfferMinAmount, setNewOfferMinAmount] = useState("299");

  // Load operations, bank, staff and offers on mount so profile cards stay live
  useEffect(() => {
    fetchOperationsConfig()
      .then((cfg) => setOpsConfig(cfg))
      .catch(() => undefined);
    fetchBankDetails()
      .then((b) => {
        if (b) setBankData(b);
      })
      .catch(() => undefined);
    fetchStaffList()
      .then((list) => setStaffList(list))
      .catch(() => undefined);
    fetchOffersList()
      .then((list) => setOffersList(list))
      .catch(() => undefined);
  }, []);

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
    effectiveProfile?.partnerId ||
    (effectiveProfile as any)?.id ||
    session?.partnerId ||
    ""
  );

  const customerBaseUrl = (() => {
    if (typeof window !== "undefined") {
      const hostname = window.location.hostname;
      const isLocal =
        hostname === "localhost" ||
        hostname === "127.0.0.1" ||
        hostname.startsWith("192.168.") ||
        hostname.startsWith("10.") ||
        hostname.endsWith(".local");
      if (isLocal) {
        return `${window.location.protocol}//${hostname}:8081`;
      }
    }
    return (
      (import.meta.env["VITE_CUSTOMER_URL"] as string | undefined) ||
      "https://app.withquickpress.com"
    );
  })();

  const storeCustomerUrl = `${customerBaseUrl}/partner/${encodeURIComponent(partnerId)}`;

  const handleCopyStoreLink = async () => {
    try {
      await navigator.clipboard.writeText(storeCustomerUrl);
      setCopiedStoreLink(true);
      toast.success("Store link copied to clipboard!");
      setTimeout(() => setCopiedStoreLink(false), 2500);
    } catch {
      toast.error("Could not copy link to clipboard");
    }
  };

  const handleShareStoreLink = async () => {
    if (navigator.share) {
      try {
        await navigator.share({
          title: `${storeName} on QuickPress`,
          text: `Book laundry and garment care directly from ${storeName} on QuickPress!`,
          url: storeCustomerUrl,
        });
      } catch (err: any) {
        if (err.name !== "AbortError") {
          handleCopyStoreLink();
        }
      }
    } else {
      handleCopyStoreLink();
    }
  };
  const phone = normalizeDisplayPhone(
    effectiveProfile?.phone ||
    effectiveProfile?.ownerPhone ||
    session?.phone ||
    ""
  );
  const logoImg =
    effectiveProfile?.logo ||
    effectiveProfile?.logoUrl ||
    effectiveProfile?.image ||
    effectiveProfile?.storeImage ||
    (session as any)?.storeImage ||
    (session as any)?.logoUrl ||
    (session as any)?.logo ||
    "";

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
  const bankHolderValue = bankData.accountHolderName || effectiveProfile?.accountHolder || effectiveProfile?.ownerName || "";
  const gstinValue = effectiveProfile?.gstin || "";
  const storePhotoUrl =
    effectiveProfile?.banner ||
    effectiveProfile?.bannerUrl ||
    effectiveProfile?.cover ||
    effectiveProfile?.gallery?.[0] ||
    logoImg;
  const hasAadhaarScan = Boolean(effectiveProfile?.aadhaarFront || effectiveProfile?.aadhaarBack);
  const hasPanScan = Boolean(effectiveProfile?.panCard);
  const kycReadinessChecks = [
    Boolean(aadhaarValue || hasAadhaarScan),
    Boolean(panValue),
    Boolean(hasPanScan),
    Boolean(bankAccountValue && bankIfscValue),
    Boolean(effectiveProfile?.address || city),
    Boolean(effectiveProfile?.signatureUrl || effectiveProfile?.signedAt || isKycVerified),
  ].filter(Boolean).length;
  const kycReadinessPct = Math.round((kycReadinessChecks / 6) * 100);
  const [logoFailed, setLogoFailed] = useState(false);
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const logoInputRef = useRef<HTMLInputElement>(null);
  const [bannerFailed, setBannerFailed] = useState(false);
  const [uploadingBanner, setUploadingBanner] = useState(false);
  const bannerInputRef = useRef<HTMLInputElement>(null);

  const handleBannerSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingBanner(true);
    try {
      const dataUrl = await compressImage(file, {
        maxWidth: 1200,
        maxHeight: 600,
        quality: 0.85,
      });
      await updatePartnerProfile({ banner: dataUrl, bannerUrl: dataUrl, cover: dataUrl } as any);
      await reloadProfile();
      setBannerFailed(false);
      toast.success(t("Store cover updated successfully!", "Store cover updated successfully!"));
    } catch (err) {
      console.error("Banner upload error:", err);
      toast.error(err instanceof Error ? err.message : "Failed to update store cover.");
    } finally {
      setUploadingBanner(false);
      if (bannerInputRef.current) bannerInputRef.current.value = "";
    }
  };

  const handleLogoSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingLogo(true);
    try {
      const dataUrl = await compressImage(file, {
        maxWidth: 600,
        maxHeight: 600,
        quality: 0.85,
      });
      await updatePartnerProfile({ logo: dataUrl, logoUrl: dataUrl, image: dataUrl, storeImage: dataUrl } as any);
      await reloadProfile();
      setLogoFailed(false);
      window.dispatchEvent(new CustomEvent("qp:partner-profile-updated", { detail: { logo: dataUrl, storeImage: dataUrl, image: dataUrl, logoUrl: dataUrl } }));
      toast.success("Shop logo updated successfully!");
    } catch (err) {
      console.error("Logo upload error:", err);
      toast.error(err instanceof Error ? err.message : "Failed to update shop logo.");
    } finally {
      setUploadingLogo(false);
      if (logoInputRef.current) logoInputRef.current.value = "";
    }
  };

  // Toggle Rush Hour in DB (debounced with unique toast ID to prevent duplicate popups)
  const isUpdatingRushHourRef = useRef(false);
  const handleToggleRushHour = async () => {
    if (isUpdatingRushHourRef.current) return;
    isUpdatingRushHourRef.current = true;
    const next = !opsConfig.rushHour;
    setOpsConfig((prev) => ({ ...prev, rushHour: next }));
    try {
      await updateOperationsConfig({ rushHour: next });
      toast.dismiss("rush-hour-mode-toggle");
      toast.success(next ? "Rush hour (+30 min buffer) enabled" : "Rush hour mode disabled", {
        id: "rush-hour-mode-toggle",
      });
    } catch {
      toast.error("Failed to update rush hour settings", { id: "rush-hour-mode-toggle" });
    } finally {
      setTimeout(() => {
        isUpdatingRushHourRef.current = false;
      }, 500);
    }
  };

  // Toggle Sound Alerts in DB (debounced with unique toast ID)
  const isUpdatingSoundRef = useRef(false);
  const handleToggleSound = async () => {
    if (isUpdatingSoundRef.current) return;
    isUpdatingSoundRef.current = true;
    const next = !opsConfig.soundAlerts;
    setOpsConfig((prev) => ({ ...prev, soundAlerts: next }));
    try {
      await updateOperationsConfig({ soundAlerts: next });
      toast.dismiss("sound-alerts-mode-toggle");
      toast.success(next ? "Order sound alerts enabled" : "Order sound alerts silenced", {
        id: "sound-alerts-mode-toggle",
      });
    } catch {
      toast.error("Failed to update sound settings", { id: "sound-alerts-mode-toggle" });
    } finally {
      setTimeout(() => {
        isUpdatingSoundRef.current = false;
      }, 500);
    }
  };

  // Open & load Staff modal
  const handleOpenStaff = async () => {
    setShowStaffModal(true);
    try {
      const list = await fetchStaffList();
      setStaffList(list);
    } catch { }
  };

  const handleAddStaff = async () => {
    if (!newStaffName.trim() || !newStaffPhone.trim()) {
      toast.error("Please enter staff name and phone number");
      return;
    }
    try {
      const added = await addStaffMember({
        name: newStaffName,
        phone: newStaffPhone,
        role: newStaffRole,
      });
      setStaffList((prev) => [...prev, added]);
      setNewStaffName("");
      setNewStaffPhone("");
      toast.success(`Staff member ${added.name} added successfully!`);
    } catch {
      toast.error("Failed to add staff member");
    }
  };

  const handleRemoveStaff = async (id: string) => {
    try {
      await removeStaffMember(id);
      setStaffList((prev) => prev.filter((s) => s.id !== id));
      toast.success("Staff member removed");
    } catch {
      toast.error("Failed to remove staff member");
    }
  };

  // Open & load Bank details
  const handleOpenBank = async () => {
    setShowBankModal(true);
    try {
      const b = await fetchBankDetails();
      setBankData(b);
    } catch { }
  };

  const handleSaveBank = async () => {
    if (!bankData.accountNumber || !bankData.ifscCode) {
      toast.error("Account Number and IFSC Code are required");
      return;
    }
    try {
      await updateBankDetails(bankData);
      setShowBankModal(false);
      toast.success("Bank & Payout details submitted for Admin Verification! Changes will reflect upon approval.");
      navigate({ to: partnerRoutes.kyc, search: { tab: "history" } });
    } catch {
      toast.error("Failed to save bank details");
    }
  };

  // Open & load GST report
  const handleOpenGst = async () => {
    setShowGstModal(true);
    try {
      const rep = await fetchGstReport();
      setGstReport(rep);
    } catch { }
  };

  const handleDownloadCsv = () => {
    if (!gstReport) return;
    const csvContent = `data:text/csv;charset=utf-8,Period,Gross Sales,Taxable Value,CGST (9%),SGST (9%),Total GST (18%),Platform Commission,Net Partner Payout\n"${gstReport.period}",${gstReport.grossSales},${gstReport.taxableValue},${gstReport.cgst},${gstReport.sgst},${gstReport.totalGst},${gstReport.platformCommission},${gstReport.netPartnerPayout}`;
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute("download", `QuickPress_GST_Report_${storeName.replace(/\s+/g, "_")}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    toast.success("GST Tax Summary Report CSV downloaded!");
  };

  // Open & load Offers modal
  const handleOpenOffers = async () => {
    setShowOffersModal(true);
    try {
      const list = await fetchOffersList();
      setOffersList(list);
    } catch { }
  };

  const handleCreateOffer = async () => {
    if (!newOfferCode.trim()) {
      toast.error("Offer Code is required");
      return;
    }
    try {
      const created = await createOffer({
        code: newOfferCode.toUpperCase(),
        discountPercent: parseInt(newOfferDiscount, 10) || 10,
        minOrderAmount: parseFloat(newOfferMinAmount) || 199,
        validTill: "31 Dec 2026",
      });
      setOffersList((prev) => [...prev, created]);
      setNewOfferCode("");
      toast.success(`Promo coupon ${created.code} activated!`);
    } catch {
      toast.error("Failed to create offer");
    }
  };

  const handleDeleteOffer = async (id: string) => {
    try {
      await deleteOffer(id);
      setOffersList((prev) => prev.filter((o) => o.id !== id));
      toast.success("Offer coupon removed");
    } catch {
      toast.error("Failed to remove offer");
    }
  };

  return (
    <PartnerLayout
      activeTab="profile"
      title={t("nav.profile", "Profile")}
      subtitle={`${storeName} · ID: ${partnerId}`}
    >
      {/* ========================================================================= */}
      {/* UNIFIED ALL-IN-ONE PARTNER APP PROFILE (Mobile & Desktop)                 */}
      {/* ========================================================================= */}
      <div className="min-h-full bg-[#F6F7F9] pb-28 text-zinc-950">
        <input
          ref={bannerInputRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={handleBannerSelect}
        />
        <input
          ref={logoInputRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={handleLogoSelect}
        />

        {/* 1. Full-Bleed Storefront Cover Banner */}
        <div className="relative h-32 sm:h-40 w-full overflow-hidden bg-zinc-900">
          <img
            src={!bannerFailed && storePhotoUrl ? storePhotoUrl : "/images/services/wash-fold.jpg"}
            alt={`${storeName || "Store"} cover`}
            onError={() => setBannerFailed(true)}
            className="size-full object-cover"
          />
          <div className="absolute inset-0 bg-gradient-to-b from-zinc-950/55 via-zinc-950/15 to-zinc-950/60" />

          <div className="app-header-safe absolute inset-x-0 top-0 mx-auto flex max-w-4xl items-center justify-between gap-3 px-4 md:px-6 md:pt-3.5">
            <button
              type="button"
              onClick={() => navigate({ to: partnerRoutes.kyc })}
              className="inline-flex h-7.5 items-center gap-1.5 rounded-full bg-white/95 px-3 text-[11px] font-bold text-zinc-950 shadow-sm backdrop-blur-md cursor-pointer active:scale-95 transition-transform"
            >
              <span
                className={`size-2 rounded-full ${isKycVerified ? "bg-emerald-500" : "bg-amber-500"
                  }`}
              />
              <span>{isKycVerified ? t("Verified", "Verified") : t("KYC Pending", "KYC Pending")}</span>
              {partnerId ? (
                <span className="text-zinc-400 font-semibold tabular-nums">· {partnerId}</span>
              ) : null}
            </button>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleShareStoreLink}
                title={copiedStoreLink ? "Link Copied" : "Share Storefront Link"}
                aria-label="Share Storefront Link"
                className="flex size-8 items-center justify-center rounded-full bg-white/95 text-zinc-950 shadow-sm backdrop-blur-md hover:bg-white cursor-pointer active:scale-95 transition-transform"
              >
                <Share2 className="size-3.5" />
              </button>
              <button
                type="button"
                onClick={() => bannerInputRef.current?.click()}
                disabled={uploadingBanner}
                title="Update Store Cover Photo"
                aria-label="Update Store Cover Photo"
                className="flex size-8 items-center justify-center rounded-full bg-white/95 text-zinc-950 shadow-sm backdrop-blur-md hover:bg-white cursor-pointer active:scale-95 transition-transform disabled:opacity-60"
              >
                {uploadingBanner ? (
                  <Loader2 className="size-3.5 animate-spin text-[#0055FF]" />
                ) : (
                  <Camera className="size-3.5" />
                )}
              </button>
            </div>
          </div>
        </div>

        {/* 2. Floating Rounded Store Identity Sheet */}
        <div className="relative z-10 mx-auto -mt-7 max-w-4xl px-4 md:px-6">
          <section className="rounded-[22px] border border-zinc-200/90 bg-white p-4 shadow-[0_8px_24px_-8px_rgba(15,23,42,0.08)]">
            <div className="flex items-start gap-3">
              <div className="relative -mt-9 shrink-0">
                <button
                  type="button"
                  onClick={() => navigate({ to: partnerRoutes.shop })}
                  className="flex size-15 sm:size-16 items-center justify-center overflow-hidden rounded-[18px] border-[3px] border-white bg-white shadow-md cursor-pointer active:scale-95 transition-transform"
                  title="Open Outlet Profile & Photos"
                >
                  <img
                    src={!logoFailed && logoImg ? logoImg : "/images/services/wash-fold.jpg"}
                    alt={`${storeName || "Store"} logo`}
                    onError={() => setLogoFailed(true)}
                    className="size-full object-cover"
                  />
                </button>
                <button
                  type="button"
                  onClick={() => logoInputRef.current?.click()}
                  disabled={uploadingLogo}
                  title="Update Store Photo"
                  aria-label="Update Store Photo"
                  className="absolute -bottom-1 -right-1 flex size-6 items-center justify-center rounded-full border-2 border-white bg-[#0055FF] text-white shadow-sm hover:bg-[#0044CC] active:scale-90 transition-all cursor-pointer"
                >
                  {uploadingLogo ? (
                    <Loader2 className="size-3 animate-spin" />
                  ) : (
                    <Camera className="size-3" />
                  )}
                </button>
              </div>

              <div className="min-w-0 flex-1 pt-0.5">
                <div className="flex items-center justify-between gap-2">
                  <h1 className="truncate text-[17px] sm:text-lg font-extrabold tracking-tight text-zinc-950">
                    {storeName || (
                      <span className="inline-block h-5 w-36 rounded bg-zinc-200 animate-pulse" />
                    )}
                  </h1>
                  <button
                    type="button"
                    onClick={() => navigate({ to: partnerRoutes.kyc })}
                    className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[10.5px] font-bold cursor-pointer ${isKycVerified
                      ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                      : "border-amber-200 bg-amber-50 text-amber-700"
                      }`}
                  >
                    {isKycVerified ? (
                      <BadgeCheck className="size-3" />
                    ) : (
                      <Hourglass className="size-3" />
                    )}
                    <span>{isKycVerified ? t("Verified", "Verified") : t("Pending", "Pending")}</span>
                  </button>
                </div>
                <p className="mt-0.5 truncate text-xs font-medium text-zinc-500 tabular-nums">
                  {[city || session?.city, phone].filter(Boolean).join(" · ") || "QuickPress Laundry Store"}
                </p>
              </div>
            </div>

            <div className="mt-3.5 grid grid-cols-3 divide-x divide-zinc-100 border-t border-zinc-100 pt-3 text-center">
              <button
                type="button"
                onClick={() => navigate({ to: partnerRoutes.reviews })}
                className="px-2 text-center hover:opacity-80 cursor-pointer"
              >
                <p className="text-[10px] font-bold uppercase tracking-wider text-zinc-400">
                  {t("Store Rating", "Store Rating")}
                </p>
                <p className="mt-0.5 text-sm font-extrabold text-zinc-950 tabular-nums">
                  {effectiveProfile?.rating !== undefined && Number(effectiveProfile.rating) > 0
                    ? `${Number(effectiveProfile.rating).toFixed(1)} ★`
                    : "New ★"}
                </p>
              </button>

              <button
                type="button"
                onClick={() => setShowTimingsModal(true)}
                className="px-2 text-center hover:opacity-80 cursor-pointer"
              >
                <p className="text-[10px] font-bold uppercase tracking-wider text-zinc-400">
                  {t("Turnaround", "Turnaround")}
                </p>
                <p className="mt-0.5 text-sm font-extrabold text-[#0055FF] tabular-nums">
                  {opsConfig.rushHour ? "+30m Buffer" : "24h Express"}
                </p>
              </button>

              <button
                type="button"
                onClick={() => navigate({ to: partnerRoutes.orders })}
                className="px-2 text-center hover:opacity-80 cursor-pointer"
              >
                <p className="text-[10px] font-bold uppercase tracking-wider text-zinc-400">
                  {t("Orders Done", "Orders Done")}
                </p>
                <p className="mt-0.5 text-sm font-extrabold text-zinc-950 tabular-nums">
                  {Number(effectiveProfile?.totalOrders ?? 0).toLocaleString("en-IN")}
                </p>
              </button>
            </div>
          </section>
        </div>

        {/* Main Profile Body Stack */}
        <div className="mx-auto max-w-4xl space-y-4 px-4 pt-3.5 md:px-6">
          {/* 3. Featured Registered Payout Bank Card */}
          <button
            type="button"
            onClick={handleOpenBank}
            className="flex w-full items-center justify-between gap-3 rounded-[20px] border border-[#dbe4ff] bg-gradient-to-br from-[#f4f7ff] to-white px-4 py-3.5 text-left transition-colors hover:border-[#0055FF]/40 active:scale-[0.99] cursor-pointer"
          >
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <span className="text-[10.5px] font-extrabold uppercase tracking-wider text-[#1e40af]">
                  {t("Payout Bank", "Payout Bank")}
                </span>
                <span
                  className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${bankNameValue && bankAccountValue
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
                    : t("Setup", "Setup")}
                </span>
              </div>
              <p className="mt-1 truncate text-sm font-extrabold text-zinc-950 tabular-nums">
                {bankNameValue || bankAccountValue
                  ? [bankNameValue || "Bank Account", bankAccountValue].filter(Boolean).join(" · ")
                  : t("Add Registered Bank Account", "Add Registered Bank Account")}
              </p>
              <p className="mt-0.5 truncate text-[11px] font-medium text-zinc-600 tabular-nums">
                {bankHolderValue || bankIfscValue
                  ? [bankHolderValue, bankIfscValue ? `IFSC ${bankIfscValue}` : ""]
                    .filter(Boolean)
                    .join(" · ")
                  : bankData.upiId || t("Tap to view or update settlement bank", "Tap to view or update settlement bank")}
              </p>
            </div>
            <ChevronRight className="size-4.5 shrink-0 text-[#0055FF]" />
          </button>

          {/* 4. Store Operations & Growth (2x2 Bento Grid — Crisp, Zero Descriptions) */}
          <section>
            <h2 className="px-0.5 pb-2 text-[11px] font-extrabold uppercase tracking-wider text-zinc-500">
              {t("Store Operations & Growth", "Store Operations & Growth")}
            </h2>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              <button
                type="button"
                onClick={() => setShowTimingsModal(true)}
                className="rounded-[18px] border border-zinc-200/90 bg-white px-3.5 py-3 text-left transition-all hover:border-zinc-300 active:scale-[0.985] cursor-pointer"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold text-zinc-500">
                    {t("Store Timings", "Store Timings")}
                  </span>
                  <Clock className="size-4 shrink-0 text-[#0055FF]" />
                </div>
                <p className="mt-2 truncate text-sm font-extrabold text-zinc-950 tabular-nums">
                  {opsConfig.openingTime} – {opsConfig.closingTime}
                </p>
              </button>

              <button
                type="button"
                onClick={() => setShowRadiusModal(true)}
                className="rounded-[18px] border border-zinc-200/90 bg-white px-3.5 py-3 text-left transition-all hover:border-zinc-300 active:scale-[0.985] cursor-pointer"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold text-zinc-500">
                    {t("Coverage Zone", "Coverage Zone")}
                  </span>
                  <MapPin className="size-4 shrink-0 text-[#0055FF]" />
                </div>
                <p className="mt-2 truncate text-sm font-extrabold text-zinc-950 tabular-nums">
                  {opsConfig.pickupRadiusKm} km
                </p>
              </button>

              <button
                type="button"
                onClick={() => setShowQrStandeeModal(true)}
                className="rounded-[18px] border border-zinc-200/90 bg-white px-3.5 py-3 text-left transition-all hover:border-zinc-300 active:scale-[0.985] cursor-pointer"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold text-zinc-500">
                    {t("Storefront QR", "Storefront QR")}
                  </span>
                  <QrCode className="size-4 shrink-0 text-zinc-900" />
                </div>
                <p className="mt-2 truncate text-sm font-extrabold text-zinc-950">
                  {t("QR & Standee", "QR & Standee")}
                </p>
              </button>

              <button
                type="button"
                onClick={() => navigate({ to: partnerRoutes.refer })}
                className="rounded-[18px] border border-zinc-200/90 bg-white px-3.5 py-3 text-left transition-all hover:border-zinc-300 active:scale-[0.985] cursor-pointer"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold text-zinc-500">
                    {t("Refer & Earn", "Refer & Earn")}
                  </span>
                  <Gift className="size-4 shrink-0 text-emerald-600" />
                </div>
                <p className="mt-2 truncate text-sm font-extrabold text-emerald-600 tabular-nums">
                  Earn ₹{referralHub?.activeRule?.referrerReward ?? 500}
                </p>
              </button>
            </div>
          </section>

          {/* 5. Business, Rate Card & KYC (Clean Rows — Zero Descriptions) */}
          <section>
            <h2 className="px-0.5 pb-2 text-[11px] font-extrabold uppercase tracking-wider text-zinc-500">
              {t("Business, Rate Card & KYC", "Business, Rate Card & KYC")}
            </h2>
            <div className="overflow-hidden rounded-[20px] border border-zinc-200/90 bg-white divide-y divide-zinc-100">
              <button
                type="button"
                onClick={() => navigate({ to: partnerRoutes.services })}
                className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-zinc-50/90 cursor-pointer"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-[#0055FF]/10 text-[#0055FF]">
                    <Shirt className="size-4" />
                  </span>
                  <span className="truncate text-[13px] font-bold text-zinc-950">
                    {t("Services & Rate Card", "Services & Rate Card")}
                  </span>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <span className="text-[11px] font-bold text-emerald-600 tabular-nums">
                    {activeServicesCount} {t("Active", "Active")}
                  </span>
                  <ChevronRight className="size-4 text-zinc-400" />
                </div>
              </button>

              <button
                type="button"
                onClick={() => navigate({ to: partnerRoutes.kyc })}
                className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-zinc-50/90 cursor-pointer"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600">
                    <ShieldCheck className="size-4" />
                  </span>
                  <span className="truncate text-[13px] font-bold text-zinc-950">
                    {t("KYC & Documents", "KYC & Documents")}
                  </span>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <span
                    className={`text-[11px] font-bold tabular-nums ${isKycVerified
                      ? "text-emerald-600"
                      : pendingRequest
                        ? "text-[#0055FF]"
                        : "text-amber-600"
                      }`}
                  >
                    {pendingRequest
                      ? t("In Review", "In Review")
                      : isKycVerified
                        ? t("Verified", "Verified")
                        : `${kycReadinessPct}%`}
                  </span>
                  <ChevronRight className="size-4 text-zinc-400" />
                </div>
              </button>

              <button
                type="button"
                onClick={handleOpenOffers}
                className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-zinc-50/90 cursor-pointer"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-zinc-100 text-zinc-900">
                    <Percent className="size-4" />
                  </span>
                  <span className="truncate text-[13px] font-bold text-zinc-950">
                    {t("Offers & Coupons", "Offers & Coupons")}
                  </span>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {offersList.length > 0 ? (
                    <span className="text-[11px] font-bold text-emerald-600 tabular-nums">
                      {offersList.length} {t("Live", "Live")}
                    </span>
                  ) : null}
                  <ChevronRight className="size-4 text-zinc-400" />
                </div>
              </button>

              <button
                type="button"
                onClick={handleOpenGst}
                className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-zinc-50/90 cursor-pointer"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-zinc-100 text-zinc-900">
                    <Receipt className="size-4" />
                  </span>
                  <span className="truncate text-[13px] font-bold text-zinc-950">
                    {t("GST & Tax Summary", "GST & Tax Summary")}
                  </span>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {gstinValue ? (
                    <span className="text-[11px] font-semibold text-zinc-500 tabular-nums">
                      {gstinValue}
                    </span>
                  ) : null}
                  <ChevronRight className="size-4 text-zinc-400" />
                </div>
              </button>

              <button
                type="button"
                onClick={handleOpenStaff}
                className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-zinc-50/90 cursor-pointer"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-zinc-100 text-zinc-900">
                    <Users className="size-4" />
                  </span>
                  <span className="truncate text-[13px] font-bold text-zinc-950">
                    {t("Store Staff Access", "Store Staff Access")}
                  </span>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <span className="text-[11px] font-semibold text-zinc-500 tabular-nums">
                    {staffList.length} {t("Staff", "Staff")}
                  </span>
                  <ChevronRight className="size-4 text-zinc-400" />
                </div>
              </button>

              <button
                type="button"
                onClick={() => navigate({ to: partnerRoutes.shop })}
                className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-zinc-50/90 cursor-pointer"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-zinc-100 text-zinc-900">
                    <Store className="size-4" />
                  </span>
                  <span className="truncate text-[13px] font-bold text-zinc-950">
                    {t("Outlet Profile & Photos", "Outlet Profile & Photos")}
                  </span>
                </div>
                <ChevronRight className="size-4 text-zinc-400 shrink-0" />
              </button>
            </div>
          </section>

          {/* 6. App Preferences, Support & Legal (Clean Rows — Zero Descriptions) */}
          <section>
            <h2 className="px-0.5 pb-2 text-[11px] font-extrabold uppercase tracking-wider text-zinc-500">
              {t("App Preferences, Support & Legal", "App Preferences, Support & Legal")}
            </h2>
            <div className="overflow-hidden rounded-[20px] border border-zinc-200/90 bg-white divide-y divide-zinc-100">
              <button
                type="button"
                onClick={() => openLanguageModal()}
                className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-zinc-50/90 cursor-pointer"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-zinc-100 text-zinc-900">
                    <Globe className="size-4" />
                  </span>
                  <span className="truncate text-[13px] font-bold text-zinc-950">
                    {t("App Language", "App Language")}
                  </span>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <span className="text-[11px] font-bold text-[#0055FF]">
                    {currentLanguageLabel}
                  </span>
                  <ChevronRight className="size-4 text-zinc-400" />
                </div>
              </button>

              <button
                type="button"
                onClick={() => navigate({ to: partnerRoutes.reviews })}
                className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-zinc-50/90 cursor-pointer"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-zinc-100 text-zinc-900">
                    <Star className="size-4" />
                  </span>
                  <span className="truncate text-[13px] font-bold text-zinc-950">
                    {t("Customer Reviews", "Customer Reviews")}
                  </span>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <span className="text-[11px] font-bold text-emerald-600 tabular-nums">
                    {effectiveProfile?.rating !== undefined && Number(effectiveProfile.rating) > 0
                      ? `${Number(effectiveProfile.rating).toFixed(1)} ★`
                      : "New ★"}
                  </span>
                  <ChevronRight className="size-4 text-zinc-400" />
                </div>
              </button>

              <div
                role="button"
                tabIndex={0}
                onClick={() => navigate({ to: partnerRoutes.help })}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    navigate({ to: partnerRoutes.help });
                  }
                }}
                className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-zinc-50/90 cursor-pointer"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600">
                    <Headphones className="size-4" />
                  </span>
                  <span className="truncate text-[13px] font-bold text-zinc-950">
                    {t("Help & Support", "Help & Support")}
                  </span>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <a
                    href="tel:+919258730561"
                    onClick={(e) => e.stopPropagation()}
                    className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[10.5px] font-bold text-emerald-700 hover:bg-emerald-100"
                  >
                    <PhoneCall className="size-3" />
                    <span>24/7 Call</span>
                  </a>
                  <ChevronRight className="size-4 text-zinc-400" />
                </div>
              </div>

              <button
                type="button"
                onClick={() =>
                  navigate({ to: "/legal/$docSlug", params: { docSlug: "privacy-policy" } })
                }
                className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-zinc-50/90 cursor-pointer"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-zinc-100 text-zinc-900">
                    <Lock className="size-4" />
                  </span>
                  <span className="truncate text-[13px] font-bold text-zinc-950">
                    {t("Privacy Policy", "Privacy Policy")}
                  </span>
                </div>
                <ChevronRight className="size-4 text-zinc-400 shrink-0" />
              </button>

              <button
                type="button"
                onClick={() =>
                  navigate({ to: "/legal/$docSlug", params: { docSlug: "terms-of-service" } })
                }
                className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-zinc-50/90 cursor-pointer"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-zinc-100 text-zinc-900">
                    <Scale className="size-4" />
                  </span>
                  <span className="truncate text-[13px] font-bold text-zinc-950">
                    {t("Merchant Terms & Conditions", "Merchant Terms & Conditions")}
                  </span>
                </div>
                <ChevronRight className="size-4 text-zinc-400 shrink-0" />
              </button>

              <button
                type="button"
                onClick={() => setShowAboutModal(true)}
                className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-zinc-50/90 cursor-pointer"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-zinc-100 text-zinc-900">
                    <Info className="size-4" />
                  </span>
                  <span className="truncate text-[13px] font-bold text-zinc-950">
                    {t("About QuickPress Partner", "About QuickPress Partner")}
                  </span>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <span className="text-[11px] font-semibold text-zinc-500 tabular-nums">
                    v1.0.12
                  </span>
                  <ChevronRight className="size-4 text-zinc-400" />
                </div>
              </button>
            </div>
          </section>

          {/* 7. Clean Log Out Button */}
          <button
            type="button"
            onClick={() => setShowLogoutModal(true)}
            className="flex w-full items-center justify-center gap-2 rounded-2xl border border-rose-200 bg-rose-50/80 hover:bg-rose-100/80 py-3 text-[13px] font-bold text-rose-700 transition-all active:scale-[0.985] cursor-pointer"
          >
            <LogOut className="size-4" />
            <span>{t("Log out from Partner App", "Log out from Partner App")}</span>
          </button>
        </div>
      </div>

      {/* All Working Modals Mounted Globally (Mobile & Desktop) */}

      {/* ------------------------------------------------------------- */}
      {/* MODAL 1: Timings & Slot Capacity                              */}
      {/* ------------------------------------------------------------- */}
      {showTimingsModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div onClick={() => setShowTimingsModal(false)} className="absolute inset-0 bg-zinc-950/60 backdrop-blur-xs" />
          <div className="relative w-full max-w-sm rounded-3xl bg-white p-5 shadow-2xl space-y-4 animate-in fade-in zoom-in-95 duration-150">
            <div className="flex items-center justify-between border-b border-zinc-100 pb-3">
              <div className="flex items-center gap-2">
                <span className="flex size-8 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
                  <Clock className="size-4" />
                </span>
                <div>
                  <h3 className="text-sm font-black text-zinc-950">Shop Timings &amp; Weekly Off</h3>
                  <p className="text-[10px] text-zinc-500">Customer booking and pickup operating windows</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowTimingsModal(false)}
                className="flex size-7 items-center justify-center rounded-full bg-zinc-100 text-zinc-500 hover:text-zinc-950 cursor-pointer"
              >
                <X className="size-4" />
              </button>
            </div>

            <div className="space-y-3.5 text-xs">
              {/* Opening and Closing Hours */}
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-[11px] font-black uppercase tracking-wider text-zinc-500">Morning Open</label>
                  <input
                    type="time"
                    value={opsConfig.openingTime}
                    onChange={(e) => setOpsConfig({ ...opsConfig, openingTime: e.target.value })}
                    className="mt-1 w-full rounded-xl border border-zinc-200 bg-zinc-50/70 p-2.5 font-bold text-zinc-950 focus:bg-white focus:border-zinc-500 focus:outline-hidden"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-black uppercase tracking-wider text-zinc-500">Evening Close</label>
                  <input
                    type="time"
                    value={opsConfig.closingTime}
                    onChange={(e) => setOpsConfig({ ...opsConfig, closingTime: e.target.value })}
                    className="mt-1 w-full rounded-xl border border-zinc-200 bg-zinc-50/70 p-2.5 font-bold text-zinc-950 focus:bg-white focus:border-zinc-500 focus:outline-hidden"
                  />
                </div>
              </div>

              {/* Weekly Off Day Select */}
              <div>
                <label className="text-[11px] font-black uppercase tracking-wider text-zinc-500">Weekly Holiday / Rest Day</label>
                <select
                  value={opsConfig.weeklyOff}
                  onChange={(e) => setOpsConfig({ ...opsConfig, weeklyOff: e.target.value })}
                  className="mt-1 w-full rounded-xl border border-zinc-200 bg-zinc-50/70 p-2.5 font-bold text-zinc-950 focus:bg-white focus:border-zinc-500 focus:outline-hidden cursor-pointer"
                >
                  <option value="None">None (Open 7 Days a Week)</option>
                  <option value="Sunday">Sunday Closed (रविवार अवकाश)</option>
                  <option value="Monday">Monday Closed (सोमवार अवकाश)</option>
                  <option value="Tuesday">Tuesday Closed (मंगलवार अवकाश)</option>
                  <option value="Wednesday">Wednesday Closed (बुधवार अवकाश)</option>
                  <option value="Thursday">Thursday Closed (गुरुवार अवकाश)</option>
                  <option value="Friday">Friday Closed (शुक्रवार अवकाश)</option>
                  <option value="Saturday">Saturday Closed (शनिवार अवकाश)</option>
                </select>
              </div>

              {/* Slot Capacity */}
              <div>
                <div className="flex items-center justify-between">
                  <label className="text-[11px] font-black uppercase tracking-wider text-zinc-500">2-Hour Slot Order Capacity</label>
                  <span className="text-[10px] text-zinc-400">Max pickups per window</span>
                </div>
                <input
                  type="number"
                  min="5"
                  max="100"
                  value={opsConfig.slotCapacity}
                  onChange={(e) => setOpsConfig({ ...opsConfig, slotCapacity: parseInt(e.target.value, 10) || 20 })}
                  className="mt-1 w-full rounded-xl border border-zinc-200 bg-zinc-50/70 p-2.5 font-bold text-zinc-950 focus:bg-white focus:border-zinc-500 focus:outline-hidden"
                />
              </div>

              {/* Quick Rush Hour & Order Sound Controls */}
              <div className="grid grid-cols-2 gap-2 pt-1">
                <button
                  type="button"
                  onClick={handleToggleRushHour}
                  className={`flex items-center justify-between rounded-xl border px-3 py-2 text-left text-[11px] font-bold transition-colors cursor-pointer ${opsConfig.rushHour
                    ? "border-amber-300 bg-amber-50 text-amber-800"
                    : "border-zinc-200 bg-zinc-50 text-zinc-700"
                    }`}
                >
                  <span className="inline-flex items-center gap-1.5">
                    <Timer className="size-3.5" />
                    Rush +30m
                  </span>
                  <span>{opsConfig.rushHour ? "ON" : "OFF"}</span>
                </button>

                <button
                  type="button"
                  onClick={handleToggleSound}
                  className={`flex items-center justify-between rounded-xl border px-3 py-2 text-left text-[11px] font-bold transition-colors cursor-pointer ${opsConfig.soundAlerts
                    ? "border-emerald-300 bg-emerald-50 text-emerald-800"
                    : "border-zinc-200 bg-zinc-50 text-zinc-700"
                    }`}
                >
                  <span className="inline-flex items-center gap-1.5">
                    <Volume2 className="size-3.5" />
                    Sound
                  </span>
                  <span>{opsConfig.soundAlerts ? "ON" : "OFF"}</span>
                </button>
              </div>
            </div>

            <div className="pt-2">
              <button
                type="button"
                onClick={async () => {
                  await updateOperationsConfig(opsConfig);
                  setShowTimingsModal(false);
                  toast.success("Store timings & weekly off saved to database!");
                }}
                className="w-full rounded-2xl bg-zinc-950 py-3 text-xs font-black text-white hover:bg-zinc-800 shadow-md active:scale-98 transition-all cursor-pointer"
              >
                Save Store Timings
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ------------------------------------------------------------- */}
      {/* MODAL 2: Pickup Radius & Auto-Accept                          */}
      {/* ------------------------------------------------------------- */}
      {showRadiusModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div onClick={() => setShowRadiusModal(false)} className="absolute inset-0 bg-zinc-950/60 backdrop-blur-xs" />
          <div className="relative w-full max-w-sm rounded-3xl bg-white p-5 shadow-2xl space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-black text-zinc-900">Serviceable Pickup Radius</h3>
              <button type="button" onClick={() => setShowRadiusModal(false)} className="rounded-full bg-zinc-100 p-1.5 text-zinc-500">✕</button>
            </div>

            <div className="space-y-3 text-xs">
              <p className="text-zinc-500">Select maximum distance from store for order acceptance:</p>
              <div className="grid grid-cols-3 gap-2">
                {[3, 5, 8, 10, 12, 15].map((km) => (
                  <button
                    key={km}
                    type="button"
                    onClick={() => setOpsConfig({ ...opsConfig, pickupRadiusKm: km })}
                    className={`rounded-xl py-2.5 font-black border transition-all ${opsConfig.pickupRadiusKm === km
                      ? "bg-zinc-950 text-white border-zinc-950"
                      : "bg-zinc-50 text-zinc-700 border-zinc-200"
                      }`}
                  >
                    {km} KM
                  </button>
                ))}
              </div>

              <div className="flex items-center justify-between rounded-xl bg-zinc-50 p-3 border border-zinc-200 mt-2">
                <div>
                  <div className="flex items-center gap-2">
                    <p className="font-black text-zinc-900">Auto-Accept Orders</p>
                  </div>
                  <p className="text-[10px] text-zinc-500">Automatically accept incoming orders within serviceable radius</p>
                </div>
                <input
                  type="checkbox"
                  checked={Boolean(opsConfig.autoAccept)}
                  onChange={(e) => setOpsConfig({ ...opsConfig, autoAccept: e.target.checked })}
                  className="size-4 accent-emerald-600 cursor-pointer"
                />
              </div>
            </div>

            <button
              type="button"
              onClick={async () => {
                await updateOperationsConfig(opsConfig);
                setShowRadiusModal(false);
                toast.success(`Service radius updated to ${opsConfig.pickupRadiusKm} KM!`);
              }}
              className="w-full rounded-2xl bg-zinc-950 py-3 text-xs font-black text-white active:scale-95"
            >
              Save Radius Settings
            </button>
          </div>
        </div>
      )}

      {/* ------------------------------------------------------------- */}
      {/* MODAL 3: Staff Management & Permissions                       */}
      {/* ------------------------------------------------------------- */}
      {showStaffModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div onClick={() => setShowStaffModal(false)} className="absolute inset-0 bg-zinc-950/60 backdrop-blur-xs" />
          <div className="relative w-full max-w-md rounded-3xl bg-white p-5 shadow-2xl space-y-4 max-h-[85vh] flex flex-col">
            <div className="flex items-center justify-between shrink-0">
              <div>
                <h3 className="text-sm font-black text-zinc-900">Store Staff Members</h3>
                <p className="text-[11px] text-zinc-500">Manage employee permissions</p>
              </div>
              <button type="button" onClick={() => setShowStaffModal(false)} className="rounded-full bg-zinc-100 p-1.5 text-zinc-500">✕</button>
            </div>

            {/* Staff List */}
            <div className="flex-1 overflow-y-auto divide-y divide-zinc-100 space-y-2">
              {staffList.length === 0 ? (
                <p className="py-4 text-center text-xs text-zinc-400">No staff members added yet.</p>
              ) : (
                staffList.map((s) => (
                  <div key={s.id} className="flex items-center justify-between py-2">
                    <div>
                      <p className="text-xs font-black text-zinc-900">{s.name}</p>
                      <p className="text-[10px] text-zinc-500">{s.phone} · <span className="font-bold text-emerald-700">{s.role}</span></p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleRemoveStaff(s.id)}
                      className="rounded-lg bg-rose-50 px-2 py-1 text-[10px] font-bold text-rose-600 hover:bg-rose-100"
                    >
                      Remove
                    </button>
                  </div>
                ))
              )}
            </div>

            {/* Add New Staff Form */}
            <div className="shrink-0 rounded-2xl bg-zinc-50 p-3 border border-zinc-200 space-y-2 text-xs">
              <p className="font-black text-zinc-800">Add New Staff</p>
              <input
                type="text"
                placeholder="Staff Full Name"
                value={newStaffName}
                onChange={(e) => setNewStaffName(e.target.value)}
                className="w-full rounded-xl border border-zinc-200 bg-white p-2 text-xs"
              />
              <input
                type="tel"
                placeholder="Mobile Phone (+91 ...)"
                value={newStaffPhone}
                onChange={(e) => setNewStaffPhone(e.target.value)}
                className="w-full rounded-xl border border-zinc-200 bg-white p-2 text-xs"
              />
              <select
                value={newStaffRole}
                onChange={(e) => setNewStaffRole(e.target.value)}
                className="w-full rounded-xl border border-zinc-200 bg-white p-2 text-xs font-bold"
              >
                <option value="Store Manager">Store Manager</option>
                <option value="Master Washer">Master Washer</option>
                <option value="Steam Presser">Steam Presser</option>
                <option value="Front Desk">Front Desk</option>
              </select>

              <button
                type="button"
                onClick={handleAddStaff}
                className="w-full rounded-xl bg-zinc-950 py-2 font-black text-white active:scale-95"
              >
                + Add Staff to Store
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ------------------------------------------------------------- */}
      {/* MODAL 4: Bank Account & UPI Details                           */}
      {/* ------------------------------------------------------------- */}
      {showBankModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div onClick={() => setShowBankModal(false)} className="absolute inset-0 bg-zinc-950/60 backdrop-blur-xs" />
          <div className="relative w-full max-w-sm rounded-3xl bg-white p-5 shadow-2xl space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-black text-zinc-900">Bank Account & UPI</h3>
                <p className="text-[11px] text-zinc-500">For direct 7-day weekly payout settlements</p>
              </div>
              <button type="button" onClick={() => setShowBankModal(false)} className="rounded-full bg-zinc-100 p-1.5 text-zinc-500">✕</button>
            </div>

            {/* Admin Verification Notice */}
            <div className="rounded-2xl border border-amber-200 bg-amber-50/80 p-3 text-[11px] text-amber-900 flex items-start gap-2.5">
              <ShieldAlert className="size-4 shrink-0 text-amber-700 mt-0.5" />
              <p className="leading-relaxed">
                <strong>Admin Verification Required:</strong> New bank account details must be verified by QuickPress Admin before payout transfers are redirected.
              </p>
            </div>

            <div className="space-y-2.5 text-xs">
              <div>
                <label className="font-bold text-zinc-600">Bank Name</label>
                <input
                  type="text"
                  placeholder="e.g. State Bank of India / HDFC"
                  value={bankData.bankName}
                  onChange={(e) => setBankData({ ...bankData, bankName: e.target.value })}
                  className="mt-1 w-full rounded-xl border border-zinc-200 p-2.5 font-bold"
                />
              </div>
              <div>
                <label className="font-bold text-zinc-600">Account Number</label>
                <input
                  type="text"
                  placeholder="e.g. 501002348912"
                  value={bankData.accountNumber}
                  onChange={(e) => setBankData({ ...bankData, accountNumber: e.target.value })}
                  className="mt-1 w-full rounded-xl border border-zinc-200 p-2.5 font-bold font-mono"
                />
              </div>
              <div>
                <label className="font-bold text-zinc-600">IFSC Code</label>
                <input
                  type="text"
                  placeholder="e.g. HDFC0001234"
                  value={bankData.ifscCode}
                  onChange={(e) => setBankData({ ...bankData, ifscCode: e.target.value.toUpperCase() })}
                  className="mt-1 w-full rounded-xl border border-zinc-200 p-2.5 font-bold font-mono uppercase"
                />
              </div>
              <div>
                <label className="font-bold text-zinc-600">Account Holder Name</label>
                <input
                  type="text"
                  placeholder="e.g. QuickPress Store Services"
                  value={bankData.accountHolderName}
                  onChange={(e) => setBankData({ ...bankData, accountHolderName: e.target.value })}
                  className="mt-1 w-full rounded-xl border border-zinc-200 p-2.5 font-bold"
                />
              </div>
              <div>
                <label className="font-bold text-zinc-600">UPI ID (Optional)</label>
                <input
                  type="text"
                  placeholder="e.g. store@okaxis"
                  value={bankData.upiId}
                  onChange={(e) => setBankData({ ...bankData, upiId: e.target.value })}
                  className="mt-1 w-full rounded-xl border border-zinc-200 p-2.5 font-bold font-mono"
                />
              </div>
            </div>

            <button
              type="button"
              onClick={handleSaveBank}
              className="w-full rounded-2xl bg-zinc-950 py-3 text-xs font-black text-white active:scale-95"
            >
              Submit for Admin Verification
            </button>
          </div>
        </div>
      )}

      {/* ------------------------------------------------------------- */}
      {/* MODAL 5: GST & Tax Reports Summary Generator                  */}
      {/* ------------------------------------------------------------- */}
      {showGstModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div onClick={() => setShowGstModal(false)} className="absolute inset-0 bg-zinc-950/60 backdrop-blur-xs" />
          <div className="relative w-full max-w-sm rounded-3xl bg-white p-5 shadow-2xl space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-black text-zinc-900">GST & Tax Summary</h3>
                <p className="text-[11px] text-zinc-500">{gstReport?.period || "Current Month"}</p>
              </div>
              <button type="button" onClick={() => setShowGstModal(false)} className="rounded-full bg-zinc-100 p-1.5 text-zinc-500">✕</button>
            </div>

            <div className="space-y-2 rounded-2xl bg-zinc-50 p-4 border border-zinc-200 text-xs">
              <div className="flex justify-between py-1">
                <span className="text-zinc-500">Delivered Orders:</span>
                <span className="font-black text-zinc-900">{gstReport?.orderCount || 0}</span>
              </div>
              <div className="flex justify-between py-1">
                <span className="text-zinc-500">Gross Sales:</span>
                <span className="font-black text-zinc-900">₹{gstReport?.grossSales || 0}</span>
              </div>
              <div className="flex justify-between py-1">
                <span className="text-zinc-500">Tax Mode (SAC 9997):</span>
                <span className="font-bold text-zinc-900 uppercase">{(gstReport as any)?.gstRegistrationType || "unregistered"} ({gstReport?.gstRate || 0}% GST)</span>
              </div>
              <div className="flex justify-between py-1">
                <span className="text-zinc-500">Entity / PAN:</span>
                <span className="font-bold text-zinc-800 uppercase">{profile?.entityType === "company_llp_firm" ? "Company/LLP" : "Individual/HUF"} · {profile?.pan || (gstReport as any)?.pan || "—"}</span>
              </div>
              <div className="flex justify-between py-1">
                <span className="text-zinc-500">Taxable Value:</span>
                <span className="font-bold text-zinc-800">₹{gstReport?.taxableValue || 0}</span>
              </div>
              <div className="flex justify-between py-1">
                <span className="text-zinc-500">TDS (Sec 194-O) / TCS (Sec 52):</span>
                <span className="font-bold text-rose-600">-₹{((gstReport as any)?.tds194o || 0) + ((gstReport as any)?.tcsGst || 0)}</span>
              </div>
              <div className="flex justify-between py-1 border-t border-zinc-200 pt-1.5">
                <span className="text-zinc-600 font-bold">Commission &amp; 18% GST:</span>
                <span className="font-bold text-rose-600">-₹{(gstReport?.platformCommission || 0) + ((gstReport as any)?.gstOnCommission || 0)}</span>
              </div>
              {(gstReport as any)?.fyGmvStatus?.alertLevel && (gstReport as any)?.fyGmvStatus?.alertLevel !== "none" && (
                <div className="mt-2 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-[11px] font-bold text-amber-900">
                  {(gstReport as any).fyGmvStatus.alertMessage}
                </div>
              )}
              <div className="flex justify-between py-1 border-t border-zinc-200 pt-1.5">
                <span className="text-zinc-900 font-black">Net Partner Settlement:</span>
                <span className="font-black text-emerald-700 text-sm">₹{gstReport?.netPartnerPayout || 0}</span>
              </div>
            </div>

            <button
              type="button"
              onClick={handleDownloadCsv}
              className="w-full flex items-center justify-center gap-2 rounded-2xl bg-primary hover:bg-primary-dark py-3 text-xs font-black text-white active:scale-95 shadow-md shadow-primary/20 cursor-pointer"
            >
              <Download className="size-4" />
              <span>Download Tax Summary CSV</span>
            </button>
          </div>
        </div>
      )}

      {/* ------------------------------------------------------------- */}
      {/* MODAL 6: Special Offers & Promo Codes Manager                 */}
      {/* ------------------------------------------------------------- */}
      {showOffersModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div onClick={() => setShowOffersModal(false)} className="absolute inset-0 bg-zinc-950/60 backdrop-blur-xs" />
          <div className="relative w-full max-w-md rounded-3xl bg-white p-5 shadow-2xl space-y-4 max-h-[85vh] flex flex-col">
            <div className="flex items-center justify-between shrink-0">
              <div>
                <h3 className="text-sm font-black text-zinc-900">Special Offers & Coupons</h3>
                <p className="text-[11px] text-zinc-500">Boost store orders with promo discounts</p>
              </div>
              <button type="button" onClick={() => setShowOffersModal(false)} className="rounded-full bg-zinc-100 p-1.5 text-zinc-500">✕</button>
            </div>

            {/* Active Coupons List */}
            <div className="flex-1 overflow-y-auto space-y-2">
              {offersList.length === 0 ? (
                <p className="py-4 text-center text-xs text-zinc-400">No active promo offers.</p>
              ) : (
                offersList.map((o) => (
                  <div key={o.id} className="flex items-center justify-between rounded-xl bg-emerald-50/60 p-3 border border-emerald-200/60">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-black text-xs text-emerald-950">{o.code}</span>
                        <span className="rounded bg-emerald-600 px-1.5 py-0.2 text-[9px] font-black text-white">
                          {o.discountPercent}% OFF
                        </span>
                      </div>
                      <p className="text-[10px] text-zinc-500 mt-0.5">Min Order: ₹{o.minOrderAmount} · Till {o.validTill}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleDeleteOffer(o.id)}
                      className="rounded-lg bg-rose-50 px-2 py-1 text-[10px] font-bold text-rose-600 hover:bg-rose-100"
                    >
                      Delete
                    </button>
                  </div>
                ))
              )}
            </div>

            {/* Create Coupon Form */}
            <div className="shrink-0 rounded-2xl bg-zinc-50 p-3 border border-zinc-200 space-y-2 text-xs">
              <p className="font-black text-zinc-800">Create New Coupon</p>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  placeholder="CODE (e.g. FESTIVE20)"
                  value={newOfferCode}
                  onChange={(e) => setNewOfferCode(e.target.value.toUpperCase())}
                  className="rounded-xl border border-zinc-200 bg-white p-2 text-xs font-mono uppercase"
                />
                <input
                  type="number"
                  placeholder="Discount % (e.g. 15)"
                  value={newOfferDiscount}
                  onChange={(e) => setNewOfferDiscount(e.target.value)}
                  className="rounded-xl border border-zinc-200 bg-white p-2 text-xs font-bold"
                />
              </div>
              <input
                type="number"
                placeholder="Min Order Amount ₹ (e.g. 299)"
                value={newOfferMinAmount}
                onChange={(e) => setNewOfferMinAmount(e.target.value)}
                className="w-full rounded-xl border border-zinc-200 bg-white p-2 text-xs font-bold"
              />

              <button
                type="button"
                onClick={handleCreateOffer}
                className="w-full rounded-xl bg-zinc-950 py-2 font-black text-white active:scale-95"
              >
                + Launch Promo Coupon
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ------------------------------------------------------------- */}
      {/* MODAL 7: Printable Store QR Standee & Direct Share Link       */}
      {/* ------------------------------------------------------------- */}
      {showQrStandeeModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div onClick={() => setShowQrStandeeModal(false)} className="absolute inset-0 bg-zinc-950/60 backdrop-blur-xs" />
          <div className="relative w-full max-w-sm rounded-3xl bg-white p-5 shadow-2xl text-center space-y-3.5">
            <div className="flex items-center justify-between">
              <div className="text-left">
                <h3 className="text-sm font-black text-zinc-900">Store QR Standee</h3>
                <p className="text-[10.5px] font-medium text-zinc-500">Scan to open store &amp; order directly</p>
              </div>
              <button type="button" onClick={() => setShowQrStandeeModal(false)} className="rounded-full bg-zinc-100 p-1.5 text-zinc-500 hover:bg-zinc-200">✕</button>
            </div>

            {/* Printable Standee Preview */}
            <div className="rounded-2xl border-2 border-dashed border-zinc-300 bg-gradient-to-b from-amber-500/10 via-white to-emerald-500/10 p-5 space-y-2.5">
              <div className="flex items-center justify-center gap-1.5">
                <Sparkles className="size-4 text-emerald-600" />
                <p className="text-xs font-black tracking-tight text-zinc-950 uppercase">QuickPress Laundry Hub</p>
              </div>
              <h4 className="text-base font-black text-zinc-900 leading-tight">{storeName}</h4>
              <p className="text-[11px] font-semibold text-zinc-500">Partner Store ID: {partnerId}</p>

              {/* QR Code */}
              <div className="mx-auto flex size-44 items-center justify-center rounded-2xl bg-white p-2 shadow-md border border-zinc-200">
                <img
                  src={`https://api.qrserver.com/v1/create-qr-code/?size=260x260&margin=8&data=${encodeURIComponent(storeCustomerUrl)}`}
                  alt={`QuickPress Store QR - ${storeName}`}
                  className="size-full rounded-xl object-contain"
                />
              </div>
              <div>
                <p className="text-xs font-black text-emerald-800">Scan &amp; Book Laundry Pickup</p>
                <p className="text-[10px] text-zinc-500 mt-0.5">Scans redirect directly to your customer storefront</p>
              </div>
            </div>

            {/* Store Direct Link Box */}
            <div className="rounded-2xl border border-zinc-200 bg-zinc-50 p-2.5 text-left space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-500">Store Direct Link</span>
                <a
                  href={storeCustomerUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center gap-1 text-[11px] font-bold text-zinc-900 hover:underline"
                >
                  <span>Open</span>
                  <ExternalLink className="size-3" />
                </a>
              </div>
              <div className="flex items-center gap-1.5 rounded-xl border border-zinc-200 bg-white px-2.5 py-1.5">
                <span className="truncate text-xs font-medium text-zinc-700 select-all flex-1">
                  {storeCustomerUrl}
                </span>
                <button
                  type="button"
                  onClick={handleCopyStoreLink}
                  className="flex items-center gap-1 rounded-lg bg-zinc-100 px-2.5 py-1 text-[11px] font-black text-zinc-900 hover:bg-zinc-200 active:scale-95 transition-all shrink-0 cursor-pointer"
                >
                  {copiedStoreLink ? (
                    <>
                      <Check className="size-3 text-emerald-600" />
                      <span className="text-emerald-700">Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="size-3" />
                      <span>Copy</span>
                    </>
                  )}
                </button>
              </div>
            </div>

            {/* Action Buttons: Share Link & WhatsApp */}
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={handleShareStoreLink}
                className="flex items-center justify-center gap-1.5 rounded-2xl border-2 border-black bg-zinc-100 py-2.5 text-xs font-black text-black active:scale-95 transition-all hover:bg-zinc-200 cursor-pointer shadow-xs"
              >
                <Share2 className="size-3.5" />
                <span>Share Link</span>
              </button>
              <a
                href={`https://wa.me/?text=${encodeURIComponent(`Book laundry & dry cleaning from ${storeName} on QuickPress:\n${storeCustomerUrl}`)}`}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center justify-center gap-1.5 rounded-2xl border border-emerald-600 bg-emerald-600 py-2.5 text-xs font-black text-white active:scale-95 transition-all hover:bg-emerald-700 shadow-xs cursor-pointer"
              >
                <PhoneCall className="size-3.5" />
                <span>WhatsApp</span>
              </a>
            </div>

            <button
              type="button"
              onClick={() => {
                window.print();
                toast.success("Printing Store Standee QR!");
              }}
              className="w-full rounded-2xl bg-zinc-950 py-2.5 text-xs font-black text-white active:scale-95 flex items-center justify-center gap-2 hover:bg-zinc-800 transition-all cursor-pointer"
            >
              <Printer className="size-4" />
              <span>Print Standee Document</span>
            </button>
          </div>
        </div>
      )}

      {/* Logout Confirmation Modal */}
      {showLogoutModal ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            onClick={() => setShowLogoutModal(false)}
            className="absolute inset-0 bg-zinc-950/60 backdrop-blur-xs"
          />
          <div className="relative w-full max-w-sm rounded-3xl border border-zinc-200 bg-white p-5 text-center shadow-2xl animate-in zoom-in-95 duration-200">
            <div className="mx-auto flex size-12 items-center justify-center rounded-2xl bg-red-100 text-red-600">
              <LogOut className="size-6" />
            </div>
            <h3 className="mt-3 text-base font-black text-zinc-900">Log out from Partner App?</h3>
            <p className="mt-1 text-xs text-zinc-500">
              You will stop receiving live order sound alerts until you sign back in.
            </p>

            <div className="mt-5 flex gap-2.5">
              <button
                type="button"
                onClick={() => setShowLogoutModal(false)}
                className="flex-1 rounded-2xl border border-zinc-200 py-2.5 text-xs font-bold text-zinc-700 active:scale-95"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowLogoutModal(false);
                  signOut();
                  void navigate({ to: partnerRoutes.auth });
                }}
                className="flex-1 rounded-2xl bg-red-600 py-2.5 text-xs font-black text-white shadow-sm active:scale-95"
              >
                Confirm Log Out
              </button>
            </div>
          </div>
        </div>
      ) : null}
      {/* ------------------------------------------------------------- */}
      {/* MODAL: About QuickPress Partner                               */}
      {/* ------------------------------------------------------------- */}
      {showAboutModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            onClick={() => setShowAboutModal(false)}
            className="absolute inset-0 bg-zinc-950/60 backdrop-blur-xs"
          />
          <div className="relative w-full max-w-sm rounded-3xl bg-white p-5 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-zinc-100 pb-3">
              <div className="flex items-center gap-2.5">
                <span className="flex size-9 items-center justify-center rounded-xl bg-[#0055FF] text-white font-black text-xs">
                  QP
                </span>
                <div>
                  <h3 className="text-sm font-black text-zinc-950">QuickPress Partner</h3>
                  <p className="text-[11px] font-semibold text-zinc-500 tabular-nums">Version v1.0.12</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowAboutModal(false)}
                className="flex size-7 items-center justify-center rounded-full bg-zinc-100 text-zinc-500 hover:text-zinc-950 cursor-pointer"
              >
                <X className="size-4" />
              </button>
            </div>

            <div className="space-y-2 rounded-2xl border border-zinc-200 bg-zinc-50/70 p-3.5 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="text-zinc-500">Store Name</span>
                <span className="font-bold text-zinc-950 truncate max-w-[190px]">{storeName || "—"}</span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-zinc-500">Partner ID</span>
                <span className="font-bold text-zinc-950 tabular-nums">{partnerId || "—"}</span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-zinc-500">Outlet City</span>
                <span className="font-bold text-zinc-950">{city || session?.city || "—"}</span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-zinc-500">Helpline</span>
                <a href="tel:+919258730561" className="font-bold text-[#0055FF] tabular-nums">
                  +91 92587 30561
                </a>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2 text-xs">
              <Link
                to="/legal/$docSlug"
                params={{ docSlug: "partner-agreement" }}
                onClick={() => setShowAboutModal(false)}
                className="rounded-xl border border-zinc-200 bg-white px-3 py-2 text-center font-bold text-zinc-800 hover:bg-zinc-50"
              >
                Partner Agreement
              </Link>
              <Link
                to={partnerRoutes.settings}
                onClick={() => setShowAboutModal(false)}
                className="rounded-xl border border-zinc-200 bg-white px-3 py-2 text-center font-bold text-zinc-800 hover:bg-zinc-50"
              >
                Advanced Settings
              </Link>
            </div>

            <button
              type="button"
              onClick={() => setShowAboutModal(false)}
              className="w-full rounded-2xl bg-zinc-950 py-2.5 text-xs font-bold text-white hover:bg-zinc-800 cursor-pointer"
            >
              Close
            </button>
          </div>
        </div>
      )}

      <Toaster />
    </PartnerLayout>
  );
}
