// Partner auth data layer — real Firebase phone OTP + FastAPI JWT session.
import type { AccountRole, AuthSession } from "@/shared/types";
import type { BusinessRegistrationPayload, PartnerSession } from "@/shared/types/partner";

import {
  authMode,
  completeGoogleRedirectLogin,
  logout as logoutSession,
  refreshSession,
  restoreSession,
  sendEmailLoginOtp as sendEmailOtpService,
  sendPhoneOtp,
  signInWithGoogle,
  verifyEmailLoginOtp as verifyEmailOtpService,
  verifyPhoneOtp,
  warmUpGoogleAuth,
} from "../core/auth-service";

export { warmUpGoogleAuth };
import { delay } from "../core/partner-client";
import { consumeGoogleRedirectIdToken, signInWithGoogleIdToken } from "../core/firebase-auth";
import { apiGetJson, apiPostJson } from "../core/transport";
import { readSession, setRememberSession, writeSession } from "../core/session-store";
import { startSessionAutoRefresh } from "../core/session-refresh";
import { getCachedPartnerProfile, getCleanPartnerName } from "./partner-profile-api";

const ROLE: AccountRole = "partner";

function toPartnerSession(session: AuthSession): PartnerSession {
  const acc = session.account;
  const isVerified = Boolean(
    acc?.isVerified === true ||
    (session as any).isVerified === true ||
    acc?.["kycStatus"] === "verified" ||
    (session as any).kycStatus === "verified" ||
    acc?.status === "approved" ||
    (session as any).status === "approved"
  );

  // A genuine linked partner ID exists only if it differs from the user's auth ID
  const hasRealPartnerId = Boolean(acc?.linkedId && acc?.linkedId !== acc?.id);

  const isOnboarded = Boolean(
    acc?.isOnboarded === true ||
    (session as any).isOnboarded === true ||
    isVerified ||
    (hasRealPartnerId && acc?.status !== "not_registered" && (session as any).status !== "not_registered")
  );

  const rawAccStatus = String(acc?.status || (session as any)?.status || "").trim().toLowerCase();
  const isSuspended = Boolean(rawAccStatus === "suspended" || rawAccStatus === "blocked");
  const status = rawAccStatus === "blocked"
    ? "blocked"
    : isSuspended
      ? "suspended"
      : (isVerified
        ? "active"
        : (isOnboarded
          ? (rawAccStatus === "rejected" ? "rejected" : "pending_verification")
          : "not_registered"));

  const cached = getCachedPartnerProfile();
  const rawAccountName = acc?.name ?? "";
  const resolvedName = getCleanPartnerName([
    cached?.businessName,
    cached?.ownerName,
    cached?.name,
    (acc as any)?.ownerName,
    (session as any)?.ownerName,
    (session as any)?.businessName,
    rawAccountName,
  ], "QuickPress Partner");

  const resolvedOwner = getCleanPartnerName([
    cached?.ownerName,
    (acc as any)?.ownerName,
    (session as any)?.ownerName,
  ], "");

  return {
    token: session?.token,
    partnerId: hasRealPartnerId ? acc!.linkedId! : (acc?.id || ""),
    phone: acc?.phone ?? "",
    email: acc?.email,
    businessName: resolvedName,
    ownerName: resolvedOwner,
    city: (acc as any)?.city ?? cached?.city ?? "",
    isVerified,
    isOnboarded,
    status,
    kycStatus: (acc as any)?.kycStatus || (isVerified ? "verified" : (isOnboarded ? "pending" : "not_registered")),
  };
}

export function getStoredPartnerSession(): PartnerSession | null {
  const session = readSession(ROLE);
  return session ? toPartnerSession(session) : null;
}

function toE164(phone: string): string {
  const cleaned = phone.trim();
  const digits = cleaned.replace(/\D/g, "");
  if (digits.length === 10) return `+91${digits}`;
  if (!cleaned.startsWith("+") && digits) return `+${digits}`;
  return cleaned;
}

export async function requestOtp(phone: string) {
  const e164 = toE164(phone);
  const result = await sendPhoneOtp(e164, ROLE);
  return { ok: true as const, phone: e164, expiresInSec: result.expiresInSeconds };
}

