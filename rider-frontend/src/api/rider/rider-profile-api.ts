// Rider profile data layer — backed by the shared FastAPI backend.
import { apiGetJson, apiPatchJson, apiPostJson } from "../core/transport";
import { apiBaseUrl } from "../customer/api/config";

const PLACEHOLDER_PHOTOS = new Set([
  "",
  "null",
  "undefined",
  "none",
  "/captain_profile_real.jpg",
  "captain_profile_real.jpg",
]);

export function resolveRiderPhotoUrl(raw?: string | null): string {
  const val = String(raw || "").trim();
  if (!val || PLACEHOLDER_PHOTOS.has(val.toLowerCase())) return "";
  if (val.startsWith("data:image/")) return val;
  if (/^https?:\/\//i.test(val)) {
    return val.replace(/^http:\/\/api\.withquickpress\.com/i, "https://api.withquickpress.com");
  }
  const base = apiBaseUrl().replace(/\/+$/, "");
  if (val.startsWith("/")) return `${base}${val}`;
  return `${base}/${val}`;
}
export interface RiderProfile {
  id: string;
  riderId: string;
  fullName: string;
  name?: string;
  phone: string;
  email: string;
  city: string;
  rating: number;
  totalTrips: number;
  joinedOn: string;
  vehicleType: string;
  vehicleNumber: string;
  dlNumber?: string;
  rcNumber?: string;
  aadhaar?: string;
  pan?: string;
  aadhaarFront?: string;
  aadhaarBack?: string;
  panCard?: string;
  dlFront?: string;
  dlBack?: string;
  rcFront?: string;
  rcBack?: string;
  signatureUrl?: string;
  dob?: string;
  gender?: string;
  bankName: string;
  accountNumber?: string;
  accountLast4: string;
  accountHolder?: string;
  ifsc: string;
  upiId?: string;
  photoUrl?: string;
  selfieUrl?: string;
  profilePhoto?: string;
  photo?: string;
  avatar?: string;
  address?: string;
  rto?: string;
  status: string;
  isVerified: boolean;
  isOnboarded: boolean;
  isOnline: boolean;
  kycStatus: string;
  kycLocked?: boolean;
  verifiedGovernmentName?: string;
  pendingChangeRequest?: any;
  pendingBankChangeRequest?: any;
  riderType?: string;
  isOwnFleetStaff?: boolean;
  employerPartnerId?: string;
  employerPartnerName?: string;
  documents?: Array<{
    id: string;
    label: string;
    status: string;
  }>;
}

export type RiderProfileDetail = RiderProfile;

export async function fetchRiderProfile(): Promise<RiderProfile> {
  const res = await apiGetJson<any>("/api/rider/profile");
  const rawName = res.fullName || res.name || res.verifiedGovernmentName || "";
  const cleanName =
    rawName === "Delivery Partner" || rawName === "Delivery Captain" ? "" : rawName;
  const localGovtName =
    typeof window !== "undefined"
      ? localStorage.getItem("qp_rider_government_name") || ""
      : "";
  const effectiveName = cleanName || localGovtName;
  const rawPhoto =
    res.selfieUrl ||
    res.photoUrl ||
    res.profilePhoto ||
    res.avatar ||
    res.photo ||
    "";
  const photo = resolveRiderPhotoUrl(rawPhoto);

  if (typeof window !== "undefined") {
    if (photo) {
      window.localStorage.setItem("qp_rider_profile_photo", photo);
    } else {
      window.localStorage.removeItem("qp_rider_profile_photo");
    }
  }

  const profileData: RiderProfile = {
    id: res.id || res._id || res.riderId || "",
    riderId: res.riderId || res._id || "",
    fullName: effectiveName,
    name: effectiveName,
    phone: res.phone || res.mobile || "",
    email: res.email && res.email !== "—" ? res.email : "",
    city: res.city && res.city !== "—" ? res.city : "Kasganj",
    rating: typeof res.rating === "number" ? res.rating : 5.0,
    totalTrips: typeof res.totalTrips === "number" ? res.totalTrips : 0,
    joinedOn: res.joinedOn || "",
    vehicleType: res.vehicleType || res.vehicle || "Bike",
    vehicleNumber: res.vehicleNumber && res.vehicleNumber !== "—" ? res.vehicleNumber : "",
    dlNumber: res.dlNumber || res.license || "",
    rcNumber: res.rcNumber || "",
    aadhaar: res.aadhaar ? (String(res.aadhaar).includes("•") || String(res.aadhaar).includes("X") ? res.aadhaar : `•••• •••• ${String(res.aadhaar).slice(-4)}`) : "",
    pan: res.pan || "",
    aadhaarFront: res.aadhaarFront || "",
    aadhaarBack: res.aadhaarBack || "",
    panCard: res.panCard || res.panUrl || "",
    dlFront: res.dlFront || "",
    dlBack: res.dlBack || "",
    rcFront: res.rcFront || res.rcUrl || "",
    rcBack: res.rcBack || "",
    signatureUrl: res.signatureUrl || "",
    dob: res.dob || "",
    gender: res.gender || "",
    bankName: res.bankName || "",
    accountNumber: res.accountNumber || "",
    accountLast4: res.accountLast4 || (res.accountNumber ? String(res.accountNumber).slice(-4) : ""),
    accountHolder: res.accountHolder || cleanName,
    ifsc: res.ifsc || "",
    upiId: res.upiId || "",
    photoUrl: photo,
    selfieUrl: photo,
    profilePhoto: photo,
    photo,
    avatar: photo,
    address: res.address || res.street || "",
    rto: res.rto || "",
    status: res.status || (res.isVerified ? "active" : "pending"),
    isVerified: Boolean(res.isVerified),
    isOnboarded: Boolean(res.isOnboarded ?? true),
    isOnline: Boolean(res.isOnline),
    kycStatus: res.kycStatus || (res.isVerified ? "verified" : "pending"),
    kycLocked: Boolean(res.kycLocked || res.isKycVerified || res.isVerified),
    verifiedGovernmentName: res.verifiedGovernmentName || cleanName,
    pendingChangeRequest: res.pendingChangeRequest || null,
    pendingBankChangeRequest: res.pendingBankChangeRequest || null,
    riderType: String(res.riderType || res.employmentType || "quickpress_fleet").toLowerCase(),
    isOwnFleetStaff:
      Boolean(res.isOwnFleetStaff) ||
      String(res.riderType || res.employmentType || "").toLowerCase() === "partner_own_fleet",
    employerPartnerId: String(res.employerPartnerId || res.partnerId || ""),
    employerPartnerName: String(res.employerPartnerName || res.partnerName || ""),
    documents: Array.isArray(res.documents) ? res.documents : [],
  };

  if (typeof window !== "undefined") {
    try {
      localStorage.setItem("qp_rider_profile_cache", JSON.stringify(profileData));
    } catch {}
  }

  return profileData;
}

