export type StaffModuleCategory =
  | "Dispatch & Ops"
  | "Stores & Catalog"
  | "Fleet & Logistics"
  | "Customers & CX"
  | "Finance & Payments"
  | "Marketing & Governance";

export type PermissionModuleDef = {
  key: string;
  label: string;
  category: StaffModuleCategory;
  description: string;
  supportsPayment: boolean;
  supportsDelete: boolean;
};

export const ALL_PERMISSION_MODULES: PermissionModuleDef[] = [
  {
    key: "dashboard",
    label: "Dashboard Overview",
    category: "Dispatch & Ops",
    description: "Executive business KPIs, order pipeline & territory snapshots",
    supportsPayment: false,
    supportsDelete: false,
  },
  {
    key: "orders",
    label: "Orders & Dispatch",
    category: "Dispatch & Ops",
    description: "View orders, update status, mark COD paid or process refunds",
    supportsPayment: true,
    supportsDelete: false,
  },
  {
    key: "crm",
    label: "Geo & CRM Map",
    category: "Dispatch & Ops",
    description: "Live radar clusters and spatial entity directories",
    supportsPayment: false,
    supportsDelete: false,
  },
  {
    key: "cities",
    label: "Cities, Areas & Pincodes",
    category: "Dispatch & Ops",
    description: "Serviceable hubs, pincodes, zones and delivery boundaries",
    supportsPayment: false,
    supportsDelete: true,
  },
  {
    key: "partners",
    label: "Partner Stores & 360°",
    category: "Stores & Catalog",
    description: "Store KYC approvals, status controls, wallet topups & commission rates",
    supportsPayment: true,
    supportsDelete: false,
  },
  {
    key: "services",
    label: "Services & Rate Cards",
    category: "Stores & Catalog",
    description: "Garment catalog, categories and pricing sync",
    supportsPayment: false,
    supportsDelete: true,
  },
  {
    key: "b2b",
    label: "B2B Enterprise Accounts",
    category: "Stores & Catalog",
    description: "Corporate contracts, institutional orders and billing",
    supportsPayment: true,
    supportsDelete: false,
  },
  {
    key: "riders",
    label: "Riders & Fleet",
    category: "Fleet & Logistics",
    description: "Captain/Own-Fleet KYC approvals, COD settlements & wallet payouts",
    supportsPayment: true,
    supportsDelete: false,
  },
  {
    key: "delivery-kits",
    label: "Delivery Kits & EMI",
    category: "Fleet & Logistics",
    description: "Kit assignments, stock pricing and EMI collection status",
    supportsPayment: true,
    supportsDelete: false,
  },
  {
    key: "customers",
    label: "Customer Control & 360°",
    category: "Customers & CX",
    description: "Profiles, block/suspend, wallet +/-, loyalty points & direct refunds",
    supportsPayment: true,
    supportsDelete: false,
  },
  {
    key: "support",
    label: "Support Desks (4 Desks)",
    category: "Customers & CX",
    description: "Customer, Partner, Fleet & Legal tickets + wallet compensation",
    supportsPayment: true,
    supportsDelete: false,
  },
  {
    key: "reviews",
    label: "360° Mutual Reviews",
    category: "Customers & CX",
    description: "Partner and Rider ratings audit and moderation",
    supportsPayment: false,
    supportsDelete: false,
  },
  {
    key: "leads",
    label: "Inbound Website Leads",
    category: "Customers & CX",
    description: "Store/Rider inquiries, contact notes & conversion status",
    supportsPayment: false,
    supportsDelete: true,
  },
  {
    key: "finance-engine",
    label: "Finance, Payouts & Rules",
    category: "Finance & Payments",
    description: "Financial KPIs, payouts/settlements, COD vault, expenses & tax rules",
    supportsPayment: true,
    supportsDelete: false,
  },
  {
    key: "wallet",
    label: "Wallet & Escrow Ledger",
    category: "Finance & Payments",
    description: "Direct wallet adjustments, settlement credits & cash reconciliation",
    supportsPayment: true,
    supportsDelete: false,
  },
  {
    key: "coupons",
    label: "Promo Coupons",
    category: "Finance & Payments",
    description: "Discount codes, validity rules and redemption limits",
    supportsPayment: false,
    supportsDelete: true,
  },
  {
    key: "referrals",
    label: "Referral Rewards",
    category: "Finance & Payments",
    description: "Referral reward payouts and campaign rules",
    supportsPayment: true,
    supportsDelete: false,
  },
  {
    key: "memberships",
    label: "Memberships (Quick+)",
    category: "Finance & Payments",
    description: "VIP subscription plans and billing records",
    supportsPayment: true,
    supportsDelete: false,
  },
  {
    key: "analytics",
    label: "Executive Analytics",
    category: "Finance & Payments",
    description: "Unit economics, cohorts and operational metrics",
    supportsPayment: false,
    supportsDelete: false,
  },
  {
    key: "promotions",
    label: "Promotions, Banners & Jobs",
    category: "Marketing & Governance",
    description: "App stories, hero banners, blog articles and hiring posts",
    supportsPayment: false,
    supportsDelete: true,
  },
  {
    key: "notifications",
    label: "Messaging & Email Hub",
    category: "Marketing & Governance",
    description: "Customer, Partner & Rider Push/WhatsApp/SMS/Email & agreements",
    supportsPayment: false,
    supportsDelete: true,
  },
  {
    key: "staff",
    label: "Staff, Roles & Audit Logs",
    category: "Marketing & Governance",
    description: "Manage staff access, area locks and inspect immutable audit logs",
    supportsPayment: false,
    supportsDelete: true,
  },
  {
    key: "settings",
    label: "Platform Settings",
    category: "Marketing & Governance",
    description: "System configurations and operational defaults",
    supportsPayment: false,
    supportsDelete: false,
  },
];