export async function verifyOtp(phone: string, code: string): Promise<PartnerSession> {
  const e164 = toE164(phone);
  return toPartnerSession(await verifyPhoneOtp(e164, code, ROLE));
}

export async function requestEmailLoginOtp(email: string) {
  const cleanEmail = email.trim().toLowerCase();
  const result = await sendEmailOtpService(cleanEmail, ROLE);
  return { ok: true as const, email: cleanEmail, expiresInSec: result.expiresInSeconds };
}

export async function verifyEmailLoginOtp(email: string, code: string): Promise<PartnerSession> {
  return toPartnerSession(await verifyEmailOtpService(email.trim().toLowerCase(), code.trim(), ROLE));
}

export async function loginWithGoogle(): Promise<PartnerSession> {
  return toPartnerSession(await signInWithGoogle(ROLE));
}

export async function consumePendingGoogleLogin(): Promise<PartnerSession | null> {
  const session = await completeGoogleRedirectLogin(ROLE);
  return session ? toPartnerSession(session) : null;
}

export async function restorePartnerSession(): Promise<PartnerSession | null> {
  const session = await restoreSession(ROLE);
  return session ? toPartnerSession(session) : null;
}

export async function refreshPartnerSession(): Promise<PartnerSession | null> {
  const session = await refreshSession(ROLE);
  return session ? toPartnerSession(session) : null;
}

export async function logout(): Promise<void> {
  return logoutSession(ROLE);
}

import { setCachedPartnerProfile } from "./partner-profile-api";

export async function registerBusiness(
  payload: BusinessRegistrationPayload,
): Promise<PartnerSession> {
  const res = await apiPostJson<{
    partnerId: string;
    phone: string;
    businessName: string;
    isVerified: boolean;
    isOnboarded: boolean;
  }>("/api/partner/onboarding", payload, { timeoutMs: 120000 });

  const currentSession = readSession(ROLE);
  const resolvedEmail = currentSession?.account?.email ?? payload.email;
  const updatedSession: PartnerSession = {
    partnerId: res.partnerId,
    phone: res.phone || currentSession?.account?.phone || payload.phone || "",
    ...(resolvedEmail !== undefined ? { email: resolvedEmail } : {}),
    businessName: res.businessName || payload.businessName,
    ownerName: payload.ownerName,
    city: payload.city,
    isVerified: res.isVerified,
    isOnboarded: true,
  };

  try {
    setCachedPartnerProfile({
      partnerId: res.partnerId,
      businessName: res.businessName || payload.businessName,
      ownerName: payload.ownerName,
      phone: res.phone || payload.phone || "",
      email: payload.email || "",
      city: payload.city,
      area: payload.area,
      address: payload.address,
      pincode: payload.pincode,
      logo: payload.logo,
      logoUrl: payload.logo,
      image: payload.logo,
      storeImage: payload.logo,
      banner: payload.banner,
      bannerUrl: payload.banner,
      rating: 5.0,
      totalOrders: 0,
      isVerified: res.isVerified,
      status: "active",
      isOnboarded: true,
      category: payload.category,
      gallery: payload.gallery || [],
    } as any);
  } catch { }

  if (currentSession && currentSession.account) {
    writeSession(
      {
        ...currentSession,
        account: {
          ...currentSession.account,
          linkedId: res.partnerId,
          name: res.businessName || payload.businessName,
          ownerName: payload.ownerName,
          city: payload.city,
          isVerified: res.isVerified,
          isOnboarded: true,
        },
      },
      ROLE,
    );
  }

  return updatedSession;
}

export type PartnerVerificationResult = {
  isVerified: boolean;
  isOnboarded?: boolean;
  status: string;
  kycStatus?: string;
  businessName: string;
  ownerName?: string;
  partnerId: string;
  phone?: string;
  email?: string;
  isPhoneVerified?: boolean;
  isEmailVerified?: boolean;
  rejectionReason?: string;
  resubmitted?: boolean;
  resubmittedAt?: string;
  resubmissionCount?: number;
  agreementStatus?: string;
  agreementApproved?: boolean;
  agreementSignedAt?: string;
  agreementToken?: string;
  agreementSigningUrl?: string;
  draftData?: any;
};

