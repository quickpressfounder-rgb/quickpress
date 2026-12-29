import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Bell,
  ChevronDown,
  ChevronsUpDown,
  ClipboardList,
  ExternalLink,
  Eye,
  HelpCircle,
  LogOut,
  MapPin,
  Menu,
  Package,
  PanelLeft,
  Search,
  Settings,
  Shield,
  ShieldAlert,
  ShieldCheck,
  UserCog,
  X,
} from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/shared/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/shared/ui/dropdown-menu";
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@/shared/ui/sheet";
import { adminNavItems, adminRoutes } from "../navigation/admin-routes";
import { adminLogout, fetchMyAdminAccount } from "../api/auth";
import { clearSession, readSession, subscribeSession } from "../api/core/session-store";
import { joinRoom, onRealtimeEvent } from "../api/core/socket-client";
import { fetchOrder, fetchOrders, type AdminOrder, type OrderDetail } from "../api/orders";
import type { Account, AuthSession } from "@/shared/types";

import { CommandPalette } from "./CommandPalette";
import {
  canPerformAction,
  getAreaScope,
  getDefaultRouteForAccount,
  isSuperAdminAccount as rbacIsSuperAdmin,
  resolveModuleFromPathname,
} from "../lib/rbac";

const NAV_SECTIONS: Array<{
  section: string;
  groups: Array<{ id: string; title: string; iconKey: string; items: readonly string[] }>;
}> = [
  {
    section: "OPERATIONS",
    groups: [
      {
        id: "dispatch",
        title: "Dispatch & Ops",
        iconKey: "dashboard",
        items: ["dashboard", "orders", "crm", "cities"],
      },
      {
        id: "stores",
        title: "Stores & Catalog",
        iconKey: "partners",
        items: ["partners", "services", "b2b"],
      },
      {
        id: "fleet",
        title: "Fleet & Logistics",
        iconKey: "riders",
        items: ["riders", "delivery-kits"],
      },
      {
        id: "customer",
        title: "Customers & CX",
        iconKey: "customers",
        items: ["customers", "support", "reviews", "leads"],
      },
    ],
  },
  {
    section: "FINANCE & GROWTH",
    groups: [
      {
        id: "finance",
        title: "Finance & Wallets",
        iconKey: "finance-engine",
        items: ["finance-engine", "wallet", "memberships", "coupons", "referrals", "analytics"],
      },
    ],
  },
  {
    section: "GOVERNANCE",
    groups: [
      {
        id: "governance",
        title: "Marketing & Staff",
        iconKey: "settings",
        items: ["promotions", "notifications", "staff", "settings"],
      },
    ],
  },
];

const DEPT_STORAGE_KEY = "quickpress-admin-open-depts";
const SIDEBAR_COLLAPSED_KEY = "quickpress-admin-sidebar-collapsed";

export function isSuperAdminAccount(account?: Account | null): boolean {
  return rbacIsSuperAdmin(account);
}

export function canAccessModule(moduleId: string, account?: Account | null): boolean {
  return canPerformAction(moduleId, "read", account);
}

function getAvatarInitials(name?: string, email?: string): string {
  if (name && name.trim()) {
    const parts = name.trim().split(/\s+/).filter(Boolean);
    if (parts.length >= 2 && parts[0] && parts[1]) {
      return ((parts[0][0] || "") + (parts[1][0] || "")).toUpperCase();
    }
    if (parts.length >= 1 && parts[0]) {
      return parts[0].slice(0, 2).toUpperCase();
    }
  }
  if (email && email.trim()) {
    return email.slice(0, 2).toUpperCase();
  }
  return "QP";
}

export const FINANCE_SUB_ITEMS: ReadonlyArray<{
  id: string;
  label: string;
  to: string;
  search?: { tab: string };
}> = [
  { id: "overview", label: "One-View Overview", to: "/finance-engine", search: { tab: "overview" } },
  { id: "today-payouts", label: "Today Due", to: "/finance-engine/today-payouts" },
  { id: "payouts", label: "Payouts & Vault", to: "/finance-engine", search: { tab: "settlements" } },
  { id: "order-audit", label: "Paisa Order Audit", to: "/finance-engine", search: { tab: "order-audit" } },
  { id: "tax-center", label: "Expenses & Tax Ledger", to: "/finance-engine", search: { tab: "tax-center" } },
  { id: "tax-rules", label: "Tax Rules", to: "/finance-engine/tax-rules" },
  { id: "finance-rules", label: "Finance Rules", to: "/finance-engine/rules" },
];

export const SUPPORT_SUB_ITEMS = [
  { id: "customer", label: "Customer Support", to: "/support/customer" },
  { id: "partner", label: "Partner Support", to: "/support/partner" },
  { id: "fleet", label: "Fleet Support", to: "/support/fleet" },
  { id: "legal", label: "Legal Support", to: "/support/legal" },
] as const;

export const COMMUNICATIONS_SUB_ITEMS = [
  { id: "customer", label: "Customer", to: "/notifications/customer" },
  { id: "partner", label: "Partner", to: "/notifications/partner" },
  { id: "rider", label: "Rider", to: "/notifications/rider" },
] as const;

