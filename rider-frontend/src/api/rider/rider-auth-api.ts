// Rider auth data layer — real Firebase phone OTP + FastAPI JWT session.
import type { AccountRole, AuthSession } from "@/shared/types";
import type { RiderSession } from "@/shared/types/rider";

import {
  logout as logoutSession,
  refreshSession,
  restoreSession,
  sendPhoneOtp,
  signInWithGoogle,
  verifyPhoneOtp,
} from "../core/auth-service";
import { apiGetJson, apiPostJson } from "../core/transport";
import {
  emitAccountRestricted,
  parseRestrictionErrorPayload,
  type AccountRestrictionInfo,
} from "../core/account-restriction";
import { setRememberSession } from "../core/session-store";
import { startSessionAutoRefresh } from "../core/session-refresh";


const ROLE: AccountRole = "rider";

function toRiderSession(session: AuthSession): RiderSession {
  const acc = session.account;
  const rawStatus = String(acc?.status || (session as any).status || "").trim().toLowerCase();
  const kycStatus = String((acc as any)?.kycStatus || (session as any).kycStatus || "").trim().toLowerCase();
  const hasRealRiderId = Boolean(acc?.linkedId && acc?.linkedId !== acc?.id);
  const isSuspended = rawStatus === "suspended" || rawStatus === "blocked";
  const isRejected = rawStatus === "rejected" || kycStatus === "rejected";
  const isVerified = Boolean(
    !isSuspended &&
    !isRejected &&
    acc?.isVerified === true &&
    (rawStatus === "active" || rawStatus === "approved" || kycStatus === "verified")
  );
  const explicitNotRegistered = rawStatus === "not_registered" || acc?.isOnboarded === false;
  const isOnboarded = Boolean(
    !explicitNotRegistered &&
    (acc?.isOnboarded === true || (session as any).isOnboarded === true || isVerified || hasRealRiderId)
  );
  const canonicalStatus =
    rawStatus ||
    (isSuspended
      ? "suspended"
      : isRejected
        ? "rejected"
        : isVerified
          ? "active"
          : isOnboarded
            ? "pending_verification"
            : "not_registered");

  return {
    riderId: hasRealRiderId ? acc!.linkedId! : "",
    userId: acc?.id || "",
    phone: acc?.phone || "",
    fullName: acc?.name || "",
    isVerified,
    isOnboarded,
    isNewRider: !isOnboarded,
    status: canonicalStatus,
    kycStatus: kycStatus || (isVerified ? "verified" : isRejected ? "rejected" : isOnboarded ? "pending" : "not_submitted"),
    isSuspended,
    token: session.token,
    refreshToken: session.refreshToken,
    ...(session.sessionId ? { sessionId: session.sessionId } : {}),
    riderType: (acc as any)?.riderType || (session as any)?.riderType || "quickpress_fleet",
    isOwnFleetStaff:
      String((acc as any)?.riderType || (session as any)?.riderType || "").toLowerCase() ===
      "partner_own_fleet",
    employerPartnerId: (acc as any)?.employerPartnerId || (session as any)?.employerPartnerId || "",
    employerPartnerName: (acc as any)?.employerPartnerName || (session as any)?.employerPartnerName || "",
  };
}

function toE164(phone: string): string {
  const cleaned = phone.trim();
  const digits = cleaned.replace(/\D/g, "");
  if (digits.length === 10) return `+91${digits}`;
  if (!cleaned.startsWith("+") && digits) return `+${digits}`;
  return cleaned;
}

export async function requestOtp(phone: string, channel?: "sms" | "whatsapp" | string) {
  const e164 = toE164(phone);
  return sendPhoneOtp(e164, ROLE, channel);
}
export const sendOtp = requestOtp;

export async function verifyOtp(phone: string, code: string): Promise<RiderSession> {
  const e164 = toE164(phone);
  return toRiderSession(await verifyPhoneOtp(e164, code, ROLE));
}

export async function loginWithGoogle(): Promise<RiderSession> {
  return toRiderSession(await signInWithGoogle(ROLE));
}

export async function restoreRiderSession(): Promise<RiderSession | null> {
  const session = await restoreSession(ROLE);
  return session ? toRiderSession(session) : null;
}