type VerificationStatusPayload = {
  isVerified?: boolean;
  status?: string;
  kycStatus?: string;
  businessName?: string;
  ownerName?: string;
  partnerId?: string;
  phone?: string;
  email?: string;
  isPhoneVerified?: boolean;
  isEmailVerified?: boolean;
  isOnboarded?: boolean;
  rejectionReason?: string;
  resubmitted?: boolean;
  resubmittedAt?: string;
  resubmissionCount?: number;
  agreementStatus?: string;
  agreementApproved?: boolean;
  agreementSignedAt?: string;
  agreementToken?: string;
  agreementSigningUrl?: string;
  draftData?: any;
};

/** Check if Admin has approved the partner in Supabase backend. */
export async function checkPartnerVerificationStatus(): Promise<PartnerVerificationResult> {
  const currentSession = readSession(ROLE);
  const storedPhone = currentSession?.account?.phone || "";
  const storedPid = currentSession?.account?.linkedId || "";

  try {
    let res: VerificationStatusPayload | null = null;

    // 1. Try dedicated verification-status endpoint
    try {
      const qParams: Record<string, string> = {};
      if (storedPid) qParams["partner_id"] = storedPid;
      if (storedPhone) qParams["phone"] = storedPhone;
      res = await apiGetJson<VerificationStatusPayload | null>("/api/partner/verification-status", {
        params: qParams,
      });
    } catch {
      // 2. Fallback to /api/partner/profile
      res = await apiGetJson<VerificationStatusPayload | null>("/api/partner/profile");
    }

    const isVerified = Boolean(
      res?.isVerified === true ||
      res?.status === "active" ||
      res?.status === "approved"
    );
    const isOnboarded = Boolean(
      (res?.isOnboarded === true || isVerified) &&
      res?.status !== "not_registered"
    );

    const cached = getCachedPartnerProfile();
    const bName = getCleanPartnerName([
      res?.businessName,
      res?.ownerName,
      cached?.businessName,
      cached?.ownerName,
      cached?.name,
      currentSession?.account?.name,
    ], "QuickPress Partner");
    const pId = res?.partnerId || currentSession?.account?.linkedId || "";
    const activeStatus = isVerified ? "active" : (res?.status || (isOnboarded ? "pending_verification" : "not_registered"));

    if (currentSession && currentSession.account) {
      const updatedSession: AuthSession = {
        ...currentSession,
        status: activeStatus,
        isVerified,
        isOnboarded,
        account: {
          ...currentSession.account,
          status: activeStatus,
          isVerified,
          isOnboarded,
          ...(res?.phone ? { phone: res.phone } : {}),
          ...(res?.email ? { email: res.email } : {}),
          ...(pId || currentSession.account.linkedId ? { linkedId: pId || currentSession.account.linkedId } : {}),
          name: bName,
        },
      };
      writeSession(updatedSession, ROLE);
    }

    return {
      isVerified,
      isOnboarded,
      status: activeStatus,
      kycStatus: res?.kycStatus || (isVerified ? "verified" : (activeStatus === "rejected" ? "rejected" : (isOnboarded ? "pending" : "not_registered"))),
      businessName: bName,
      ownerName: res?.ownerName || "",
      partnerId: pId,
      phone: res?.phone || currentSession?.account?.phone || "",
      email: res?.email || currentSession?.account?.email || "",
      isPhoneVerified: Boolean(res?.isPhoneVerified ?? (res?.phone || currentSession?.account?.phone)),
      isEmailVerified: Boolean(res?.isEmailVerified ?? (res?.email || currentSession?.account?.email)),
      ...(res?.rejectionReason !== undefined ? { rejectionReason: res.rejectionReason } : {}),
      ...(res?.resubmitted !== undefined ? { resubmitted: res.resubmitted } : {}),
      ...(res?.resubmittedAt !== undefined ? { resubmittedAt: res.resubmittedAt } : {}),
      ...(res?.resubmissionCount !== undefined ? { resubmissionCount: res.resubmissionCount } : {}),
      agreementStatus: res?.agreementStatus || (isVerified ? "APPROVED" : "PENDING_SIGNATURE"),
      agreementApproved: Boolean(res?.agreementApproved || isVerified),
      ...(res?.agreementSignedAt !== undefined ? { agreementSignedAt: res.agreementSignedAt } : {}),
      ...(res?.agreementToken !== undefined ? { agreementToken: res.agreementToken } : {}),
      ...(res?.agreementSigningUrl !== undefined ? { agreementSigningUrl: res.agreementSigningUrl } : {}),
      draftData: res?.draftData,
    };
  } catch {
    const isAlreadyVerified = Boolean(
      currentSession?.isVerified === true ||
      currentSession?.account?.isVerified === true ||
      currentSession?.status === "approved" ||
      currentSession?.account?.status === "approved"
    );
    const isAlreadyOnboarded = Boolean(
      (currentSession?.isOnboarded === true || currentSession?.account?.isOnboarded === true || isAlreadyVerified) &&
      currentSession?.status !== "not_registered" &&
      currentSession?.account?.status !== "not_registered"
    );
    return {
      isVerified: isAlreadyVerified,
      isOnboarded: isAlreadyOnboarded,
      status: isAlreadyVerified ? "active" : (isAlreadyOnboarded ? "pending_verification" : "not_registered"),
      kycStatus: isAlreadyVerified ? "verified" : (isAlreadyOnboarded ? "pending" : "not_registered"),
      businessName: currentSession?.account?.name || "",
      partnerId: currentSession?.account?.linkedId || "",
    };
  }
}

