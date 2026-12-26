import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import { useEffect, useRef, useState, type ReactNode } from "react";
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
import { fetchOrders, fetchOrder, type AdminOrder, type OrderDetail } from "../api/orders";
import type { Account, AuthSession } from "@/shared/types";

import { CommandPalette } from "./CommandPalette";

const NAV_GROUPS: Array<{ id: string; title: string; items: readonly string[] }> = [
  {
    id: "dispatch",
    title: "Dispatch & Network Ops",
    items: ["dashboard", "orders", "crm", "cities"],
  },
  {
    id: "stores",
    title: "Stores & Catalog",
    items: ["partners", "services", "b2b"],
  },
  {
    id: "fleet",
    title: "Fleet & Logistics",
    items: ["riders", "delivery-kits"],
  },
  {
    id: "customer",
    title: "Customer, CX & Sales",
    items: ["customers", "support", "reviews", "leads"],
  },
  {
    id: "finance",
    title: "Finance & Growth",
    items: ["finance-engine", "wallet", "memberships", "coupons", "referrals", "analytics"],
  },
  {
    id: "governance",
    title: "Marketing & Governance",
    items: ["promotions", "notifications", "emails", "staff", "settings"],
  },
];

const DEPT_STORAGE_KEY = "quickpress-admin-open-depts";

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

  const hasPermToken = (token: string) =>
    perms.some((p) => p === token || p.startsWith(`${token}:`));

  if (hasPermToken(moduleId)) return true;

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
    b2b: ["b2b", "partners", "stores", "merchants"],
    "delivery-kits": ["delivery-kits", "riders", "fleet", "captains"],
    emails: ["emails", "notifications", "promotions", "support"],
  };

  const aliases = moduleAliases[moduleId] || [];
  return aliases.some((alias) => hasPermToken(alias));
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
    label: "One-View Overview",
    tab: "overview",
    search: { tab: "overview" },
  },
  {
    id: "payouts",
    label: "Payouts & Cash Vault",
    tab: "settlements",
    search: { tab: "settlements" },
  },
  {
    id: "rules",
    label: "Fresh Finance Rules",
    tab: "rules",
    search: { tab: "rules" },
  },
  {
    id: "tax-center",
    label: "Expenses & Tax",
    tab: "tax-center",
    search: { tab: "tax-center" },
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
  const isFinanceRoute =
    pathname === "/finance-engine" || pathname.startsWith("/finance-engine/");
  const [isFinanceOpen, setIsFinanceOpen] = useState(isFinanceRoute);

  // Collapsible Department state (multiple departments open allowed, persisted in localStorage)
  const activeDeptId =
    NAV_GROUPS.find((g) =>
      g.items.some((id) => {
        const entry = adminNavItems.find((i) => i.id === id);
        if (!entry) return false;
        return pathname === entry.to || (entry.to !== "/dashboard" && pathname.startsWith(`${entry.to}/`));
      })
    )?.id || "dispatch";

  const [openDepts, setOpenDepts] = useState<Record<string, boolean>>(() => {
    const defaults: Record<string, boolean> = {
      dispatch: true,
      stores: true,
      fleet: true,
      customer: true,
      finance: true,
      governance: false,
    };
    if (typeof window === "undefined") return defaults;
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
    <nav className="flex-1 space-y-3 overflow-y-auto px-3 py-3.5 scrollbar-thin scrollbar-thumb-zinc-200">
      {NAV_GROUPS.map((group) => {
        // Filter items strictly by user's assigned permissions
        const groupItems = adminNavItems.filter(
          (i) => group.items.includes(i.id) && canAccessModule(i.id, account)
        );

        // If the entire department has 0 assigned permissions for this staff member, hide it completely
        if (groupItems.length === 0) return null;

        const isDeptOpen = Boolean(openDepts[group.id]);

        return (
          <div key={group.id} className="space-y-1">
            <button
              type="button"
              onClick={() => toggleDept(group.id)}
              className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-[10px] font-black uppercase tracking-wider text-muted-foreground hover:text-foreground hover:bg-sidebar-accent/70 transition-colors cursor-pointer"
            >
              <span className="truncate">{group.title}</span>
              <ChevronDown
                className={`size-3 text-muted-foreground transition-transform duration-150 shrink-0 ${
                  isDeptOpen ? "rotate-180 text-foreground" : ""
                }`}
              />
            </button>
            {isDeptOpen && (
            <div className="space-y-0.5 pl-0.5">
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
                            ? "bg-accent text-accent-foreground font-extrabold border border-primary/25 shadow-2xs"
                            : "text-muted-foreground hover:bg-sidebar-accent hover:text-sidebar-foreground border border-transparent"
                        }`}
                      >
                        <div className="flex items-center gap-2.5">
                          <div
                            className={`flex size-7 items-center justify-center rounded-lg transition-colors ${
                              isFinanceRoute
                                ? "bg-sidebar-primary text-sidebar-primary-foreground shadow-xs"
                                : "bg-muted text-muted-foreground group-hover:bg-background group-hover:text-sidebar-foreground"
                            }`}
                          >
                            <Icon className="size-3.5" />
                          </div>
                          <span className="font-bold text-left">{item.label}</span>
                        </div>

                        <div className="flex items-center gap-1.5">
                          <span className="rounded-full bg-accent text-accent-foreground border border-primary/20 px-2 py-0.5 text-[9px] font-black">
                            V2
                          </span>
                          <ChevronDown
                            className={`size-3.5 text-muted-foreground transition-transform duration-200 ${
                              isFinanceOpen ? "rotate-180 text-foreground" : ""
                            }`}
                          />
                        </div>
                      </button>

                      {/* Sub-Items Tree */}
                      {isFinanceOpen && (
                        <div className="relative ml-5 pl-3 border-l-2 border-sidebar-border space-y-0.5 my-1.5 transition-all">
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
                                    ? "bg-sidebar-primary text-sidebar-primary-foreground font-black shadow-xs"
                                    : "text-muted-foreground hover:text-sidebar-foreground hover:bg-sidebar-accent font-medium"
                                }`}
                              >
                                <span className="truncate leading-tight">{sub.label}</span>
                                {isSubActive && (
                                  <span className="size-1.5 rounded-full bg-primary-foreground shrink-0 ml-1.5" />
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
                        ? "bg-accent text-accent-foreground font-extrabold border border-primary/25 shadow-2xs"
                        : "text-muted-foreground hover:bg-sidebar-accent hover:text-sidebar-foreground border border-transparent"
                      }`}
                  >
                    <div className="flex items-center gap-2.5">
                      <div
                        className={`flex size-7 items-center justify-center rounded-lg transition-colors ${active
                            ? "bg-sidebar-primary text-sidebar-primary-foreground shadow-xs"
                            : "bg-muted text-muted-foreground group-hover:bg-background group-hover:text-sidebar-foreground"
                          }`}
                      >
                        <Icon className="size-3.5" />
                      </div>
                      <span>{item.label}</span>
                    </div>

                    {active && (
                      <span className="size-1.5 rounded-full bg-sidebar-primary" />
                    )}
                  </Link>
                );
              })}
            </div>
            )}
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
    <div className="flex items-center justify-between border-b border-sidebar-border px-4 py-4.5 bg-sidebar">
      <div className="flex items-center gap-2.5">
        <div className="flex size-9 items-center justify-center rounded-xl bg-sidebar-primary text-sidebar-primary-foreground shadow-sm">
          <Shield className="size-4.5" />
        </div>
        <div className="leading-tight">
          <div className="flex items-center gap-1.5">
            <span className="text-sm font-black tracking-tight text-sidebar-foreground">
              Quick<span className="text-primary">Press</span>
            </span>
            <span
              className={`rounded px-1.5 py-0.2 text-[9px] font-black border ${isSuper
                  ? "bg-accent text-accent-foreground border-primary/25"
                  : "bg-blue-100 text-blue-900 border-blue-300"
                }`}
            >
              {isSuper ? "ADMIN" : "STAFF"}
            </span>
          </div>
          <p className="truncate text-[10px] font-semibold text-muted-foreground max-w-[145px]">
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

  // Global Search State & Command Palette (⌘K)
  const [searchQuery, setSearchQuery] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [commandOpen, setCommandOpen] = useState(false);
  const [isSearching, setIsSearching] = useState(false);
  const [searchResults, setSearchResults] = useState<any | null>(null);

  // Live Active Orders Drawer across the entire Admin Console (Geofence Admin Alerts disabled)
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
        /* Cloudflare Access unavailable — fall back to local route */
      }

      window.location.assign("/auth");
    }
  };

  return (
    <div className="flex min-h-screen bg-background text-foreground font-sans antialiased selection:bg-primary selection:text-primary-foreground">
      {/* Desktop Sticky Sidebar */}
      <aside className="sticky top-0 hidden h-screen w-64 shrink-0 flex-col border-r border-sidebar-border bg-sidebar text-sidebar-foreground lg:flex">
        <BrandBlock account={account} />
        <SidebarNav account={account} />

        {/* Bottom Operator Identity Card */}
        <div className="border-t border-sidebar-border p-3.5 bg-sidebar">
          <div className="flex items-center justify-between rounded-xl bg-background border border-border p-2.5 shadow-2xs">
            <div className="flex items-center gap-2 min-w-0">
              <div className="size-6 rounded-md border border-primary/30 shrink-0 flex items-center justify-center bg-primary text-primary-foreground font-black text-[10px]">
                {avatarLetters}
              </div>
              <div className="text-[11px] leading-tight min-w-0">
                <p className="truncate font-bold text-foreground">{staffName}</p>
                <p className="truncate text-[9px] text-primary font-semibold">{staffRole}</p>
              </div>
            </div>
            <button
              onClick={() => toast.info(`Assigned Territory: ${staffScope}`)}
              className="text-muted-foreground hover:text-foreground p-1 shrink-0"
              title={`Scope: ${staffScope}`}
            >
              <ShieldCheck className="size-3.5 text-primary" />
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Floating Header */}
        <header className="sticky top-0 z-20 border-b border-border bg-background/95 backdrop-blur-xl shadow-2xs">
          <div className="flex items-center gap-3 px-4 py-3 sm:px-6">
            {/* Mobile Sheet Trigger */}
            <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
              <SheetTrigger asChild>
                <button
                  type="button"
                  className="flex size-9 items-center justify-center rounded-xl border border-border bg-background text-foreground hover:bg-accent lg:hidden active:scale-95 shadow-2xs"
                  aria-label="Open menu"
                >
                  <Menu className="size-4" />
                </button>
              </SheetTrigger>
              <SheetContent side="left" className="w-72 p-0 bg-sidebar text-sidebar-foreground border-sidebar-border">
                <SheetTitle className="sr-only">Admin Navigation</SheetTitle>
                <BrandBlock account={account} />
                <SidebarNav account={account} onNavigate={() => setMobileOpen(false)} />
              </SheetContent>
            </Sheet>

            {/* Page Title & Subtitle */}
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <h1 className="truncate text-base sm:text-lg font-black tracking-tight text-foreground">
                  {title}
                </h1>
                <span className="hidden sm:inline-flex items-center gap-1 rounded-full bg-accent border border-primary/20 px-2 py-0.5 text-[10px] font-bold text-accent-foreground">
                  <CheckCircle2 className="size-3" />
                  <span>Realtime Sync</span>
                </span>
              </div>
              {subtitleText ? (
                <p className="hidden truncate text-xs font-medium text-muted-foreground sm:block">
                  {subtitleText}
                </p>
              ) : null}
            </div>

            {/* Search Bar + ⌘K Launcher + Active Orders Header Tab */}
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setCommandOpen(true)}
                title="Quick Command Search (⌘K)"
                className="hidden sm:inline-flex h-9 items-center gap-2 rounded-xl border border-border bg-card px-2.5 text-xs font-bold text-muted-foreground hover:text-foreground hover:border-primary/40 transition-colors shadow-2xs cursor-pointer"
              >
                <Zap className="size-3.5 text-primary" />
                <span className="hidden lg:inline">Quick Jump</span>
                <kbd className="rounded border border-border bg-background px-1.5 py-0.5 text-[10px] font-mono text-foreground">
                  ⌘K
                </kbd>
              </button>

              <div className="relative hidden md:block">
                <Search className="absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
                <input
                  value={searchQuery}
                  onChange={(e) => handleSearchInput(e.target.value)}
                  onFocus={() => {
                    if (searchQuery.trim()) setSearchOpen(true);
                  }}
                  placeholder="Search orders, customers, partners, riders..."
                  className="h-9 w-72 rounded-xl border border-border bg-input pl-9 pr-3 text-xs text-foreground placeholder:text-muted-foreground focus:border-ring focus:bg-background focus:outline-none focus:ring-1 focus:ring-ring shadow-2xs"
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
                                  navigate({ to: adminRoutes.customers, search: { id: cust.id } as any });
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
                                  navigate({ to: adminRoutes.partners, search: { id: prt.id } as any });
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
                                  navigate({ to: adminRoutes.riders, search: { id: rdr.id } as any });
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
                    }}
                    className={`inline-flex h-9 items-center gap-2 rounded-xl border px-3 text-xs font-bold transition shadow-2xs cursor-pointer ${
                      monitorOpen
                        ? "border-primary bg-accent text-accent-foreground"
                        : "border-border bg-background text-foreground hover:bg-card"
                    }`}
                  >
                    <ClipboardList className="size-3.5 text-primary shrink-0" />
                    <span className="hidden sm:inline">Live Orders</span>
                    <span className="rounded-md bg-primary px-1.5 py-0.5 text-[10px] font-black text-primary-foreground tabular-nums">
                      {activeOrders.length}
                    </span>
                  </button>

                  {monitorOpen && (
                    <div className="fixed sm:absolute right-3 sm:right-0 top-14 sm:top-11 z-50 w-[calc(100vw-1.5rem)] sm:w-[460px] rounded-2xl border border-zinc-200 bg-white shadow-2xl overflow-hidden">
                      <div className="flex items-center justify-between border-b border-zinc-100 bg-zinc-50/80 px-4 py-2.5">
                        <div className="flex items-center gap-1.5">
                          <span className="rounded-lg bg-emerald-600 px-2.5 py-1 text-xs font-bold text-white shadow-2xs">
                            Active Orders ({activeOrders.length})
                          </span>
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
                        ) : activeOrders.length === 0 ? (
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
                onClick={() => navigate({ to: adminRoutes.notifications })}
                title="Notifications"
                className="relative flex size-9 items-center justify-center rounded-xl border border-border bg-background text-muted-foreground transition-colors hover:bg-card hover:text-foreground shadow-2xs"
              >
                <Bell className="size-4" />
                <span className="absolute top-1.5 right-1.5 size-2 rounded-full bg-primary" />
              </button>
            )}

            {/* Admin / Staff Avatar & Dropdown */}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  className="flex items-center gap-2.5 rounded-xl border border-border bg-background p-1.5 pr-2.5 text-left transition-colors hover:bg-card shadow-2xs"
                >
                  <div className="size-7 rounded-lg border border-primary/30 shrink-0 flex items-center justify-center bg-primary text-primary-foreground font-black text-xs">
                    {avatarLetters}
                  </div>
                  <div className="hidden sm:block leading-none text-left">
                    <p className="truncate text-xs font-black text-foreground max-w-[130px]">
                      {staffName}
                    </p>
                    <p className="truncate text-[10px] text-primary font-semibold max-w-[130px]">
                      {staffRole}
                    </p>
                  </div>
                  <ChevronDown className="size-3 text-muted-foreground shrink-0" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent
                align="end"
                className="w-56 rounded-2xl bg-popover border-border text-popover-foreground shadow-xl p-1.5"
              >
                <DropdownMenuLabel className="px-2.5 py-2">
                  <p className="text-xs font-black text-foreground">{staffName}</p>
                  <p className="text-[10px] text-muted-foreground truncate">{staffEmail}</p>
                  <div className="mt-1.5 flex items-center gap-1.5">
                    <span className="rounded bg-accent border border-primary/25 px-1.5 py-0.5 text-[9px] font-bold text-accent-foreground">
                      {staffRole}
                    </span>
                    <span className="rounded bg-muted border border-border px-1.5 py-0.5 text-[9px] font-medium text-muted-foreground">
                      {staffScope}
                    </span>
                  </div>
                </DropdownMenuLabel>
                <DropdownMenuSeparator className="bg-border" />

                {/* Only display Staff & Roles if authorized */}
                {canAccessModule("staff", account) && (
                  <DropdownMenuItem
                    onClick={() => navigate({ to: adminRoutes.staff })}
                    className="rounded-xl px-2.5 py-2 text-xs font-bold text-foreground hover:bg-accent cursor-pointer"
                  >
                    <UserCog className="mr-2 size-4 text-primary" />
                    <span>Staff & Roles</span>
                  </DropdownMenuItem>
                )}

                {/* Only display Settings if authorized */}
                {canAccessModule("settings", account) && (
                  <DropdownMenuItem
                    onClick={() => navigate({ to: adminRoutes.settings })}
                    className="rounded-xl px-2.5 py-2 text-xs font-bold text-foreground hover:bg-accent cursor-pointer"
                  >
                    <HelpCircle className="mr-2 size-4 text-amber-600" />
                    <span>Platform Settings</span>
                  </DropdownMenuItem>
                )}

                <DropdownMenuSeparator className="bg-border" />
                <DropdownMenuItem
                  onClick={handleSignOut}
                  className="rounded-xl px-2.5 py-2 text-xs font-bold text-destructive hover:bg-destructive/10 cursor-pointer"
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

      <CommandPalette
        open={commandOpen}
        onOpenChange={setCommandOpen}
        canAccessModule={canAccessModule}
        account={account}
      />
    </div>
  );
}