export async function refreshRiderSession(): Promise<RiderSession | null> {
  const session = await refreshSession(ROLE);
  return session ? toRiderSession(session) : null;
}

export async function logout(refreshTokenOverride?: string): Promise<void> {
  return logoutSession(ROLE, refreshTokenOverride);
}

import { readSession, writeSession } from "../core/session-store";

export async function submitRiderRegistration(payload: unknown): Promise<RiderSession> {
  const currentSession = readSession(ROLE);
  let res: {
    ok: boolean;
    riderId: string;
    phone: string;
    fullName: string;
    isVerified: boolean;
    isOnboarded: boolean;
    agreementToken?: string;
  };
  if (currentSession?.token) {
    try {
      res = await apiPostJson<{
        ok: true;
        riderId: string;
        phone: string;
        fullName: string;
        isVerified: boolean;
        isOnboarded: boolean;
        agreementToken?: string;
      }>("/api/rider/onboarding", { payload }, { timeoutMs: 15_000 });
    } catch {
      res = await apiPostJson<{
        ok: true;
        riderId: string;
        phone: string;
        fullName: string;
        isVerified: boolean;
        isOnboarded: boolean;
        agreementToken?: string;
      }>("/api/rider/auth/registration", { payload }, { timeoutMs: 15_000, anonymous: true });
    }
  } else {
    throw new Error("Please verify your mobile OTP before submitting registration.");
  }

  const updatedSession = {
    ...(currentSession || {}),
    token: currentSession.token,
    status: "pending_verification",
    kycStatus: "pending",
    isVerified: false,
    is_verified: false,
    isOnboarded: true,
    is_onboarded: true,
    account: {
      ...(currentSession?.account || {}),
      id: currentSession?.account?.id || res.riderId,
      linkedId: res.riderId,
      phone: res.phone,
      name: res.fullName,
      role: ROLE,
      isOnboarded: true,
      is_onboarded: true,
      isVerified: false,
      is_verified: false,
      status: "pending_verification",
      kycStatus: "pending",
    },
  };
  writeSession(updatedSession, ROLE);

  const riderSession = toRiderSession({
    token: updatedSession.token,
    refreshToken: currentSession.refreshToken || "",
    expiresAt: currentSession.expiresAt || new Date(Date.now() + 30 * 24 * 3600 * 1000).toISOString(),
    account: {
      id: updatedSession.account.id,
      phone: res.phone,
      email: currentSession?.account?.email || "",
      city: currentSession?.account?.city || "",
      avatarInitials: (res.fullName || "QC").slice(0, 2).toUpperCase(),
      name: res.fullName,
      role: ROLE,
      isVerified: false,
      isOnboarded: true,
      status: "pending_verification",
      kycStatus: "pending",
      linkedId: res.riderId,
    },
  });
  return {
    ...riderSession,
    ...(res.agreementToken ? { agreementToken: res.agreementToken } : {}),
  };
}
export const registerRider = submitRiderRegistration;

export async function sendAadhaarOtp(aadhaarNumber: string) {
  return apiPostJson<{
    ok: boolean;
    valid: boolean;
    clientId: string;
    aadhaar: string;
    maskedAadhaar: string;
    otpSent: boolean;
    source: string;
    message: string;
  }>("/api/rider/verify/aadhaar/send-otp", { aadhaarNumber });
}

export async function verifyAadhaarOtp(aadhaarNumber: string, otp: string, clientId?: string, fullName = "") {
  return apiPostJson<{
    ok: boolean;
    valid: boolean;
    aadhaar: string;
    maskedAadhaar: string;
    fullName?: string;
    gender?: string;
    dob?: string;
    address?: string;
    street?: string;
    landmark?: string;
    city?: string;
    state?: string;
    pincode?: string;
    photo?: string;
    verificationStatus: string;
    source?: string;
    message: string;
  }>("/api/rider/verify/aadhaar/verify-otp", { aadhaarNumber, otp, clientId, fullName });
}

export async function verifyAadhaar(aadhaarNumber: string, otp: string, clientId?: string, fullName = "") {
  return verifyAadhaarOtp(aadhaarNumber, otp, clientId, fullName);
}

export async function verifyPan(panNumber: string, fullName = "") {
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
  }>("/api/rider/verify/pan", { panNumber, fullName });
}

