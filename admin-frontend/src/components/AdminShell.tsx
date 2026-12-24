import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import { useEffect, useState, type ReactNode } from "react";
import {
  Bell,
  ChevronDown,
  LogOut,
  Menu,
  Moon,
  Search,
  Shield,
  Sun,
  UserCog,
  Sparkles,
  Zap,
  CheckCircle2,
  HelpCircle,
  ExternalLink,
  ShieldAlert,
  Lock,
  ArrowRight,
  ShieldCheck,
  UserCheck,
  X,
} from "lucide-react";
import { toast } from "sonner";


import { Badge } from "@/shared/ui/badge";
import { Button } from "@/shared/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/shared/ui/dropdown-menu";
import { Input } from "@/shared/ui/input";
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@/shared/ui/sheet";
import { adminNavItems, adminRoutes } from "../navigation/admin-routes";
import { useTheme } from "../hooks/use-theme";
import { adminLogout } from "../api/auth";
import { clearSession, readSession, subscribeSession } from "../api/core/session-store";
import { joinRoom, onRealtimeEvent } from "../api/core/socket-client";
import { fetchGeofenceAlerts, resolveAnomalyAlert, type AnomalyItem } from "../api/finance-api";
import type { Account, AuthSession } from "@/shared/types";

const NAV_GROUPS = [
  {
    title: "OPERATIONS",
    items: ["dashboard", "crm", "leads", "promotions", "orders", "reviews", "customers", "partners", "riders", "delivery-kits", "b2b"],
  },
  {
    title: "CATALOG & NETWORK",
    items: ["services", "cities"],
  },
  {
    title: "FINANCE & GROWTH",
    items: ["finance-engine", "wallet", "coupons", "referrals", "memberships", "analytics"],
  },
  {
    title: "SYSTEM & GOVERNANCE",
    items: ["notifications", "emails", "support", "staff", "settings"],
  },
];

export function isSuperAdminAccount(account?: Account | null): boolean {
  if (!account) return true;
  const role = String(account.role || "").toLowerCase();
  const dept = String(account.departmentRole || "").toLowerCase();
  const email = String(account.email || "").toLowerCase();
  const perms = account.permissions || [];

  if (
    role === "super_admin" ||
    role === "admin" ||
    role === "owner" ||
    !role ||
    dept.includes("admin") ||
    dept.includes("super") ||
    dept.includes("administrator") ||
    email.includes("admin") ||
    perms.length === 0 ||
    perms.includes("all") ||
    perms.includes("*")
  ) {
    return true;
  }
  return false;
}

export function canAccessModule(moduleId: string, account?: Account | null): boolean {
  // If super admin or no restrictive account -> allow all modules
  if (!account) return true;
  if (isSuperAdminAccount(account)) return true;

  // Operations Dashboard is always visible to any authenticated operator
  if (moduleId === "dashboard") return true;

  const perms = account.permissions || [];
  if (perms.length === 0) return true;
  if (perms.includes("all") || perms.includes("*")) return true;
  if (perms.includes(moduleId)) return true;

  // Semantic permission alias mappings
  const moduleAliases: Record<string, string[]> = {
    "finance-engine": ["finance", "finance-engine", "rules", "payouts", "settlement", "commercial", "pricing", "pricing-engine"],
    wallet: ["finance", "payouts", "wallet"],
    coupons: ["campaigns", "marketing", "coupons"],
    referrals: ["referrals", "growth", "coupons", "marketing"],
    memberships: ["growth", "memberships"],
    analytics: ["reports", "analytics", "insights"],
    services: ["catalog", "services"],
    cities: ["locations", "zones", "cities", "territory"],
    support: ["helpdesk", "support", "tickets"],
    staff: ["staff", "rbac", "team", "security"],
    settings: ["settings", "governance", "platform"],
    promotions: ["promotions", "marketing", "banners", "blogs", "careers", "cms"],
    crm: ["crm", "customers", "partners", "riders", "users", "operations"],
    leads: ["leads", "crm", "promotions", "support"],
    orders: ["orders", "dispatch", "live"],
    reviews: ["reviews", "orders", "support"],
    customers: ["customers", "users"],
    partners: ["partners", "stores", "merchants"],
    riders: ["riders", "fleet", "captains"],
    notifications: ["notifications", "broadcasts"],
  };

  const aliases = moduleAliases[moduleId] || [];
  return aliases.some((alias) => perms.includes(alias));
}

