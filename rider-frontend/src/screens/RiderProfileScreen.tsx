import { useNavigate } from "@tanstack/react-router";
import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  Camera,
  Check,
  Copy,
  Download,
  Edit2,
  Eye,
  EyeOff,
  Hourglass,
  Landmark,
  Loader2,
  LogOut,
  QrCode,
  RefreshCw,
  Save,
  ShieldCheck,
  Star,
  Trash2,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { useRiderContext } from "../context/RiderContext";
import {
  fetchRiderProfile,
  updateRiderProfile,
  fetchRiderBank,
  updateRiderBank,
  deleteRiderAccount,
  resolveRiderPhotoUrl,
  uploadRiderProfilePhoto,
  type RiderProfileDetail,
} from "../api/rider/rider-profile-api";
import {
  fetchRiderRatingTier,
  type RiderRatingTierProfile,
} from "../api/rider/rider-dashboard-api";
import { useLanguage } from "../lib/i18n";
import { triggerHaptic } from "../lib/captain-audio";
import { CaptainKycDocModal, type KycDocType } from "../components/kyc/CaptainKycDocModal";
import { RiderBottomNav } from "../components/RiderBottomNav";
import { formatCaptainId } from "../lib/format-ids";
import { SegmentedDateSelector } from "../components/common/MobileSelectSheet";

function normalizeDisplayPhone(p?: string): string {
  if (!p) return "";
  const cleaned = p.replace(/\+91/g, "").replace(/\D/g, "");
  if (cleaned.length === 10) {
    return `+91 ${cleaned.slice(0, 5)} ${cleaned.slice(5)}`;
  }
  return p;
}

