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
  ClipboardList,
  Eye,
  Package,
  MapPin,
  ArrowLeft,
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
import { fetchOrders, fetchOrder, type AdminOrder, type OrderDetail } from "../api/orders";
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

  // Live Rider Location Bypass Alerts & Active Orders Drawer across the entire Admin Console
  const [geofenceAlerts, setGeofenceAlerts] = useState<AnomalyItem[]>([]);
  const [activeOrders, setActiveOrders] = useState<AdminOrder[]>([]);
  const [monitorOpen, setMonitorOpen] = useState(false);
  const [monitorTab, setMonitorTab] = useState<"orders" | "alerts">("orders");
  const [inspectedOrder, setInspectedOrder] = useState<OrderDetail | null>(null);
  const [inspectLoading, setInspectLoading] = useState(false);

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
    const loadActiveOrders = async () => {
      if (!canAccessModule("orders", account)) return;
      try {
        const all = await fetchOrders();
        if (!active) return;
        const live = all.filter(
          (o) => !["Delivered", "Cancelled", "Refunded"].includes(o.status)
        );
        setActiveOrders(live);
      } catch {
        /* ignore background poll failure */
      }
    };
    void loadAlerts();
    void loadActiveOrders();
    const timer = setInterval(() => {
      void loadAlerts();
      void loadActiveOrders();
    }, 20000);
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
    const unsubOrderCreated = onRealtimeEvent("order.created", () => {
      void loadActiveOrders();
    });
    const unsubOrderStatus = onRealtimeEvent("order.status_changed", () => {
      void loadActiveOrders();
    });
    return () => {
      active = false;
      clearInterval(timer);
      leaveRoom();
      unsubAlert();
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

            {/* Search Bar + Active Orders & Alerts Header Tab */}
            <div className="flex items-center gap-2">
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
                                  handleOpenOrderPage(ord.id || ord.code);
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

              {/* Active Orders & Order Alerts Quick-Inspect Tab Right Beside Search Box */}
              {canAccessModule("orders", account) && (
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => {
                      setSearchOpen(false);
                      setMonitorOpen((prev) => !prev);
                      if (!monitorOpen && geofenceAlerts.length > 0 && activeOrders.length === 0) {
                        setMonitorTab("alerts");
                      }
                    }}
                    className={`inline-flex h-9 items-center gap-2 rounded-xl border px-3 text-xs font-bold transition shadow-xs cursor-pointer ${
                      monitorOpen
                        ? "border-emerald-600 bg-emerald-50 text-emerald-900"
                        : geofenceAlerts.length > 0
                          ? "border-rose-200 bg-rose-50/70 text-rose-900 hover:bg-rose-50"
                          : "border-zinc-200 bg-white text-zinc-800 hover:bg-zinc-50"
                    }`}
                  >
                    <ClipboardList className="size-3.5 text-emerald-600 shrink-0" />
                    <span className="hidden sm:inline">Live Orders</span>
                    <span className="rounded-md bg-emerald-600 px-1.5 py-0.5 text-[10px] font-black text-white tabular-nums">
                      {activeOrders.length}
                    </span>
                    {geofenceAlerts.length > 0 && (
                      <span className="inline-flex items-center gap-1 rounded-md bg-rose-600 px-1.5 py-0.5 text-[10px] font-black text-white tabular-nums">
                        <ShieldAlert className="size-2.5" />
                        {geofenceAlerts.length}
                      </span>
                    )}
                  </button>

                  {monitorOpen && (
                    <div className="fixed sm:absolute right-3 sm:right-0 top-14 sm:top-11 z-50 w-[calc(100vw-1.5rem)] sm:w-[460px] rounded-2xl border border-zinc-200 bg-white shadow-2xl overflow-hidden">
                      <div className="flex items-center justify-between border-b border-zinc-100 bg-zinc-50/80 px-4 py-2.5">
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setInspectedOrder(null);
                              setMonitorTab("orders");
                            }}
                            className={`rounded-lg px-2.5 py-1 text-xs font-bold transition cursor-pointer ${
                              monitorTab === "orders"
                                ? "bg-emerald-600 text-white shadow-2xs"
                                : "text-zinc-600 hover:bg-zinc-200/60"
                            }`}
                          >
                            Active Orders ({activeOrders.length})
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setInspectedOrder(null);
                              setMonitorTab("alerts");
                            }}
                            className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-bold transition cursor-pointer ${
                              monitorTab === "alerts"
                                ? "bg-rose-600 text-white shadow-2xs"
                                : "text-zinc-600 hover:bg-zinc-200/60"
                            }`}
                          >
                            <span>Alerts</span>
                            {geofenceAlerts.length > 0 && (
                              <span
                                className={`rounded-full px-1.5 text-[10px] font-black ${
                                  monitorTab === "alerts"
                                    ? "bg-white/25 text-white"
                                    : "bg-rose-100 text-rose-700"
                                }`}
                              >
                                {geofenceAlerts.length}
                              </span>
                            )}
                          </button>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setMonitorOpen(false);
                            setInspectedOrder(null);
                          }}
                          className="rounded-lg p-1 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700 cursor-pointer"
                          aria-label="Close Active Orders tab"
                        >
                          <X className="size-4" />
                        </button>
                      </div>

                      <div className="max-h-[70vh] overflow-y-auto p-3 space-y-2.5">
                        {inspectLoading ? (
                          <div className="py-10 text-center text-xs font-semibold text-zinc-500">
                            Loading order inspection details...
                          </div>
                        ) : inspectedOrder ? (
                          <div className="space-y-3">
                            <div className="flex items-center justify-between">
                              <button
                                type="button"
                                onClick={() => setInspectedOrder(null)}
                                className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 bg-zinc-50 hover:bg-zinc-100 px-2.5 py-1 text-[11px] font-bold text-zinc-700 cursor-pointer"
                              >
                                <ArrowLeft className="size-3" />
                                <span>Back to List</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => handleOpenOrderPage(inspectedOrder.id)}
                                className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 px-3 py-1 text-[11px] font-bold text-white cursor-pointer"
                              >
                                <span>Open Full 360°</span>
                                <ExternalLink className="size-3" />
                              </button>
                            </div>

                            <div className="rounded-xl border border-zinc-200 bg-zinc-50/70 p-3 space-y-2">
                              <div className="flex items-center justify-between gap-2">
                                <div>
                                  <p className="text-sm font-black text-zinc-950">#{inspectedOrder.code || inspectedOrder.id}</p>
                                  <p className="text-[11px] font-medium text-zinc-500">{inspectedOrder.placedAt}</p>
                                </div>
                                <div className="text-right">
                                  <span className="inline-block rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-extrabold text-emerald-700">
                                    {inspectedOrder.status}
                                  </span>
                                  <p className="mt-0.5 text-xs font-black text-zinc-900">{inspectedOrder.total} · {inspectedOrder.payment}</p>
                                </div>
                              </div>

                              <div className="grid grid-cols-1 gap-1.5 border-t border-zinc-200/80 pt-2 text-[11px]">
                                <div className="flex items-center justify-between">
                                  <span className="text-zinc-500 font-semibold">Customer</span>
                                  <span className="font-bold text-zinc-900">
                                    {inspectedOrder.customer} {inspectedOrder.phone ? `· ${inspectedOrder.phone}` : ""}
                                  </span>
                                </div>
                                {inspectedOrder.address && (
                                  <div className="flex items-start gap-1.5 text-zinc-600">
                                    <MapPin className="size-3 mt-0.5 shrink-0 text-zinc-400" />
                                    <span className="leading-snug">{inspectedOrder.address}</span>
                                  </div>
                                )}
                                <div className="flex items-center justify-between">
                                  <span className="text-zinc-500 font-semibold">Partner Store</span>
                                  <span className="font-bold text-zinc-900">
                                    {inspectedOrder.partnerData?.name || inspectedOrder.partner || "Pending"}
                                  </span>
                                </div>
                                <div className="flex items-center justify-between">
                                  <span className="text-zinc-500 font-semibold">Rider / Fleet</span>
                                  <span className="font-bold text-zinc-900">
                                    {inspectedOrder.riderData?.name || inspectedOrder.rider || "Unassigned"}
                                    {inspectedOrder.riderData?.phone ? ` · ${inspectedOrder.riderData.phone}` : ""}
                                  </span>
                                </div>
                                {(inspectedOrder.pickupOtp || inspectedOrder.dispatchOtp || inspectedOrder.deliveryOtp) && (
                                  <div className="flex flex-wrap gap-1.5 pt-1">
                                    {inspectedOrder.pickupOtp && (
                                      <span className="rounded-md border border-zinc-200 bg-white px-2 py-0.5 text-[10px] font-bold text-zinc-800">
                                        Pickup OTP: {inspectedOrder.pickupOtp}
                                      </span>
                                    )}
                                    {inspectedOrder.dispatchOtp && (
                                      <span className="rounded-md border border-zinc-200 bg-white px-2 py-0.5 text-[10px] font-bold text-zinc-800">
                                        Dispatch OTP: {inspectedOrder.dispatchOtp}
                                      </span>
                                    )}
                                    {inspectedOrder.deliveryOtp && (
                                      <span className="rounded-md border border-zinc-200 bg-white px-2 py-0.5 text-[10px] font-bold text-zinc-800">
                                        Delivery OTP: {inspectedOrder.deliveryOtp}
                                      </span>
                                    )}
                                  </div>
                                )}
                              </div>

                              {Array.isArray(inspectedOrder.items) && inspectedOrder.items.length > 0 && (
                                <div className="border-t border-zinc-200/80 pt-2 space-y-1">
                                  <p className="text-[10px] font-extrabold uppercase tracking-wider text-zinc-500">
                                    Items ({inspectedOrder.items.length})
                                  </p>
                                  {inspectedOrder.items.slice(0, 6).map((it, i) => (
                                    <div key={i} className="flex items-center justify-between text-[11px] text-zinc-800">
                                      <span>{it.qty}x {it.name}</span>
                                      <span className="font-bold">{it.price}</span>
                                    </div>
                                  ))}
                                </div>
                              )}
                            </div>
                          </div>
                        ) : monitorTab === "orders" ? (
                          activeOrders.length === 0 ? (
                            <div className="py-8 text-center space-y-1.5">
                              <Package className="size-7 text-zinc-300 mx-auto" />
                              <p className="text-xs font-bold text-zinc-700">No active live orders right now</p>
                              <p className="text-[11px] text-zinc-500">New and in-progress platform orders appear here in real time.</p>
                            </div>
                          ) : (
                            activeOrders.slice(0, 20).map((ord) => (
                              <div
                                key={ord.id}
                                className="rounded-xl border border-zinc-200 bg-white hover:border-emerald-300 p-2.5 transition space-y-1.5"
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <div className="flex items-center gap-2 min-w-0">
                                    <span className="text-xs font-black text-zinc-950">#{ord.code || ord.id}</span>
                                    <span className="rounded-full bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[10px] font-bold text-emerald-700 truncate">
                                      {ord.status}
                                    </span>
                                  </div>
                                  <span className="text-xs font-black text-zinc-900 shrink-0">{ord.total}</span>
                                </div>
                                <div className="flex items-center justify-between text-[11px] text-zinc-600 gap-2">
                                  <span className="truncate font-medium">
                                    {ord.customer} · {ord.partner || "No store"}
                                  </span>
                                  <span className="text-[10px] font-semibold text-zinc-500 shrink-0">
                                    {ord.rider && ord.rider !== "Unassigned" ? ord.rider : "Needs Rider"}
                                  </span>
                                </div>
                                <div className="flex items-center justify-end gap-1.5 pt-1 border-t border-zinc-100">
                                  <button
                                    type="button"
                                    onClick={() => handleOpenInlineInspect(ord.id)}
                                    className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 bg-zinc-50 hover:bg-zinc-100 px-2.5 py-1 text-[10px] font-bold text-zinc-800 cursor-pointer"
                                  >
                                    <Eye className="size-3 text-emerald-600" />
                                    <span>Inspect Detail</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleOpenOrderPage(ord.id)}
                                    className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 px-2.5 py-1 text-[10px] font-bold text-white cursor-pointer"
                                  >
                                    <span>Open 360°</span>
                                    <ArrowRight className="size-3" />
                                  </button>
                                </div>
                              </div>
                            ))
                          )
                        ) : geofenceAlerts.length === 0 ? (
                          <div className="py-8 text-center space-y-1.5">
                            <CheckCircle2 className="size-7 text-emerald-500 mx-auto" />
                            <p className="text-xs font-bold text-zinc-800">All order &amp; geofence alerts clear</p>
                            <p className="text-[11px] text-zinc-500">Any rider location bypass or order exceptions appear here.</p>
                          </div>
                        ) : (
                          <div className="space-y-2">
                            {geofenceAlerts.map((alert) => (
                              <div
                                key={alert.id}
                                className="flex items-center justify-between gap-2 rounded-xl border border-rose-200 bg-rose-50/70 px-3 py-2"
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
                                    · Ride Excluded
                                  </p>
                                </div>
                                <div className="flex items-center gap-1 shrink-0">
                                  {alert.orderCode && (
                                    <button
                                      type="button"
                                      onClick={() => handleOpenOrderPage(String(alert.orderCode))}
                                      className="rounded-lg border border-zinc-200 bg-white hover:bg-zinc-50 px-2 py-1 text-[10px] font-bold text-zinc-800 cursor-pointer"
                                    >
                                      Inspect
                                    </button>
                                  )}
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
                                    className="rounded-lg bg-rose-600 hover:bg-rose-700 px-2 py-1 text-[10px] font-bold text-white cursor-pointer"
                                  >
                                    Dismiss
                                  </button>
                                </div>
                              </div>
                            ))}
                            <button
                              type="button"
                              onClick={() => {
                                setMonitorOpen(false);
                                navigate({ to: adminRoutes.riders });
                              }}
                              className="w-full inline-flex items-center justify-center gap-1 rounded-xl border border-rose-200 bg-white hover:bg-rose-50 py-2 text-xs font-bold text-rose-700 cursor-pointer"
                            >
                              <span>Open Riders Desk</span>
                              <ArrowRight className="size-3.5" />
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  )}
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