/** "Remember me" — keeps the partner signed in across browser restarts. */
export function rememberPartnerLogin(remember: boolean): void {
  setRememberSession(remember, ROLE);
}

/** Keeps the access token ahead of expiry while the app is open. */
export function startPartnerAutoRefresh(): () => void {
  return startSessionAutoRefresh(ROLE);
}

export async function sendPartnerAadhaarOtp(aadhaarNumber: string) {
  return apiPostJson<{
    ok: boolean;
    valid: boolean;
    clientId: string;
    aadhaar: string;
    maskedAadhaar: string;
    otpSent: boolean;
    source: string;
    message: string;
  }>("/api/partner/verify/aadhaar/send-otp", { aadhaarNumber });
}

export async function verifyPartnerAadhaarOtp(
  aadhaarNumber: string,
  otp: string,
  clientId?: string,
  fullName = ""
) {
  return apiPostJson<{
    ok: boolean;
    valid: boolean;
    aadhaar: string;
    maskedAadhaar: string;
    fullName?: string;
    gender?: string;
    dob?: string;
    address?: string;
    city?: string;
    state?: string;
    pincode?: string;
    photo?: string;
    verificationStatus: string;
    source?: string;
    message: string;
  }>("/api/partner/verify/aadhaar/verify-otp", { aadhaarNumber, otp, clientId, fullName });
}

export async function verifyPartnerPan(panNumber: string, ownerName = "") {
  return apiPostJson<{
    ok: boolean;
    valid: boolean;
    pan: string;
    fullName?: string;
    category: string;
    status?: string;
    aadhaarLinked?: boolean;
    verificationStatus: string;
    source?: string;
    message: string;
  }>("/api/partner/verify/pan", { panNumber, ownerName });
}

export async function verifyPartnerGst(gstin: string, shopName = "", ownerName = "") {
  return apiPostJson<{
    ok: boolean;
    valid: boolean;
    gstin: string;
    tradeName?: string;
    legalName?: string;
    status?: string;
    taxpayerType?: string;
    state?: string;
    verificationStatus: string;
    source?: string;
    message: string;
  }>("/api/partner/verify/gst", { gstin, shopName, ownerName });
}

export async function verifyPartnerIfsc(ifsc: string) {
  return apiPostJson<{
    ok: boolean;
    valid: boolean;
    ifsc: string;
    bankName: string;
    branch: string;
    city: string;
    state: string;
    verificationStatus: string;
    source?: string;
    message: string;
  }>("/api/partner/verify/ifsc", { ifsc });
}

export async function verifyPartnerBankAccount(
  accountNumber: string,
  ifsc: string,
  accountHolder = ""
) {
  return apiPostJson<{
    ok: boolean;
    valid: boolean;
    accountNumber: string;
    ifsc: string;
    registeredName: string;
    pennyDropStatus: string;
    utrNumber?: string;
    verificationStatus: string;
    source?: string;
    message: string;
  }>("/api/partner/verify/bank", { accountNumber, ifsc, accountHolder });
}