export async function verifyDl(dlNumber: string, fullName = "", dob = "") {
  return apiPostJson<{
    ok: boolean;
    valid: boolean;
    dlNumber: string;
    stateCode: string;
    holderName?: string;
    vehicleClass: string;
    dlExpiry?: string;
    rto?: string;
    verificationStatus: string;
    source?: string;
    message: string;
  }>("/api/rider/verify/dl", { dlNumber, fullName, dob });
}

export async function verifyRc(rcNumber: string, fullName = "") {
  return apiPostJson<{
    ok: boolean;
    valid: boolean;
    rcNumber: string;
    ownerName?: string;
    vehicleBrand?: string;
    vehicleModel?: string;
    vehicleClass: string;
    fuelType: string;
    regYear?: string;
    fitnessValidTill?: string;
    insuranceStatus?: string;
    verificationStatus: string;
    source?: string;
    message: string;
  }>("/api/rider/verify/rc", { rcNumber, fullName });
}

export async function verifyIfsc(ifsc: string) {
  return apiPostJson<{
    ok: boolean;
    valid: boolean;
    ifsc: string;
    bank: string;
    bankName: string;
    branch: string;
    city: string;
    district?: string;
    state?: string;
    verificationStatus: string;
    source?: string;
    message: string;
  }>("/api/rider/verify/ifsc", { ifsc });
}

export async function verifyBankAccount(accountNumber: string, ifsc: string, accountHolder = "") {
  return apiPostJson<{
    ok: boolean;
    valid: boolean;
    accountNumber: string;
    ifsc: string;
    registeredName: string;
    nameMatchScore: number;
    pennyDropStatus: string;
    verificationStatus: string;
    source?: string;
    message: string;
  }>("/api/rider/verify/bank-account", { accountNumber, ifsc, accountHolder });
}

export async function verifyFaceMatch(selfieUrl: string) {
  return apiPostJson<{
    ok: boolean;
    valid: boolean;
    livenessScore: number;
    faceMatchScore: number;
    status: string;
    verificationStatus: string;
    source?: string;
    message: string;
  }>("/api/rider/verify/face-match", { selfie: selfieUrl });
}

export async function verifyInsurance(policyNumber: string, provider = "", validTill = "") {
  return apiPostJson<{
    ok: boolean;
    valid: boolean;
    policyNumber: string;
    provider: string;
    validTill: string;
    status?: string;
    verificationStatus: string;
    source?: string;
    message: string;
  }>("/api/rider/verify/insurance", { policyNumber, provider, validTill });
}

export async function uploadRiderDocument(imageOrDataUrl: string, documentType: string, riderId?: string) {
  return apiPostJson<{
    ok: boolean;
    url: string;
    documentType: string;
    field: string;
  }>("/api/uploads/rider/document", { image: imageOrDataUrl, documentType, riderId });
}

export async function fetchOnboardingStatus(phone?: string, riderId?: string) {
  const params: Record<string, string> = {};
  if (phone) params["phone"] = phone;
  if (riderId) params["rider_id"] = riderId;
  return apiGetJson<{
    ok: boolean;
    riderId: string;
    status: string;
    isVerified: boolean;
    fullName?: string;
    phone?: string;
    documents?: Record<string, boolean>;
    step?: number;
  }>("/api/rider/onboarding/status", { params });
}

/** Check if Admin has approved the rider in backend / Supabase. */
export async function checkRiderVerificationStatus(riderId?: string, phone?: string): Promise<boolean> {
  try {
    const res = await apiGetJson<{
      id: string;
      isVerified: boolean;
      status?: string;
      kycStatus?: string;
    }>(`/api/rider/profile`);
    if (Boolean(res.isVerified && (res.status === "active" || res.kycStatus === "verified"))) {
      return true;
    }
  } catch {
    /* ignore and try onboarding status */
  }

  const onboarding = await fetchOnboardingStatus(phone, riderId).catch(() => null);
  if (
    Boolean(
      onboarding?.isVerified ||
      onboarding?.status === "active" ||
      onboarding?.status === "approved"
    )
  ) {
    return true;
  }



  return false;
}