export const ROLE_PRESETS: Record<
  string,
  { role: string; summary: string; permissions: string[]; defaultAllCities: boolean }
> = {
  "Super Admin": {
    role: "Super Admin",
    summary: "Full unrestricted authority across all modules, payments, areas and staff.",
    defaultAllCities: true,
    permissions: ["all", "*"],
  },
  "Operations Admin": {
    role: "Operations Admin",
    summary: "Manage Orders, Partners, Riders, Customers, Services, Cities and Support (no payout execution).",
    defaultAllCities: true,
    permissions: [
      "dashboard:read",
      "orders:read",
      "orders:edit",
      "crm:read",
      "cities:read",
      "cities:edit",
      "partners:read",
      "partners:edit",
      "services:read",
      "services:edit",
      "riders:read",
      "riders:edit",
      "delivery-kits:read",
      "delivery-kits:edit",
      "customers:read",
      "customers:edit",
      "support:read",
      "support:edit",
      "reviews:read",
      "notifications:read",
      "notifications:edit",
    ],
  },
  "City Operations Lead": {
    role: "City Operations Lead",
    summary: "Area-scoped manager for Orders, Stores, Riders, Customers, Support & Leads inside assigned cities.",
    defaultAllCities: false,
    permissions: [
      "dashboard:read",
      "orders:read",
      "orders:edit",
      "partners:read",
      "partners:edit",
      "riders:read",
      "riders:edit",
      "customers:read",
      "support:read",
      "support:edit",
      "leads:read",
      "leads:edit",
      "notifications:read",
      "notifications:edit",
    ],
  },
  "Finance & Payments Lead": {
    role: "Finance & Payments Lead",
    summary: "Authorized to execute Settlements, Payouts, Wallet +/- adjustments, Refunds and COD reconciliation.",
    defaultAllCities: true,
    permissions: [
      "dashboard:read",
      "finance-engine:read",
      "finance-engine:edit",
      "finance-engine:payment",
      "wallet:read",
      "wallet:payment",
      "orders:read",
      "orders:payment",
      "customers:read",
      "customers:payment",
      "partners:read",
      "partners:payment",
      "riders:read",
      "riders:payment",
      "delivery-kits:read",
      "delivery-kits:payment",
      "referrals:read",
      "referrals:payment",
      "memberships:read",
      "memberships:payment",
      "analytics:read",
    ],
  },
  "Support Lead": {
    role: "Support Lead",
    summary: "Handle Customer, Partner, Fleet & Legal tickets, view orders/profiles (read-only finance unless granted).",
    defaultAllCities: true,
    permissions: [
      "dashboard:read",
      "orders:read",
      "customers:read",
      "partners:read",
      "riders:read",
      "support:read",
      "support:edit",
      "reviews:read",
      "leads:read",
      "leads:edit",
      "notifications:read",
      "notifications:edit",
    ],
  },
  "Read-Only Auditor": {
    role: "Read-Only Auditor",
    summary: "View-only access across Operations, Finance ledgers, and immutable Audit Logs with zero edit/payment rights.",
    defaultAllCities: true,
    permissions: [
      "dashboard:read",
      "orders:read",
      "customers:read",
      "partners:read",
      "riders:read",
      "finance-engine:read",
      "wallet:read",
      "analytics:read",
      "reviews:read",
      "staff:read",
    ],
  },
};

