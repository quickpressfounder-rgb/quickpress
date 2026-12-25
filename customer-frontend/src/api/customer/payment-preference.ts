export type RememberedPaymentPreference =
  | { type: "upi_app"; packageName: string; name: string }
  | { type: "saved_upi"; vpa: string; label: string; methodId?: string }
  | { type: "upi_id"; vpa: string; label: string }
  | { type: "qp_wallet"; label: string }
  | { type: "wallet"; walletCode: "amazonpay" | "mobikwik"; name: string }
  | { type: "netbanking"; bankName: string; bankCode: string }
  | { type: "saved_card"; methodId: string; name: string; masked: string };

const STORAGE_PREFIX = "qp_last_online_payment_v1:";

const ALLOWED_TYPES = new Set<RememberedPaymentPreference["type"]>([
  "upi_app",
  "saved_upi",
  "upi_id",
  "qp_wallet",
  "wallet",
  "netbanking",
  "saved_card",
]);

function resolveStorageKey(customerKey?: string | null): string {
  const clean = (customerKey || "").trim().toLowerCase();
  return `${STORAGE_PREFIX}${clean || "guest"}`;
}

const INVALID_UPI_APP_NAMES = new Set(["pay", "upi", "resolver", "choose app"]);

function isValidRememberedPreference(parsed: Partial<RememberedPaymentPreference> | null): parsed is RememberedPaymentPreference {
  if (!parsed || typeof parsed !== "object" || !parsed.type || !ALLOWED_TYPES.has(parsed.type)) {
    return false;
  }
  if (parsed.type === "upi_app") {
    const cleanName = String((parsed as { name?: string }).name || "").trim().toLowerCase();
    const cleanPkg = String((parsed as { packageName?: string }).packageName || "").trim().toLowerCase();
    if (!cleanPkg || cleanPkg === "android" || INVALID_UPI_APP_NAMES.has(cleanName)) {
      return false;
    }
  }
  return true;
}

export function readRememberedPaymentMethod(
  customerKey?: string | null,
): RememberedPaymentPreference | null {
  if (typeof window === "undefined") return null;
  try {
    const keysToTry = customerKey?.trim()
      ? [resolveStorageKey(customerKey), resolveStorageKey("guest")]
      : [resolveStorageKey("guest")];

    for (const key of keysToTry) {
      const raw = window.localStorage.getItem(key);
      if (!raw) continue;
      const parsed = JSON.parse(raw) as Partial<RememberedPaymentPreference> | null;
      if (!parsed || typeof parsed !== "object") continue;
      if ((parsed as { type?: string }).type === "cod" || !isValidRememberedPreference(parsed)) {
        window.localStorage.removeItem(key);
        continue;
      }
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

export function clearRememberedPaymentMethod(customerKey?: string | null): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(resolveStorageKey("guest"));
    if (customerKey?.trim()) {
      window.localStorage.removeItem(resolveStorageKey(customerKey));
    }
  } catch {
    // Ignore storage errors
  }
}

/**
 * Persist customer's last successful ONLINE payment method for 1-tap repeat checkout.
 * Strictly ignores Cash on Delivery ("cod") and free promo checkouts so COD is never auto-saved.
 */
export function saveRememberedPaymentMethod(
  preference: RememberedPaymentPreference | null | undefined,
  customerKey?: string | null,
): void {
  if (typeof window === "undefined" || !preference) return;
  const rawType = (preference as { type?: string }).type;
  if (!rawType || rawType === "cod" || rawType === "free_promo" || !ALLOWED_TYPES.has(preference.type)) {
    return;
  }
  try {
    const serialized = JSON.stringify(preference);
    window.localStorage.setItem(resolveStorageKey(customerKey), serialized);
    if (customerKey?.trim()) {
      window.localStorage.setItem(resolveStorageKey("guest"), serialized);
    }
  } catch {
    // Ignore storage quota / private mode failures
  }
}

export function formatPaymentPreferenceLabel(
  preference: RememberedPaymentPreference | null | undefined,
): string {
  if (!preference) return "Select Payment Method";
  switch (preference.type) {
    case "upi_app":
      return preference.name;
    case "saved_upi":
    case "upi_id":
      return preference.label || preference.vpa;
    case "qp_wallet":
      return preference.label || "QuickPress Wallet";
    case "wallet":
      return preference.name;
    case "netbanking":
      return preference.bankName;
    case "saved_card":
      return preference.name || preference.masked;
    default:
      return "Select Payment Method";
  }
}