export async function getMe(): Promise<{
  isVerified: boolean;
  status: string;
  fullName: string;
  riderId: string;
}> {
  try {
    const me = await apiGetJson<{
      id: string;
      name?: string;
      email?: string;
      phone?: string;
      role: string;
      status?: string;
      isVerified?: boolean;
      isOnboarded?: boolean;
      linkedId?: string;
      riderType?: string;
      employerPartnerId?: string;
      employerPartnerName?: string;
    }>("/api/auth/me");

    const isVerified = Boolean(me.isVerified);
    const isOnboarded = Boolean(me.isOnboarded);
    const currentSession = readSession(ROLE);
    if (currentSession && currentSession.account) {
      const resolvedLinkedId = me.linkedId || currentSession.account.linkedId;
      const updatedSession: AuthSession = {
        ...currentSession,
        isVerified,
        isOnboarded,
        account: {
          ...currentSession.account,
          isVerified,
          isOnboarded,
          name: me.name || currentSession.account.name,
          ...(resolvedLinkedId ? { linkedId: resolvedLinkedId } : {}),
          ...(me.riderType ? { riderType: me.riderType } : {}),
          ...(me.employerPartnerId !== undefined ? { employerPartnerId: me.employerPartnerId } : {}),
          ...(me.employerPartnerName !== undefined ? { employerPartnerName: me.employerPartnerName } : {}),
        } as any,
      };
      writeSession(updatedSession, ROLE);
    }

    return {
      isVerified,
      status: me.status || (isVerified ? "active" : "pending"),
      fullName: me.name || "Delivery Partner",
      riderId: me.linkedId || me.id,
    };
  } catch {
    return {
      isVerified: false,
      status: "pending",
      fullName: "",
      riderId: "",
    };
  }
}

export async function fetchExistingRiderNumbers(): Promise<string[]> {
  return apiGetJson<string[]>("/api/rider/auth/existing-numbers");
}

/** "Remember me" — keeps the rider signed in across browser restarts. */
export function rememberRiderLogin(remember: boolean): void {
  setRememberSession(remember, ROLE);
}

/** Keeps the access token ahead of expiry while the app is open. */
export function startRiderAutoRefresh(): () => void {
  return startSessionAutoRefresh(ROLE);
}

export async function sendRiderEmailOtp(email: string, name = "") {
  return apiPostJson<{ ok: boolean; email: string; otpSent: boolean; message: string }>(
    "/api/rider/verify/email/send-otp",
    { email, name }
  );
}

export async function verifyRiderEmailOtp(email: string, otp: string) {
  return apiPostJson<{ ok: boolean; verified: boolean; email: string; message: string }>(
    "/api/rider/verify/email/verify-otp",
    { email, otp }
  );
}

export async function sendRiderAgreementOtp(email: string, name = "") {
  return apiPostJson<{ ok: boolean; email: string; otpSent: boolean; message: string }>(
    "/api/rider/agreement/send-otp",
    { email, name }
  );
}

export async function verifyRiderAgreementOtp(email: string, otp: string) {
  return apiPostJson<{ ok: boolean; verified: boolean; email: string; message: string }>(
    "/api/rider/agreement/verify-otp",
    { email, otp }
  );
}

export async function checkRiderRegistered(phone: string): Promise<{
  ok: boolean;
  phone: string;
  isRegistered: boolean;
  isOnboarded: boolean;
  isVerified: boolean;
  isApproved?: boolean;
  status?: string;
  kycStatus?: string;
  rejectionReason?: string | null;
  restricted?: boolean;
  reason?: string | null;
  restriction?: AccountRestrictionInfo | null;
  name: string;
  error?: string;
}> {
  try {
    const res = await apiGetJson<{
      ok: boolean;
      phone: string;
      isRegistered: boolean;
      isOnboarded: boolean;
      isVerified: boolean;
      isApproved?: boolean;
      status?: string;
      kycStatus?: string;
      rejectionReason?: string | null;
      restricted?: boolean;
      reason?: string | null;
      restriction?: AccountRestrictionInfo | null;
      name: string;
    }>(`/api/rider/auth/check-registered?phone=${encodeURIComponent(phone)}`, {
      anonymous: true,
      timeoutMs: 8000,
    });
    if (res?.restriction) {
      emitAccountRestricted(res.restriction);
    } else if (res?.status === "suspended" || res?.status === "blocked") {
      const parsed = parseRestrictionErrorPayload(
        {
          code: "ACCOUNT_RESTRICTED",
          restricted: true,
          accountStatus: res.status,
          role: "rider",
          phone,
          name: res.name,
          reason: res.reason || res.rejectionReason || "Your Captain account is restricted.",
          message: res.reason || res.rejectionReason || "Your Captain account is restricted.",
        },
        "rider",
      );
      if (parsed) emitAccountRestricted(parsed);
    }
    return res;
  } catch (err: any) {
    // Fail CLOSED: never claim an unchecked number is registered
    return {
      ok: false,
      phone,
      isRegistered: false,
      isOnboarded: false,
      isVerified: false,
      isApproved: false,
      status: "unknown",
      name: "",
      error: err?.message || "Unable to verify registration status. Please check your connection.",
    };
  }
}