function SidebarNav({
  collapsed = false,
  onNavigate,
  account,
}: {
  collapsed?: boolean;
  onNavigate?: () => void;
  account?: Account | null | undefined;
}) {
  const navigate = useNavigate();
  const location = useRouterState({ select: (s) => s.location });
  const pathname = location.pathname;
  const locationSearch = location.search as any;
  const isFinanceRoute =
    pathname === "/finance-engine" || pathname.startsWith("/finance-engine/");
  const isSupportRoute =
    pathname === "/support" || pathname.startsWith("/support/");
  const [supportExpanded, setSupportExpanded] = useState(true);
  const isCommsRoute =
    pathname === "/notifications" ||
    pathname.startsWith("/notifications/") ||
    pathname === "/emails" ||
    pathname.startsWith("/emails/");
  const [commsExpanded, setCommsExpanded] = useState(true);

  const activeDeptId =
    NAV_SECTIONS.flatMap((s) => s.groups).find((g) =>
      g.items.some((id) => {
        const entry = adminNavItems.find((i) => i.id === id);
        if (!entry) return false;
        return pathname === entry.to || pathname.startsWith(`${entry.to}/`);
      })
    )?.id || "dispatch";

  const [openDepts, setOpenDepts] = useState<Record<string, boolean>>(() => {
    const defaults: Record<string, boolean> = {
      dispatch: true,
      stores: false,
      fleet: false,
      customer: false,
      finance: false,
      governance: false,
    };
    if (typeof window === "undefined") return { ...defaults, [activeDeptId]: true };
    try {
      const saved = window.localStorage.getItem(DEPT_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        return { ...defaults, ...parsed, [activeDeptId]: true };
      }
    } catch {
      /* ignore */
    }
    return { ...defaults, [activeDeptId]: true };
  });

  useEffect(() => {
    setOpenDepts((prev) => {
      if (prev[activeDeptId]) return prev;
      const next = { ...prev, [activeDeptId]: true };
      try {
        window.localStorage.setItem(DEPT_STORAGE_KEY, JSON.stringify(next));
      } catch {
        /* ignore */
      }
      return next;
    });
  }, [activeDeptId]);

  const toggleDept = (deptId: string) => {
    setOpenDepts((prev) => {
      const next = { ...prev, [deptId]: !prev[deptId] };
      try {
        window.localStorage.setItem(DEPT_STORAGE_KEY, JSON.stringify(next));
      } catch {
        /* ignore */
      }
      return next;
    });
  };

  const currentFinanceTab =
    locationSearch?.tab ||
    (typeof window !== "undefined"
      ? new URLSearchParams(window.location.search).get("tab")
      : null) ||
    (isFinanceRoute ? "overview" : "");

  return (
    <nav className="flex-1 overflow-y-auto px-2 pb-3 space-y-1 no-scrollbar">
      {NAV_SECTIONS.map((sec) => {
        const visibleGroups = sec.groups
          .map((g) => ({
            ...g,
            entries: adminNavItems.filter(
              (i) => g.items.includes(i.id) && canAccessModule(i.id, account)
            ),
          }))
          .filter((g) => g.entries.length > 0);

        if (visibleGroups.length === 0) return null;

        return (
          <div key={sec.section}>
            {!collapsed ? (
              <div className="px-2 mt-4 mb-2 text-[12px] font-medium uppercase tracking-wide text-[#717680] leading-4">
                {sec.section}
              </div>
            ) : (
              <div className="my-2 border-t border-[#e5e5e5]" />
            )}

            <div className="space-y-0.5">
              {visibleGroups.map((group) => {
                const isGroupActive = group.entries.some(
                  (entry) => pathname === entry.to || pathname.startsWith(`${entry.to}/`)
                );
                const isDeptOpen = collapsed ? false : Boolean(openDepts[group.id]);
                const GroupIcon =
                  adminNavItems.find((i) => i.id === group.iconKey)?.icon ||
                  group.entries[0]!.icon;

                if (collapsed) {
                  const firstEntry = group.entries[0]!;
                  return (
                    <button
                      key={group.id}
                      type="button"
                      title={group.title}
                      onClick={() => {
                        void navigate({ to: firstEntry.to });
                        onNavigate?.();
                      }}
                      className={`flex h-9 w-full items-center justify-center rounded-lg transition-colors cursor-pointer ${
                        isGroupActive
                          ? "bg-white text-[#286cf0] shadow-[inset_0_0_0_1px_#e5e5e5,0_1px_2px_0_rgba(0,0,0,0.06)]"
                          : "text-[#404040] hover:bg-black/[0.04]"
                      }`}
                    >
                      <GroupIcon className="size-4.5" />
                    </button>
                  );
                }

                return (
                  <div key={group.id} className="space-y-0.5">
                    {/* Eyris Collapsible Parent */}
                    <button
                      type="button"
                      onClick={() => toggleDept(group.id)}
                      className={`flex h-9 w-full items-center justify-between rounded-lg px-2 text-[14px] font-semibold leading-[21px] transition-colors cursor-pointer ${
                        isGroupActive
                          ? "text-[#286cf0]"
                          : "text-[#404040] hover:bg-black/[0.04]"
                      }`}
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        <GroupIcon className="size-[18px] shrink-0" />
                        <span className="truncate">{group.title}</span>
                      </span>
                      <ChevronDown
                        className={`size-4 shrink-0 transition-transform duration-150 ${
                          isDeptOpen ? "rotate-180" : ""
                        }`}
                      />
                    </button>

                    {/* Eyris Vertical 2px Tree Connector List */}
                    {isDeptOpen && (
                      <div className="space-y-0.5">
                        {group.entries.map((item) => {
                          const active =
                            pathname === item.to || pathname.startsWith(`${item.to}/`);

                          if (item.id === "finance-engine") {
                            return (
                              <div key={item.id} className="space-y-0.5">
                                <button
                                  type="button"
                                  onClick={() => {
                                    void navigate({
                                      to: "/finance-engine",
                                      search: { tab: "overview" },
                                    });
                                    onNavigate?.();
                                  }}
                                  className={`relative flex h-9 w-full items-center gap-2.5 rounded-lg pl-2 pr-2 text-[14px] font-semibold transition-all cursor-pointer ${
                                    isFinanceRoute
                                      ? "bg-white text-[#286cf0] shadow-[inset_0_0_0_1px_#e5e5e5,0_1px_3px_0_rgba(0,0,0,0.08)]"
                                      : "text-[#404040] hover:bg-black/[0.04]"
                                  }`}
                                >
                                  <span
                                    className={`w-[2px] rounded-full shrink-0 ml-[7px] mr-2 ${
                                      isFinanceRoute
                                        ? "h-[24px] bg-[#286cf0]"
                                        : "h-9 bg-[#d5d7da]"
                                    }`}
                                  />
                                  <span className="truncate">{item.label}</span>
                                </button>

                                {isFinanceRoute && (
                                  <div className="space-y-0.5 pl-4">
                                    {FINANCE_SUB_ITEMS.map((sub) => {
                                      const isSubActive =
                                        isFinanceRoute &&
                                        (sub.id === "tax-rules"
                                          ? pathname.startsWith("/finance-engine/tax-rules") ||
                                            currentFinanceTab === "tax-rules"
                                          : sub.id === "finance-rules"
                                            ? pathname.startsWith("/finance-engine/rules") ||
                                              currentFinanceTab === "rules"
                                            : sub.id === "today-payouts"
                                              ? pathname.startsWith("/finance-engine/today-payouts") ||
                                                currentFinanceTab === "today-payouts"
                                              : sub.id === "payouts"
                                                ? currentFinanceTab === "settlements" ||
                                                  currentFinanceTab === "payouts" ||
                                                  currentFinanceTab === "cod" ||
                                                  pathname.startsWith("/finance-engine/partner") ||
                                                  pathname.startsWith("/finance-engine/rider")
                                                : sub.id === "tax-center"
                                                  ? currentFinanceTab === "tax-center"
                                                  : sub.id === "order-audit"
                                                    ? currentFinanceTab === "order-audit"
                                                    : currentFinanceTab === "overview" ||
                                                      (!currentFinanceTab &&
                                                        (pathname === "/finance-engine" ||
                                                          pathname === "/finance-engine/")));
                                      return (
                                        <Link
                                          key={sub.id}
                                          to={sub.to as any}
                                          {...(sub.search ? { search: sub.search as any } : {})}
                                          onClick={onNavigate}
                                          className={`flex h-8 items-center gap-2 rounded-lg pl-2 pr-2 text-[13px] font-medium transition-colors ${
                                            isSubActive
                                              ? "bg-white text-[#286cf0] font-semibold shadow-[inset_0_0_0_1px_#e5e5e5]"
                                              : "text-[#717680] hover:text-[#171717] hover:bg-black/[0.03]"
                                          }`}
                                        >
                                          <span
                                            className={`w-[2px] rounded-full shrink-0 ml-1 mr-1.5 ${
                                              isSubActive
                                                ? "h-4 bg-[#286cf0]"
                                                : "h-8 bg-[#e5e5e5]"
                                            }`}
                                          />
                                          <span className="truncate">{sub.label}</span>
                                        </Link>
                                      );
                                    })}
                                  </div>
                                )}
                              </div>
                            );
                          }

                          if (item.id === "notifications") {
                            return (
                              <div key={item.id} className="space-y-0.5">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setCommsExpanded((prev) => !prev);
                                    if (!isCommsRoute) {
                                      void navigate({ to: "/notifications/customer" as any });
                                      onNavigate?.();
                                    }
                                  }}
                                  className={`relative flex h-9 w-full items-center justify-between gap-2 rounded-lg pl-2 pr-2 text-[14px] font-semibold transition-all cursor-pointer ${
                                    isCommsRoute
                                      ? "bg-white text-[#286cf0] shadow-[inset_0_0_0_1px_#e5e5e5,0_1px_3px_0_rgba(0,0,0,0.08)]"
                                      : "text-[#404040] hover:bg-black/[0.04]"
                                  }`}
                                >
                                  <span className="flex items-center min-w-0">
                                    <span
                                      className={`w-[2px] rounded-full shrink-0 ml-[7px] mr-3 ${
                                        isCommsRoute
                                          ? "h-[24px] bg-[#286cf0]"
                                          : "h-9 bg-[#d5d7da]"
                                      }`}
                                    />
                                    <span className="truncate">{item.label}</span>
                                  </span>
                                  <ChevronDown
                                    className={`size-3.5 shrink-0 text-[#717680] transition-transform duration-150 ${
                                      commsExpanded || isCommsRoute ? "rotate-180" : ""
                                    }`}
                                  />
                                </button>

                                {(commsExpanded || isCommsRoute) && (
                                  <div className="space-y-0.5 pl-4">
                                    {COMMUNICATIONS_SUB_ITEMS.map((sub) => {
                                      const isSubActive =
                                        pathname.startsWith(sub.to) ||
                                        (sub.id === "customer" &&
                                          (pathname === "/notifications" ||
                                            pathname === "/notifications/" ||
                                            pathname === "/emails"));
                                      return (
                                        <Link
                                          key={sub.id}
                                          to={sub.to as any}
                                          onClick={onNavigate}
                                          className={`flex h-8 items-center gap-2 rounded-lg pl-2 pr-2 text-[13px] font-medium transition-colors ${
                                            isSubActive
                                              ? "bg-white text-[#286cf0] font-semibold shadow-[inset_0_0_0_1px_#e5e5e5]"
                                              : "text-[#717680] hover:text-[#171717] hover:bg-black/[0.03]"
                                          }`}
                                        >
                                          <span
                                            className={`w-[2px] rounded-full shrink-0 ml-1 mr-1.5 ${
                                              isSubActive
                                                ? "h-4 bg-[#286cf0]"
                                                : "h-8 bg-[#e5e5e5]"
                                            }`}
                                          />
                                          <span className="truncate">{sub.label}</span>
                                        </Link>
                                      );
                                    })}
                                  </div>
                                )}
                              </div>
                            );
                          }

                          if (item.id === "support") {
                            return (
                              <div key={item.id} className="space-y-0.5">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setSupportExpanded((prev) => !prev);
                                    if (!isSupportRoute) {
                                      void navigate({ to: "/support/customer" as any });
                                      onNavigate?.();
                                    }
                                  }}
                                  className={`relative flex h-9 w-full items-center justify-between gap-2 rounded-lg pl-2 pr-2 text-[14px] font-semibold transition-all cursor-pointer ${
                                    isSupportRoute
                                      ? "bg-white text-[#286cf0] shadow-[inset_0_0_0_1px_#e5e5e5,0_1px_3px_0_rgba(0,0,0,0.08)]"
                                      : "text-[#404040] hover:bg-black/[0.04]"
                                  }`}
                                >
                                  <span className="flex items-center min-w-0">
                                    <span
                                      className={`w-[2px] rounded-full shrink-0 ml-[7px] mr-3 ${
                                        isSupportRoute
                                          ? "h-[24px] bg-[#286cf0]"
                                          : "h-9 bg-[#d5d7da]"
                                      }`}
                                    />
                                    <span className="truncate">{item.label}</span>
                                  </span>
                                  <ChevronDown
                                    className={`size-3.5 shrink-0 text-[#717680] transition-transform duration-150 ${
                                      supportExpanded || isSupportRoute ? "rotate-180" : ""
                                    }`}
                                  />
                                </button>

                                {(supportExpanded || isSupportRoute) && (
                                  <div className="space-y-0.5 pl-4">
                                    {SUPPORT_SUB_ITEMS.map((sub) => {
                                      const isSubActive =
                                        pathname === sub.to ||
                                        pathname.startsWith(`${sub.to}/`) ||
                                        (sub.id === "customer" &&
                                          (pathname === "/support" || pathname === "/support/"));
                                      return (
                                        <Link
                                          key={sub.id}
                                          to={sub.to as any}
                                          onClick={onNavigate}
                                          className={`flex h-8 items-center gap-2 rounded-lg pl-2 pr-2 text-[13px] font-medium transition-colors ${
                                            isSubActive
                                              ? "bg-white text-[#286cf0] font-semibold shadow-[inset_0_0_0_1px_#e5e5e5]"
                                              : "text-[#717680] hover:text-[#171717] hover:bg-black/[0.03]"
                                          }`}
                                        >
                                          <span
                                            className={`w-[2px] rounded-full shrink-0 ml-1 mr-1.5 ${
                                              isSubActive
                                                ? "h-4 bg-[#286cf0]"
                                                : "h-8 bg-[#e5e5e5]"
                                            }`}
                                          />
                                          <span className="truncate">{sub.label}</span>
                                        </Link>
                                      );
                                    })}
                                  </div>
                                )}
                              </div>
                            );
                          }

                          return (
                            <Link
                              key={item.id}
                              to={item.to}
                              onClick={onNavigate}
                              className={`relative flex h-9 w-full items-center rounded-lg pl-2 pr-2 text-[14px] font-semibold transition-all ${
                                active
                                  ? "bg-white text-[#286cf0] shadow-[inset_0_0_0_1px_#e5e5e5,0_1px_3px_0_rgba(0,0,0,0.08)]"
                                  : "text-[#404040] hover:bg-black/[0.04]"
                              }`}
                            >
                              <span
                                className={`w-[2px] rounded-full shrink-0 ml-[7px] mr-3 ${
                                  active ? "h-[24px] bg-[#286cf0]" : "h-9 bg-[#d5d7da]"
                                }`}
                              />
                              <span className="truncate">{item.label}</span>
                            </Link>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        );
      })}
    </nav>
  );
}

function BrandBlock({ collapsed = false }: { collapsed?: boolean }) {
  return (
    <div className={`flex h-[60px] items-center ${collapsed ? "justify-center px-2" : "px-4"} shrink-0`}>
      <Link to="/dashboard" className="flex items-center gap-2.5 min-w-0">
        <div className="flex size-8 items-center justify-center rounded-lg bg-[#286cf0] text-white shrink-0">
          <Shield className="size-4" />
        </div>
        {!collapsed && (
          <span className="text-[19px] font-bold tracking-tight text-[#171717] truncate">
            quickpress
          </span>
        )}
      </Link>
    </div>
  );
}

export function AdminShell({
  title,
  subtitle,
  description,
  actions,
  children,
}: {
  title: string;
  subtitle?: string | undefined;
  description?: string | undefined;
  actions?: ReactNode;
  children: ReactNode;
}) {
  const subtitleText = subtitle ?? description;
  const navigate = useNavigate();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const [mobileOpen, setMobileOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    if (typeof window === "undefined") return false;
    try {
      return window.localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === "1";
    } catch {
      return false;
    }
  });
  const [scrolledHeader, setScrolledHeader] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolledHeader(window.scrollY > 8);
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  const toggleSidebarCollapse = () => {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(SIDEBAR_COLLAPSED_KEY, next ? "1" : "0");
      } catch {
        /* ignore */
      }
      return next;
    });
  };

  // Active Session and RBAC identity (live-synced against /api/auth/me on mount & focus)
  const [session, setSession] = useState<AuthSession | null>(null);
  useEffect(() => {
    setSession(readSession("admin"));
    const unsubscribe = subscribeSession(() => {
      setSession(readSession("admin"));
    });
    return unsubscribe;
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;
    let cancelled = false;
    const syncMe = () => {
      const cur = readSession("admin");
      if (!cur?.token) return;
      fetchMyAdminAccount().catch((err: any) => {
        if (cancelled) return;
        const st = Number(err?.status || 0);
        if (st === 401 || st === 403) {
          clearSession("admin");
          window.location.href = "/auth";
        }
      });
    };
    syncMe();
    const onFocus = () => syncMe();
    window.addEventListener("focus", onFocus);
    const curUserId = readSession("admin")?.account?.id;
    const leaveStaffRoom = curUserId ? joinRoom(`user:${curUserId}`) : () => {};
    const unsubAccessUpdated = onRealtimeEvent("staff.access_updated", () => {
      syncMe();
    });
    return () => {
      cancelled = true;
      window.removeEventListener("focus", onFocus);
      leaveStaffRoom();
      unsubAccessUpdated();
    };
  }, []);

  const account = session?.account;
  const isSuper = isSuperAdminAccount(account);
  const staffName = account?.name || (isSuper ? "Super Admin" : "Staff Member");
  const staffEmail = account?.email || "";
  const staffRole = account?.departmentRole || (isSuper ? "Super Admin" : "Operations Staff");
  const areaScope = getAreaScope(account);
  const staffScope = areaScope.label;
  const avatarLetters = getAvatarInitials(staffName, staffEmail);

  const currentNavEntry = adminNavItems.find(
    (item) =>
      pathname === item.to ||
      (item.to !== "/dashboard" && pathname.startsWith(`${item.to}/`))
  );
  const currentModuleId = resolveModuleFromPathname(pathname);
  const isModuleAllowed = canAccessModule(currentModuleId, account);
  const canEditModule = canPerformAction(currentModuleId, "edit", account);

  // Global Search State & Command Palette (⌘K)
  const [searchQuery, setSearchQuery] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchBarExpanded, setSearchBarExpanded] = useState(false);
  const [commandOpen, setCommandOpen] = useState(false);
  const [isSearching, setIsSearching] = useState(false);
  const [searchResults, setSearchResults] = useState<any | null>(null);

  // Live Active Orders Drawer
  const [activeOrders, setActiveOrders] = useState<AdminOrder[]>([]);
  const activeOrdersSigRef = useRef<string>("");
  const lastActiveOrdersLoadAtRef = useRef<number>(0);
  const [monitorOpen, setMonitorOpen] = useState(false);
  const [inspectedOrder, setInspectedOrder] = useState<OrderDetail | null>(null);
  const [inspectLoading, setInspectLoading] = useState(false);

  useEffect(() => {
    let active = true;
    let debounceTimer: ReturnType<typeof setTimeout> | null = null;

    const loadActiveOrders = async (force = false) => {
      if (!canAccessModule("orders", account)) return;
      const now = Date.now();
      if (!force && now - lastActiveOrdersLoadAtRef.current < 4000) return;
      lastActiveOrdersLoadAtRef.current = now;
      try {
        const all = await fetchOrders();
        if (!active) return;
        const live = all.filter(
          (o) => !["Delivered", "Cancelled", "Refunded"].includes(o.status)
        );
        const nextSig = live.map((o) => `${o.id}:${o.status}:${o.rawStatus || ""}`).join("|");
        if (nextSig !== activeOrdersSigRef.current) {
          activeOrdersSigRef.current = nextSig;
          setActiveOrders(live);
        }
      } catch {
        /* ignore background poll failure */
      }
    };

    const scheduleLoad = () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        void loadActiveOrders(true);
      }, 600);
    };

    void loadActiveOrders(true);
    const timer = setInterval(() => {
      void loadActiveOrders(false);
    }, 30000);
    const leaveRoom = joinRoom("admins");
    const unsubOrderCreated = onRealtimeEvent("order.created", scheduleLoad);
    const unsubOrderStatus = onRealtimeEvent("order.status_changed", scheduleLoad);
    return () => {
      active = false;
      if (debounceTimer) clearTimeout(debounceTimer);
      clearInterval(timer);
      leaveRoom();
      unsubOrderCreated();
      unsubOrderStatus();
    };
  }, [account]);

  const handleOpenInlineInspect = async (orderId: string) => {
    setInspectLoading(true);
    try {
      const detail = await fetchOrder(orderId);
      setInspectedOrder(detail);
    } catch {
      toast.error("Could not load order details");
    } finally {
      setInspectLoading(false);
    }
  };

  const handleOpenOrderPage = (orderId: string) => {
    setMonitorOpen(false);
    setInspectedOrder(null);
    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("qp:admin:inspect_order", { detail: { orderId } }));
      if (pathname === "/orders") {
        window.history.replaceState({}, "", `/orders?inspect=${encodeURIComponent(orderId)}`);
        return;
      }
      navigate({ to: `${adminRoutes.orders}?inspect=${encodeURIComponent(orderId)}` as any });
    } else {
      navigate({ to: adminRoutes.orders });
    }
  };

  const handleSearchInput = async (val: string) => {
    setSearchQuery(val);
    if (!val.trim()) {
      setSearchResults(null);
      setSearchOpen(false);
      return;
    }
    setSearchOpen(true);
    setIsSearching(true);
    try {
      const { searchGlobal } = await import("../api/dashboard");
      const res = await searchGlobal(val);
      setSearchResults(res);
    } catch {
      /* ignore */
    } finally {
      setIsSearching(false);
    }
  };

  const handleSignOut = async () => {
    try {
      await adminLogout();
      toast.success("Signed out successfully.");
    } catch {
      /* ignore */
    } finally {
      clearSession("admin");
      try {
        localStorage.removeItem("admin_session");
        localStorage.removeItem("quickpress.last_staff_email");
        sessionStorage.clear();
      } catch {
        /* ignore */
      }

      const isLocalHost =
        typeof window !== "undefined" &&
        (window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1");

      if (isLocalHost) {
        window.location.assign("/auth");
        return;
      }

      try {
        const probe = await fetch("/cdn-cgi/access/logout", {
          method: "HEAD",
          credentials: "include",
          redirect: "manual",
        });
        if (
          probe.type === "opaqueredirect" ||
          probe.status === 302 ||
          (probe.ok && Boolean(probe.headers.get("cf-ray")))
        ) {
          window.location.href = "/cdn-cgi/access/logout";
          return;
        }
      } catch {
        /* fall back */
      }
      window.location.assign("/auth");
    }
  };

  const renderUserFooter = (compact = false) => (
    <div className="border-t border-[#e5e5e5] p-2 shrink-0">
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            className={`flex w-full items-center ${
              compact ? "justify-center" : "justify-between"
            } gap-2 rounded-lg p-2 text-left hover:bg-black/[0.04] transition-colors cursor-pointer`}
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="relative size-8 shrink-0">
                <div className="flex size-8 items-center justify-center rounded-full border border-[#e5e5e5] bg-white text-[11px] font-semibold text-[#286cf0]">
                  {avatarLetters}
                </div>
                <span className="absolute bottom-0 right-0 size-2.5 rounded-full bg-[#00a85b] border border-white" />
              </div>
              {!compact && (
                <div className="min-w-0 leading-tight">
                  <p className="truncate text-[14px] font-semibold text-[#171717]">
                    {staffName}
                  </p>
                  <p className="truncate text-[12px] font-normal text-[#717680]">
                    {staffEmail}
                  </p>
                </div>
              )}
            </div>
            {!compact && <ChevronsUpDown className="size-4 text-[#717680] shrink-0" />}
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          side="top"
          align="start"
          className="w-60 rounded-lg bg-white border border-[#e5e5e5] text-[#171717] shadow-lg p-1.5"
        >
          <DropdownMenuLabel className="px-2.5 py-2">
            <p className="text-xs font-semibold text-[#171717]">{staffName}</p>
            <p className="text-[11px] text-[#717680] truncate">{staffEmail}</p>
            <div className="mt-1.5 flex items-center gap-1.5">
              <span className="rounded-md bg-[#286cf0]/10 px-1.5 py-0.5 text-[10px] font-semibold text-[#286cf0]">
                {staffRole}
              </span>
              <span className="rounded-md border border-[#e5e5e5] bg-[#fafafa] px-1.5 py-0.5 text-[10px] text-[#717680]">
                {staffScope}
              </span>
            </div>
          </DropdownMenuLabel>
          <DropdownMenuSeparator className="bg-[#e5e5e5]" />
          <DropdownMenuItem
            onClick={() => toast.info(`Assigned Territory: ${staffScope}`)}
            className="rounded-md px-2.5 py-2 text-xs font-medium text-[#171717] hover:bg-[#f5f5f5] cursor-pointer"
          >
            <ShieldCheck className="mr-2 size-4 text-[#00a85b]" />
            <span>Scope: {staffScope}</span>
          </DropdownMenuItem>
          {canAccessModule("staff", account) && (
            <DropdownMenuItem
              onClick={() => navigate({ to: adminRoutes.staff })}
              className="rounded-md px-2.5 py-2 text-xs font-medium text-[#171717] hover:bg-[#f5f5f5] cursor-pointer"
            >
              <UserCog className="mr-2 size-4 text-[#286cf0]" />
              <span>Staff &amp; Roles</span>
            </DropdownMenuItem>
          )}
          {canAccessModule("settings", account) && (
            <DropdownMenuItem
              onClick={() => navigate({ to: adminRoutes.settings })}
              className="rounded-md px-2.5 py-2 text-xs font-medium text-[#171717] hover:bg-[#f5f5f5] cursor-pointer"
            >
              <HelpCircle className="mr-2 size-4 text-[#717680]" />
              <span>Platform Settings</span>
            </DropdownMenuItem>
          )}
          <DropdownMenuSeparator className="bg-[#e5e5e5]" />
          <DropdownMenuItem
            onClick={handleSignOut}
            className="rounded-md px-2.5 py-2 text-xs font-semibold text-[#eb4137] hover:bg-[#eb4137]/10 cursor-pointer"
          >
            <LogOut className="mr-2 size-4" />
            <span>Lock &amp; Sign Out</span>
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-[#fafafa] text-[#717680] font-sans antialiased">
      {/* Desktop Sticky Sidebar on Outer #fafafa Canvas */}
      <aside
        className={`sticky top-0 hidden h-screen shrink-0 flex-col bg-transparent transition-all duration-200 lg:flex ${
          sidebarCollapsed ? "w-[72px]" : "w-[240px]"
        }`}
      >
        <BrandBlock collapsed={sidebarCollapsed} />
        <SidebarNav collapsed={sidebarCollapsed} account={account} />
        {renderUserFooter(sidebarCollapsed)}
      </aside>

      {/* Right Inset White Shell Frame (Eyris InsetShell) */}
      <div className="min-h-screen min-w-0 flex-1 p-2">
        <div className="flex min-h-[calc(100vh-1rem)] flex-col rounded-lg bg-white shadow-[0_1px_3px_0_rgba(0,0,0,0.1),0_1px_2px_-1px_rgba(0,0,0,0.1)]">
          {/* Eyris Minimal Sticky Header (64px) */}
          <header
            className={`sticky top-0 z-20 flex h-16 shrink-0 items-center justify-between bg-white px-4 transition-shadow ${
              scrolledHeader
                ? "rounded-none shadow-sm border-b border-[#e5e5e5]"
                : "rounded-t-2xl border-b border-[#e5e5e5]/70"
            }`}
          >
            {/* Left Header Controls: Mobile Menu + Sidebar Collapse + Search Trigger + Breadcrumb Title */}
            <div className="flex items-center gap-2 min-w-0">
              <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
                <SheetTrigger asChild>
                  <button
                    type="button"
                    className="flex size-9 items-center justify-center rounded-lg text-[#717680] hover:bg-black/5 hover:text-[#171717] lg:hidden cursor-pointer"
                    aria-label="Open menu"
                  >
                    <Menu className="size-5" />
                  </button>
                </SheetTrigger>
                <SheetContent side="left" className="w-[248px] p-0 bg-[#fafafa] text-[#404040] border-r border-[#e5e5e5] flex flex-col">
                  <SheetTitle className="sr-only">Admin Navigation</SheetTitle>
                  <BrandBlock />
                  <SidebarNav account={account} onNavigate={() => setMobileOpen(false)} />
                  {renderUserFooter(false)}
                </SheetContent>
              </Sheet>

              <button
                type="button"
                onClick={toggleSidebarCollapse}
                title={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
                className="hidden lg:flex size-9 items-center justify-center rounded-lg text-[#717680] hover:bg-black/5 hover:text-[#171717] transition-colors cursor-pointer"
              >
                <PanelLeft className="size-5" />
              </button>

              {/* Eyris Search Trigger + Expandable Live Search */}
              <div className="relative flex items-center">
                {searchBarExpanded ? (
                  <div className="relative flex items-center">
                    <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-[#717680]" />
                    <input
                      autoFocus
                      value={searchQuery}
                      onChange={(e) => handleSearchInput(e.target.value)}
                      onFocus={() => {
                        if (searchQuery.trim()) setSearchOpen(true);
                      }}
                      placeholder="Search orders, partners, riders..."
                      className="h-9 w-56 sm:w-72 rounded-lg border border-[#d5d7da] bg-white pl-9 pr-8 text-[13px] font-medium text-[#171717] placeholder:text-[#717680] focus:border-[#286cf0] focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        setSearchBarExpanded(false);
                        setSearchOpen(false);
                        setSearchQuery("");
                      }}
                      className="absolute right-2 text-[#717680] hover:text-[#171717] cursor-pointer"
                    >
                      <X className="size-3.5" />
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setSearchBarExpanded(true)}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      setCommandOpen(true);
                    }}
                    title="Search or press ⌘K"
                    className="flex size-9 items-center justify-center rounded-lg text-[#717680] hover:bg-black/5 hover:text-[#171717] transition-colors cursor-pointer"
                  >
                    <Search className="size-5" />
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setCommandOpen(true)}
                  className="ml-1 hidden md:inline-flex items-center gap-1 rounded-md border border-[#e5e5e5] bg-[#fafafa] px-2 py-1 text-[11px] font-medium text-[#717680] hover:text-[#171717] hover:border-[#d5d7da] cursor-pointer"
                >
                  <span>⌘K</span>
                </button>

                {searchOpen && searchResults && (
                  <div className="absolute left-0 top-11 z-50 w-96 rounded-lg border border-[#e5e5e5] bg-white p-3 shadow-lg">
                    <div className="flex items-center justify-between pb-2 border-b border-[#e5e5e5]">
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-[#717680]">
                        Search Results ({searchResults.total})
                      </span>
                      <button
                        type="button"
                        onClick={() => setSearchOpen(false)}
                        className="text-xs text-[#717680] hover:text-[#171717] p-0.5 cursor-pointer"
                      >
                        <X className="size-3.5" />
                      </button>
                    </div>
                    <div className="mt-2 max-h-80 overflow-y-auto space-y-3">
                      {searchResults.results.orders.length > 0 && canAccessModule("orders", account) && (
                        <div>
                          <p className="text-[11px] font-semibold uppercase text-[#286cf0]">Orders</p>
                          <div className="mt-1 space-y-1">
                            {searchResults.results.orders.map((ord: any) => (
                              <div
                                key={ord.id}
                                onClick={() => {
                                  setSearchOpen(false);
                                  handleOpenOrderPage(ord.id || ord.code);
                                }}
                                className="flex items-center justify-between rounded-md p-1.5 hover:bg-[#fafafa] cursor-pointer text-xs"
                              >
                                <div>
                                  <span className="font-semibold text-[#171717]">#{ord.code}</span>
                                  <span className="text-[#717680] text-[11px] ml-1.5">{ord.customer}</span>
                                </div>
                                <span className="text-[10px] font-medium rounded border border-[#d5d7da] px-1.5 py-0.5 text-[#171717]">
                                  {ord.status}
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      {searchResults.results.customers.length > 0 && canAccessModule("customers", account) && (
                        <div>
                          <p className="text-[11px] font-semibold uppercase text-[#05aed3]">Customers</p>
                          <div className="mt-1 space-y-1">
                            {searchResults.results.customers.map((cust: any) => (
                              <div
                                key={cust.id}
                                onClick={() => {
                                  setSearchOpen(false);
                                  navigate({ to: adminRoutes.customers, search: { id: cust.id } as any });
                                }}
                                className="flex items-center justify-between rounded-md p-1.5 hover:bg-[#fafafa] cursor-pointer text-xs"
                              >
                                <span className="font-semibold text-[#171717]">{cust.name}</span>
                                <span className="text-[#717680] text-[11px]">{cust.phone}</span>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      {searchResults.results.partners.length > 0 && canAccessModule("partners", account) && (
                        <div>
                          <p className="text-[11px] font-semibold uppercase text-[#00a85b]">Partners</p>
                          <div className="mt-1 space-y-1">
                            {searchResults.results.partners.map((prt: any) => (
                              <div
                                key={prt.id}
                                onClick={() => {
                                  setSearchOpen(false);
                                  navigate({
                                    to: "/partners/$partnerId" as any,
                                    params: { partnerId: prt.id } as any,
                                  });
                                }}
                                className="flex items-center justify-between rounded-md p-1.5 hover:bg-[#fafafa] cursor-pointer text-xs"
                              >
                                <span className="font-semibold text-[#171717]">{prt.name}</span>
                                <span className="text-[#717680] text-[11px]">{prt.city}</span>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      {searchResults.results.riders.length > 0 && canAccessModule("riders", account) && (
                        <div>
                          <p className="text-[11px] font-semibold uppercase text-[#8C62FF]">Riders</p>
                          <div className="mt-1 space-y-1">
                            {searchResults.results.riders.map((rdr: any) => (
                              <div
                                key={rdr.id}
                                onClick={() => {
                                  setSearchOpen(false);
                                  navigate({ to: adminRoutes.riders, search: { id: rdr.id } as any });
                                }}
                                className="flex items-center justify-between rounded-md p-1.5 hover:bg-[#fafafa] cursor-pointer text-xs"
                              >
                                <span className="font-semibold text-[#171717]">{rdr.name}</span>
                                <span
                                  className={`text-[10px] font-semibold ${
                                    rdr.isOnline ? "text-[#00a85b]" : "text-[#717680]"
                                  }`}
                                >
                                  {rdr.isOnline ? "● Online" : "Offline"}
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      {searchResults.total === 0 && (
                        <p className="text-xs text-[#717680] text-center py-4">No matching records found.</p>
                      )}
                    </div>
                  </div>
                )}
              </div>

              {pathname !== "/dashboard" && (
                <div className="hidden xl:flex items-center gap-2 ml-2 pl-3 border-l border-[#e5e5e5] min-w-0">
                  <span className="text-[13px] font-semibold text-[#171717] truncate">
                    {title}
                  </span>
                </div>
              )}
            </div>

            {/* Right Header Controls: Live Orders + Notification Bell + India Badge + Settings */}
            <div className="flex items-center gap-2 shrink-0">
              {canAccessModule("orders", account) && (
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => {
                      setSearchOpen(false);
                      setMonitorOpen((prev) => !prev);
                    }}
                    className={`inline-flex h-9 items-center gap-2 rounded-lg border px-2.5 text-xs font-medium transition-colors cursor-pointer ${
                      monitorOpen
                        ? "border-[#286cf0] bg-[#286cf0]/5 text-[#286cf0]"
                        : "border-[#d5d7da] bg-white text-[#171717] hover:bg-[#fafafa]"
                    }`}
                  >
                    <ClipboardList className="size-4 text-[#286cf0]" />
                    <span className="hidden sm:inline font-semibold">Live Orders</span>
                    <span className="rounded-md bg-[#286cf0] px-1.5 py-0.5 text-[10px] font-semibold text-white tabular-nums">
                      {activeOrders.length}
                    </span>
                  </button>

                  {monitorOpen && (
                    <div className="fixed sm:absolute right-3 sm:right-0 top-14 sm:top-11 z-50 w-[calc(100vw-1.5rem)] sm:w-[460px] rounded-lg border border-[#e5e5e5] bg-white shadow-xl overflow-hidden">
                      <div className="flex items-center justify-between border-b border-[#e5e5e5] bg-[#fafafa] px-4 py-2.5">
                        <span className="text-xs font-semibold text-[#171717]">
                          Active Orders ({activeOrders.length})
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setMonitorOpen(false);
                            setInspectedOrder(null);
                          }}
                          className="rounded-md p-1 text-[#717680] hover:bg-[#e5e5e5]/50 hover:text-[#171717] cursor-pointer"
                        >
                          <X className="size-4" />
                        </button>
                      </div>

                      <div className="max-h-[70vh] overflow-y-auto p-3 space-y-2.5">
                        {inspectLoading ? (
                          <div className="py-10 text-center text-xs font-medium text-[#717680]">
                            Loading order details...
                          </div>
                        ) : inspectedOrder ? (
                          <div className="space-y-3">
                            <div className="flex items-center justify-between">
                              <button
                                type="button"
                                onClick={() => setInspectedOrder(null)}
                                className="inline-flex items-center gap-1 rounded-lg border border-[#d5d7da] bg-white hover:bg-[#fafafa] px-2.5 py-1 text-[11px] font-medium text-[#171717] cursor-pointer"
                              >
                                <ArrowLeft className="size-3" />
                                <span>Back</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => handleOpenOrderPage(inspectedOrder.id)}
                                className="inline-flex items-center gap-1 rounded-lg bg-[#286cf0] hover:bg-[#1f56c0] px-3 py-1 text-[11px] font-medium text-white cursor-pointer"
                              >
                                <span>Open Full 360°</span>
                                <ExternalLink className="size-3" />
                              </button>
                            </div>

                            <div className="rounded-lg border border-[#e5e5e5] bg-[#fafafa] p-3 space-y-2">
                              <div className="flex items-center justify-between gap-2">
                                <div>
                                  <p className="text-sm font-semibold text-[#171717]">#{inspectedOrder.code || inspectedOrder.id}</p>
                                  <p className="text-[11px] text-[#717680]">{inspectedOrder.placedAt}</p>
                                </div>
                                <div className="text-right">
                                  <span className="inline-block rounded-md border border-[#d5d7da] bg-white px-2 py-0.5 text-[10px] font-semibold text-[#00a85b]">
                                    {inspectedOrder.status}
                                  </span>
                                  <p className="mt-0.5 text-xs font-semibold text-[#171717]">{inspectedOrder.total} · {inspectedOrder.payment}</p>
                                </div>
                              </div>
                              <div className="grid grid-cols-1 gap-1.5 border-t border-[#e5e5e5] pt-2 text-[11px]">
                                <div className="flex items-center justify-between">
                                  <span className="text-[#717680]">Customer</span>
                                  <span className="font-semibold text-[#171717]">
                                    {inspectedOrder.customer} {inspectedOrder.phone ? `· ${inspectedOrder.phone}` : ""}
                                  </span>
                                </div>
                                {inspectedOrder.address && (
                                  <div className="flex items-start gap-1.5 text-[#717680]">
                                    <MapPin className="size-3 mt-0.5 shrink-0" />
                                    <span>{inspectedOrder.address}</span>
                                  </div>
                                )}
                                <div className="flex items-center justify-between">
                                  <span className="text-[#717680]">Partner Store</span>
                                  <span className="font-semibold text-[#171717]">
                                    {inspectedOrder.partnerData?.name || inspectedOrder.partner || "Pending"}
                                  </span>
                                </div>
                                <div className="flex items-center justify-between">
                                  <span className="text-[#717680]">Rider / Fleet</span>
                                  <span className="font-semibold text-[#171717]">
                                    {inspectedOrder.riderData?.name || inspectedOrder.rider || "Unassigned"}
                                  </span>
                                </div>
                              </div>
                            </div>
                          </div>
                        ) : activeOrders.length === 0 ? (
                          <div className="py-8 text-center space-y-1.5">
                            <Package className="size-7 text-[#d5d7da] mx-auto" />
                            <p className="text-xs font-semibold text-[#171717]">No active live orders right now</p>
                          </div>
                        ) : (
                          activeOrders.slice(0, 20).map((ord) => (
                            <div
                              key={ord.id}
                              className="rounded-lg border border-[#e5e5e5] bg-white hover:border-[#286cf0]/40 p-2.5 transition space-y-1.5"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <div className="flex items-center gap-2 min-w-0">
                                  <span className="text-xs font-semibold text-[#171717]">#{ord.code || ord.id}</span>
                                  <span className="rounded-md border border-[#d5d7da] bg-[#fafafa] px-2 py-0.5 text-[10px] font-medium text-[#171717] truncate">
                                    {ord.status}
                                  </span>
                                </div>
                                <span className="text-xs font-semibold text-[#171717] shrink-0">{ord.total}</span>
                              </div>
                              <div className="flex items-center justify-between text-[11px] text-[#717680] gap-2">
                                <span className="truncate">{ord.customer} · {ord.partner || "No store"}</span>
                                <span className="text-[10px] shrink-0">{ord.rider || "Needs Rider"}</span>
                              </div>
                              <div className="flex items-center justify-end gap-1.5 pt-1 border-t border-[#e5e5e5]">
                                <button
                                  type="button"
                                  onClick={() => handleOpenInlineInspect(ord.id)}
                                  className="inline-flex items-center gap-1 rounded-md border border-[#d5d7da] bg-white hover:bg-[#fafafa] px-2.5 py-1 text-[10px] font-semibold text-[#171717] cursor-pointer"
                                >
                                  <Eye className="size-3 text-[#286cf0]" />
                                  <span>Inspect</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleOpenOrderPage(ord.id)}
                                  className="inline-flex items-center gap-1 rounded-md bg-[#286cf0] hover:bg-[#1f56c0] px-2.5 py-1 text-[10px] font-semibold text-white cursor-pointer"
                                >
                                  <span>Open 360°</span>
                                  <ArrowRight className="size-3" />
                                </button>
                              </div>
                            </div>
                          ))
                        )}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {canAccessModule("notifications", account) && (
                <button
                  type="button"
                  onClick={() => navigate({ to: adminRoutes.notifications })}
                  title="Notifications"
                  className="relative flex size-9 items-center justify-center rounded-lg text-[#717680] hover:bg-black/5 hover:text-[#171717] transition-colors cursor-pointer"
                >
                  <Bell className="size-5" />
                  <span className="absolute top-1.5 right-1.5 size-2.5 rounded-full bg-[#eb4137] border border-white" />
                </button>
              )}

              <button
                type="button"
                onClick={() => toast.info(`Operating Region: ${staffScope}`)}
                title={`Region: ${staffScope}`}
                className="flex size-9 items-center justify-center rounded-lg hover:bg-black/5 transition-colors cursor-pointer"
              >
                <span className="flex size-[22px] items-center justify-center rounded-full border border-[#e5e5e5] bg-[#fafafa] text-[9px] font-bold text-[#171717]">
                  IN
                </span>
              </button>

              {canAccessModule("settings", account) && (
                <button
                  type="button"
                  onClick={() => navigate({ to: adminRoutes.settings })}
                  title="Platform Settings"
                  className="flex size-9 items-center justify-center rounded-lg text-[#717680] hover:bg-black/5 hover:text-[#171717] transition-colors cursor-pointer"
                >
                  <Settings className="size-5" />
                </button>
              )}
            </div>
          </header>

          {/* Main Inner Viewport (`padding: 24px 32px` on desktop) */}
          <main className="flex-1 px-4 py-5 sm:px-8 sm:py-6">
            <div className="mx-auto w-full max-w-[1400px] space-y-4">
              {!isModuleAllowed ? (
                <div className="flex flex-col items-center justify-center min-h-[60vh] p-4 text-center">
                  <div className="max-w-md w-full rounded-lg border border-[#e5e5e5] bg-white p-8 shadow-sm">
                    <div className="mx-auto mb-4 flex size-12 items-center justify-center rounded-lg bg-[#eb4137]/10 text-[#eb4137]">
                      <ShieldAlert className="size-6" />
                    </div>
                    <h2 className="text-lg font-semibold text-[#171717]">Access Restricted</h2>
                    <p className="mt-2 text-xs text-[#717680] leading-relaxed">
                      The <strong>{currentNavEntry?.label || currentModuleId.toUpperCase()}</strong> module has not been assigned to your staff profile.
                    </p>
                    <div className="mt-6 flex justify-center">
                      <Button
                        onClick={() => navigate({ to: getDefaultRouteForAccount(account) as any })}
                        className="rounded-lg bg-[#286cf0] px-5 text-xs font-semibold text-white hover:bg-[#1f56c0]"
                      >
                        Go to My Workspace
                      </Button>
                    </div>
                  </div>
                </div>
              ) : (
                <>
                  {(!canEditModule || !areaScope.allCities) ? (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#e5e5e5] bg-white px-3.5 py-2 text-xs text-[#717680]">
                      <div className="flex items-center gap-2">
                        <Shield className="size-3.5 text-[#286cf0]" />
                        <span>
                          {!canEditModule
                            ? `Read-Only Access on ${currentNavEntry?.label || currentModuleId}`
                            : `${staffRole}`}
                          {!areaScope.allCities ? ` · Area Scope: ${areaScope.label}` : ""}
                        </span>
                      </div>
                      <span className="font-mono text-[11px] text-[#171717]">
                        {staffEmail}
                      </span>
                    </div>
                  ) : null}

                  {actions ? (
                    <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#e5e5e5]">
                      <div className="text-xs text-[#717680] font-medium">
                        QuickPress Operations · {staffRole}
                      </div>
                      <div className="flex items-center gap-2">{actions}</div>
                    </div>
                  ) : null}

                  {children}
                </>
              )}
            </div>
          </main>
        </div>
      </div>

      <CommandPalette
        open={commandOpen}
        onOpenChange={setCommandOpen}
        canAccessModule={canAccessModule}
        account={account}
      />
    </div>
  );
}