export async function uploadPartnerDocument(imageOrDataUrl: string, documentType: string, partnerId?: string) {
  return apiPostJson<{
    ok: boolean;
    url: string;
    documentType: string;
    field: string;
  }>("/api/uploads/partner/document", { image: imageOrDataUrl, documentType, partnerId });
}

const VERIFY_EMAIL_GOOGLE_REDIRECT_KEY = "qp_partner_verify_email_google_pending";

function syncVerifiedContactIntoSession(patch: { phone?: string; email?: string }) {
  const currentSession = readSession(ROLE);
  if (!currentSession?.account) return;
  writeSession(
    {
      ...currentSession,
      account: {
        ...currentSession.account,
        ...(patch.phone ? { phone: patch.phone } : {}),
        ...(patch.email ? { email: patch.email } : {}),
      },
    },
    ROLE
  );
}

export async function sendPartnerEmailOtp(email: string, ownerName = "") {
  return apiPostJson<{ ok: boolean; email: string; otpSent: boolean; message: string }>(
    "/api/partner/verify/email/send-otp",
    { email, ownerName }
  );
}

export async function verifyPartnerEmailOtp(email: string, otp: string) {
  const res = await apiPostJson<{ ok: boolean; verified: boolean; email: string; message: string }>(
    "/api/partner/verify/email/verify-otp",
    { email, otp }
  );
  if (res.verified && res.email) {
    syncVerifiedContactIntoSession({ email: res.email });
  }
  return res;
}

export async function sendPartnerPhoneOtp(phone: string) {
  return apiPostJson<{ ok: boolean; phone: string; otpSent: boolean; message: string; otpCode?: string }>(
    "/api/partner/verify/phone/send-otp",
    { phone }
  );
}

export async function verifyPartnerPhoneOtp(phone: string, otp: string) {
  const res = await apiPostJson<{ ok: boolean; verified: boolean; phone: string; message: string }>(
    "/api/partner/verify/phone/verify-otp",
    { phone, otp }
  );
  if (res.verified && res.phone) {
    syncVerifiedContactIntoSession({ phone: res.phone });
  }
  return res;
}

export async function verifyPartnerEmailWithGoogle() {
  const idToken = await signInWithGoogleIdToken(VERIFY_EMAIL_GOOGLE_REDIRECT_KEY);
  const res = await apiPostJson<{ ok: boolean; verified: boolean; email: string; name?: string; message: string }>(
    "/api/partner/verify/email/google",
    { idToken }
  );
  if (res.verified && res.email) {
    syncVerifiedContactIntoSession({ email: res.email });
  }
  return res;
}

export async function consumePendingGoogleEmailVerification() {
  const idToken = await consumeGoogleRedirectIdToken(VERIFY_EMAIL_GOOGLE_REDIRECT_KEY);
  if (!idToken) return null;
  const res = await apiPostJson<{ ok: boolean; verified: boolean; email: string; name?: string; message: string }>(
    "/api/partner/verify/email/google",
    { idToken }
  );
  if (res.verified && res.email) {
    syncVerifiedContactIntoSession({ email: res.email });
  }
  return res;
}

export async function sendPartnerAgreementOtp(email: string, ownerName = "", shopName = "") {
  return apiPostJson<{ ok: boolean; email: string; otpSent: boolean; message: string }>(
    "/api/partner/agreement/send-otp",
    { email, ownerName, shopName }
  );
}

export async function verifyPartnerAgreementOtp(email: string, otp: string) {
  return apiPostJson<{ ok: boolean; verified: boolean; email: string; message: string }>(
    "/api/partner/agreement/verify-otp",
    { email, otp }
  );
}

export async function checkPartnerRegistered(phone: string): Promise<{
  ok: boolean;
  phone: string;
  isRegistered: boolean;
  isOnboarded: boolean;
  isVerified: boolean;
  businessName: string;
}> {
  const digits = phone.replace(/\D/g, "").slice(-10);
  try {
    const res = await apiGetJson<{
      ok: boolean;
      phone: string;
      isRegistered: boolean;
      isOnboarded: boolean;
      isVerified: boolean;
      businessName: string;
    }>(`/api/partner/auth/check-registered?phone=${encodeURIComponent(digits)}`, {
      anonymous: true,
      timeoutMs: 8000,
    });
    return res;
  } catch {
    // Fallback to /verification-status
    try {
      const vs = await apiGetJson<any>(`/api/partner/verification-status?phone=${encodeURIComponent(digits)}`, {
        anonymous: true,
        timeoutMs: 8000,
      });
      return {
        ok: true,
        phone: digits,
        isRegistered: Boolean(vs?.isOnboarded || vs?.isVerified || (vs?.status && vs?.status !== "not_registered")),
        isOnboarded: Boolean(vs?.isOnboarded),
        isVerified: Boolean(vs?.isVerified),
        businessName: vs?.businessName || "",
      };
    } catch {
      return {
        ok: true,
        phone: digits,
        isRegistered: true,
        isOnboarded: true,
        isVerified: true,
        businessName: "",
      };
    }
  }
}

