import { useNavigate } from "@tanstack/react-router";
import {
  ArrowLeft,
  BadgeCheck,
  Camera,
  ChevronRight,
  Clock,
  Eye,
  ImagePlus,
  Info,
  Loader2,
  MapPin,
  Pencil,
  Plus,
  Sparkles,
  Store,
  Trash2,
  X,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import {
  fetchOperationsConfig,
  fetchPartnerApprovalRequests,
  updateOperationsConfig,
  type PartnerApprovalRequest,
} from "@/api/partner/partner-operations-api";
import {
  fetchBusinessSettings,
  updateBusinessSettings,
} from "@/api/partner/partner-profile-api";
import { Toaster } from "@/shared/ui/sonner";
import { PullToRefresh } from "../components/dashboard/PullToRefresh";
import { PartnerLayout } from "../components/layout/PartnerLayout";
import { BottomSelect } from "../components/common/MobileSelectSheet";
import { MapPicker, type PickedLocation } from "../components/MapPicker";
import { ShopProfileSkeleton } from "../components/shop/ShopSkeletons";
import { ShopSuccessOverlay } from "../components/shop/ShopSuccessOverlay";
import { PartnerShopProvider, usePartnerShop } from "../context/PartnerShopContext";
import {
  BUSINESS_CATEGORIES,
  WEEKLY_OFF_OPTIONS,
  formatTimeLabel,
  shopStatusMeta,
  type ShopStatusId,
} from "../data/partner-shop-mock";
import { compressImage } from "../lib/image-compression";
import { useLanguage } from "../lib/i18n";
import { partnerRoutes } from "../navigation/partner-routes";

type StoreSectionTab = "overview" | "hours" | "coverage" | "photos" | "preview";

function BrandToggle({
  checked,
  disabled,
  label,
  onToggle,
}: {
  checked: boolean;
  disabled?: boolean;
  label: string;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={onToggle}
      className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition-colors disabled:opacity-60 ${
        checked ? "bg-[#0055FF]" : "bg-zinc-300"
      }`}
    >
      <span
        className={`inline-block size-5 transform rounded-full bg-white shadow-xs transition-transform ${
          checked ? "translate-x-5.5" : "translate-x-0.5"
        }`}
      />
    </button>
  );
}

function ShopManagementContent() {
  const { t } = useLanguage();
  const navigate = useNavigate();
  const {
    profile,
    gallery,
    hours,
    area,
    stats,
    status,
    activeServicesCount,
    isLoading,
    galleryLimit,
    refresh,
    updateProfile,
    uploadLogo,
    uploadBanner,
    setStatus,
    updateHours,
    updateArea,
    addImage,
    removeImage,
  } = usePartnerShop();

  const [activeTab, setActiveTab] = useState<StoreSectionTab>("overview");
  const [editModalOpen, setEditModalOpen] = useState(false);
  const [success, setSuccess] = useState<string | null>(null);
  const [previewPhoto, setPreviewPhoto] = useState<string | null>(null);

  // Image upload states
  const [uploadingBanner, setUploadingBanner] = useState(false);
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [uploadingGallery, setUploadingGallery] = useState(false);
  const [bannerError, setBannerError] = useState(false);
  const [logoError, setLogoError] = useState(false);
  const bannerInputRef = useRef<HTMLInputElement>(null);
  const logoInputRef = useRef<HTMLInputElement>(null);
  const galleryInputRef = useRef<HTMLInputElement>(null);

  // Status update lock
  const [updatingStatus, setUpdatingStatus] = useState(false);
  const [pendingProfileApproval, setPendingProfileApproval] =
    useState<PartnerApprovalRequest | null>(null);

  // Editable Profile Modal Draft State
  const [showMapPicker, setShowMapPicker] = useState(false);
  const [profileDraft, setProfileDraft] = useState({
    name: "",
    category: "Laundry & Dry Clean",
    contactNumber: "",
    email: "",
    gstNumber: "",
    address: "",
    area: "",
    city: "",
    pincode: "",
    latitude: null as number | null,
    longitude: null as number | null,
    description: "",
  });
  const [savingProfile, setSavingProfile] = useState(false);

  // Editable Hours + Operations Draft State
  const [hoursDraft, setHoursDraft] = useState({
    openingTime: "08:00",
    closingTime: "21:00",
    weeklyOff: "None",
  });
  const [opsDraft, setOpsDraft] = useState({
    slotCapacity: 25,
    rushHour: false,
    autoAccept: true,
    soundAlerts: true,
    autoScheduleEnabled: true,
  });
  const [savingHours, setSavingHours] = useState(false);
  const [savingOpsKey, setSavingOpsKey] = useState<string | null>(null);

  // Editable Coverage Draft State
  const [coverageDraft, setCoverageDraft] = useState({
    pickupRadiusKm: 8,
    deliveryRadiusKm: 8,
    city: "",
    area: "",
    servicePincodes: [] as string[],
  });
  const [newPin, setNewPin] = useState("");
  const [savingCoverage, setSavingCoverage] = useState(false);

  useEffect(() => {
    setProfileDraft({
      name: profile.name || "",
      category: profile.category || "Laundry & Dry Clean",
      contactNumber: profile.contactNumber || "",
      email: profile.email || "",
      gstNumber: profile.gstNumber || "",
      address: profile.address || "",
      area: profile.area || "",
      city: profile.city || "",
      pincode: profile.pincode || "",
      latitude: profile.latitude ?? null,
      longitude: profile.longitude ?? null,
      description: profile.description || "",
    });
  }, [profile]);

  useEffect(() => {
    setHoursDraft({
      openingTime: hours.openingTime || "08:00",
      closingTime: hours.closingTime || "21:00",
      weeklyOff: hours.weeklyOff || "None",
    });
  }, [hours]);

  useEffect(() => {
    setCoverageDraft({
      pickupRadiusKm: area.pickupRadiusKm || 8,
      deliveryRadiusKm: area.deliveryRadiusKm || area.pickupRadiusKm || 8,
      city: area.city || profile.city || "",
      area: area.area || profile.area || "",
      servicePincodes: Array.isArray(area.servicePincodes) ? area.servicePincodes : [],
    });
  }, [area, profile.city, profile.area]);

  // Load real operational toggles, slot capacity & pending profile approval requests
  useEffect(() => {
    let active = true;
    Promise.allSettled([
      fetchOperationsConfig(),
      fetchBusinessSettings(),
      fetchPartnerApprovalRequests(),
    ]).then(([opsRes, settingsRes, approvalsRes]) => {
      if (!active) return;
      const ops = opsRes.status === "fulfilled" ? opsRes.value : null;
      const cfg = settingsRes.status === "fulfilled" ? settingsRes.value : null;
      const reqs = approvalsRes.status === "fulfilled" ? approvalsRes.value : [];
      setOpsDraft({
        slotCapacity: ops?.slotCapacity ?? 25,
        rushHour: ops?.rushHour ?? false,
        autoAccept: ops?.autoAccept ?? cfg?.acceptingNewOrders ?? true,
        soundAlerts: ops?.soundAlerts ?? true,
        autoScheduleEnabled: cfg?.autoScheduleEnabled ?? true,
      });
      const pendingReq = reqs.find(
        (r) => r.status === "pending" && r.requestType === "profile_update",
      );
      setPendingProfileApproval(pendingReq || null);
    });
    return () => {
      active = false;
    };
  }, []);

  const rawBanner = profile.banner || profile.bannerUrl || profile.cover;
  const bannerImg =
    rawBanner &&
    !bannerError &&
    (rawBanner.startsWith("http") || rawBanner.startsWith("data:") || rawBanner.startsWith("/assets"))
      ? rawBanner
      : null;

  const rawLogo = profile.logo || profile.logoUrl || profile.image;
  const logoImg =
    rawLogo &&
    !logoError &&
    (rawLogo.startsWith("http") || rawLogo.startsWith("data:") || rawLogo.startsWith("/assets"))
      ? rawLogo
      : null;

  const statusInfo = shopStatusMeta(status);
  const isClosedStatus =
    status === "offline" || status === "temporarily_closed" || status === "vacation";
  const activeAvailabilityKey: "online" | "busy" | "closed" = isClosedStatus
    ? "closed"
    : status === "busy"
      ? "busy"
      : "online";

  const headerSubtitle =
    activeAvailabilityKey === "online"
      ? t("Online · Accepting Orders", "Online · Accepting Orders")
      : activeAvailabilityKey === "busy"
        ? t("Rush Mode · +30m SLA", "Rush Mode · +30m SLA")
        : t("Temporarily Paused", "Temporarily Paused");

  const statusPillClass =
    activeAvailabilityKey === "online"
      ? "border-emerald-200 bg-emerald-50 text-emerald-700"
      : activeAvailabilityKey === "busy"
        ? "border-amber-200 bg-amber-50 text-amber-700"
        : "border-zinc-200 bg-zinc-100 text-zinc-600";

  const statusPillText =
    activeAvailabilityKey === "online"
      ? t("Open", "Open")
      : activeAvailabilityKey === "busy"
        ? t("Busy", "Busy")
        : t("Closed", "Closed");

  const handleBannerSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingBanner(true);
    setBannerError(false);
    try {
      const dataUrl = await compressImage(file, { maxWidth: 1600, maxHeight: 1000, quality: 0.85 });
      await uploadBanner(dataUrl);
      toast.success(t("Store cover banner updated!", "Store cover banner updated!"));
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : t("Failed to upload banner", "Failed to upload banner"),
      );
    } finally {
      setUploadingBanner(false);
      if (bannerInputRef.current) bannerInputRef.current.value = "";
    }
  };

  const handleLogoSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingLogo(true);
    setLogoError(false);
    try {
      const dataUrl = await compressImage(file, { maxWidth: 600, maxHeight: 600, quality: 0.85 });
      await uploadLogo(dataUrl);
      toast.success(t("Store photo updated!", "Store photo updated!"));
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : t("Failed to upload photo", "Failed to upload photo"),
      );
    } finally {
      setUploadingLogo(false);
      if (logoInputRef.current) logoInputRef.current.value = "";
    }
  };

  const handleGalleryUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingGallery(true);
    try {
      const dataUrl = await compressImage(file, { maxWidth: 1200, maxHeight: 1200, quality: 0.82 });
      const ok = await addImage(dataUrl);
      if (ok) {
        toast.success(t("Store photo added to gallery!", "Store photo added to gallery!"));
      } else {
        toast.error(t("Failed to upload photo", "Failed to upload photo"));
      }
    } catch {
      toast.error(t("Could not process image file", "Could not process image file"));
    } finally {
      setUploadingGallery(false);
      if (galleryInputRef.current) galleryInputRef.current.value = "";
    }
  };

  const handleStatusSwitch = async (target: "online" | "busy" | "closed") => {
    if (updatingStatus || activeAvailabilityKey === target) return;
    const nextStatus: ShopStatusId = target === "closed" ? "temporarily_closed" : target;
    setUpdatingStatus(true);
    try {
      await setStatus(nextStatus);
      toast.success(
        target === "online"
          ? t("Store is Open & accepting orders", "Store is Open & accepting orders")
          : target === "busy"
            ? t("Rush mode active · +30m SLA", "Rush mode active · +30m SLA")
            : t("Store marked Closed temporarily", "Store marked Closed temporarily"),
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to update live store status");
    } finally {
      setUpdatingStatus(false);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (profileDraft.name.trim().length < 2) {
      toast.error(t("Store name needs at least 2 characters", "Store name needs at least 2 characters"));
      return;
    }
    const nextName = profileDraft.name.trim();
    const nextPhone = profileDraft.contactNumber.trim();
    const nextEmail = profileDraft.email.trim();
    const nameChanged = nextName !== (profile.name || "").trim();
    const phoneChanged = nextPhone !== (profile.contactNumber || "").trim();
    const emailChanged = nextEmail !== (profile.email || "").trim();
    const sensitiveChanged = nameChanged || phoneChanged || emailChanged;

    setSavingProfile(true);
    try {
      await updateProfile({
        ...(nameChanged ? { name: nextName } : {}),
        category: profileDraft.category,
        ...(phoneChanged ? { contactNumber: nextPhone } : {}),
        ...(emailChanged ? { email: nextEmail } : {}),
        gstNumber: profileDraft.gstNumber.trim().toUpperCase(),
        address: profileDraft.address.trim(),
        area: profileDraft.area.trim(),
        city: profileDraft.city.trim(),
        ...(profileDraft.pincode.trim() ? { pincode: profileDraft.pincode.trim() } : {}),
        ...(profileDraft.latitude != null && profileDraft.longitude != null
          ? { latitude: profileDraft.latitude, longitude: profileDraft.longitude }
          : {}),
        description: profileDraft.description.trim(),
      });
      setEditModalOpen(false);
      if (sensitiveChanged) {
        const reqs = await fetchPartnerApprovalRequests().catch(() => []);
        const pendingReq = reqs.find(
          (r) => r.status === "pending" && r.requestType === "profile_update",
        );
        if (pendingReq) setPendingProfileApproval(pendingReq);
        toast.info(
          t(
            "Store Name, Phone, or Email sent for Admin review; instant details updated.",
            "Store Name, Phone, or Email sent for Admin review; instant details updated.",
          ),
        );
      } else {
        setSuccess(t("Store profile saved", "Store profile saved"));
      }
    } catch (err) {
      toast.error(
        err instanceof Error
          ? err.message
          : t("Failed to update store profile", "Failed to update store profile"),
      );
    } finally {
      setSavingProfile(false);
    }
  };

  const handleSaveHours = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingHours(true);
    try {
      await Promise.all([
        updateHours(hoursDraft),
        updateOperationsConfig({
          openingTime: hoursDraft.openingTime,
          closingTime: hoursDraft.closingTime,
          weeklyOff: hoursDraft.weeklyOff,
          slotCapacity: opsDraft.slotCapacity,
        }),
      ]);
      setSuccess(t("Schedule & slot capacity saved", "Schedule & slot capacity saved"));
    } catch {
      toast.error(t("Failed to save store schedule", "Failed to save store schedule"));
    } finally {
      setSavingHours(false);
    }
  };

  const handleToggleOperation = async (
    key: "autoScheduleEnabled" | "rushHour" | "autoAccept" | "soundAlerts",
  ) => {
    if (savingOpsKey) return;
    const nextValue = !opsDraft[key];
    setOpsDraft((prev) => ({ ...prev, [key]: nextValue }));
    setSavingOpsKey(key);
    try {
      if (key === "autoScheduleEnabled") {
        await updateBusinessSettings({ autoScheduleEnabled: nextValue });
      } else if (key === "autoAccept") {
        await Promise.all([
          updateOperationsConfig({ autoAccept: nextValue }),
          updateBusinessSettings({ autoAcceptOrders: nextValue }),
        ]);
      } else {
        await updateOperationsConfig({ [key]: nextValue });
      }
      toast.success(t("Store setting updated", "Store setting updated"));
    } catch {
      setOpsDraft((prev) => ({ ...prev, [key]: !nextValue }));
      toast.error(t("Failed to update setting", "Failed to update setting"));
    } finally {
      setSavingOpsKey(null);
    }
  };

  const handleSaveCoverage = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingCoverage(true);
    try {
      await Promise.all([
        updateArea({
          pickupRadiusKm: coverageDraft.pickupRadiusKm,
          deliveryRadiusKm: coverageDraft.deliveryRadiusKm,
          servicePincodes: coverageDraft.servicePincodes,
          city: coverageDraft.city.trim(),
          area: coverageDraft.area.trim(),
        }),
        updateProfile({
          city: coverageDraft.city.trim(),
          area: coverageDraft.area.trim(),
          ...(profileDraft.latitude != null && profileDraft.longitude != null
            ? { latitude: profileDraft.latitude, longitude: profileDraft.longitude }
            : {}),
        }),
        updateOperationsConfig({
          pickupRadiusKm: coverageDraft.pickupRadiusKm,
        }),
      ]);
      setSuccess(t("Coverage area & PINs saved", "Coverage area & PINs saved"));
    } catch {
      toast.error(t("Failed to save coverage settings", "Failed to save coverage settings"));
    } finally {
      setSavingCoverage(false);
    }
  };

  const handleAddPin = () => {
    const clean = newPin.trim();
    if (!/^\d{6}$/.test(clean)) {
      toast.error(t("Enter a valid 6-digit pincode", "Enter a valid 6-digit pincode"));
      return;
    }
    if (coverageDraft.servicePincodes.includes(clean)) {
      setNewPin("");
      return;
    }
    setCoverageDraft((prev) => ({
      ...prev,
      servicePincodes: [...prev.servicePincodes, clean],
    }));
    setNewPin("");
  };

  const tabs: Array<{ id: StoreSectionTab; label: string }> = [
    { id: "overview", label: t("Overview", "Overview") },
    { id: "hours", label: t("Timings", "Timings") },
    { id: "coverage", label: t("Zone & PINs", "Zone & PINs") },
    { id: "photos", label: `${t("Photos", "Photos")} (${gallery.length})` },
    { id: "preview", label: t("Customer View", "Customer View") },
  ];

  return (
    <PartnerLayout
      activeTab="profile"
      title={t("Outlet Studio", "Outlet Studio")}
      subtitle={headerSubtitle}
    >
      {/* Hidden File Inputs */}
      <input ref={bannerInputRef} type="file" accept="image/*" className="hidden" onChange={handleBannerSelect} />
      <input ref={logoInputRef} type="file" accept="image/*" className="hidden" onChange={handleLogoSelect} />
      <input ref={galleryInputRef} type="file" accept="image/*" className="hidden" onChange={handleGalleryUpload} />

      <div className="min-h-full bg-[#F6F7F9] pb-24 md:pb-12">
        {/* Sticky Command Header + Blue Pill Tab Switcher */}
        <header className="sticky top-0 md:top-14 z-30 border-b border-zinc-200/80 bg-white/95 backdrop-blur-md app-header-safe">
          <div className="mx-auto max-w-4xl px-4 sm:px-6">
            <div className="flex h-14 items-center justify-between gap-3">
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
                  className="flex size-9 items-center justify-center rounded-xl border border-zinc-200 bg-[#F6F7F9] text-zinc-900 hover:bg-zinc-100 active:scale-95 transition-all cursor-pointer shrink-0"
                  aria-label="Go back"
                >
                  <ArrowLeft className="size-4" />
                </button>
                <div className="min-w-0">
                  <h1 className="text-[15px] sm:text-base font-extrabold tracking-tight text-zinc-950 truncate">
                    {t("Outlet Studio", "Outlet Studio")}
                  </h1>
                  <p className="text-[11px] font-semibold text-zinc-500 truncate">{headerSubtitle}</p>
                </div>
              </div>

              <span
                className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-extrabold shrink-0 ${statusPillClass}`}
              >
                <span className="text-[9px]">●</span>
                {statusPillText}
              </span>
            </div>

            {/* Pill Tab Strip */}
            <nav className="flex flex-nowrap items-center gap-1.5 overflow-x-auto no-scrollbar pb-2.5 pt-0.5">
              {tabs.map((tab) => {
                const active = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveTab(tab.id)}
                    className={`shrink-0 whitespace-nowrap rounded-full px-3.5 py-1.5 text-[11.5px] font-bold transition-all cursor-pointer ${
                      active
                        ? "bg-[#0055FF] text-white shadow-[0_3px_10px_-2px_rgba(0,85,255,0.35)]"
                        : "bg-[#F6F7F9] text-zinc-600 hover:text-zinc-950 hover:bg-zinc-200/60"
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </nav>
          </div>
        </header>

        {/* Main Workspace */}
        <div className="mx-auto w-full max-w-4xl px-4 py-4 sm:px-6 sm:py-6">
          <PullToRefresh onRefresh={refresh}>
            {isLoading ? (
              <ShopProfileSkeleton />
            ) : (
              <div className="space-y-3.5">
                {/* ==================== TAB 1: OVERVIEW (Clean Hero + Live Availability + Descriptionless List) ==================== */}
                {activeTab === "overview" && (
                  <div className="space-y-3.5">
                    {/* Hero Banner + Overlapping Shop Photo Card */}
                    <section className="overflow-hidden rounded-[22px] border border-zinc-200/90 bg-white shadow-[0_6px_20px_-8px_rgba(15,23,42,0.08)]">
                      <div className="relative h-32 sm:h-40 w-full bg-zinc-900">
                        {bannerImg ? (
                          <img
                            src={bannerImg}
                            alt={`${profile.name} cover`}
                            onError={() => setBannerError(true)}
                            className="size-full object-cover"
                          />
                        ) : (
                          <div className="size-full bg-gradient-to-br from-zinc-900 via-slate-800 to-[#0055FF]/70" />
                        )}
                        <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/35 via-transparent to-black/15" />

                        <button
                          type="button"
                          onClick={() => bannerInputRef.current?.click()}
                          disabled={uploadingBanner}
                          className="absolute top-3 right-3 inline-flex items-center gap-1.5 rounded-full bg-white/95 px-3 py-1.5 text-[11px] font-bold text-zinc-950 shadow-sm hover:bg-white active:scale-95 transition-all cursor-pointer disabled:opacity-60"
                        >
                          {uploadingBanner ? (
                            <Loader2 className="size-3.5 animate-spin text-[#0055FF]" />
                          ) : (
                            <Camera className="size-3.5 text-[#0055FF]" />
                          )}
                          <span>{bannerImg ? t("Change Banner", "Change Banner") : t("Upload Banner", "Upload Banner")}</span>
                        </button>
                      </div>

                      <div className="px-4 pb-4 sm:px-5 sm:pb-5">
                        <div className="relative z-10 -mt-7 flex items-end justify-between gap-3">
                          <div className="relative">
                            <div className="flex size-15 sm:size-16 items-center justify-center overflow-hidden rounded-2xl border-[3px] border-white bg-zinc-950 text-base font-extrabold text-white shadow-md">
                              {logoImg ? (
                                <img
                                  src={logoImg}
                                  alt={`${profile.name} logo`}
                                  onError={() => setLogoError(true)}
                                  className="size-full object-cover"
                                />
                              ) : (
                                (profile.name || "QP").slice(0, 2).toUpperCase()
                              )}
                            </div>
                            <button
                              type="button"
                              onClick={() => logoInputRef.current?.click()}
                              disabled={uploadingLogo}
                              aria-label="Edit shop photo"
                              className="absolute -bottom-1 -right-1 flex size-6 items-center justify-center rounded-full border-2 border-white bg-[#0055FF] text-white shadow-sm hover:bg-[#0044CC] cursor-pointer disabled:opacity-60"
                            >
                              {uploadingLogo ? (
                                <Loader2 className="size-3 animate-spin" />
                              ) : (
                                <Pencil className="size-3" />
                              )}
                            </button>
                          </div>

                          <button
                            type="button"
                            onClick={() => navigate({ to: partnerRoutes.kyc })}
                            className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[10.5px] font-bold cursor-pointer hover:opacity-90 active:scale-95 transition-all ${
                              profile.verification === "verified"
                                ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                                : "border-amber-200 bg-amber-50 text-amber-700"
                            }`}
                          >
                            <BadgeCheck className="size-3.5" />
                            {profile.verification === "verified"
                              ? t("Verified Store", "Verified Store")
                              : t("Pending KYC", "Pending KYC")}
                          </button>
                        </div>

                        <div className="mt-2.5">
                          <h2 className="text-[17px] sm:text-lg font-extrabold tracking-tight text-zinc-950">
                            {profile.name || t("Merchant Store", "Merchant Store")}
                          </h2>
                          <p className="mt-0.5 text-[11.5px] font-medium text-zinc-500 tabular-nums">
                            {profile.category || "Laundry & Dry Clean"}
                            {profile.city ? ` · ${profile.city}` : ""}
                            {profile.shopId ? ` · ID ${profile.shopId}` : ""}
                          </p>
                        </div>

                        <div className="mt-3 grid grid-cols-3 border-t border-zinc-100 pt-3 text-center">
                          <div>
                            <div className="text-[14px] font-extrabold text-zinc-950 tabular-nums">
                              {profile.rating.toFixed(1)} ★
                            </div>
                            <div className="text-[10px] font-semibold text-zinc-500">
                              {t("Rating", "Rating")}
                            </div>
                          </div>
                          <div className="border-x border-zinc-100">
                            <div className="text-[14px] font-extrabold text-zinc-950 tabular-nums">
                              {stats.totalOrders.toLocaleString("en-IN")}
                            </div>
                            <div className="text-[10px] font-semibold text-zinc-500">
                              {t("Orders", "Orders")}
                            </div>
                          </div>
                          <div>
                            <div className="text-[14px] font-extrabold text-[#0055FF] tabular-nums">
                              {activeServicesCount}
                            </div>
                            <div className="text-[10px] font-semibold text-zinc-500">
                              {t("Live SKUs", "Live SKUs")}
                            </div>
                          </div>
                        </div>
                      </div>
                    </section>

                    {/* 1-Tap Live Store Availability Switcher */}
                    <section className="rounded-[20px] border border-zinc-200/90 bg-white p-3.5 sm:p-4">
                      <div className="mb-2 flex items-center justify-between gap-2">
                        <span className="text-[11px] font-extrabold uppercase tracking-wider text-zinc-500">
                          {t("Live Store Availability", "Live Store Availability")}
                        </span>
                        <span className="text-[11px] font-bold text-[#0055FF] tabular-nums">
                          {opsDraft.autoScheduleEnabled ? "Auto " : ""}
                          {hoursDraft.openingTime}–{hoursDraft.closingTime}
                        </span>
                      </div>

                      <div className="grid grid-cols-3 gap-1.5 rounded-[14px] border border-zinc-200 bg-[#F6F7F9] p-1">
                        <button
                          type="button"
                          disabled={updatingStatus}
                          onClick={() => handleStatusSwitch("online")}
                          className={`rounded-[10px] py-2 text-[11.5px] font-bold transition-all cursor-pointer ${
                            activeAvailabilityKey === "online"
                              ? "bg-emerald-600 text-white shadow-xs"
                              : "text-zinc-600 hover:text-zinc-950"
                          }`}
                        >
                          {t("Accepting", "Accepting")}
                        </button>
                        <button
                          type="button"
                          disabled={updatingStatus}
                          onClick={() => handleStatusSwitch("busy")}
                          className={`rounded-[10px] py-2 text-[11.5px] font-bold transition-all cursor-pointer ${
                            activeAvailabilityKey === "busy"
                              ? "bg-amber-600 text-white shadow-xs"
                              : "text-zinc-600 hover:text-zinc-950"
                          }`}
                        >
                          {t("Peak Busy", "Peak Busy")}
                        </button>
                        <button
                          type="button"
                          disabled={updatingStatus}
                          onClick={() => handleStatusSwitch("closed")}
                          className={`rounded-[10px] py-2 text-[11.5px] font-bold transition-all cursor-pointer ${
                            activeAvailabilityKey === "closed"
                              ? "bg-zinc-900 text-white shadow-xs"
                              : "text-zinc-600 hover:text-zinc-950"
                          }`}
                        >
                          {t("Closed", "Closed")}
                        </button>
                      </div>
                    </section>

                    {/* Clean Descriptionless Outlet Configuration Rows */}
                    <section className="overflow-hidden rounded-[20px] border border-zinc-200/90 bg-white divide-y divide-zinc-100">
                      <button
                        type="button"
                        onClick={() => setEditModalOpen(true)}
                        className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left hover:bg-zinc-50/70 transition-colors cursor-pointer"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <span className="flex size-8 items-center justify-center rounded-[10px] bg-[#F6F7F9] text-zinc-900 shrink-0">
                            <Pencil className="size-3.5" />
                          </span>
                          <span className="text-[13px] font-bold text-zinc-950 truncate">
                            {t("Store Info & GSTIN", "Store Info & GSTIN")}
                          </span>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          {pendingProfileApproval && (
                            <span className="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                              {t("Review Pending", "Review Pending")}
                            </span>
                          )}
                          <span className="inline-flex items-center gap-1 text-[11.5px] font-bold text-[#0055FF]">
                            {t("Edit", "Edit")}
                            <ChevronRight className="size-3.5" />
                          </span>
                        </div>
                      </button>

                      <button
                        type="button"
                        onClick={() => setActiveTab("hours")}
                        className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left hover:bg-zinc-50/70 transition-colors cursor-pointer"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <span className="flex size-8 items-center justify-center rounded-[10px] bg-[#F6F7F9] text-zinc-900 shrink-0">
                            <Clock className="size-3.5" />
                          </span>
                          <span className="text-[13px] font-bold text-zinc-950 truncate">
                            {t("Operating Hours & Rush SLA", "Operating Hours & Rush SLA")}
                          </span>
                        </div>
                        <span className="inline-flex items-center gap-1 text-[11.5px] font-bold text-zinc-500 tabular-nums shrink-0">
                          {hours.openingTime}–{hours.closingTime}
                          <ChevronRight className="size-3.5" />
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setActiveTab("coverage")}
                        className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left hover:bg-zinc-50/70 transition-colors cursor-pointer"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <span className="flex size-8 items-center justify-center rounded-[10px] bg-[#F6F7F9] text-zinc-900 shrink-0">
                            <MapPin className="size-3.5" />
                          </span>
                          <span className="text-[13px] font-bold text-zinc-950 truncate">
                            {t("Pickup Radius & PINs", "Pickup Radius & PINs")}
                          </span>
                        </div>
                        <span className="inline-flex items-center gap-1 text-[11.5px] font-bold text-zinc-500 tabular-nums shrink-0">
                          {area.pickupRadiusKm || 8} km · {area.servicePincodes?.length || 0} PINs
                          <ChevronRight className="size-3.5" />
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setActiveTab("photos")}
                        className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left hover:bg-zinc-50/70 transition-colors cursor-pointer"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <span className="flex size-8 items-center justify-center rounded-[10px] bg-[#F6F7F9] text-zinc-900 shrink-0">
                            <Camera className="size-3.5" />
                          </span>
                          <span className="text-[13px] font-bold text-zinc-950 truncate">
                            {t("Banner & Shop Photos", "Banner & Shop Photos")}
                          </span>
                        </div>
                        <span className="inline-flex items-center gap-1 text-[11.5px] font-bold text-zinc-500 tabular-nums shrink-0">
                          {gallery.length} {t("Photos", "Photos")}
                          <ChevronRight className="size-3.5" />
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => navigate({ to: partnerRoutes.services })}
                        className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left hover:bg-zinc-50/70 transition-colors cursor-pointer"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <span className="flex size-8 items-center justify-center rounded-[10px] bg-[#F6F7F9] text-zinc-900 shrink-0">
                            <Sparkles className="size-3.5" />
                          </span>
                          <span className="text-[13px] font-bold text-zinc-950 truncate">
                            {t("Services & Rate Card", "Services & Rate Card")}
                          </span>
                        </div>
                        <span className="inline-flex items-center gap-1 text-[11.5px] font-bold text-zinc-500 tabular-nums shrink-0">
                          {activeServicesCount} {t("Live SKUs", "Live SKUs")}
                          <ChevronRight className="size-3.5" />
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setActiveTab("preview")}
                        className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left hover:bg-zinc-50/70 transition-colors cursor-pointer"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <span className="flex size-8 items-center justify-center rounded-[10px] bg-[#F6F7F9] text-zinc-900 shrink-0">
                            <Eye className="size-3.5" />
                          </span>
                          <span className="text-[13px] font-bold text-zinc-950 truncate">
                            {t("Customer Storefront Preview", "Customer Storefront Preview")}
                          </span>
                        </div>
                        <span className="inline-flex items-center gap-1 text-[11.5px] font-bold text-emerald-600 shrink-0">
                          {t("Live", "Live")}
                          <ChevronRight className="size-3.5" />
                        </span>
                      </button>
                    </section>
                  </div>
                )}

                {/* ==================== TAB 2: TIMINGS & SMART OPERATIONS ==================== */}
                {activeTab === "hours" && (
                  <div className="space-y-3.5">
                    <form
                      onSubmit={handleSaveHours}
                      className="rounded-[20px] border border-zinc-200/90 bg-white p-4 sm:p-5 space-y-4"
                    >
                      <h3 className="text-[14px] font-extrabold text-zinc-950">
                        {t("Operating Schedule", "Operating Schedule")}
                      </h3>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className="block text-[11px] font-bold text-zinc-500 mb-1">
                            {t("Opening Time", "Opening Time")}
                          </label>
                          <input
                            type="time"
                            value={hoursDraft.openingTime}
                            onChange={(e) =>
                              setHoursDraft((h) => ({ ...h, openingTime: e.target.value }))
                            }
                            className="w-full rounded-xl border border-zinc-200 bg-[#F6F7F9] px-3 py-2.5 text-xs font-mono font-bold text-zinc-950 focus:bg-white focus:border-[#0055FF] outline-none"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-bold text-zinc-500 mb-1">
                            {t("Closing Time", "Closing Time")}
                          </label>
                          <input
                            type="time"
                            value={hoursDraft.closingTime}
                            onChange={(e) =>
                              setHoursDraft((h) => ({ ...h, closingTime: e.target.value }))
                            }
                            className="w-full rounded-xl border border-zinc-200 bg-[#F6F7F9] px-3 py-2.5 text-xs font-mono font-bold text-zinc-950 focus:bg-white focus:border-[#0055FF] outline-none"
                          />
                        </div>
                      </div>

                      <div>
                        <label className="block text-[11px] font-bold text-zinc-500 mb-1">
                          {t("Weekly Holiday", "Weekly Holiday")}
                        </label>
                        <BottomSelect
                          value={hoursDraft.weeklyOff}
                          onChange={(val) =>
                            setHoursDraft((h) => ({ ...h, weeklyOff: val }))
                          }
                          options={WEEKLY_OFF_OPTIONS.map((day) => ({
                            value: day,
                            label: day === "None" ? "None (Open All 7 Days)" : `${day} Closed`,
                          }))}
                          placeholder="Select Weekly Holiday"
                          title={t("Weekly Holiday", "Weekly Holiday")}
                          searchable={false}
                          className="w-full min-h-[38px] rounded-xl border border-zinc-200 bg-[#F6F7F9] px-3 py-2 text-xs font-bold text-zinc-950 flex items-center justify-between gap-2 text-left cursor-pointer"
                        />
                      </div>

                      <div>
                        <div className="mb-1.5 flex items-center justify-between text-xs font-bold">
                          <span className="text-zinc-950">{t("Max Orders / 2h Slot", "Max Orders / 2h Slot")}</span>
                          <span className="text-[#0055FF] tabular-nums">{opsDraft.slotCapacity} Orders</span>
                        </div>
                        <input
                          type="range"
                          min={5}
                          max={60}
                          step={1}
                          value={opsDraft.slotCapacity}
                          onChange={(e) =>
                            setOpsDraft((prev) => ({ ...prev, slotCapacity: Number(e.target.value) }))
                          }
                          className="w-full accent-[#0055FF] cursor-pointer"
                        />
                      </div>

                      <button
                        type="submit"
                        disabled={savingHours}
                        className="w-full flex items-center justify-center gap-2 rounded-[13px] bg-[#0055FF] hover:bg-[#0044CC] py-2.5 text-xs font-extrabold text-white transition-colors cursor-pointer disabled:opacity-60"
                      >
                        {savingHours && <Loader2 className="size-3.5 animate-spin" />}
                        {t("Save Schedule", "Save Schedule")}
                      </button>
                    </form>

                    {/* Smart Operations Controls */}
                    <div className="rounded-[20px] border border-zinc-200/90 bg-white divide-y divide-zinc-100">
                      <div className="flex items-center justify-between gap-3 px-4 py-3.5">
                        <div>
                          <p className="text-[13px] font-bold text-zinc-950">
                            {t("Auto Open/Close by Timings", "Auto Open/Close by Timings")}
                          </p>
                          <p className="text-[11px] font-medium text-zinc-500">
                            {t(
                              `Automatically go Live at ${hoursDraft.openingTime} & Offline at ${hoursDraft.closingTime}`,
                              `Automatically go Live at ${hoursDraft.openingTime} & Offline at ${hoursDraft.closingTime}`,
                            )}
                          </p>
                        </div>
                        <BrandToggle
                          checked={opsDraft.autoScheduleEnabled}
                          disabled={savingOpsKey === "autoScheduleEnabled"}
                          label="Toggle auto schedule"
                          onToggle={() => handleToggleOperation("autoScheduleEnabled")}
                        />
                      </div>

                      <div className="flex items-center justify-between gap-3 px-4 py-3.5">
                        <div>
                          <p className="text-[13px] font-bold text-zinc-950">
                            {t("Rush Hour Buffer (+30m SLA)", "Rush Hour Buffer (+30m SLA)")}
                          </p>
                          <p className="text-[11px] font-medium text-zinc-500">
                            {t("Extend customer pickup ETA during peak load", "Extend customer pickup ETA during peak load")}
                          </p>
                        </div>
                        <BrandToggle
                          checked={opsDraft.rushHour}
                          disabled={savingOpsKey === "rushHour"}
                          label="Toggle rush hour SLA buffer"
                          onToggle={() => handleToggleOperation("rushHour")}
                        />
                      </div>

                      <div className="flex items-center justify-between gap-3 px-4 py-3.5">
                        <div>
                          <p className="text-[13px] font-bold text-zinc-950">
                            {t("Auto-Accept Online Orders", "Auto-Accept Online Orders")}
                          </p>
                          <p className="text-[11px] font-medium text-zinc-500">
                            {t("Instant booking confirmation for repeat customers", "Instant booking confirmation for repeat customers")}
                          </p>
                        </div>
                        <BrandToggle
                          checked={opsDraft.autoAccept}
                          disabled={savingOpsKey === "autoAccept"}
                          label="Toggle auto accept orders"
                          onToggle={() => handleToggleOperation("autoAccept")}
                        />
                      </div>

                      <div className="flex items-center justify-between gap-3 px-4 py-3.5">
                        <div>
                          <p className="text-[13px] font-bold text-zinc-950">
                            {t("New Order Sound Alerts", "New Order Sound Alerts")}
                          </p>
                          <p className="text-[11px] font-medium text-zinc-500">
                            {t("Chime alert when customer places pickup order", "Chime alert when customer places pickup order")}
                          </p>
                        </div>
                        <BrandToggle
                          checked={opsDraft.soundAlerts}
                          disabled={savingOpsKey === "soundAlerts"}
                          label="Toggle order sound alerts"
                          onToggle={() => handleToggleOperation("soundAlerts")}
                        />
                      </div>
                    </div>
                  </div>
                )}

                {/* ==================== TAB 3: COVERAGE & PINS ==================== */}
                {activeTab === "coverage" && (
                  <form
                    onSubmit={handleSaveCoverage}
                    className="rounded-[20px] border border-zinc-200/90 bg-white p-4 sm:p-5 space-y-4"
                  >
                    <div className="space-y-3.5">
                      <div>
                        <div className="flex justify-between text-xs font-bold mb-1.5">
                          <span className="text-zinc-950">{t("Pickup Reach Radius", "Pickup Reach Radius")}</span>
                          <span className="font-mono text-[#0055FF]">
                            {coverageDraft.pickupRadiusKm.toFixed(1)} km
                          </span>
                        </div>
                        <input
                          type="range"
                          min={2}
                          max={20}
                          step={1}
                          value={coverageDraft.pickupRadiusKm}
                          onChange={(e) =>
                            setCoverageDraft((c) => ({ ...c, pickupRadiusKm: Number(e.target.value) }))
                          }
                          className="w-full accent-[#0055FF] cursor-pointer"
                        />
                      </div>

                      <div>
                        <div className="flex justify-between text-xs font-bold mb-1.5">
                          <span className="text-zinc-950">{t("Delivery SLA Radius", "Delivery SLA Radius")}</span>
                          <span className="font-mono text-[#0055FF]">
                            {coverageDraft.deliveryRadiusKm.toFixed(1)} km
                          </span>
                        </div>
                        <input
                          type="range"
                          min={2}
                          max={25}
                          step={1}
                          value={coverageDraft.deliveryRadiusKm}
                          onChange={(e) =>
                            setCoverageDraft((c) => ({ ...c, deliveryRadiusKm: Number(e.target.value) }))
                          }
                          className="w-full accent-[#0055FF] cursor-pointer"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                      <div>
                        <label className="block text-[11px] font-bold text-zinc-500 mb-1">
                          {t("Operating City", "Operating City")}
                        </label>
                        <input
                          type="text"
                          value={coverageDraft.city}
                          onChange={(e) =>
                            setCoverageDraft((c) => ({ ...c, city: e.target.value }))
                          }
                          placeholder="e.g. Kasganj"
                          className="w-full rounded-xl border border-zinc-200 bg-[#F6F7F9] px-3 py-2.5 text-xs font-semibold text-zinc-950 focus:bg-white focus:border-[#0055FF] outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-bold text-zinc-500 mb-1">
                          {t("Primary Area / Landmark", "Primary Area / Landmark")}
                        </label>
                        <input
                          type="text"
                          value={coverageDraft.area}
                          onChange={(e) =>
                            setCoverageDraft((c) => ({ ...c, area: e.target.value }))
                          }
                          placeholder="Market or street landmark"
                          className="w-full rounded-xl border border-zinc-200 bg-[#F6F7F9] px-3 py-2.5 text-xs font-semibold text-zinc-950 focus:bg-white focus:border-[#0055FF] outline-none"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-zinc-500 mb-1.5">
                        {t("Serviceable PIN Codes", "Serviceable PIN Codes")}
                      </label>
                      <div className="flex gap-2 mb-3">
                        <input
                          type="text"
                          maxLength={6}
                          value={newPin}
                          onChange={(e) => setNewPin(e.target.value.replace(/\D/g, ""))}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              e.preventDefault();
                              handleAddPin();
                            }
                          }}
                          placeholder="Enter 6-digit PIN"
                          className="flex-1 rounded-xl border border-zinc-200 bg-[#F6F7F9] px-3 py-2 text-xs font-mono font-bold text-zinc-950 focus:bg-white focus:border-[#0055FF] outline-none"
                        />
                        <button
                          type="button"
                          onClick={handleAddPin}
                          className="inline-flex items-center gap-1 rounded-xl bg-[#0055FF] hover:bg-[#0044CC] px-4 py-2 text-xs font-bold text-white cursor-pointer shrink-0"
                        >
                          <Plus className="size-3.5" />
                          {t("Add", "Add")}
                        </button>
                      </div>

                      {coverageDraft.servicePincodes.length > 0 ? (
                        <div className="flex flex-wrap gap-1.5">
                          {coverageDraft.servicePincodes.map((pin) => (
                            <span
                              key={pin}
                              className="inline-flex items-center gap-1.5 rounded-[10px] border border-[#DBE4FF] bg-[#F4F7FF] px-3 py-1 font-mono text-xs font-extrabold text-[#0055FF]"
                            >
                              {pin}
                              <button
                                type="button"
                                onClick={() =>
                                  setCoverageDraft((c) => ({
                                    ...c,
                                    servicePincodes: c.servicePincodes.filter((p) => p !== pin),
                                  }))
                                }
                                className="text-[#0055FF]/70 hover:text-[#0055FF] cursor-pointer"
                                aria-label={`Remove ${pin}`}
                              >
                                <X className="size-3" />
                              </button>
                            </span>
                          ))}
                        </div>
                      ) : (
                        <p className="text-[11px] text-zinc-400">
                          {t("No service pincodes added yet.", "No service pincodes added yet.")}
                        </p>
                      )}
                    </div>

                    <button
                      type="submit"
                      disabled={savingCoverage}
                      className="w-full flex items-center justify-center gap-2 rounded-[13px] bg-[#0055FF] hover:bg-[#0044CC] py-2.5 text-xs font-extrabold text-white transition-colors cursor-pointer disabled:opacity-60"
                    >
                      {savingCoverage && <Loader2 className="size-3.5 animate-spin" />}
                      {t("Save Coverage & PINs", "Save Coverage & PINs")}
                    </button>
                  </form>
                )}

                {/* ==================== TAB 4: SHOP BANNER & GALLERY PHOTOS ==================== */}
                {activeTab === "photos" && (
                  <div className="space-y-3.5">
                    <div className="rounded-[20px] border border-zinc-200/90 bg-white p-4 sm:p-5 space-y-3.5">
                      <h3 className="text-[14px] font-extrabold text-zinc-950">
                        {t("Shop Cover Banner & Photo", "Shop Cover Banner & Photo")}
                      </h3>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div className="overflow-hidden rounded-2xl border border-zinc-200 bg-[#F6F7F9]">
                          <div className="relative h-28 w-full bg-zinc-900">
                            {bannerImg ? (
                              <img src={bannerImg} alt="Store banner" className="size-full object-cover" />
                            ) : (
                              <div className="flex size-full items-center justify-center text-zinc-400 text-xs">
                                {t("No cover banner uploaded", "No cover banner uploaded")}
                              </div>
                            )}
                          </div>
                          <div className="flex items-center justify-between gap-2 p-3 bg-white">
                            <div className="min-w-0">
                              <p className="text-xs font-bold text-zinc-950 truncate">
                                {t("Cover Banner", "Cover Banner")}
                              </p>
                              <p className="text-[10.5px] text-zinc-500 truncate">
                                {t("Shown on Customer App hero", "Shown on Customer App hero")}
                              </p>
                            </div>
                            <button
                              type="button"
                              disabled={uploadingBanner}
                              onClick={() => bannerInputRef.current?.click()}
                              className="shrink-0 rounded-xl bg-[#0055FF] hover:bg-[#0044CC] px-3 py-1.5 text-[11px] font-bold text-white cursor-pointer disabled:opacity-60"
                            >
                              {uploadingBanner
                                ? t("Saving...", "Saving...")
                                : bannerImg
                                  ? t("Change", "Change")
                                  : t("Upload", "Upload")}
                            </button>
                          </div>
                        </div>

                        <div className="overflow-hidden rounded-2xl border border-zinc-200 bg-[#F6F7F9]">
                          <div className="relative h-28 w-full flex items-center justify-center bg-[#F6F7F9]">
                            {logoImg ? (
                              <img
                                src={logoImg}
                                alt="Shop photo"
                                className="size-20 rounded-2xl object-cover border-2 border-white shadow-sm"
                              />
                            ) : (
                              <div className="flex size-20 items-center justify-center rounded-2xl border border-zinc-200 bg-white text-zinc-400">
                                <Store className="size-6" />
                              </div>
                            )}
                          </div>
                          <div className="flex items-center justify-between gap-2 p-3 bg-white">
                            <div className="min-w-0">
                              <p className="text-xs font-bold text-zinc-950 truncate">
                                {t("Shop Photo / Logo", "Shop Photo / Logo")}
                              </p>
                              <p className="text-[10.5px] text-zinc-500 truncate">
                                {t("Listing thumbnail badge", "Listing thumbnail badge")}
                              </p>
                            </div>
                            <button
                              type="button"
                              disabled={uploadingLogo}
                              onClick={() => logoInputRef.current?.click()}
                              className="shrink-0 rounded-xl bg-[#0055FF] hover:bg-[#0044CC] px-3 py-1.5 text-[11px] font-bold text-white cursor-pointer disabled:opacity-60"
                            >
                              {uploadingLogo
                                ? t("Saving...", "Saving...")
                                : logoImg
                                  ? t("Change", "Change")
                                  : t("Upload", "Upload")}
                            </button>
                          </div>
                        </div>
                      </div>
                    </div>

                    <div className="rounded-[20px] border border-zinc-200/90 bg-white p-4 sm:p-5 space-y-3.5">
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <h3 className="text-[14px] font-extrabold text-zinc-950">
                            {t("Store & Machinery Gallery", "Store & Machinery Gallery")}
                          </h3>
                          <p className="text-[11px] text-zinc-500 tabular-nums">
                            {gallery.length} / {galleryLimit} {t("photos uploaded", "photos uploaded")}
                          </p>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                        {gallery.map((img, idx) => (
                          <div
                            key={img.id}
                            className="group relative aspect-[4/3] overflow-hidden rounded-2xl border border-zinc-200 bg-[#F6F7F9]"
                          >
                            {img.url ? (
                              <img
                                src={img.url}
                                alt={img.title || `Store photo ${idx + 1}`}
                                onClick={() => setPreviewPhoto(img.url || null)}
                                className="size-full object-cover cursor-pointer"
                              />
                            ) : (
                              <div className="flex size-full items-center justify-center text-zinc-400">
                                <Store className="size-6" />
                              </div>
                            )}
                            <button
                              type="button"
                              onClick={() => removeImage(img.url || img.id)}
                              aria-label="Remove photo"
                              className="absolute top-1.5 right-1.5 flex size-6 items-center justify-center rounded-full bg-zinc-950/75 text-white hover:bg-zinc-950 cursor-pointer"
                            >
                              <Trash2 className="size-3" />
                            </button>
                          </div>
                        ))}

                        {gallery.length < galleryLimit && (
                          <button
                            type="button"
                            onClick={() => galleryInputRef.current?.click()}
                            disabled={uploadingGallery}
                            className="flex aspect-[4/3] flex-col items-center justify-center gap-1.5 rounded-2xl border border-dashed border-[#0055FF]/40 bg-[#F4F7FF] text-[#0055FF] hover:border-[#0055FF] hover:bg-[#EBF1FF] transition-colors cursor-pointer"
                          >
                            {uploadingGallery ? (
                              <Loader2 className="size-5 animate-spin" />
                            ) : (
                              <ImagePlus className="size-5" />
                            )}
                            <span className="text-[11px] font-bold">
                              {uploadingGallery ? t("Uploading...", "Uploading...") : t("Add Photo", "Add Photo")}
                            </span>
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                )}

                {/* ==================== TAB 5: CUSTOMER STOREFRONT SIMULATOR ==================== */}
                {activeTab === "preview" && (
                  <div className="space-y-3.5">
                    <div className="text-center pt-1">
                      <p className="text-[13px] font-extrabold text-zinc-950">
                        {t("Live Customer App Card", "Live Customer App Card")}
                      </p>
                      <p className="text-[11px] font-medium text-zinc-500">
                        {t(
                          "Customers see this card in Home & Search listings",
                          "Customers see this card in Home & Search listings",
                        )}
                      </p>
                    </div>

                    <div className="mx-auto max-w-sm overflow-hidden rounded-[22px] border border-zinc-200/90 bg-white shadow-[0_8px_24px_-8px_rgba(15,23,42,0.1)]">
                      <div className="relative h-36 w-full bg-zinc-900 p-3 flex items-start justify-between">
                        {bannerImg && (
                          <img
                            src={bannerImg}
                            alt={profile.name}
                            className="absolute inset-0 size-full object-cover"
                          />
                        )}
                        <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/55 via-black/15 to-black/25" />
                        <span
                          className={`relative z-10 inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[10.5px] font-extrabold ${statusPillClass}`}
                        >
                          {statusInfo.label}
                        </span>
                        <span className="relative z-10 rounded-full bg-black/60 px-2.5 py-0.5 text-[11px] font-extrabold text-white backdrop-blur-xs tabular-nums">
                          {profile.rating.toFixed(1)} ★
                        </span>
                        {logoImg && (
                          <img
                            src={logoImg}
                            alt={`${profile.name} logo`}
                            className="absolute -bottom-5 left-3.5 z-10 size-13 rounded-2xl border-[3px] border-white object-cover shadow-md bg-white"
                          />
                        )}
                      </div>

                      <div className={`px-4 pb-4 space-y-2.5 ${logoImg ? "pt-7" : "pt-3.5"}`}>
                        <div>
                          <h3 className="text-base font-extrabold tracking-tight text-zinc-950">
                            {profile.name || "Merchant Store"}
                          </h3>
                          <p className="text-[11.5px] font-medium text-zinc-500">
                            {profile.category || "Laundry & Dry Clean"}
                            {profile.city ? ` · ${profile.city}` : ""}
                          </p>
                        </div>

                        {profile.description && (
                          <p className="text-xs leading-relaxed text-zinc-600">{profile.description}</p>
                        )}

                        <div className="flex flex-wrap gap-1.5 pt-1 text-[11px] font-bold tabular-nums">
                          <span className="rounded-lg bg-[#F6F7F9] px-2.5 py-1 text-zinc-800">
                            {formatTimeLabel(hours.openingTime)} – {formatTimeLabel(hours.closingTime)}
                          </span>
                          <span className="rounded-lg bg-[#F4F7FF] px-2.5 py-1 text-[#0055FF]">
                            {area.pickupRadiusKm || 8} km reach
                          </span>
                          <span className="rounded-lg bg-emerald-50 px-2.5 py-1 text-emerald-700">
                            {activeServicesCount} {t("Services", "Services")}
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}
          </PullToRefresh>
        </div>
      </div>

      {/* ==================== ON-DEMAND SLIDE-UP EDIT STORE MODAL ==================== */}
      {editModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Edit Store Info"
          onClick={(e) => {
            if (e.target === e.currentTarget) setEditModalOpen(false);
          }}
          className="fixed inset-0 z-50 flex items-end md:items-center justify-center bg-zinc-950/45 backdrop-blur-xs"
        >
          <form
            onSubmit={handleSaveProfile}
            className="w-full max-w-lg rounded-t-3xl md:rounded-3xl bg-white p-5 pb-7 md:pb-5 shadow-2xl space-y-3.5 max-h-[88vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between gap-3">
              <h3 className="text-base font-extrabold tracking-tight text-zinc-950">
                {t("Edit Store Info", "Edit Store Info")}
              </h3>
              <button
                type="button"
                onClick={() => setEditModalOpen(false)}
                aria-label="Close modal"
                className="flex size-8 items-center justify-center rounded-full bg-[#F6F7F9] text-zinc-700 hover:bg-zinc-200 cursor-pointer"
              >
                <X className="size-4" />
              </button>
            </div>

            <div className="flex items-start gap-2 rounded-xl border border-amber-200/80 bg-amber-50/80 px-3 py-2 text-[11px] font-medium text-amber-950">
              <Info className="size-3.5 shrink-0 mt-0.5 text-amber-700" />
              <span>
                {pendingProfileApproval
                  ? t(
                      "Your recent Store Name/Phone/Email update is pending Admin review. Category, GSTIN, Address & Tagline update immediately.",
                      "Your recent Store Name/Phone/Email update is pending Admin review. Category, GSTIN, Address & Tagline update immediately.",
                    )
                  : t(
                      "Store Name, Phone & Email updates go for Admin review before going live. Category, GSTIN, Address & Tagline update immediately.",
                      "Store Name, Phone & Email updates go for Admin review before going live. Category, GSTIN, Address & Tagline update immediately.",
                    )}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="flex items-center justify-between gap-1 text-[11px] font-bold text-zinc-500 mb-1">
                  <span>{t("Store Display Name", "Store Display Name")} *</span>
                  <span className="rounded bg-amber-50 px-1.5 py-0.2 text-[9px] font-bold text-amber-700">
                    {t("Admin Review", "Admin Review")}
                  </span>
                </label>
                <input
                  type="text"
                  required
                  value={profileDraft.name}
                  onChange={(e) => setProfileDraft((p) => ({ ...p, name: e.target.value }))}
                  className="w-full rounded-xl border border-zinc-200 bg-[#F6F7F9] px-3 py-2.5 text-xs font-semibold text-zinc-950 focus:bg-white focus:border-[#0055FF] outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-zinc-500 mb-1">
                  {t("Category", "Category")}
                </label>
                <BottomSelect
                  value={profileDraft.category}
                  onChange={(val) => setProfileDraft((p) => ({ ...p, category: val }))}
                  options={BUSINESS_CATEGORIES}
                  placeholder="Select Category"
                  title={t("Category", "Category")}
                  searchable={false}
                  className="w-full min-h-[38px] rounded-xl border border-zinc-200 bg-[#F6F7F9] px-3 py-2 text-xs font-semibold text-zinc-950 flex items-center justify-between gap-2 text-left cursor-pointer"
                />
              </div>
              <div>
                <label className="flex items-center justify-between gap-1 text-[11px] font-bold text-zinc-500 mb-1">
                  <span>{t("Customer Phone", "Customer Phone")}</span>
                  <span className="rounded bg-amber-50 px-1.5 py-0.2 text-[9px] font-bold text-amber-700">
                    {t("Admin Review", "Admin Review")}
                  </span>
                </label>
                <input
                  type="tel"
                  value={profileDraft.contactNumber}
                  onChange={(e) =>
                    setProfileDraft((p) => ({ ...p, contactNumber: e.target.value }))
                  }
                  className="w-full rounded-xl border border-zinc-200 bg-[#F6F7F9] px-3 py-2.5 text-xs font-mono font-bold text-zinc-950 focus:bg-white focus:border-[#0055FF] outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-zinc-500 mb-1">
                  {t("GSTIN", "GSTIN")}
                </label>
                <input
                  type="text"
                  maxLength={15}
                  value={profileDraft.gstNumber}
                  onChange={(e) =>
                    setProfileDraft((p) => ({
                      ...p,
                      gstNumber: e.target.value.toUpperCase(),
                    }))
                  }
                  placeholder="09ABCDE1234F1Z5"
                  className="w-full rounded-xl border border-zinc-200 bg-[#F6F7F9] px-3 py-2.5 text-xs font-mono font-bold text-zinc-950 focus:bg-white focus:border-[#0055FF] outline-none"
                />
              </div>
            </div>

            <div>
              <label className="flex items-center justify-between gap-1 text-[11px] font-bold text-zinc-500 mb-1">
                <span>{t("Contact Email", "Contact Email")}</span>
                <span className="rounded bg-amber-50 px-1.5 py-0.2 text-[9px] font-bold text-amber-700">
                  {t("Admin Review", "Admin Review")}
                </span>
              </label>
              <input
                type="email"
                value={profileDraft.email}
                onChange={(e) => setProfileDraft((p) => ({ ...p, email: e.target.value }))}
                className="w-full rounded-xl border border-zinc-200 bg-[#F6F7F9] px-3 py-2.5 text-xs font-semibold text-zinc-950 focus:bg-white focus:border-[#0055FF] outline-none"
              />
            </div>

            <div>
              <div className="flex items-center justify-between gap-2 mb-1">
                <label className="block text-[11px] font-bold text-zinc-500">
                  {t("Shop Address & Landmark", "Shop Address & Landmark")}
                </label>
                <button
                  type="button"
                  onClick={() => setShowMapPicker(true)}
                  className="inline-flex items-center gap-1 rounded-lg bg-[#EEF4FF] px-2.5 py-1 text-[10.5px] font-extrabold text-[#0055FF] hover:bg-[#DCE8FF] transition-colors cursor-pointer"
                >
                  <MapPin className="size-3" />
                  {profileDraft.latitude != null && profileDraft.longitude != null
                    ? t("Update GPS Pin", "Update GPS Pin")
                    : t("Pin Store on Map", "Pin Store on Map")}
                </button>
              </div>
              <input
                type="text"
                value={profileDraft.address}
                onChange={(e) => setProfileDraft((p) => ({ ...p, address: e.target.value }))}
                className="w-full rounded-xl border border-zinc-200 bg-[#F6F7F9] px-3 py-2.5 text-xs font-semibold text-zinc-950 focus:bg-white focus:border-[#0055FF] outline-none"
              />
              {profileDraft.latitude != null && profileDraft.longitude != null ? (
                <p className="mt-1 text-[10.5px] font-mono font-bold text-emerald-700">
                  GPS Pinned: {profileDraft.latitude.toFixed(5)}, {profileDraft.longitude.toFixed(5)}
                  {profileDraft.pincode ? ` · PIN ${profileDraft.pincode}` : ""}
                </p>
              ) : (
                <p className="mt-1 text-[10.5px] font-semibold text-amber-700">
                  {t("GPS pin not set — tap 'Pin Store on Map' for accurate distance & dispatch.", "GPS pin not set — tap 'Pin Store on Map' for accurate distance & dispatch.")}
                </p>
              )}
            </div>

            <div>
              <label className="block text-[11px] font-bold text-zinc-500 mb-1">
                {t("Customer Storefront Tagline", "Customer Storefront Tagline")}
              </label>
              <textarea
                rows={2}
                value={profileDraft.description}
                onChange={(e) => setProfileDraft((p) => ({ ...p, description: e.target.value }))}
                className="w-full rounded-xl border border-zinc-200 bg-[#F6F7F9] px-3 py-2.5 text-xs font-medium text-zinc-950 focus:bg-white focus:border-[#0055FF] outline-none"
              />
            </div>

            <button
              type="submit"
              disabled={savingProfile}
              className="w-full flex items-center justify-center gap-2 rounded-[13px] bg-[#0055FF] hover:bg-[#0044CC] py-3 text-xs font-extrabold text-white transition-colors cursor-pointer disabled:opacity-60"
            >
              {savingProfile && <Loader2 className="size-3.5 animate-spin" />}
              {t("Save Changes", "Save Changes")}
            </button>
          </form>
        </div>
      )}

      {/* Gallery Image Lightbox */}
      {previewPhoto && (
        <div
          onClick={() => setPreviewPhoto(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/85 p-4 backdrop-blur-xs"
        >
          <div className="relative max-w-lg w-full">
            <button
              type="button"
              onClick={() => setPreviewPhoto(null)}
              className="absolute -top-10 right-0 flex size-8 items-center justify-center rounded-full bg-white/15 text-white hover:bg-white/25 cursor-pointer"
            >
              <X className="size-4" />
            </button>
            <img
              src={previewPhoto}
              alt="Store gallery preview"
              className="max-h-[80vh] w-full rounded-2xl object-contain"
            />
          </div>
        </div>
      )}

      {/* Interactive Map Picker Modal for Real GPS Coordinates */}
      {showMapPicker && (
        <MapPicker
          isOpen={showMapPicker}
          initialLat={profileDraft.latitude}
          initialLng={profileDraft.longitude}
          initialAddress={profileDraft.address || profileDraft.city}
          title={t("Pin Your Store Location", "Pin Your Store Location")}
          onClose={() => setShowMapPicker(false)}
          onLocationPicked={(loc: PickedLocation) => {
            setProfileDraft((p) => ({
              ...p,
              address: loc.formattedAddress || loc.address || p.address,
              area: loc.area || p.area,
              city: loc.city || p.city,
              pincode: loc.pincode || p.pincode,
              latitude: loc.latitude,
              longitude: loc.longitude,
            }));
            setCoverageDraft((c) => ({
              ...c,
              city: loc.city || c.city,
              area: loc.area || c.area,
              servicePincodes:
                loc.pincode && !c.servicePincodes.includes(loc.pincode)
                  ? [...c.servicePincodes, loc.pincode]
                  : c.servicePincodes,
            }));
            setShowMapPicker(false);
            toast.success(
              t(
                "Store GPS coordinates captured. Save changes to sync live.",
                "Store GPS coordinates captured. Save changes to sync live.",
              ),
            );
          }}
        />
      )}

      <ShopSuccessOverlay message={success} onDone={() => setSuccess(null)} />
      <Toaster />
    </PartnerLayout>
  );
}

export function ShopManagementScreen() {
  return (
    <PartnerShopProvider>
      <ShopManagementContent />
    </PartnerShopProvider>
  );
}
