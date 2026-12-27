import { useEffect, useState } from "react";
import { readSession, subscribeSession } from "@/api/core/session-store";
import type { Account } from "@/shared/types";

export type PermissionAction = "read" | "edit" | "payment" | "delete";

const MODULE_ALIASES: Record<string, string[]> = {
  "finance-engine": ["finance", "finance-engine", "financial"],
  finance: ["finance", "finance-engine", "financial"],
  wallet: ["wallet", "finance", "finance-engine"],
  notifications: ["notifications", "emails"],
  emails: ["emails", "notifications"],
};

export function isSuperAdminAccount(account?: Account | null): boolean {
  if (!account) return true;
  if (account.isSuperAdmin === true) return true;
  const role = String(account.role || "").toLowerCase();
  const dept = String(account.departmentRole || "").toLowerCase();
  const perms = account.permissions || [];

  if (
    role === "super_admin" ||
    role === "owner" ||
    !role ||
    dept.includes("super") ||
    perms.includes("all") ||
    perms.includes("*")
  ) {
    return true;
  }
  if (account.isSuperAdmin === false) return false;
  // Empty permissions array on an enrolled admin defaults only when no departmentRole exists
  if (perms.length === 0 && !dept) return true;
  return false;
}

const ORDERED_MODULE_ROUTES: Array<{ moduleId: string; route: string }> = [
  { moduleId: "dashboard", route: "/dashboard" },
  { moduleId: "orders", route: "/orders" },
  { moduleId: "customers", route: "/customers" },
  { moduleId: "partners", route: "/partners" },
  { moduleId: "b2b", route: "/b2b" },
  { moduleId: "riders", route: "/riders" },
  { moduleId: "delivery-kits", route: "/delivery-kits" },
  { moduleId: "services", route: "/services" },
  { moduleId: "cities", route: "/cities" },
  { moduleId: "support", route: "/support/customer" },
  { moduleId: "finance-engine", route: "/finance-engine" },
  { moduleId: "wallet", route: "/wallet" },
  { moduleId: "analytics", route: "/analytics" },
  { moduleId: "crm", route: "/crm" },
  { moduleId: "leads", route: "/leads" },
  { moduleId: "reviews", route: "/reviews" },
  { moduleId: "promotions", route: "/promotions" },
  { moduleId: "notifications", route: "/notifications/customer" },
  { moduleId: "coupons", route: "/coupons" },
  { moduleId: "referrals", route: "/referrals" },
  { moduleId: "memberships", route: "/memberships" },
  { moduleId: "staff", route: "/staff" },
  { moduleId: "settings", route: "/settings" },
];

export function getDefaultRouteForAccount(account?: Account | null): string {
  if (!account || isSuperAdminAccount(account)) {
    return "/dashboard";
  }
  for (const item of ORDERED_MODULE_ROUTES) {
    if (canPerformAction(item.moduleId, "read", account)) {
      return item.route;
    }
  }
  return "/dashboard";
}

export function canPerformAction(
  moduleId: string,
  action: PermissionAction,
  account?: Account | null
): boolean {
  if (!account) return true;
  if (isSuperAdminAccount(account)) return true;

  const perms = new Set(
    (account.permissions || []).map((p) => String(p).trim().toLowerCase()).filter(Boolean)
  );
  if (perms.has("all") || perms.has("*")) return true;

  const mod = moduleId.toLowerCase();
  const candidates = MODULE_ALIASES[mod] || [mod];

  for (const c of candidates) {
    if (perms.has(c)) return true;
    if (action === "read") {
      if (
        perms.has(`${c}:read`) ||
        perms.has(`${c}:view`) ||
        perms.has(`${c}:edit`) ||
        perms.has(`${c}:payment`) ||
        perms.has(`${c}:delete`)
      ) {
        return true;
      }
    } else if (action === "edit") {
      if (perms.has(`${c}:edit`)) return true;
    } else if (action === "payment") {
      if (perms.has(`${c}:payment`)) return true;
      if (
        (mod === "customers" ||
          mod === "partners" ||
          mod === "riders" ||
          mod === "orders" ||
          mod === "wallet" ||
          mod === "b2b" ||
          mod === "memberships" ||
          mod === "referrals") &&
        (perms.has("finance:payment") ||
          perms.has("finance-engine:payment") ||
          perms.has("wallet:payment"))
      ) {
        return true;
      }
    } else if (action === "delete") {
      if (perms.has(`${c}:delete`)) return true;
    }
  }
  return false;
}

export function resolveModuleFromPathname(pathname: string): string {
  const p = pathname.toLowerCase();
  if (p.startsWith("/orders")) return "orders";
  if (p.startsWith("/customers")) return "customers";
  if (p.startsWith("/partners") || p.startsWith("/b2b")) return p.startsWith("/b2b") ? "b2b" : "partners";
  if (p.startsWith("/riders")) return "riders";
  if (p.startsWith("/delivery-kits")) return "delivery-kits";
  if (p.startsWith("/services")) return "services";
  if (p.startsWith("/cities")) return "cities";
  if (p.startsWith("/finance-engine")) return "finance-engine";
  if (p.startsWith("/wallet")) return "wallet";
  if (p.startsWith("/coupons")) return "coupons";
  if (p.startsWith("/referrals")) return "referrals";
  if (p.startsWith("/memberships")) return "memberships";
  if (p.startsWith("/analytics")) return "analytics";
  if (p.startsWith("/reviews")) return "reviews";
  if (p.startsWith("/crm")) return "crm";
  if (p.startsWith("/leads")) return "leads";
  if (p.startsWith("/promotions")) return "promotions";
  if (p.startsWith("/notifications") || p.startsWith("/emails")) return "notifications";
  if (p.startsWith("/support")) return "support";
  if (p.startsWith("/staff")) return "staff";
  if (p.startsWith("/settings")) return "settings";
  return "dashboard";
}

export function getAreaScope(account?: Account | null): {
  allCities: boolean;
  allowedCities: string[];
  allowedPincodes: string[];
  label: string;
} {
  if (!account || isSuperAdminAccount(account) || account.allCities !== false) {
    return {
      allCities: true,
      allowedCities: [],
      allowedPincodes: [],
      label: account?.scope || "All India Cities",
    };
  }
  const cities = Array.isArray(account.allowedCities) ? account.allowedCities : [];
  const pins = Array.isArray(account.allowedPincodes) ? account.allowedPincodes : [];
  return {
    allCities: false,
    allowedCities: cities,
    allowedPincodes: pins,
    label: account.scope || (cities.length ? cities.join(", ") : "Assigned Area"),
  };
}

export function useStaffPermissions() {
  const [account, setAccount] = useState<Account | null>(() =>
    typeof window !== "undefined" ? readSession("admin")?.account || null : null
  );

  useEffect(() => {
    const sync = () => {
      setAccount(readSession("admin")?.account || null);
    };
    const unsub = subscribeSession(sync);
    sync();
    return unsub;
  }, []);

  const area = getAreaScope(account);
  const superAdmin = isSuperAdminAccount(account);

  return {
    account,
    isSuperAdmin: superAdmin,
    canRead: (moduleId: string) => canPerformAction(moduleId, "read", account),
    canEdit: (moduleId: string) => canPerformAction(moduleId, "edit", account),
    canPay: (moduleId: string) => canPerformAction(moduleId, "payment", account),
    canDelete: (moduleId: string) => canPerformAction(moduleId, "delete", account),
    ...area,
  };
}