function getAvatarInitials(name?: string, email?: string): string {
  if (name && name.trim()) {
    const parts = name.trim().split(/\s+/).filter(Boolean);
    if (parts.length >= 2 && parts[0] && parts[1]) {
      const first = parts[0][0] || "";
      const second = parts[1][0] || "";
      return (first + second).toUpperCase();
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

export const FINANCE_SUB_ITEMS = [
  {
    id: "overview",
    label: "Overview",
    tab: "overview",
    search: { tab: "overview" },
  },
  {
    id: "payouts",
    label: "Payouts (Customer, Partner, Captain)",
    tab: "settlements",
    search: { tab: "settlements" },
  },
  {
    id: "tax-center",
    label: "Tax Center",
    tab: "tax-center",
    search: { tab: "tax-center" },
  },
  {
    id: "memberships",
    label: "Membership",
    tab: "memberships",
    search: { tab: "memberships" },
  },
  {
    id: "rules",
    label: "Finance Rules",
    tab: "rules",
    search: { tab: "rules" },
  },
] as const;

function SidebarNav({
  onNavigate,
  account,
}: {
  onNavigate?: () => void;
  account?: Account | null | undefined;
}) {
  const navigate = useNavigate();
  const location = useRouterState({ select: (s) => s.location });
  const pathname = location.pathname;
  const locationSearch = location.search as any;
  const isFinanceRoute = pathname === "/finance-engine";
  const [isFinanceOpen, setIsFinanceOpen] = useState(isFinanceRoute);

  useEffect(() => {
    if (isFinanceRoute) {
      setIsFinanceOpen(true);
    }
  }, [isFinanceRoute]);

  const currentFinanceTab =
    locationSearch?.tab ||
    (typeof window !== "undefined"
      ? new URLSearchParams(window.location.search).get("tab")
      : null) ||
    (isFinanceRoute ? "overview" : "");

  return (
    <nav className="flex-1 space-y-6 overflow-y-auto px-3.5 py-4 scrollbar-thin scrollbar-thumb-zinc-200">
      {NAV_GROUPS.map((group) => {
        // Filter items strictly by user's assigned permissions
        const groupItems = adminNavItems.filter(
          (i) => group.items.includes(i.id) && canAccessModule(i.id, account)
        );

        // If the entire group has 0 assigned permissions for this staff member, hide the group completely
        if (groupItems.length === 0) return null;

        return (
          <div key={group.title} className="space-y-1.5">
            <p className="px-3 text-[10px] font-black uppercase tracking-wider text-zinc-400">
              {group.title}
            </p>
            <div className="space-y-1">
              {groupItems.map((item) => {
                // If this is the Finance module, render the expandable sub-tree
                if (item.id === "finance-engine") {
                  const Icon = item.icon;
                  return (
                    <div key={item.id} className="space-y-1">
                      {/* Parent Collapsible Button */}
                      <button
                        type="button"
                        onClick={() => {
                          setIsFinanceOpen((prev) => !prev);
                          if (!isFinanceRoute) {
                            navigate({ to: "/finance-engine", search: { tab: "overview" } });
                            onNavigate?.();
                          }
                        }}
                        className={`group relative flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-xs font-bold transition-all ${
                          isFinanceRoute
                            ? "bg-emerald-50 text-emerald-950 font-extrabold border border-emerald-200 shadow-2xs"
                            : "text-zinc-600 hover:bg-zinc-100/80 hover:text-zinc-900 border border-transparent"
                        }`}
                      >
                        <div className="flex items-center gap-2.5">
                          <div
                            className={`flex size-7 items-center justify-center rounded-lg transition-colors ${
                              isFinanceRoute
                                ? "bg-emerald-600 text-white shadow-xs"
                                : "bg-zinc-100 text-zinc-500 group-hover:bg-zinc-200 group-hover:text-zinc-900"
                            }`}
                          >
                            <Icon className="size-3.5" />
                          </div>
                          <span className="font-bold text-left">{item.label}</span>
                        </div>

                        <div className="flex items-center gap-1.5">
                          <span className="rounded-full bg-indigo-500/10 text-indigo-700 dark:text-indigo-400 border border-indigo-200/80 px-2 py-0.5 text-[9px] font-black">
                            Beta
                          </span>
                          <ChevronDown
                            className={`size-3.5 text-zinc-400 transition-transform duration-200 ${
                              isFinanceOpen ? "rotate-180 text-zinc-700" : ""
                            }`}
                          />
                        </div>
                      </button>

                      {/* Sub-Items Tree (Matching User's Screenshot) */}
                      {isFinanceOpen && (
                        <div className="relative ml-5 pl-3 border-l-2 border-zinc-200/90 dark:border-zinc-800 space-y-0.5 my-1.5 transition-all">
                          {FINANCE_SUB_ITEMS.map((sub) => {
                            const isSubActive =
                              isFinanceRoute &&
                              (currentFinanceTab === sub.tab ||
                                (!currentFinanceTab && sub.tab === "overview") ||
                                (sub.tab === "settlements" &&
                                  (currentFinanceTab === "payouts" ||
                                    currentFinanceTab === "settlements" ||
                                    currentFinanceTab === "cod")));

                            return (
                              <Link
                                key={sub.id}
                                to="/finance-engine"
                                search={sub.search}
                                onClick={onNavigate}
                                className={`group flex items-center justify-between rounded-xl px-3 py-2 text-xs transition-all ${
                                  isSubActive
                                    ? "bg-zinc-900 text-white font-black shadow-xs dark:bg-white dark:text-zinc-950"
                                    : "text-zinc-600 hover:text-zinc-900 hover:bg-zinc-100/90 font-medium"
                                }`}
                              >
                                <span className="truncate leading-tight">{sub.label}</span>
                                {isSubActive && (
                                  <span className="size-1.5 rounded-full bg-emerald-400 shrink-0 ml-1.5" />
                                )}
                              </Link>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                }

                const active =
                  pathname === item.to ||
                  (item.to !== "/dashboard" && pathname.startsWith(`${item.to}/`));
                const Icon = item.icon;

                return (
                  <Link
                    key={item.id}
                    to={item.to}
                    onClick={onNavigate}
                    className={`group relative flex items-center justify-between rounded-xl px-3 py-2.5 text-xs font-bold transition-all ${active
                        ? "bg-emerald-50 text-emerald-800 font-extrabold border border-emerald-200 shadow-sm"
                        : "text-zinc-600 hover:bg-zinc-100/80 hover:text-zinc-900 border border-transparent"
                      }`}
                  >
                    <div className="flex items-center gap-2.5">
                      <div
                        className={`flex size-7 items-center justify-center rounded-lg transition-colors ${active
                            ? "bg-emerald-600 text-white shadow-sm"
                            : "bg-zinc-100 text-zinc-500 group-hover:bg-zinc-200 group-hover:text-zinc-900"
                          }`}
                      >
                        <Icon className="size-3.5" />
                      </div>
                      <span>{item.label}</span>
                    </div>

                    {active && (
                      <span className="size-1.5 rounded-full bg-emerald-600" />
                    )}
                  </Link>
                );
              })}
            </div>
          </div>
        );
      })}
    </nav>
  );
}

function BrandBlock({ account }: { account?: Account | null | undefined }) {
  const isSuper = isSuperAdminAccount(account);
  const deptTitle = isSuper ? "Master Operations Console" : (account?.departmentRole || "Staff Console");

  return (
    <div className="flex items-center justify-between border-b border-zinc-200 px-4 py-4.5 bg-white">
      <div className="flex items-center gap-2.5">
        <div className="flex size-9 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-500 to-emerald-600 text-white shadow-md shadow-emerald-500/20">
          <Shield className="size-4.5" />
        </div>
        <div className="leading-tight">
          <div className="flex items-center gap-1.5">
            <span className="text-sm font-black tracking-tight text-[#111827]">
              Quick<span className="text-[#16A34A]">Press</span>
            </span>
            <span
              className={`rounded px-1.5 py-0.2 text-[9px] font-black border ${isSuper
                  ? "bg-emerald-100 text-emerald-900 border-emerald-300"
                  : "bg-blue-100 text-blue-900 border-blue-300"
                }`}
            >
              {isSuper ? "ADMIN" : "STAFF"}
            </span>
          </div>
          <p className="truncate text-[10px] font-semibold text-zinc-500 max-w-[145px]">
            {deptTitle}
          </p>
        </div>
      </div>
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
  const { theme, toggle } = useTheme();
  const navigate = useNavigate();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const [mobileOpen, setMobileOpen] = useState(false);

  // Active Session and RBAC identity
  const [session, setSession] = useState<AuthSession | null>(null);

  useEffect(() => {
    setSession(readSession("admin"));
    const unsubscribe = subscribeSession(() => {
      setSession(readSession("admin"));
    });
    return unsubscribe;
  }, []);

  const account = session?.account;
  const isSuper = isSuperAdminAccount(account);
  const staffName = account?.name || (isSuper ? "Super Admin" : "Staff Member");
  const staffEmail = account?.email || "";
  const staffRole = account?.departmentRole || (isSuper ? "Super Administrator" : "Operations Staff");
  const staffScope = account?.scope || "All India Hubs";
  const avatarLetters = getAvatarInitials(staffName, staffEmail);

  // Identify current module based on route
  const currentNavEntry = adminNavItems.find(
    (item) =>
      pathname === item.to ||
      (item.to !== "/dashboard" && pathname.startsWith(`${item.to}/`))
  );
  const currentModuleId =
    currentNavEntry?.id ||
    (pathname === "/" || pathname === "/dashboard"
      ? "dashboard"
      : pathname.replace(/^\//, "").split("/")[0] || "dashboard");
  const isModuleAllowed = canAccessModule(currentModuleId, account);

  // Global Search State
  const [searchQuery, setSearchQuery] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [isSearching, setIsSearching] = useState(false);
  const [searchResults, setSearchResults] = useState<any | null>(null);

  // Live Rider Location Bypass Alerts across the entire Admin Console
  const [geofenceAlerts, setGeofenceAlerts] = useState<AnomalyItem[]>([]);

  useEffect(() => {
    let active = true;
    const loadAlerts = async () => {
      try {
        const res = await fetchGeofenceAlerts();
        if (active && Array.isArray(res?.alerts)) {
          setGeofenceAlerts(res.alerts);
        }
      } catch {
        /* ignore background poll failure */
      }
    };
    void loadAlerts();
    const timer = setInterval(loadAlerts, 20000);
    const leaveRoom = joinRoom("admins");
    const unsubAlert = onRealtimeEvent("admin:geofence_alert", (payload: any) => {
      const rName = String(payload?.riderName || payload?.riderId || "Captain");
      const oCode = String(payload?.orderCode || payload?.orderId || "");
      toast.error(`Location Bypass Alert: ${rName}`, {
        description: `${rName} flagged on #${oCode} — ride excluded from rider count.`,
        duration: 8000,
      });
      void loadAlerts();
    });
    return () => {
      active = false;
      clearInterval(timer);
      leaveRoom();
      unsubAlert();
    };
  }, []);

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
        /* Cloudflare Access unavailable — fall back to local route */
      }

      window.location.assign("/auth");
    }
  };

  return (
    <div className="flex min-h-screen bg-white text-zinc-950 font-sans antialiased selection:bg-zinc-900 selection:text-white">
      {/* Desktop Sticky Sidebar */}
      <aside className="sticky top-0 hidden h-screen w-64 shrink-0 flex-col border-r border-zinc-200 bg-white lg:flex">
        <BrandBlock account={account} />
        <SidebarNav account={account} />

        {/* Bottom Operator Identity Card */}
        <div className="border-t border-zinc-200 p-3.5 bg-white">
          <div className="flex items-center justify-between rounded-xl bg-white border border-zinc-200 p-2.5 shadow-sm">
            <div className="flex items-center gap-2 min-w-0">
              <div className="size-6 rounded-md border border-emerald-500/40 shrink-0 flex items-center justify-center bg-emerald-600 text-white font-black text-[10px]">
                {avatarLetters}
              </div>
              <div className="text-[11px] leading-tight min-w-0">
                <p className="truncate font-bold text-zinc-900">{staffName}</p>
                <p className="truncate text-[9px] text-emerald-700 font-semibold">{staffRole}</p>
              </div>
            </div>
            <button
              onClick={() => toast.info(`Assigned Territory: ${staffScope}`)}
              className="text-zinc-400 hover:text-zinc-700 p-1 shrink-0"
              title={`Scope: ${staffScope}`}
            >
              <ShieldCheck className="size-3.5 text-emerald-600" />
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Floating Header */}
        <header className="sticky top-0 z-20 border-b border-zinc-200 bg-white/90 backdrop-blur-xl shadow-xs">
          <div className="flex items-center gap-3 px-4 py-3 sm:px-6">
            {/* Mobile Sheet Trigger */}
            <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
              <SheetTrigger asChild>
                <button
                  type="button"
                  className="flex size-9 items-center justify-center rounded-xl border border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-100 lg:hidden active:scale-95 shadow-sm"
                  aria-label="Open menu"
                >
                  <Menu className="size-4" />
                </button>
              </SheetTrigger>
              <SheetContent side="left" className="w-72 p-0 bg-white text-zinc-900 border-zinc-200">
                <SheetTitle className="sr-only">Admin Navigation</SheetTitle>
                <BrandBlock account={account} />
                <SidebarNav account={account} onNavigate={() => setMobileOpen(false)} />
              </SheetContent>
            </Sheet>

            {/* Page Title & Subtitle */}
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <h1 className="truncate text-base sm:text-lg font-black tracking-tight text-zinc-900">
                  {title}
                </h1>
                <span className="hidden sm:inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[10px] font-bold text-emerald-700">
                  <CheckCircle2 className="size-3" />
                  <span>Realtime Sync</span>
                </span>
              </div>
              {subtitleText ? (
                <p className="hidden truncate text-xs font-medium text-zinc-500 sm:block">
                  {subtitleText}
                </p>
              ) : null}
            </div>

            {/* Search Bar with Live Server-Side Auto-Suggest */}
            <div className="relative hidden md:block">
              <Search className="absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-zinc-400" />
              <input
                value={searchQuery}
                onChange={(e) => handleSearchInput(e.target.value)}
                onFocus={() => {
                  if (searchQuery.trim()) setSearchOpen(true);
                }}
                placeholder="Search orders, customers, partners, riders..."
                className="h-9 w-72 rounded-xl border border-zinc-200 bg-zinc-50 pl-9 pr-3 text-xs text-zinc-900 placeholder:text-zinc-400 focus:border-emerald-600 focus:bg-white focus:outline-none focus:ring-1 focus:ring-emerald-600 shadow-xs"
              />
              {isSearching && (
                <span className="absolute right-3 top-1/2 -translate-y-1/2 size-3 animate-spin rounded-full border-2 border-emerald-600 border-t-transparent" />
              )}

              {/* Global Search Results Dropdown */}
              {searchOpen && searchResults && (
                <div className="absolute right-0 top-11 z-50 w-96 rounded-2xl border border-zinc-200 bg-white p-3 shadow-xl backdrop-blur-md">
                  <div className="flex items-center justify-between pb-2 border-b border-zinc-100">
                    <span className="text-[11px] font-black uppercase tracking-wider text-zinc-500">
                      Search Results ({searchResults.total})
                    </span>
                    <button
                      type="button"
                      onClick={() => setSearchOpen(false)}
                      className="text-xs text-zinc-400 hover:text-zinc-600 p-0.5"
                    >
                      <X className="size-3.5" />
                    </button>
                  </div>

                  <div className="mt-2 max-h-80 overflow-y-auto space-y-3 scrollbar-thin">
                    {/* Orders */}
                    {searchResults.results.orders.length > 0 && canAccessModule("orders", account) && (
                      <div>
                        <p className="text-[10px] font-extrabold uppercase text-emerald-700">Orders</p>
                        <div className="mt-1 space-y-1">
                          {searchResults.results.orders.map((ord: any) => (
                            <div
                              key={ord.id}
                              onClick={() => {
                                setSearchOpen(false);
                                navigate({ to: adminRoutes.orders });
                              }}
                              className="flex items-center justify-between rounded-lg p-1.5 hover:bg-zinc-50 cursor-pointer text-xs"
                            >
                              <div>
                                <span className="font-bold text-zinc-900">#{ord.code}</span>
                                <span className="text-zinc-500 text-[11px] ml-1.5">{ord.customer}</span>
                              </div>
                              <span className="text-[10px] font-bold uppercase rounded bg-zinc-100 px-1.5 py-0.5 text-zinc-600">
                                {ord.status}
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Customers */}
                    {searchResults.results.customers.length > 0 && canAccessModule("customers", account) && (
                      <div>
                        <p className="text-[10px] font-extrabold uppercase text-sky-700">Customers</p>
                        <div className="mt-1 space-y-1">
                          {searchResults.results.customers.map((cust: any) => (
                            <div
                              key={cust.id}
                              onClick={() => {
                                setSearchOpen(false);
                                navigate({ to: adminRoutes.customers });
                              }}
                              className="flex items-center justify-between rounded-lg p-1.5 hover:bg-zinc-50 cursor-pointer text-xs"
                            >
                              <span className="font-bold text-zinc-900">{cust.name}</span>
                              <span className="text-zinc-500 text-[11px]">{cust.phone}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Partners */}
                    {searchResults.results.partners.length > 0 && canAccessModule("partners", account) && (
                      <div>
                        <p className="text-[10px] font-extrabold uppercase text-amber-700">Partners</p>
                        <div className="mt-1 space-y-1">
                          {searchResults.results.partners.map((prt: any) => (
                            <div
                              key={prt.id}
                              onClick={() => {
                                setSearchOpen(false);
                                navigate({ to: adminRoutes.partners });
                              }}
                              className="flex items-center justify-between rounded-lg p-1.5 hover:bg-zinc-50 cursor-pointer text-xs"
                            >
                              <span className="font-bold text-zinc-900">{prt.name}</span>
                              <span className="text-zinc-500 text-[11px]">{prt.city}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Riders */}
                    {searchResults.results.riders.length > 0 && canAccessModule("riders", account) && (
                      <div>
                        <p className="text-[10px] font-extrabold uppercase text-purple-700">Riders</p>
                        <div className="mt-1 space-y-1">
                          {searchResults.results.riders.map((rdr: any) => (
                            <div
                              key={rdr.id}
                              onClick={() => {
                                setSearchOpen(false);
                                navigate({ to: adminRoutes.riders });
                              }}
                              className="flex items-center justify-between rounded-lg p-1.5 hover:bg-zinc-50 cursor-pointer text-xs"
                            >
                              <span className="font-bold text-zinc-900">{rdr.name}</span>
                              <span
                                className={`text-[10px] font-bold ${rdr.isOnline ? "text-emerald-600" : "text-zinc-400"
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
                      <p className="text-xs text-zinc-500 text-center py-4">No matching records found.</p>
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Notification Bell (Only if granted) */}
            {canAccessModule("notifications", account) && (
              <button
                type="button"
                onClick={() => navigate({ to: geofenceAlerts.length > 0 ? adminRoutes.riders : adminRoutes.notifications })}
                title={
                  geofenceAlerts.length > 0
                    ? `${geofenceAlerts.length} Rider Location Bypass Alert(s)`
                    : "Notifications"
                }
                className="relative flex size-9 items-center justify-center rounded-xl border border-zinc-200 bg-white text-zinc-600 transition-colors hover:bg-zinc-100 hover:text-zinc-900 shadow-sm"
              >
                <Bell className="size-4" />
                <span
                  className={`absolute top-1.5 right-1.5 size-2 rounded-full ${
                    geofenceAlerts.length > 0 ? "bg-rose-600" : "bg-emerald-600"
                  }`}
                />
              </button>
            )}

            {/* Admin / Staff Avatar & Dropdown */}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  className="flex items-center gap-2.5 rounded-xl border border-zinc-200 bg-white p-1.5 pr-2.5 text-left transition-colors hover:bg-zinc-50 shadow-sm"
                >
                  <div className="size-7 rounded-lg border border-emerald-500/40 shrink-0 flex items-center justify-center bg-emerald-600 text-white font-black text-xs">
                    {avatarLetters}
                  </div>
                  <div className="hidden sm:block leading-none text-left">
                    <p className="truncate text-xs font-black text-zinc-900 max-w-[130px]">
                      {staffName}
                    </p>
                    <p className="truncate text-[10px] text-emerald-700 font-semibold max-w-[130px]">
                      {staffRole}
                    </p>
                  </div>
                  <ChevronDown className="size-3 text-zinc-400 shrink-0" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent
                align="end"
                className="w-56 rounded-2xl bg-white border-zinc-200 text-zinc-900 shadow-xl p-1.5"
              >
                <DropdownMenuLabel className="px-2.5 py-2">
                  <p className="text-xs font-black text-zinc-900">{staffName}</p>
                  <p className="text-[10px] text-zinc-500 truncate">{staffEmail}</p>
                  <div className="mt-1.5 flex items-center gap-1.5">
                    <span className="rounded bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 text-[9px] font-bold text-emerald-700">
                      {staffRole}
                    </span>
                    <span className="rounded bg-zinc-100 border border-zinc-200 px-1.5 py-0.5 text-[9px] font-medium text-zinc-600">
                      {staffScope}
                    </span>
                  </div>
                </DropdownMenuLabel>
                <DropdownMenuSeparator className="bg-zinc-100" />

                {/* Only display Staff & Roles if authorized */}
                {canAccessModule("staff", account) && (
                  <DropdownMenuItem
                    onClick={() => navigate({ to: adminRoutes.staff })}
                    className="rounded-xl px-2.5 py-2 text-xs font-bold text-zinc-700 hover:bg-zinc-100 cursor-pointer"
                  >
                    <UserCog className="mr-2 size-4 text-emerald-600" />
                    <span>Staff & Roles</span>
                  </DropdownMenuItem>
                )}

                {/* Only display Settings if authorized */}
                {canAccessModule("settings", account) && (
                  <DropdownMenuItem
                    onClick={() => navigate({ to: adminRoutes.settings })}
                    className="rounded-xl px-2.5 py-2 text-xs font-bold text-zinc-700 hover:bg-zinc-100 cursor-pointer"
                  >
                    <HelpCircle className="mr-2 size-4 text-amber-600" />
                    <span>Platform Settings</span>
                  </DropdownMenuItem>
                )}

                <DropdownMenuSeparator className="bg-zinc-100" />
                <DropdownMenuItem
                  onClick={handleSignOut}
                  className="rounded-xl px-2.5 py-2 text-xs font-bold text-rose-600 hover:bg-rose-50 cursor-pointer"
                >
                  <LogOut className="mr-2 size-4" />
                  <span>Lock & Sign Out</span>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </header>

        {/* Content wrapper with strict RBAC permission check */}
        <main className="flex-1 p-4 sm:p-6 lg:p-8 space-y-6">
          {geofenceAlerts.length > 0 && (
            <div className="rounded-2xl border border-rose-200 bg-rose-50/90 px-4 py-3 shadow-xs space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <ShieldAlert className="size-4 text-rose-700 shrink-0" />
                  <span className="text-xs font-extrabold uppercase tracking-wider text-rose-900">
                    Rider Location Bypass Alerts ({geofenceAlerts.length})
                  </span>
                  <span className="text-[11px] font-semibold text-rose-700">
                    Affected rides are excluded from rider trip stats &amp; counts
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => navigate({ to: adminRoutes.riders })}
                  className="inline-flex items-center gap-1 rounded-lg bg-rose-700 hover:bg-rose-800 px-2.5 py-1 text-[11px] font-bold text-white cursor-pointer"
                >
                  <span>Open Riders Desk</span>
                  <ArrowRight className="size-3" />
                </button>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2">
                {geofenceAlerts.slice(0, 6).map((alert) => (
                  <div
                    key={alert.id}
                    className="flex items-center justify-between gap-2 rounded-xl bg-white border border-rose-200 px-3 py-2"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-black text-zinc-900 truncate">
                        {alert.riderName || alert.riderId || "Unknown Rider"}
                        {alert.orderCode ? ` · #${alert.orderCode}` : ""}
                      </p>
                      <p className="text-[11px] font-semibold text-rose-700 truncate">
                        {alert.stage || alert.bypassType || "Location Bypass"}
                        {alert.distanceMeters && alert.distanceMeters > 0
                          ? ` · ${Math.round(alert.distanceMeters)}m away`
                          : ""}{" "}
                        · Ride Not Counted
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await resolveAnomalyAlert(alert.id);
                          setGeofenceAlerts((prev) => prev.filter((item) => item.id !== alert.id));
                          toast.success(`Resolved alert for ${alert.riderName || alert.riderId}`);
                        } catch {
                          toast.error("Could not resolve alert");
                        }
                      }}
                      className="rounded-lg border border-zinc-200 bg-zinc-50 hover:bg-zinc-100 px-2 py-1 text-[10px] font-bold text-zinc-700 shrink-0 cursor-pointer"
                    >
                      Dismiss
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
          {!isModuleAllowed ? (
            <div className="flex flex-col items-center justify-center min-h-[60vh] p-4 text-center">
              <div className="max-w-md w-full rounded-3xl border border-rose-200 bg-white p-8 shadow-xl">
                <div className="mx-auto mb-4 flex size-14 items-center justify-center rounded-2xl bg-rose-50 border border-rose-200 text-rose-600 shadow-inner">
                  <ShieldAlert className="size-7" />
                </div>
                <span className="inline-flex items-center gap-1.5 rounded-full bg-rose-100 border border-rose-200 px-3 py-1 text-[11px] font-black uppercase tracking-wide text-rose-800">
                  Module Not Assigned
                </span>
                <h2 className="mt-3 text-lg font-black text-zinc-900">
                  Access Restricted
                </h2>
                <p className="mt-2 text-xs text-zinc-600 leading-relaxed">
                  The <strong>{currentNavEntry?.label || (currentModuleId ? currentModuleId.toUpperCase() : "REQUESTED")}</strong> module has not been assigned to your staff profile by the Administrator.
                </p>

                <div className="mt-5 rounded-2xl bg-zinc-50 border border-zinc-200 p-3.5 text-left space-y-2 text-xs">
                  <div className="flex justify-between items-center text-zinc-600">
                    <span className="font-medium">Operator Name:</span>
                    <span className="font-bold text-zinc-900">{staffName}</span>
                  </div>
                  <div className="flex justify-between items-center text-zinc-600">
                    <span className="font-medium">Assigned Role:</span>
                    <span className="font-bold text-emerald-700">{staffRole}</span>
                  </div>
                  <div className="flex justify-between items-center text-zinc-600">
                    <span className="font-medium">Assigned Scope:</span>
                    <span className="font-bold text-zinc-900">{staffScope}</span>
                  </div>
                </div>

                <div className="mt-6 flex flex-col sm:flex-row justify-center gap-2">
                  <Button
                    onClick={() => navigate({ to: adminRoutes.dashboard })}
                    className="rounded-xl bg-emerald-600 px-5 text-xs font-bold text-white hover:bg-emerald-700"
                  >
                    Return to Dashboard
                  </Button>
                </div>
              </div>
            </div>
          ) : (
            <>
              {actions ? (
                <div className="flex flex-wrap items-center justify-between gap-3 pb-2 border-b border-zinc-200">
                  <div className="text-xs text-zinc-500 font-medium">
                    QuickPress Operations Console · {staffRole}
                  </div>
                  <div className="flex items-center gap-2">{actions}</div>
                </div>
              ) : null}

              {children}
            </>
          )}
        </main>
      </div>
    </div>
  );
}