export async function updateRiderProfile(patch: Record<string, any>) {
  const result = await apiPatchJson<{ ok: boolean; requiresApproval?: boolean; message?: string; pendingChangeRequest?: any }>("/api/rider/profile", patch);
  if (typeof window !== "undefined") {
    try {
      const prev = localStorage.getItem("qp_rider_profile_cache");
      const obj = prev ? JSON.parse(prev) : {};
      localStorage.setItem("qp_rider_profile_cache", JSON.stringify({ ...obj, ...patch }));
    } catch {}
  }
  return result;
}

export interface RiderBankAccount {
  bankName: string;
  accountNumber: string;
  ifsc: string;
  accountHolder: string;
  upiId: string;
  isVerified?: boolean;
}

export async function fetchRiderBank(): Promise<RiderBankAccount> {
  return apiGetJson<RiderBankAccount>("/api/rider/bank");
}

export async function updateRiderBank(bank: Partial<RiderBankAccount>) {
  return apiPatchJson<{ ok: boolean; requiresApproval?: boolean; message?: string; bank?: RiderBankAccount; pendingBankChangeRequest?: any }>("/api/rider/bank", bank);
}

export async function fetchWorkSettings() {
  return apiGetJson<any>("/api/rider/work-settings");
}

export async function updateWorkSettings(settings: Record<string, any>) {
  return apiPatchJson<{ ok: boolean }>("/api/rider/work-settings", settings);
}

export async function deleteRiderAccount(dob: string): Promise<{ ok: boolean; message?: string }> {
  const res = await apiPostJson<{ ok: boolean; message?: string }>("/api/rider/delete-account", { dob });
  return res;
}

export async function uploadRiderProfilePhoto(imageDataUrl: string): Promise<string> {
  let uploadedUrl = "";
  try {
    const res = await apiPostJson<{ url?: string }>("/api/uploads/rider/photo", {
      image: imageDataUrl,
    });
    uploadedUrl = resolveRiderPhotoUrl(res?.url);
  } catch {
    const docRes = await apiPostJson<{ url?: string }>("/api/uploads/rider/document", {
      image: imageDataUrl,
      documentType: "profile_photo",
    });
    uploadedUrl = resolveRiderPhotoUrl(docRes?.url);
  }

  const finalUrl = uploadedUrl || imageDataUrl;
  await updateRiderProfile({
    photoUrl: finalUrl,
    selfieUrl: finalUrl,
    profilePhoto: finalUrl,
  });

  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem("qp_rider_profile_photo", finalUrl);
      const prev = localStorage.getItem("qp_rider_profile_cache");
      const obj = prev ? JSON.parse(prev) : {};
      localStorage.setItem(
        "qp_rider_profile_cache",
        JSON.stringify({
          ...obj,
          photoUrl: finalUrl,
          selfieUrl: finalUrl,
          profilePhoto: finalUrl,
          avatar: finalUrl,
        })
      );
      window.dispatchEvent(new CustomEvent("qp:rider_photo_updated", { detail: { url: finalUrl } }));
    } catch {}
  }

  return finalUrl;
}