function getInitialRiderCache(): Partial<RiderProfileDetail> | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem("qp_rider_profile_cache");
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function RiderProfileScreen() {
  const navigate = useNavigate();
  const { session, isOnline, signOut } = useRiderContext();
  const { t } = useLanguage();

  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);

  const initialCache = useMemo(() => getInitialRiderCache(), []);

  const initialGovtName =
    typeof window !== "undefined" ? localStorage.getItem("qp_rider_government_name") || "" : "";
  const initialSavedId =
    typeof window !== "undefined" ? localStorage.getItem("qp_rider_id") || "" : "";
  const initialSavedPhone =
    typeof window !== "undefined"
      ? localStorage.getItem("qp_rider_phone") || localStorage.getItem("qp.rider.pendingPhone") || ""
      : "";
  const initialSavedPhoto =
    typeof window !== "undefined" ? localStorage.getItem("qp_rider_profile_photo") || "" : "";

  const initialName =
    initialCache?.fullName ||
    initialGovtName ||
    (session?.fullName &&
      session.fullName !== "Delivery Captain" &&
      session.fullName !== "Delivery Partner"
      ? session.fullName
      : "");
  const initialRiderId =
    initialCache?.riderId ||
    initialSavedId ||
    (session?.riderId && session.riderId !== "CAP-100101" && session.riderId !== "CP-9821"
      ? session.riderId
      : "");

  const [profile, setProfile] = useState<RiderProfileDetail | null>(
    () => (initialCache as RiderProfileDetail) || null
  );
  const [fullName, setFullName] = useState(() => initialName);
  const [riderId, setRiderId] = useState(() => (initialRiderId ? formatCaptainId(initialRiderId) : ""));
  const [phone, setPhone] = useState(() => initialCache?.phone || initialSavedPhone || session?.phone || "");
  const [email, setEmail] = useState(() => initialCache?.email || "");
  const [city, setCity] = useState(() => initialCache?.city || "");
  const [rating, setRating] = useState(() =>
    typeof initialCache?.rating === "number" ? initialCache.rating : 0.0
  );
  const [ratingTierProfile, setRatingTierProfile] = useState<RiderRatingTierProfile | null>(null);
  const [totalTrips, setTotalTrips] = useState(() =>
    typeof initialCache?.totalTrips === "number" ? initialCache.totalTrips : 0
  );
  const [profilePhoto, setProfilePhoto] = useState<string>(() =>
    resolveRiderPhotoUrl(
      initialCache?.profilePhoto ||
        initialCache?.photoUrl ||
        initialCache?.selfieUrl ||
        initialCache?.avatar ||
        initialSavedPhoto
    )
  );
  const [avatarFailed, setAvatarFailed] = useState(false);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const photoInputRef = useRef<HTMLInputElement | null>(null);

  // Vehicle Details
  const [vehicleType, setVehicleType] = useState(() => initialCache?.vehicleType || "Bike");
  const [vehicleNumber, setVehicleNumber] = useState(() => initialCache?.vehicleNumber || "");
  const [dlNumber, setDlNumber] = useState(() => initialCache?.dlNumber || "");
  const [rcNumber, setRcNumber] = useState(() => initialCache?.rcNumber || "");

  // Bank & Settlement Details
  const [bankName, setBankName] = useState(() => initialCache?.bankName || "");
  const [accountNumber, setAccountNumber] = useState(() => initialCache?.accountNumber || "");
  const [ifsc, setIfsc] = useState(() => initialCache?.ifsc || "");
  const [accountHolder, setAccountHolder] = useState(() => initialCache?.accountHolder || initialName);
  const [upiId, setUpiId] = useState(() => initialCache?.upiId || "");

  // Identity & KYC Details
  const [aadhaarNumber, setAadhaarNumber] = useState(
    () => initialCache?.aadhaar || (initialCache as any)?.aadhaarNumber || ""
  );
  const [panNumber, setPanNumber] = useState(
    () => initialCache?.pan || (initialCache as any)?.panNumber || ""
  );
  const [dob, setDob] = useState(() => initialCache?.dob || "");

  // Active Segmented Vault Tab ("kyc" | "bank")
  const [activeVaultTab, setActiveVaultTab] = useState<"kyc" | "bank">("kyc");

  // Modals
  const [showEditModal, setShowEditModal] = useState(false);
  const [showIdCardModal, setShowIdCardModal] = useState(false);
  const [showLogoutModal, setShowLogoutModal] = useState(false);
  const [selectedKycDoc, setSelectedKycDoc] = useState<KycDocType | null>(null);
  const [showBankVaultModal, setShowBankVaultModal] = useState(false);
  const [revealBankAccount, setRevealBankAccount] = useState(false);

  // Delete Account States
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [deleteDob, setDeleteDob] = useState("");
  const [deleteError, setDeleteError] = useState("");
  const [deleting, setDeleting] = useState(false);

  const loadProfileData = async () => {
    setLoading(true);
    try {
      const [profileRes, bankRes] = await Promise.allSettled([
        fetchRiderProfile(),
        fetchRiderBank(),
      ]);

      let merged: Partial<RiderProfileDetail> = {};

      if (profileRes.status === "fulfilled" && profileRes.value) {
        const data = profileRes.value;
        setProfile(data);
        merged = { ...merged, ...data };

        const resolvedName =
          data.fullName ||
          data.name ||
          data.verifiedGovernmentName ||
          initialName ||
          data.accountHolder ||
          "";

        if (
          resolvedName &&
          resolvedName !== "Delivery Captain" &&
          resolvedName !== "Delivery Partner"
        ) {
          setFullName(resolvedName);
          merged.fullName = resolvedName;
        }

        const resolvedId = data.riderId || data.id || "";
        if (resolvedId && resolvedId !== "CAP-100101") {
          const formatted = formatCaptainId(resolvedId);
          setRiderId(formatted);
          merged.riderId = formatted;
        }
        const effectiveRiderId = resolvedId || initialRiderId;
        if (effectiveRiderId) {
          void fetchRiderRatingTier(effectiveRiderId)
            .then((rt) => {
              if (rt) {
                setRatingTierProfile(rt);
                if (!rt.isNewRating && typeof rt.rating === "number" && rt.rating > 0) {
                  setRating(rt.rating);
                }
              }
            })
            .catch(() => null);
        }

        if (data.phone) {
          setPhone(data.phone);
          merged.phone = data.phone;
        }
        if (data.email && data.email !== "—") setEmail(data.email);
        if (data.city && data.city !== "—") setCity(data.city);
        if (data.rating !== undefined) setRating(Number(data.rating) || 5.0);
        if (data.totalTrips !== undefined) setTotalTrips(Number(data.totalTrips) || 0);
        if (data.vehicleType) setVehicleType(data.vehicleType);
        if (data.vehicleNumber && data.vehicleNumber !== "—") setVehicleNumber(data.vehicleNumber);
        if (data.dlNumber) setDlNumber(data.dlNumber);
        if (data.rcNumber) setRcNumber(data.rcNumber);
        if (data.aadhaar) setAadhaarNumber(data.aadhaar);
        if (data.pan) setPanNumber(data.pan);
        if (data.dob) setDob(data.dob);

        const realPhoto = resolveRiderPhotoUrl(
          data.profilePhoto || data.photoUrl || data.selfieUrl || data.avatar || data.photo
        );
        if (realPhoto) {
          setProfilePhoto(realPhoto);
          setAvatarFailed(false);
          merged.photoUrl = realPhoto;
          merged.selfieUrl = realPhoto;
          merged.profilePhoto = realPhoto;
          try {
            localStorage.setItem("qp_rider_profile_photo", realPhoto);
          } catch { }
        }
      }

      if (bankRes.status === "fulfilled" && bankRes.value) {
        const bank = bankRes.value;
        if (bank.bankName) setBankName(bank.bankName);
        if (bank.accountNumber) setAccountNumber(bank.accountNumber);
        if (bank.ifsc) setIfsc(bank.ifsc);
        if (bank.accountHolder) setAccountHolder(bank.accountHolder);
        if (bank.upiId) setUpiId(bank.upiId);
        merged = { ...merged, ...bank };
      }

      try {
        localStorage.setItem("qp_rider_profile_cache", JSON.stringify(merged));
      } catch { }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadProfileData();
  }, []);

  const handleCopyId = () => {
    const cleanId = formatCaptainId(riderId);
    if (!cleanId) return;
    navigator.clipboard?.writeText(cleanId).catch(() => { });
    triggerHaptic();
    toast.success(t("Captain ID {id} copied!", { id: cleanId }));
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    triggerHaptic();
    try {
      const profRes = await updateRiderProfile({
        fullName,
        email,
        city,
        vehicleType,
        vehicleNumber,
      });

      const bankRes = await updateRiderBank({
        bankName,
        accountNumber,
        ifsc,
        accountHolder,
        upiId,
      });

      setShowEditModal(false);
      if (profRes?.requiresApproval || bankRes?.requiresApproval) {
        toast.info(
          profRes?.message ||
          bankRes?.message ||
          t("Government-verified details require Admin Approval. Change request submitted!")
        );
      } else {
        toast.success(t("Profile details updated successfully!"));
      }
      await loadProfileData();
    } catch {
      toast.error(t("Failed to update profile. Please try again."));
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmLogout = () => {
    triggerHaptic();
    setShowLogoutModal(false);
    signOut();
    toast.success(t("Logged out successfully. See you soon, Captain!"));
    navigate({ to: "/auth", replace: true });
  };

  const handleDeleteAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!deleteDob) {
      setDeleteError(t("Please enter your Date of Birth (DOB)."));
      return;
    }

    const registeredDob = profile?.dob || dob || "";
    const normalize = (d: string) => {
      const clean = d.replace(/\//g, "-").trim();
      const p = clean.split("-");
      if (p.length === 3 && p[0] && p[1] && p[2]) {
        if (p[0].length === 2 && p[2].length === 4) {
          return `${p[2]}-${p[1].padStart(2, "0")}-${p[0].padStart(2, "0")}`;
        }
        if (p[0].length === 4 && p[1].length <= 2) {
          return `${p[0]}-${p[1].padStart(2, "0")}-${p[2].padStart(2, "0")}`;
        }
      }
      return clean;
    };

    if (registeredDob && normalize(deleteDob) !== normalize(registeredDob)) {
      triggerHaptic(50);
      setDeleteError(t("Incorrect Date of Birth! Please enter your registered Date of Birth."));
      return;
    }

    setDeleting(true);
    setDeleteError("");
    try {
      const res = await deleteRiderAccount(deleteDob);
      if (res?.ok) {
        toast.success(t("Rider account permanently deleted."));
        setShowDeleteModal(false);
        signOut();
        navigate({ to: "/auth", replace: true });
      } else {
        setDeleteError(res?.message || t("Failed to delete account. Please try again."));
      }
    } catch (err: any) {
      const msg = err?.message || err?.detail || t("Failed to delete account. Please verify your DOB.");
      setDeleteError(msg);
      toast.error(msg);
    } finally {
      setDeleting(false);
    }
  };

  const handleDownloadBadge = () => {
    triggerHaptic();
    const displayName = fullName || normalizeDisplayPhone(phone) || "QuickPress Captain";
    const idLabel = riderId ? formatCaptainId(riderId) : "ACTIVE CAPTAIN";
    const plateLabel = vehicleNumber || "Not Registered";
    const cityLabel = city || "QuickPress Hub";
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="720" height="440" viewBox="0 0 720 440">
      <rect width="720" height="440" rx="28" fill="#ffffff" stroke="#e4e4e7" stroke-width="4"/>
      <rect x="0" y="0" width="720" height="84" rx="28" fill="#f0fdf4"/>
      <text x="36" y="52" font-family="sans-serif" font-size="26" font-weight="800" fill="#09090b">QuickPress Captain ID</text>
      <text x="530" y="50" font-family="sans-serif" font-size="16" font-weight="700" fill="#0c831f">VERIFIED PARTNER</text>
      <text x="36" y="150" font-family="sans-serif" font-size="30" font-weight="800" fill="#09090b">${escapeXml(displayName)}</text>
      <text x="36" y="192" font-family="monospace" font-size="20" font-weight="700" fill="#3f3f46">ID: ${escapeXml(idLabel)}</text>
      <text x="36" y="250" font-family="sans-serif" font-size="18" font-weight="600" fill="#71717a">Phone: ${escapeXml(normalizeDisplayPhone(phone) || "—")}</text>
      <text x="36" y="290" font-family="sans-serif" font-size="18" font-weight="600" fill="#71717a">City Hub: ${escapeXml(cityLabel)}</text>
      <text x="36" y="330" font-family="monospace" font-size="18" font-weight="700" fill="#09090b">Vehicle: ${escapeXml(plateLabel)}</text>
      <text x="36" y="395" font-family="sans-serif" font-size="14" font-weight="600" fill="#0c831f">Authorized QuickPress Logistics Courier Badge</text>
    </svg>`;
    try {
      const blob = new Blob([svg], { type: "image/svg+xml;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `QuickPress_Captain_${idLabel.replace(/[^A-Za-z0-9_-]/g, "")}.svg`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch {
      /* ignore blob error */
    }
    toast.success(t("Captain ID Card downloaded!"));
    setShowIdCardModal(false);
  };

  const handleAvatarFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingPhoto(true);
    try {
      const compressedDataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onerror = reject;
        reader.onload = (ev) => {
          const img = new Image();
          img.onerror = reject;
          img.onload = () => {
            const maxDim = 640;
            let w = img.width;
            let h = img.height;
            if (w > maxDim || h > maxDim) {
              const scale = maxDim / Math.max(w, h);
              w = Math.round(w * scale);
              h = Math.round(h * scale);
            }
            const canvas = document.createElement("canvas");
            canvas.width = w;
            canvas.height = h;
            const ctx = canvas.getContext("2d");
            if (!ctx) {
              resolve(String(ev.target?.result || ""));
              return;
            }
            ctx.drawImage(img, 0, 0, w, h);
            resolve(canvas.toDataURL("image/jpeg", 0.85));
          };
          img.src = String(ev.target?.result || "");
        };
        reader.readAsDataURL(file);
      });

      const savedUrl = await uploadRiderProfilePhoto(compressedDataUrl);
      setProfilePhoto(savedUrl);
      setAvatarFailed(false);
      triggerHaptic(30);
      toast.success(t("Profile photo updated!"));
    } catch {
      toast.error(t("Could not update profile photo. Please try again."));
    } finally {
      setUploadingPhoto(false);
      if (e.target) e.target.value = "";
    }
  };

  const displayPhoto = resolveRiderPhotoUrl(
    profilePhoto ||
      profile?.profilePhoto ||
      profile?.photoUrl ||
      profile?.selfieUrl ||
      profile?.avatar ||
      (typeof window !== "undefined" ? localStorage.getItem("qp_rider_profile_photo") : "")
  );

  const avatarInitials = useMemo(() => {
    const clean = (fullName || "").trim();
    if (!clean) return "QP";
    const parts = clean.split(/\s+/);
    if (parts.length >= 2) {
      return `${parts[0]?.[0] || ""}${parts[1]?.[0] || ""}`.toUpperCase();
    }
    return clean.slice(0, 2).toUpperCase();
  }, [fullName]);

  const verifiedDocsCount = useMemo(() => {
    let count = 0;
    if (aadhaarNumber || profile?.aadhaarFront) count += 1;
    if (panNumber || profile?.panCard) count += 1;
    if (dlNumber || profile?.dlFront) count += 1;
    if (rcNumber || vehicleNumber || profile?.rcFront) count += 1;
    return count;
  }, [aadhaarNumber, panNumber, dlNumber, rcNumber, vehicleNumber, profile]);

  const isVerifiedAccount = profile ? Boolean(profile.isVerified) : Boolean(session?.isVerified);

  return (
    <div
      className="relative flex flex-col w-full min-h-[100dvh] max-w-md mx-auto bg-white text-zinc-950 select-none font-sans"
      style={{ paddingBottom: "max(env(safe-area-inset-bottom, 0px) + 84px, 100px)" }}
      suppressHydrationWarning
    >
      {/* 1. Sticky Pure White Header */}
      <header
        className="sticky top-0 z-30 flex items-center justify-between bg-white px-4 pb-3 border-b border-zinc-100 shrink-0"
        style={{ paddingTop: "max(calc(env(safe-area-inset-top, 0px) + 12px), 48px)" }}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={() => {
              triggerHaptic(20);
              if (typeof window !== "undefined" && window.history.length > 1) {
                window.history.back();
              } else {
                navigate({ to: "/dashboard" });
              }
            }}
            className="size-9 rounded-xl border border-zinc-200 bg-white text-zinc-900 hover:bg-zinc-50 flex items-center justify-center active:scale-95 transition-all cursor-pointer shrink-0"
            aria-label={t("Back to Dashboard")}
          >
            <ArrowLeft className="size-4.5 stroke-[2.2]" />
          </button>
          <div className="min-w-0">
            <h1 className="text-[17px] font-extrabold tracking-tight text-zinc-950 leading-tight truncate">
              {t("nav.profile", "Captain Profile")}
            </h1>
            <p className="text-[11px] font-semibold text-zinc-500 truncate" suppressHydrationWarning>
              {fullName ? fullName : phone ? normalizeDisplayPhone(phone) : t("Verified Partner")}
              {riderId ? ` · ${riderId}` : ""}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => {
              triggerHaptic(20);
              setShowIdCardModal(true);
            }}
            className="flex items-center gap-1.5 px-3 py-1.5 h-9 bg-white hover:bg-zinc-50 text-zinc-950 font-extrabold text-xs rounded-xl border border-zinc-200 active:scale-95 transition-all cursor-pointer"
            title={t("Digital Captain ID")}
          >
            <QrCode className="size-3.5 text-zinc-800" />
            <span>{t("ID Card")}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              triggerHaptic(20);
              setShowEditModal(true);
            }}
            className="size-9 rounded-xl border border-zinc-200 bg-white text-zinc-900 hover:bg-zinc-50 flex items-center justify-center active:scale-95 transition-all cursor-pointer"
            title={t("Edit Profile Details")}
            aria-label={t("Edit Profile Details")}
          >
            <Edit2 className="size-4" />
          </button>
        </div>
      </header>

      {/* 2. Scrollable Clean White Body */}
      <div className="space-y-3.5 px-4 pt-4 bg-white">
        {/* Clean White Identity Card */}
        <section className="rounded-3xl border border-zinc-200 bg-white p-4 shadow-2xs space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3.5 min-w-0">
              <div className="relative shrink-0">
                <input
                  ref={photoInputRef}
                  type="file"
                  accept="image/*"
                  capture="user"
                  className="hidden"
                  onChange={handleAvatarFileChange}
                />
                <div className="flex size-16 shrink-0 items-center justify-center rounded-2xl bg-zinc-50 text-zinc-950 font-extrabold text-xl overflow-hidden border border-emerald-200">
                  {!avatarFailed && displayPhoto ? (
                    <img
                      src={displayPhoto}
                      alt={fullName || t("Captain")}
                      className="size-full object-cover"
                      onError={() => setAvatarFailed(true)}
                    />
                  ) : (
                    <span>{avatarInitials}</span>
                  )}
                </div>
                <button
                  type="button"
                  disabled={uploadingPhoto}
                  onClick={() => photoInputRef.current?.click()}
                  aria-label={t("Update Captain Photo")}
                  title={t("Update Captain Photo")}
                  className="absolute -bottom-1 -right-1 flex size-6 items-center justify-center rounded-full bg-[#0C0C0C] text-white border-2 border-white shadow-xs cursor-pointer active:scale-95 transition"
                >
                  {uploadingPhoto ? (
                    <Loader2 className="size-3 animate-spin" />
                  ) : (
                    <Camera className="size-3" />
                  )}
                </button>
              </div>

              <div className="min-w-0">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <h2 className="truncate text-[16.5px] font-extrabold tracking-tight text-zinc-950" suppressHydrationWarning>
                    {fullName || (phone ? normalizeDisplayPhone(phone) : t("Captain"))}
                  </h2>
                  <span
                    className={`text-[10px] font-extrabold px-2 py-0.5 rounded-full border ${isVerifiedAccount
                      ? "text-[#0c831f] bg-emerald-50 border-emerald-200"
                      : "text-amber-800 bg-amber-50 border-amber-200"
                      }`}
                  >
                    {isVerifiedAccount ? t("Verified") : t("Pending")}
                  </span>
                </div>
                <p className="text-xs font-semibold text-zinc-500 mt-0.5" suppressHydrationWarning>
                  {phone ? normalizeDisplayPhone(phone) : t("Verified Partner")}
                </p>
                <div className="mt-1.5 flex items-center gap-2" suppressHydrationWarning>
                  <button
                    type="button"
                    onClick={handleCopyId}
                    disabled={!riderId}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-zinc-50 hover:bg-zinc-100 px-2 py-0.5 text-[10.5px] font-bold text-zinc-700 active:scale-95 transition-all cursor-pointer"
                    title={t("Copy Captain ID")}
                    aria-label={t("Copy Captain ID")}
                  >
                    <span>{riderId ? `${t("ID")}: ${formatCaptainId(riderId)}` : t("Active Captain")}</span>
                    {riderId ? <Copy className="size-2.5 text-zinc-500" /> : null}
                  </button>
                </div>
              </div>
            </div>

            <span
              className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-1 text-xs font-extrabold shrink-0 tabular-nums ${ratingTierProfile?.isNewRating || (!rating && !ratingTierProfile)
                ? "border-slate-200 bg-slate-50 text-slate-700"
                : (ratingTierProfile?.rating ?? rating) >= 4.5
                  ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                  : (ratingTierProfile?.rating ?? rating) >= 4.0
                    ? "border-lime-200 bg-lime-50 text-lime-800"
                    : "border-amber-200 bg-amber-50 text-amber-800"
                }`}
            >
              <Star className="size-3 fill-current" />
              <span>
                {ratingTierProfile?.isNewRating
                  ? t("New")
                  : rating > 0
                    ? Number(rating).toFixed(1)
                    : t("New")}
              </span>
            </span>
          </div>

          {/* 3-Pillar Summary Strip */}
          <div className="grid grid-cols-3 gap-2 rounded-2xl bg-zinc-50 border border-zinc-100 p-2.5 text-center">
            <div className="py-0.5">
              <p className="text-[10px] font-bold text-zinc-500 uppercase tracking-wider">
                {t("profile.totalTrips", "Total Trips")}
              </p>
              <p className="text-sm font-extrabold text-zinc-950 mt-0.5 tabular-nums">
                {Number(totalTrips || 0)}
              </p>
            </div>
            <div className="py-0.5 border-x border-zinc-200/80 px-1">
              <p className="text-[10px] font-bold text-zinc-500 uppercase tracking-wider">
                {t("profile.cityHub", "City Hub")}
              </p>
              <p className="text-sm font-extrabold text-zinc-950 mt-0.5 truncate">
                {city || "Kasganj"}
              </p>
            </div>
            <div className="py-0.5">
              <p className="text-[10px] font-bold text-zinc-500 uppercase tracking-wider">
                {t("Vehicle")}
              </p>
              <p className="text-sm font-extrabold text-zinc-950 mt-0.5 truncate">
                {t(vehicleType || "Bike")}
              </p>
            </div>
          </div>
        </section>

        {/* Pending Change Request Alert (Requires Admin Approval) */}
        {(profile?.pendingChangeRequest || profile?.pendingBankChangeRequest) && (
          <div className="rounded-2xl border border-amber-200 bg-amber-50/70 p-3.5 text-xs text-amber-950 flex items-start gap-3">
            <Hourglass className="size-4.5 text-amber-700 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <p className="font-extrabold text-amber-950">{t("Change Request Pending Admin Review")}</p>
              <p className="text-[11px] text-amber-800 leading-relaxed">
                {t("Your request to change government-verified KYC or Bank details is currently waiting for Admin approval. Existing active details remain valid until approved.")}
              </p>
            </div>
          </div>
        )}

        {/* Zomato Rating Tier & Quality Perks Card */}
        {ratingTierProfile && (
          <section className="rounded-2xl border border-zinc-200 bg-white p-3.5 shadow-2xs space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <span
                  className={`inline-flex items-center gap-1 rounded-lg px-2 py-0.5 text-[11px] font-extrabold ${ratingTierProfile.holdWave0
                    ? "bg-rose-50 text-rose-700 border border-rose-200"
                    : ratingTierProfile.perTripBonus > 0
                      ? "bg-emerald-50 text-emerald-800 border border-emerald-200"
                      : "bg-slate-100 text-slate-700 border border-slate-200"
                    }`}
                >
                  <ShieldCheck className="size-3.5" />
                  <span>{ratingTierProfile.ratingTier}</span>
                </span>
                <span className="text-[11px] font-semibold text-zinc-500 truncate">
                  {ratingTierProfile.reviewsCount > 0
                    ? `${ratingTierProfile.reviewsCount} ${t("verified ratings")}`
                    : t("Under 5 ratings yet")}
                </span>
              </div>
              {ratingTierProfile.perTripBonus > 0 ? (
                <span className="font-mono text-xs font-extrabold text-emerald-700 shrink-0">
                  +₹{ratingTierProfile.perTripBonus}/{t("trip")}
                </span>
              ) : null}
            </div>

            {(ratingTierProfile.perks?.length ?? 0) > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {ratingTierProfile.perks.map((perk) => (
                  <span
                    key={perk}
                    className="rounded-lg bg-zinc-50 border border-zinc-200/80 px-2 py-0.5 text-[10.5px] font-semibold text-zinc-700"
                  >
                    {perk}
                  </span>
                ))}
              </div>
            )}

            {(ratingTierProfile.topTags?.length ?? 0) > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-zinc-100">
                <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-400">
                  {t("Top Tags")}:
                </span>
                {ratingTierProfile.topTags.map((tag) => (
                  <span
                    key={tag}
                    className="rounded-full bg-emerald-50/70 border border-emerald-200/70 px-2 py-0.5 text-[10px] font-bold text-emerald-800"
                  >
                    {tag}
                  </span>
                ))}
              </div>
            )}
          </section>
        )}

        {/* 2-Card Snapshot Row: Vehicle Plate & Payout Account */}
        <section className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={() => {
              triggerHaptic(15);
              setActiveVaultTab("kyc");
              setSelectedKycDoc("rc");
            }}
            className="rounded-2xl border border-zinc-200 bg-white p-3 text-left hover:border-zinc-300 active:scale-[0.98] transition-all cursor-pointer"
          >
            <p className="text-[10px] font-extrabold uppercase tracking-wider text-zinc-700">
              {t("Vehicle Plate")}
            </p>
            <p className="mt-1 text-xs font-mono font-extrabold text-zinc-950 truncate">
              {vehicleNumber || t("Not Registered")}
            </p>
            <p className="mt-0.5 text-[10.5px] font-extrabold text-[#0c831f]">
              {dlNumber || rcNumber ? t("Tap to view numbers") : t("Manage Docs")}
            </p>
          </button>

          <button
            type="button"
            onClick={() => {
              triggerHaptic(15);
              setActiveVaultTab("bank");
              setRevealBankAccount(false);
              setShowBankVaultModal(true);
            }}
            className="rounded-2xl border border-zinc-200 bg-white p-3 text-left hover:border-zinc-300 active:scale-[0.98] transition-all cursor-pointer"
          >
            <p className="text-[10px] font-extrabold uppercase tracking-wider text-zinc-700">
              {t("Payout Account")}
            </p>
            <p className="mt-1 text-xs font-extrabold text-zinc-950 truncate">
              {bankName
                ? `${bankName}${accountNumber ? ` ••${accountNumber.slice(-4)}` : ""}`
                : t("Not Linked")}
            </p>
            <p className="mt-0.5 text-[10.5px] font-extrabold text-[#0c831f]">
              {accountNumber ? t("Tap to view numbers") : t("Add Bank Account")}
            </p>
          </button>
        </section>

        {/* Segmented Switcher (KYC & Docs | Bank Vault) — Recent Trips Removed */}
        <div className="grid grid-cols-2 rounded-2xl border border-zinc-200 bg-zinc-50 p-1">
          <button
            type="button"
            onClick={() => {
              triggerHaptic(15);
              setActiveVaultTab("kyc");
            }}
            className={`rounded-xl py-2 text-xs font-extrabold transition-all cursor-pointer ${activeVaultTab === "kyc"
              ? "bg-white text-zinc-950 shadow-2xs"
              : "text-zinc-500 hover:text-zinc-800"
              }`}
          >
            {t("KYC & Docs")}
          </button>
          <button
            type="button"
            onClick={() => {
              triggerHaptic(15);
              setActiveVaultTab("bank");
            }}
            className={`rounded-xl py-2 text-xs font-extrabold transition-all cursor-pointer ${activeVaultTab === "bank"
              ? "bg-white text-zinc-950 shadow-2xs"
              : "text-zinc-500 hover:text-zinc-800"
              }`}
          >
            {t("Bank Vault")}
          </button>
        </div>

        {/* Vault Content */}
        {activeVaultTab === "kyc" ? (
          <section className="rounded-2xl border border-zinc-200 bg-white p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-[13px] font-extrabold text-zinc-950">
                {t("Verified Document Vault")}
              </h3>
              <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[10px] font-extrabold text-[#0c831f] tabular-nums">
                {verifiedDocsCount} / 4 {t("Verified")}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => {
                  triggerHaptic();
                  setSelectedKycDoc("aadhaar");
                }}
                className="rounded-2xl border border-zinc-200 bg-white hover:bg-zinc-50 p-3 text-left active:scale-[0.98] transition-all cursor-pointer"
              >
                <div className="flex items-center justify-between text-zinc-400">
                  <span className="text-[11px] font-extrabold text-zinc-950">{t("Aadhaar Card")}</span>
                  <Eye className="size-3.5" />
                </div>
                <p className="mt-1.5 text-[11px] font-mono font-bold text-zinc-500 truncate">
                  {aadhaarNumber
                    ? String(aadhaarNumber).includes("•") || String(aadhaarNumber).includes("X")
                      ? aadhaarNumber
                      : `•••• •••• ${String(aadhaarNumber).slice(-4)}`
                    : t("Tap to view")}
                </p>
                <p className="mt-1 text-[10px] font-bold text-[#0c831f]">
                  {aadhaarNumber || profile?.aadhaarFront ? t("Verified") : t("View Record")}
                </p>
              </button>

              <button
                type="button"
                onClick={() => {
                  triggerHaptic();
                  setSelectedKycDoc("pan");
                }}
                className="rounded-2xl border border-zinc-200 bg-white hover:bg-zinc-50 p-3 text-left active:scale-[0.98] transition-all cursor-pointer"
              >
                <div className="flex items-center justify-between text-zinc-400">
                  <span className="text-[11px] font-extrabold text-zinc-950">{t("PAN Card")}</span>
                  <Eye className="size-3.5" />
                </div>
                <p className="mt-1.5 text-[11px] font-mono font-bold text-zinc-500 truncate">
                  {panNumber
                    ? `${String(panNumber).slice(0, 2)}••••${String(panNumber).slice(-2)}`
                    : t("Tap to view")}
                </p>
                <p className="mt-1 text-[10px] font-bold text-[#0c831f]">
                  {panNumber || profile?.panCard ? t("Verified") : t("View Record")}
                </p>
              </button>

              <button
                type="button"
                onClick={() => {
                  triggerHaptic();
                  setSelectedKycDoc("dl");
                }}
                className="rounded-2xl border border-zinc-200 bg-white hover:bg-zinc-50 p-3 text-left active:scale-[0.98] transition-all cursor-pointer"
              >
                <div className="flex items-center justify-between text-zinc-400">
                  <span className="text-[11px] font-extrabold text-zinc-950">{t("Driving License")}</span>
                  <Eye className="size-3.5" />
                </div>
                <p className="mt-1.5 text-[11px] font-mono font-bold text-zinc-500 truncate">
                  {dlNumber ? `${dlNumber.slice(0, 6)}••••` : t("Not Registered")}
                </p>
                <p className="mt-1 text-[10px] font-bold text-[#0c831f]">
                  {dlNumber || profile?.dlFront ? t("Verified") : t("View Record")}
                </p>
              </button>

              <button
                type="button"
                onClick={() => {
                  triggerHaptic();
                  setSelectedKycDoc("rc");
                }}
                className="rounded-2xl border border-zinc-200 bg-white hover:bg-zinc-50 p-3 text-left active:scale-[0.98] transition-all cursor-pointer"
              >
                <div className="flex items-center justify-between text-zinc-400">
                  <span className="text-[11px] font-extrabold text-zinc-950">{t("RC Certificate")}</span>
                  <Eye className="size-3.5" />
                </div>
                <p className="mt-1.5 text-[11px] font-mono font-bold text-zinc-500 truncate">
                  {rcNumber
                    ? `${rcNumber.slice(0, 6)}••••`
                    : vehicleNumber
                      ? `${vehicleNumber.slice(0, 6)}••••`
                      : t("Not Registered")}
                </p>
                <p className="mt-1 text-[10px] font-bold text-[#0c831f]">
                  {rcNumber || vehicleNumber || profile?.rcFront ? t("Registered") : t("View Record")}
                </p>
              </button>
            </div>
          </section>
        ) : (
          <section className="rounded-2xl border border-zinc-200 bg-white p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-[13px] font-extrabold text-zinc-950">
                {t("Bank Vault Numbers")}
              </h3>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic(15);
                    setRevealBankAccount(false);
                    setShowBankVaultModal(true);
                  }}
                  className="text-xs font-extrabold text-zinc-950 bg-zinc-100 hover:bg-zinc-200 px-2.5 py-1 rounded-lg cursor-pointer"
                >
                  {t("Open Vault")}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic(20);
                    setShowEditModal(true);
                  }}
                  className="text-xs font-extrabold text-[#0c831f] hover:underline active:scale-95 cursor-pointer"
                >
                  {t("Update")}
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-2">
              <button
                type="button"
                onClick={() => {
                  triggerHaptic(15);
                  setRevealBankAccount(false);
                  setShowBankVaultModal(true);
                }}
                className="w-full rounded-2xl border border-zinc-200 bg-[#F9FAFC] hover:bg-zinc-50 p-3.5 text-left active:scale-[0.99] transition cursor-pointer space-y-2.5"
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-extrabold text-zinc-950">
                    {bankName || t("Linked Settlement Bank")}
                  </span>
                  <span className="inline-flex items-center gap-1 text-[11px] font-extrabold text-[#0c831f]">
                    <Eye className="size-3.5" />
                    <span>{t("Tap to view numbers")}</span>
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-2 text-xs pt-1 border-t border-zinc-200/70">
                  <div>
                    <p className="text-[10px] font-extrabold uppercase text-zinc-700">{t("Account No.")}</p>
                    <p className="font-mono font-extrabold text-zinc-950 mt-0.5 truncate">
                      {accountNumber ? `•••• •••• ${accountNumber.slice(-4)}` : t("Not Added")}
                    </p>
                  </div>
                  <div>
                    <p className="text-[10px] font-extrabold uppercase text-zinc-700">{t("IFSC Code")}</p>
                    <p className="font-mono font-extrabold text-zinc-950 mt-0.5 truncate">
                      {ifsc || "—"}
                    </p>
                  </div>
                </div>

                {upiId ? (
                  <div className="pt-1 border-t border-zinc-200/70 flex items-center justify-between text-xs">
                    <span className="text-zinc-700 font-bold">{t("UPI ID")}</span>
                    <span className="font-mono font-extrabold text-zinc-950 truncate">{upiId}</span>
                  </div>
                ) : null}
              </button>
            </div>
          </section>
        )}

        {/* Logout & Delete Account Controls */}
        <section className="pt-1 pb-2 space-y-2.5">
          <button
            type="button"
            onClick={() => {
              triggerHaptic(20);
              setShowLogoutModal(true);
            }}
            className="w-full flex items-center justify-center gap-2 py-3 rounded-2xl border border-zinc-200 bg-white hover:bg-zinc-50 text-zinc-950 font-extrabold text-xs active:scale-[0.98] transition-all cursor-pointer"
          >
            <LogOut className="size-4 text-zinc-800" />
            <span>{t("Log Out of QuickPress Captain")}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              triggerHaptic(20);
              setDeleteDob("");
              setDeleteError("");
              setShowDeleteModal(true);
            }}
            className="w-full flex items-center justify-center gap-2 py-3 bg-[#FFF1F2] hover:bg-[#FFE4E6] text-[#E11D48] font-extrabold text-xs rounded-2xl border border-[#FECDD3] active:scale-[0.98] transition-all cursor-pointer"
          >
            <Trash2 className="size-4 text-[#E11D48]" />
            <span>{t("Delete Rider Account")}</span>
          </button>
        </section>
      </div>

      {/* MODAL 1: EDIT PROFILE & SETTLEMENT DETAILS */}
      {showEditModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-200">
          <div className="w-full max-w-md bg-white rounded-3xl p-5 shadow-2xl space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-2 border-b border-zinc-100">
              <h3 className="text-base font-extrabold text-zinc-950">
                {t("Update Profile & Settlement")}
              </h3>
              <button
                type="button"
                onClick={() => setShowEditModal(false)}
                className="size-8 flex items-center justify-center rounded-full hover:bg-zinc-100 text-zinc-500 cursor-pointer"
                aria-label={t("Close")}
              >
                <X className="size-5" />
              </button>
            </div>

            <div className="p-3 bg-blue-50/80 border border-blue-200 rounded-2xl flex items-start gap-2.5 text-xs text-blue-950">
              <ShieldCheck className="size-4 text-blue-600 shrink-0 mt-0.5" />
              <div>
                <p className="font-extrabold text-blue-950">{t("Government-Verified Account")}</p>
                <p className="text-[11px] text-blue-800 leading-tight mt-0.5">
                  {t("Name, Vehicle Plate & Bank Details are linked to verified KYC records. Any changes will be submitted for QuickPress Admin Approval.")}
                </p>
              </div>
            </div>

            <form onSubmit={handleSaveProfile} className="space-y-3 text-xs">
              <div>
                <label className="font-bold text-zinc-700 block mb-1">{t("Captain Full Name")}</label>
                <input
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className="w-full p-2.5 bg-zinc-50 border border-zinc-200 rounded-xl font-bold text-zinc-900 focus:bg-white focus:outline-none focus:border-zinc-950"
                />
              </div>

              <div>
                <label className="font-bold text-zinc-700 block mb-1">{t("Email Address")}</label>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full p-2.5 bg-zinc-50 border border-zinc-200 rounded-xl font-bold text-zinc-900 focus:bg-white focus:outline-none focus:border-zinc-950"
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="font-bold text-zinc-700 block mb-1">{t("Service City Hub")}</label>
                  <input
                    type="text"
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    className="w-full p-2.5 bg-zinc-50 border border-zinc-200 rounded-xl font-bold text-zinc-900 focus:bg-white focus:outline-none focus:border-zinc-950"
                  />
                </div>

                <div>
                  <label className="font-bold text-zinc-700 block mb-1">{t("Vehicle Type")}</label>
                  <input
                    type="text"
                    value={vehicleType}
                    onChange={(e) => setVehicleType(e.target.value)}
                    className="w-full p-2.5 bg-zinc-50 border border-zinc-200 rounded-xl font-bold text-zinc-900 focus:bg-white focus:outline-none focus:border-zinc-950"
                  />
                </div>
              </div>

              <div>
                <label className="font-bold text-zinc-700 block mb-1">{t("Vehicle Plate Number")}</label>
                <input
                  type="text"
                  value={vehicleNumber}
                  onChange={(e) => setVehicleNumber(e.target.value.toUpperCase())}
                  className="w-full p-2.5 bg-zinc-50 border border-zinc-200 rounded-xl font-mono font-bold text-zinc-900 focus:bg-white focus:outline-none focus:border-zinc-950"
                />
              </div>

              <div className="border-t border-zinc-200 pt-3">
                <h4 className="font-extrabold text-zinc-900 text-[11px] uppercase tracking-wider mb-2">
                  {t("Payout Bank Details")}
                </h4>

                <div className="space-y-2.5">
                  <div>
                    <label className="font-bold text-zinc-700 block mb-1">{t("Account Holder Name")}</label>
                    <input
                      type="text"
                      value={accountHolder}
                      onChange={(e) => setAccountHolder(e.target.value)}
                      className="w-full p-2.5 bg-zinc-50 border border-zinc-200 rounded-xl font-bold text-zinc-900 focus:bg-white focus:outline-none focus:border-zinc-950"
                    />
                  </div>

                  <div>
                    <label className="font-bold text-zinc-700 block mb-1">{t("Bank Name")}</label>
                    <input
                      type="text"
                      value={bankName}
                      onChange={(e) => setBankName(e.target.value)}
                      className="w-full p-2.5 bg-zinc-50 border border-zinc-200 rounded-xl font-bold text-zinc-900 focus:bg-white focus:outline-none focus:border-zinc-950"
                    />
                  </div>

                  <div>
                    <label className="font-bold text-zinc-700 block mb-1">{t("Bank Account Number")}</label>
                    <input
                      type="text"
                      value={accountNumber}
                      onChange={(e) => setAccountNumber(e.target.value)}
                      className="w-full p-2.5 bg-zinc-50 border border-zinc-200 rounded-xl font-mono font-bold text-zinc-900 focus:bg-white focus:outline-none focus:border-zinc-950"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="font-bold text-zinc-700 block mb-1">{t("Bank IFSC Code")}</label>
                      <input
                        type="text"
                        value={ifsc}
                        onChange={(e) => setIfsc(e.target.value.toUpperCase())}
                        className="w-full p-2.5 bg-zinc-50 border border-zinc-200 rounded-xl font-mono font-bold text-zinc-900 focus:bg-white focus:outline-none focus:border-zinc-950"
                      />
                    </div>
                    <div>
                      <label className="font-bold text-zinc-700 block mb-1">{t("UPI ID (Optional)")}</label>
                      <input
                        type="text"
                        value={upiId}
                        onChange={(e) => setUpiId(e.target.value)}
                        placeholder="name@upi"
                        className="w-full p-2.5 bg-zinc-50 border border-zinc-200 rounded-xl font-mono font-bold text-zinc-900 focus:bg-white focus:outline-none focus:border-zinc-950"
                      />
                    </div>
                  </div>
                </div>
              </div>

              <div className="flex gap-2 pt-3">
                <button
                  type="button"
                  onClick={() => setShowEditModal(false)}
                  className="flex-1 py-3 bg-zinc-100 hover:bg-zinc-200 text-zinc-800 font-bold rounded-xl cursor-pointer"
                >
                  {t("common.cancel", "Cancel")}
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="flex-1 py-3 bg-[#0c831f] hover:bg-[#096b19] text-white font-extrabold rounded-xl flex items-center justify-center gap-1.5 active:scale-98 cursor-pointer disabled:opacity-60"
                >
                  <Save className="size-4" />
                  <span>{saving ? t("Saving...") : t("Save Changes")}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 2: OFFICIAL DIGITAL ID CARD MODAL */}
      {showIdCardModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-200">
          <div className="w-full max-w-sm bg-white rounded-3xl overflow-hidden shadow-2xl animate-in zoom-in-95 duration-200 border border-zinc-200">
            <div className="bg-white p-4 text-zinc-950 flex items-center justify-between border-b border-zinc-100">
              <div className="flex items-center gap-2">
                <span className="font-extrabold tracking-tight text-base text-zinc-950">
                  {t("app.name", "QuickPress")}
                </span>
                <span className="text-[10px] font-extrabold px-2 py-0.5 bg-emerald-50 text-[#0c831f] border border-emerald-200 rounded-full">
                  {t("Captain ID")}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setShowIdCardModal(false)}
                className="size-8 flex items-center justify-center rounded-full bg-zinc-100 hover:bg-zinc-200 text-zinc-600 cursor-pointer"
                aria-label={t("Close")}
              >
                <X className="size-4" />
              </button>
            </div>

            <div className="p-5 text-center space-y-3.5 bg-white">
              <div className="size-20 rounded-2xl overflow-hidden bg-zinc-100 border-2 border-emerald-200 mx-auto flex items-center justify-center text-zinc-950 font-extrabold text-2xl">
                {!avatarFailed && displayPhoto ? (
                  <img
                    src={displayPhoto}
                    alt={fullName}
                    className="size-full object-cover"
                    onError={() => setAvatarFailed(true)}
                  />
                ) : (
                  <span>{avatarInitials}</span>
                )}
              </div>

              <div>
                <h3 className="text-lg font-extrabold text-zinc-950">{fullName || t("Captain")}</h3>
                <p className="text-xs font-mono font-bold text-zinc-600 mt-0.5">
                  {t("ID")}: {riderId ? formatCaptainId(riderId) : t("Active Captain")}
                </p>
                <p className="text-[11px] font-bold text-[#0c831f] bg-emerald-50 border border-emerald-200 inline-block px-3 py-0.5 rounded-full mt-1.5">
                  {t("Verified QuickPress Captain")}
                </p>
              </div>

              <div className="p-3.5 bg-zinc-50 border border-zinc-200/80 rounded-2xl text-left space-y-2 text-xs">
                <div className="flex justify-between items-center">
                  <span className="text-zinc-500 font-medium">{t("Vehicle:")}</span>
                  <span className="font-mono font-extrabold text-zinc-950">
                    {vehicleNumber || t("Not Registered")}
                  </span>
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-zinc-500 font-medium">{t("City Hub:")}</span>
                  <span className="font-extrabold text-zinc-950">{city || "Kasganj"}</span>
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-zinc-500 font-medium">{t("Duty Status:")}</span>
                  <span className={`font-bold ${isOnline ? "text-[#0c831f]" : "text-zinc-600"}`}>
                    {isOnline ? t("Active Duty Captain") : t("Standby / Verified")}
                  </span>
                </div>
              </div>

              <div className="p-3 bg-zinc-50 rounded-2xl border border-dashed border-zinc-300 flex items-center justify-center gap-3">
                <QrCode className="size-10 text-zinc-900 shrink-0" />
                <div className="text-left text-[10px] text-zinc-500">
                  <p className="font-extrabold text-zinc-950">{t("Authorized Courier Badge")}</p>
                  <p className="leading-tight mt-0.5">
                    {t("Scan to verify captain identity with QuickPress Logistics.")}
                  </p>
                </div>
              </div>

              <div className="flex gap-2 pt-1">
                <button
                  type="button"
                  onClick={handleDownloadBadge}
                  className="flex-1 py-3 bg-[#0c831f] hover:bg-[#096b19] text-white font-extrabold text-xs rounded-xl flex items-center justify-center gap-2 active:scale-98 transition-all cursor-pointer"
                >
                  <Download className="size-4" />
                  <span>{t("Download Digital Badge")}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowIdCardModal(false)}
                  className="px-4 py-3 bg-zinc-100 hover:bg-zinc-200 text-zinc-800 font-bold text-xs rounded-xl active:scale-98 transition-all cursor-pointer border border-zinc-200"
                >
                  {t("Close")}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 3: LOGOUT CONFIRMATION */}
      {showLogoutModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-200">
          <div className="w-full max-w-sm bg-white rounded-3xl p-5 shadow-2xl space-y-4 text-center">
            <div className="size-14 rounded-full bg-rose-50 border border-rose-200 text-rose-600 flex items-center justify-center mx-auto">
              <LogOut className="size-6" />
            </div>

            <div>
              <h3 className="text-base font-extrabold text-zinc-950">{t("Log Out Captain Account?")}</h3>
              <p className="text-xs text-zinc-500 mt-1">
                {t("You will stop receiving live delivery dispatches until you sign back in.")}
              </p>
            </div>

            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setShowLogoutModal(false)}
                className="flex-1 py-3 bg-zinc-100 font-bold text-xs rounded-xl text-zinc-800 hover:bg-zinc-200 cursor-pointer"
              >
                {t("common.cancel", "Cancel")}
              </button>
              <button
                type="button"
                onClick={handleConfirmLogout}
                className="flex-1 py-3 bg-rose-600 hover:bg-rose-700 text-white font-extrabold text-xs rounded-xl active:scale-98 transition-all cursor-pointer"
              >
                {t("Yes, Log Out")}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 4: KYC DOCUMENT VIEWER (NUMBERS ONLY — ZERO IMAGES) */}
      <CaptainKycDocModal
        isOpen={Boolean(selectedKycDoc)}
        initialDoc={selectedKycDoc || "aadhaar"}
        onClose={() => setSelectedKycDoc(null)}
        profile={profile}
        fullName={fullName}
        displayPhoto={displayPhoto}
        phone={phone}
        city={city}
        vehicleNumber={vehicleNumber}
        dlNumber={dlNumber}
        rcNumber={rcNumber}
        aadhaarNumber={aadhaarNumber}
        panNumber={panNumber}
      />

      {/* MODAL 4B: BANK VAULT NUMBERS VIEWER (NO IMAGES) */}
      {showBankVaultModal && (
        <div
          onClick={() => setShowBankVaultModal(false)}
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-200"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-white rounded-t-3xl sm:rounded-3xl overflow-hidden shadow-2xl border border-zinc-200"
          >
            <div className="px-5 py-4 border-b border-zinc-200 flex items-center justify-between bg-white">
              <div className="flex items-center gap-2.5">
                <div className="size-9 rounded-xl bg-emerald-50 border border-emerald-200 text-[#048A4C] flex items-center justify-center">
                  <Landmark className="size-5" />
                </div>
                <div>
                  <h3 className="text-sm font-extrabold text-zinc-950">{t("Bank Vault Details")}</h3>
                  <p className="text-[11px] font-bold text-zinc-700">{t("Verified payout account numbers")}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowBankVaultModal(false)}
                className="size-8 rounded-full bg-zinc-100 hover:bg-zinc-200 flex items-center justify-center text-zinc-900 cursor-pointer"
                aria-label={t("Close")}
              >
                <X className="size-4" />
              </button>
            </div>

            <div className="p-5 space-y-3.5 bg-white">
              <div className="rounded-2xl border border-[#DDE5ED] bg-[#F9FAFC] p-4 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-extrabold uppercase tracking-wider text-zinc-800">
                    {t("Account Number")}
                  </span>
                  {accountNumber ? (
                    <button
                      type="button"
                      onClick={() => setRevealBankAccount((prev) => !prev)}
                      className="inline-flex items-center gap-1 text-[11px] font-extrabold text-[#048A4C] cursor-pointer"
                    >
                      {revealBankAccount ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
                      <span>{revealBankAccount ? t("Hide") : t("Show Full")}</span>
                    </button>
                  ) : null}
                </div>
                <div className="flex items-center justify-between gap-2">
                  <p className="font-mono text-lg font-extrabold text-zinc-950 tracking-wide">
                    {accountNumber
                      ? revealBankAccount
                        ? accountNumber
                        : `•••• •••• ${accountNumber.slice(-4)}`
                      : t("Not Added")}
                  </p>
                  {accountNumber ? (
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard?.writeText(accountNumber).catch(() => {});
                        triggerHaptic(20);
                        toast.success(t("Account Number copied!"));
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-white border border-[#DDE5ED] text-xs font-extrabold text-zinc-950 cursor-pointer shrink-0"
                    >
                      <Copy className="size-3.5" />
                      <span>{t("Copy")}</span>
                    </button>
                  ) : null}
                </div>
              </div>

              <div className="rounded-2xl border border-[#DDE5ED] bg-white divide-y divide-zinc-100 px-3.5 text-xs">
                <div className="py-3 flex items-center justify-between gap-3">
                  <span className="font-bold text-zinc-700">{t("Account Holder")}</span>
                  <span className="font-extrabold text-zinc-950 truncate">{accountHolder || fullName || "—"}</span>
                </div>
                <div className="py-3 flex items-center justify-between gap-3">
                  <span className="font-bold text-zinc-700">{t("Bank Name")}</span>
                  <span className="font-extrabold text-zinc-950 truncate">{bankName || t("Not Linked")}</span>
                </div>
                <div className="py-3 flex items-center justify-between gap-3">
                  <span className="font-bold text-zinc-700">{t("IFSC Code")}</span>
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-extrabold text-zinc-950">{ifsc || "—"}</span>
                    {ifsc ? (
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard?.writeText(ifsc).catch(() => {});
                          triggerHaptic(20);
                          toast.success(t("IFSC Code copied!"));
                        }}
                        className="text-[#048A4C] font-extrabold cursor-pointer"
                        aria-label={t("Copy IFSC")}
                      >
                        <Copy className="size-3.5" />
                      </button>
                    ) : null}
                  </div>
                </div>
                {upiId ? (
                  <div className="py-3 flex items-center justify-between gap-3">
                    <span className="font-bold text-zinc-700">{t("UPI ID")}</span>
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="font-mono font-extrabold text-zinc-950 truncate">{upiId}</span>
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard?.writeText(upiId).catch(() => {});
                          triggerHaptic(20);
                          toast.success(t("UPI ID copied!"));
                        }}
                        className="text-[#048A4C] font-extrabold cursor-pointer shrink-0"
                        aria-label={t("Copy UPI")}
                      >
                        <Copy className="size-3.5" />
                      </button>
                    </div>
                  </div>
                ) : null}
              </div>
            </div>

            <div
              className="px-5 py-3.5 bg-[#F9FAFC] border-t border-zinc-200 flex gap-2"
              style={{ paddingBottom: "max(1rem, env(safe-area-inset-bottom, 0px))" }}
            >
              <button
                type="button"
                onClick={() => {
                  setShowBankVaultModal(false);
                  setShowEditModal(true);
                }}
                className="flex-1 h-11 rounded-xl bg-[#05AC5F] hover:bg-[#048A4C] text-white font-extrabold text-xs cursor-pointer"
              >
                {t("Edit Bank Details")}
              </button>
              <button
                type="button"
                onClick={() => setShowBankVaultModal(false)}
                className="h-11 px-5 rounded-xl bg-white border border-[#DDE5ED] text-zinc-950 font-extrabold text-xs cursor-pointer"
              >
                {t("Close")}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 5: DELETE RIDER ACCOUNT (DOB VERIFIED) */}
      {showDeleteModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-xs animate-in fade-in duration-200">
          <div className="w-full max-w-sm bg-white rounded-3xl p-5 shadow-2xl space-y-4 animate-in zoom-in-95 duration-200">
            <div className="flex items-center justify-between pb-2 border-b border-zinc-100">
              <div className="flex items-center gap-2.5">
                <div className="flex size-9 items-center justify-center rounded-xl bg-rose-50 border border-rose-200 text-rose-600">
                  <Trash2 className="size-4.5" />
                </div>
                <div>
                  <h3 className="text-sm font-extrabold text-zinc-950">{t("Delete Rider Account")}</h3>
                  <p className="text-[10px] font-semibold text-rose-600">{t("Permanent & Irreversible")}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setShowDeleteModal(false);
                  setDeleteError("");
                  setDeleteDob("");
                }}
                className="size-8 flex items-center justify-center rounded-full hover:bg-zinc-100 text-zinc-500 cursor-pointer"
                aria-label={t("Close")}
              >
                <X className="size-5" />
              </button>
            </div>

            <div className="p-3 bg-rose-50 border border-rose-200 rounded-2xl flex items-start gap-2.5 text-xs text-rose-950">
              <AlertTriangle className="size-4 text-rose-600 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p className="font-extrabold text-rose-950">{t("Warning: Permanent Deletion")}</p>
                <p className="text-[11px] text-rose-800 leading-tight">
                  {t("Your Captain ID, delivery records, KYC documents, and earnings history will be permanently deleted. This action cannot be undone.")}
                </p>
              </div>
            </div>

            <form onSubmit={handleDeleteAccount} className="space-y-3 pt-1">
              <div>
                <label className="text-xs font-bold text-zinc-800 block mb-1.5">
                  {t("Enter Your Date of Birth (DOB)")}
                </label>
                <SegmentedDateSelector
                  value={deleteDob}
                  onChange={(nextDob) => {
                    setDeleteDob(nextDob);
                    setDeleteError("");
                  }}
                  minYear={1955}
                  maxYear={2008}
                  yearOrder="desc"
                  title={t("Enter Your Date of Birth (DOB)")}
                  dayLabel={t("Day")}
                  monthLabel={t("Month")}
                  yearLabel={t("Year")}
                  ddPlaceholder={t("DD")}
                  mmPlaceholder={t("MM")}
                  yyyyPlaceholder={t("YYYY")}
                  clearLabel={t("Clear")}
                  doneLabel={t("Done")}
                  error={Boolean(deleteError)}
                />
                <p className="text-[10px] text-zinc-500 mt-1.5">
                  {t("For security, please enter the same Date of Birth registered in your KYC / Registration.")}
                </p>
              </div>

              {deleteError && (
                <div className="p-2.5 bg-rose-100/80 border border-rose-300 text-rose-800 rounded-xl text-xs font-semibold animate-in fade-in">
                  {deleteError}
                </div>
              )}

              <div className="flex gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setShowDeleteModal(false);
                    setDeleteError("");
                    setDeleteDob("");
                  }}
                  disabled={deleting}
                  className="flex-1 py-3 bg-zinc-100 font-bold text-xs rounded-xl text-zinc-800 hover:bg-zinc-200 active:scale-95 transition-all cursor-pointer"
                >
                  {t("common.cancel", "Cancel")}
                </button>
                <button
                  type="submit"
                  disabled={!deleteDob || deleting}
                  className="flex-1 py-3 bg-rose-600 hover:bg-rose-700 disabled:opacity-50 disabled:cursor-not-allowed text-white font-extrabold text-xs rounded-xl active:scale-95 transition-all flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  {deleting ? (
                    <>
                      <RefreshCw className="size-3.5 animate-spin" />
                      <span>{t("Deleting...")}</span>
                    </>
                  ) : (
                    <>
                      <Trash2 className="size-3.5" />
                      <span>{t("Delete Account")}</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 3. Original Bottom Navbar Kept Intact */}
      <RiderBottomNav active="profile" />
    </div>
  );
}
