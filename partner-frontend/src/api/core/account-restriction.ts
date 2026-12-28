/**
 * Structured account suspension / permanent block notice parser & persistence.
 */

export type RestrictionStatus = "suspended" | "blocked";

export interface AccountRestrictionInfo {
  code?: string | undefined;
  restricted?: boolean | undefined;
  accountStatus: RestrictionStatus;
  role: string;
  entityId?: string | undefined;
  userId?: string | undefined;
  name?: string | undefined;
  phone?: string | undefined;
  email?: string | undefined;
  reason: string;
  restrictedAt?: string | undefined;
  suspendedUntil?: string | undefined;
  appealStatus?: string | undefined;
  appealSubmittedAt?: string | undefined;
  supportPhone?: string | undefined;
  supportEmail?: string | undefined;
  supportWhatsapp?: string | undefined;
  message: string;
}

export const ACCOUNT_RESTRICTED_EVENT = "qp:account-restricted";
const STORAGE_PREFIX = "quickpress.restriction.";
const memStore = new Map<string, AccountRestrictionInfo>();

function storageKey(role: string): string {
  return `${STORAGE_PREFIX}${role}`;
}

export function saveRestrictionNotice(role: string, info: AccountRestrictionInfo): void {
  memStore.set(role, info);
  if (typeof window === "undefined") return;
  try {
    const raw = JSON.stringify(info);
    window.localStorage?.setItem(storageKey(role), raw);
    window.sessionStorage?.setItem(storageKey(role), raw);
  } catch {
    /* ignore */
  }
}

export function readRestrictionNotice(role: string): AccountRestrictionInfo | null {
  const cached = memStore.get(role);
  if (cached) return cached;
  if (typeof window === "undefined") return null;
  for (const store of [window.localStorage, window.sessionStorage]) {
    if (!store) continue;
    try {
      const raw = store.getItem(storageKey(role));
      if (!raw) continue;
      const parsed = JSON.parse(raw) as AccountRestrictionInfo;
      if (parsed && parsed.accountStatus) {
        memStore.set(role, parsed);
        return parsed;
      }
    } catch {
      /* ignore */
    }
  }
  return null;
}

export function clearRestrictionNotice(role: string): void {
  memStore.delete(role);
  if (typeof window === "undefined") return;
  try {
    window.localStorage?.removeItem(storageKey(role));
    window.sessionStorage?.removeItem(storageKey(role));
  } catch {
    /* ignore */
  }
}

export function parseRestrictionErrorPayload(
  payload: unknown,
  fallbackRole = "partner",
): AccountRestrictionInfo | null {
  if (!payload || typeof payload !== "object") return null;
  const root = payload as Record<string, any>;
  const detail =
    root["detail"] && typeof root["detail"] === "object"
      ? (root["detail"] as Record<string, any>)
      : root;

  if (detail["code"] === "ACCOUNT_RESTRICTED" || detail["restricted"] === true) {
    const st: RestrictionStatus =
      String(detail["accountStatus"] || "").toLowerCase() === "blocked" ? "blocked" : "suspended";
    return {
      code: "ACCOUNT_RESTRICTED",
      restricted: true,
      accountStatus: st,
      role: String(detail["role"] || fallbackRole),
      entityId: typeof detail["entityId"] === "string" ? detail["entityId"] : undefined,
      userId: typeof detail["userId"] === "string" ? detail["userId"] : undefined,
      name: typeof detail["name"] === "string" ? detail["name"] : undefined,
      phone: typeof detail["phone"] === "string" ? detail["phone"] : undefined,
      email: typeof detail["email"] === "string" ? detail["email"] : undefined,
      reason:
        typeof detail["reason"] === "string" && detail["reason"].trim()
          ? detail["reason"]
          : "Your store account has been restricted by QuickPress Trust & Safety.",
      restrictedAt: typeof detail["restrictedAt"] === "string" ? detail["restrictedAt"] : undefined,
      suspendedUntil: typeof detail["suspendedUntil"] === "string" ? detail["suspendedUntil"] : undefined,
      appealStatus: typeof detail["appealStatus"] === "string" ? detail["appealStatus"] : "none",
      appealSubmittedAt:
        typeof detail["appealSubmittedAt"] === "string" ? detail["appealSubmittedAt"] : undefined,
      supportPhone:
        typeof detail["supportPhone"] === "string" ? detail["supportPhone"] : "+91 9258730561",
      supportEmail:
        typeof detail["supportEmail"] === "string"
          ? detail["supportEmail"]
          : "official.quickpress@gmail.com",
      supportWhatsapp:
        typeof detail["supportWhatsapp"] === "string"
          ? detail["supportWhatsapp"]
          : "https://wa.me/919258730561",
      message:
        typeof detail["message"] === "string" && detail["message"].trim()
          ? detail["message"]
          : "Your QuickPress Partner Store is restricted. Please contact Support.",
    };
  }

  const rawText = typeof root["detail"] === "string" ? root["detail"] : "";
  const lower = rawText.toLowerCase();
  if (lower.includes("suspended") || lower.includes("blocked")) {
    const st: RestrictionStatus = lower.includes("blocked") ? "blocked" : "suspended";
    return {
      code: "ACCOUNT_RESTRICTED",
      restricted: true,
      accountStatus: st,
      role: fallbackRole,
      reason: rawText,
      supportPhone: "+91 9258730561",
      supportEmail: "official.quickpress@gmail.com",
      supportWhatsapp: "https://wa.me/919258730561",
      message: rawText,
    };
  }
  return null;
}

export function emitAccountRestricted(info: AccountRestrictionInfo): void {
  saveRestrictionNotice(info.role || "partner", info);
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent<AccountRestrictionInfo>(ACCOUNT_RESTRICTED_EVENT, { detail: info }));
  }
}