// ============================================================================
// Captain Delivery Kit API (Selection, Part-Payment, Razorpay Gateway)
// ============================================================================

export interface DeliveryKitPackage {
  id: string;
  name: string;
  totalPrice: number;
  allowPartPayment: boolean;
  partPaymentTotalPrice: number;
  partPaymentUpfront: number;
  remainingBalance: number;
  deductionWeekly: number;
  deductionWeeks: number;
  active: boolean;
}

export interface DeliveryKitConfig {
  ok: boolean;
  enabled: boolean;
  mandatoryForOnboarding: boolean;
  items: string[];
  standardKit: DeliveryKitPackage;
  proKit: DeliveryKitPackage;
  keyId: string;
  currency: string;
  sizes: string[];
}

export interface CreateKitOrderResponse {
  ok: boolean;
  razorpayOrderId: string;
  amount: number;
  currency: string;
  keyId: string;
  paymentType: "FULL_PAYMENT" | "PART_PAYMENT";
  totalPrice: number;
  remainingBalance: number;
  notes: Record<string, any>;
}

export interface VerifyKitPaymentResponse {
  ok: boolean;
  status: "PAID" | "PARTIALLY_PAID";
  kitOrderId: string;
  paymentType: "FULL_PAYMENT" | "PART_PAYMENT";
  amountPaid: number;
  remainingBalance: number;
  message: string;
  kitOrder: any;
}

export async function fetchDeliveryKitConfig(): Promise<DeliveryKitConfig> {
  return apiGetJson<DeliveryKitConfig>("/api/rider/delivery-kit/config", {
    anonymous: true,
    timeoutMs: 10000,
  });
}

export async function createDeliveryKitOrder(payload: {
  riderPhone: string;
  riderName?: string;
  riderId?: string;
  city?: string;
  kitId: string;
  paymentType: "FULL_PAYMENT" | "PART_PAYMENT";
  tshirtSize: string;
  deliveryPreference: "home_delivery" | "hub_pickup";
  shippingAddress?: Record<string, any>;
}): Promise<CreateKitOrderResponse> {
  return apiPostJson<CreateKitOrderResponse>(
    "/api/rider/delivery-kit/create-order",
    payload,
    { anonymous: true }
  );
}

export async function verifyDeliveryKitPayment(payload: {
  riderPhone: string;
  riderName?: string;
  riderId?: string;
  city?: string;
  razorpayOrderId: string;
  razorpayPaymentId: string;
  razorpaySignature: string;
  paymentType: "FULL_PAYMENT" | "PART_PAYMENT";
  kitId: string;
  tshirtSize: string;
  deliveryPreference: "home_delivery" | "hub_pickup";
  shippingAddress?: Record<string, any>;
}): Promise<VerifyKitPaymentResponse> {
  return apiPostJson<VerifyKitPaymentResponse>(
    "/api/rider/delivery-kit/verify-payment",
    payload,
    { anonymous: true }
  );
}

export async function fetchMyKit(phone: string): Promise<{
  ok: boolean;
  hasKitOrder: boolean;
  status?: string;
  kitOrder?: any;
}> {
  return apiGetJson(
    `/api/rider/delivery-kit/my-kit?phone=${encodeURIComponent(phone)}`,
    { anonymous: true }
  );
}