// --------------------------------------------------------------------------
// Master Merchant Agreement (Zomato-Style Contract Review & E-Sign APIs)
// --------------------------------------------------------------------------

export interface PartnerAgreementDetails {
  ok: boolean;
  partnerId: string;
  storeName: string;
  businessName: string;
  ownerName: string;
  phone: string;
  email: string;
  city: string;
  state: string;
  area: string;
  address: string;
  pincode: string;
  category: string;
  gstin: string;
  pan: string;
  aadhaar: string;
  bankName: string;
  accountHolder: string;
  accountNumber: string;
  ifsc: string;
  commissionPct: number;
  agreementStatus: "APPROVED" | "PENDING_SIGNATURE";
  agreementApproved: boolean;
  signatureUrl?: string;
  agreementSignedAt?: string;
  agreementToken?: string;
  agreementVersion: string;
  agreementRef: string;
}

export async function fetchPartnerAgreementDetails(token?: string, partnerId?: string): Promise<PartnerAgreementDetails> {
  const cleanToken = (token || "").trim();
  if (cleanToken) {
    return await apiGetJson<PartnerAgreementDetails>("/api/partner/auth/agreement/details", {
      params: { token: cleanToken },
      anonymous: true,
    });
  }
  const params: Record<string, string> = {};
  if (partnerId) params["partner_id"] = partnerId;
  return await apiGetJson<PartnerAgreementDetails>("/api/partner/agreement/details", {
    params,
  });
}

export async function signAndApprovePartnerAgreement(payload: {
  token?: string;
  partnerId?: string;
  signatureUrl: string;
  signedByName?: string;
  agreementVersion?: string;
}): Promise<{ ok: boolean; partnerId: string; agreementStatus: string; agreementApproved: boolean; signedAt: string; message: string }> {
  if ((payload.token || "").trim()) {
    return await apiPostJson("/api/partner/auth/agreement/sign-and-approve", payload, {
      anonymous: true,
    });
  }
  return await apiPostJson("/api/partner/agreement/sign-and-approve", payload);
}

export async function resendPartnerAgreementEmail(payload: {
  token?: string;
  partnerId?: string;
  email?: string;
}): Promise<{ ok: boolean; message: string; email?: string }> {
  if ((payload.token || "").trim()) {
    return await apiPostJson("/api/partner/auth/agreement/resend-email", payload, {
      anonymous: true,
    });
  }
  return await apiPostJson("/api/partner/agreement/resend-email", payload);
}

export type KycDocType = "aadhaar_front" | "aadhaar_back" | "pan_card" | "cheque";

export type KycDocumentAnalysisResult = {
  ok: boolean;
  verified: boolean;
  matchesExpected: boolean;
  expectedDocType: KycDocType;
  detectedDocType: string;
  confidence: number;
  engine: string;
  quality: {
    width: number;
    height: number;
    blurScore: number;
    brightness: number;
    isBlurry: boolean;
    hasGlare: boolean;
    isTooDark: boolean;
  };
  extracted: {
    aadhaarNumber: string;
    aadhaarLast4: string;
    panNumber: string;
    ifscCode: string;
    ownerName: string;
    hasQrCode: boolean;
  };
  message: string;
};

export async function analyzePartnerKycDocument(payload: {
  image: string;
  expectedDocType: KycDocType;
  expectedNumber?: string;
  clientQrDetected?: boolean;
  clientQrText?: string;
}): Promise<KycDocumentAnalysisResult> {
  return await apiPostJson<KycDocumentAnalysisResult>("/api/partner/verify/document-analyze", payload);
}