export function summarizeStaffCapabilities(member: {
  permissions?: string[];
  isSuperAdmin?: boolean;
}): {
  readCount: number;
  editCount: number;
  paymentCount: number;
  deleteCount: number;
  hasPayment: boolean;
} {
  const perms = new Set(
    (member.permissions || []).map((p) => String(p).toLowerCase())
  );
  if (member.isSuperAdmin || perms.has("all") || perms.has("*")) {
    const payMods = ALL_PERMISSION_MODULES.filter((m) => m.supportsPayment).length;
    const delMods = ALL_PERMISSION_MODULES.filter((m) => m.supportsDelete).length;
    return {
      readCount: ALL_PERMISSION_MODULES.length,
      editCount: ALL_PERMISSION_MODULES.length,
      paymentCount: payMods,
      deleteCount: delMods,
      hasPayment: true,
    };
  }
  let readCount = 0;
  let editCount = 0;
  let paymentCount = 0;
  let deleteCount = 0;
  for (const mod of ALL_PERMISSION_MODULES) {
    const k = mod.key;
    const bare = perms.has(k) || (k === "finance-engine" && perms.has("finance"));
    const hasPay = perms.has(`${k}:payment`) || (k === "finance-engine" && perms.has("finance:payment"));
    const hasEdit = bare || perms.has(`${k}:edit`) || (k === "finance-engine" && perms.has("finance:edit"));
    const hasDel = perms.has(`${k}:delete`);
    const hasRead =
      bare ||
      hasPay ||
      hasEdit ||
      hasDel ||
      perms.has(`${k}:read`) ||
      perms.has(`${k}:view`) ||
      (k === "finance-engine" && (perms.has("finance:read") || perms.has("finance:view")));
    if (hasRead) readCount++;
    if (hasEdit) editCount++;
    if (hasPay) paymentCount++;
    if (hasDel) deleteCount++;
  }
  return {
    readCount,
    editCount,
    paymentCount,
    deleteCount,
    hasPayment: paymentCount > 0,
  };
}

export function moduleHasPermission(
  rawPerms: string[],
  key: string,
  action: "read" | "edit" | "payment" | "delete"
): boolean {
  const perms = new Set(
    rawPerms.map((p) => String(p).trim().toLowerCase()).filter(Boolean)
  );
  if (perms.has("all") || perms.has("*")) return true;
  if (perms.has(key)) return true;
  if (action === "read") {
    return (
      perms.has(`${key}:read`) ||
      perms.has(`${key}:view`) ||
      perms.has(`${key}:edit`) ||
      perms.has(`${key}:payment`) ||
      perms.has(`${key}:delete`) ||
      (key === "finance-engine" &&
        (perms.has("finance:read") ||
          perms.has("finance:view") ||
          perms.has("finance:edit") ||
          perms.has("finance:payment")))
    );
  }
  if (key === "finance-engine") {
    return perms.has(`${key}:${action}`) || perms.has(`finance:${action}`);
  }
  return perms.has(`${key}:${action}`);
}

export function toggleModulePermission(
  rawPerms: string[],
  modKey: string,
  action: "read" | "edit" | "payment" | "delete"
): string[] {
  const next = new Set(
    rawPerms.map((p) => String(p).trim().toLowerCase()).filter(Boolean)
  );
  if (next.has("all") || next.has("*")) {
    next.delete("all");
    next.delete("*");
  }
  if (next.has(modKey)) {
    next.delete(modKey);
    next.add(`${modKey}:read`);
    next.add(`${modKey}:edit`);
  }
  if (next.has(`${modKey}:view`)) {
    next.delete(`${modKey}:view`);
    next.add(`${modKey}:read`);
  }

  const token = `${modKey}:${action}`;
  if (next.has(token)) {
    next.delete(token);
    if (action === "read") {
      next.delete(`${modKey}:edit`);
      next.delete(`${modKey}:payment`);
      next.delete(`${modKey}:delete`);
    }
  } else {
    next.add(token);
    next.add(`${modKey}:read`);
  }
  return Array.from(next).sort();
}

