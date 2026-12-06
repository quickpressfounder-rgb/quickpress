import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useState, type ComponentType } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Activity,
  ArrowLeft,
  Award,
  BarChart3,
  Bell,
  Calendar,
  Check,
  ChevronRight,
  Clock,
  Copy,
  Crown,
  Download,
  Eye,
  Gift,
  IndianRupee,
  LayoutGrid,
  Loader2,
  LogOut,
  Mail,
  MapPin,
  MessageSquare,
  Phone,
  Printer,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  Shield,
  ShieldAlert,
  ShieldCheck,
  ShoppingBag,
  Smartphone,
  Sparkles,
  Store,
  Table,
  Tag,
  Ticket,
  TrendingUp,
  UserCheck,
  UserPlus,
  Users,
  Wallet,
  X,
} from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/shared/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/shared/ui/dialog";
import { Input } from "@/shared/ui/input";
import { Label } from "@/shared/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/shared/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/shared/ui/tabs";
import { AdminShell } from "../components/AdminShell";
import { DataTable, DetailRow, SectionCard, StatusPill } from "../components/AdminUI";
import {
  addCustomerNote,
  adjustCustomerLoyalty,
  adjustCustomerWallet,
  fetchCustomer360,
  fetchCustomerStats,
  fetchCustomers,
  logoutCustomerSessions,
  sendCustomerNotification,
  setCustomerBlocked,
  updateCustomerTags,
  type AdminCustomer,
  type Customer360Data,
} from "../api/customers";
import { adminHead } from "../lib/head";
import { requireAdminSession } from "../lib/require-admin-session";
import { cn } from "../shared/lib/utils";

export const Route = createFileRoute("/customers")({
  beforeLoad: requireAdminSession,
  validateSearch: (search: Record<string, unknown>): { id?: string | undefined } => {
    const rawId = search["id"];
    return typeof rawId === "string" && rawId.trim() ? { id: rawId.trim() } : {};
  },
  head: () =>
    adminHead(
      "Customers Intelligence Hub",
      "Manage QuickPress customer directory, login timestamps, wallets, and 360 profiles.",
    ),
  component: CustomersPage,
});

function formatTimestamp(ts?: string): string {
  if (!ts) return "—";
  try {
    const d = new Date(ts);
    if (isNaN(d.getTime())) return String(ts).slice(0, 19).replace("T", " ");
    return d.toLocaleString("en-IN", {
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hour12: true,
    });
  } catch {
    return String(ts);
  }
}

function formatRelativeTime(ts?: string): string {
  if (!ts) return "";
  try {
    const d = new Date(ts);
    if (isNaN(d.getTime())) return "";
    const diffMs = Date.now() - d.getTime();
    if (diffMs < 0) return "Just now";
    const diffMins = Math.floor(diffMs / 60000);
    if (diffMins < 1) return "Just now";
    if (diffMins < 60) return `${diffMins}m ago`;
    const diffHours = Math.floor(diffMins / 60);
    if (diffHours < 24) return `${diffHours}h ago`;
    const diffDays = Math.floor(diffHours / 24);
    if (diffDays < 30) return `${diffDays}d ago`;
    return `${Math.floor(diffDays / 30)}mo ago`;
  } catch {
    return "";
  }
}

function isDateToday(ts?: string): boolean {
  if (!ts) return false;
  try {
    const d = new Date(ts);
    if (isNaN(d.getTime())) return false;
    const now = new Date();
    return (
      d.getDate() === now.getDate() &&
      d.getMonth() === now.getMonth() &&
      d.getFullYear() === now.getFullYear()
    );
  } catch {
    return false;
  }
}

function syncCustomerUrlParam(customerId: string | null) {
  if (typeof window === "undefined") return;
  try {
    const url = new URL(window.location.href);
    if (customerId) {
      url.searchParams.set("id", customerId);
    } else {
      url.searchParams.delete("id");
    }
    window.history.replaceState({}, "", url.pathname + url.search);
  } catch {
    /* ignore */
  }
}

function normalizeCustomer360(raw: Partial<Customer360Data> | undefined, fallback: AdminCustomer): Customer360Data {
  const r: any = raw || {};
  const prof = r.profile ? { ...fallback, ...r.profile } : fallback;
  const overview = r.overview || {};
  const wallet = r.wallet || {};
  const loyalty = r.loyalty || {};
  const membership = r.membership || {};
  const security = r.security || {};

  return {
    profile: prof,
    overview: {
      firstOrder: overview.firstOrder || "No orders yet",
      lastOrder: overview.lastOrder || "No orders yet",
      firstLoginAt: overview.firstLoginAt || fallback.registrationTimestamp || "",
      lastLoginAt: overview.lastLoginAt || fallback.lastLoginTimestamp || "",
      totalOrders: Number(overview.totalOrders ?? fallback.orders ?? 0),
      completedOrders: Number(overview.completedOrders ?? fallback.completedOrders ?? 0),
      cancelledOrders: Number(overview.cancelledOrders ?? fallback.cancelledOrders ?? 0),
      totalSpent: Number(overview.totalSpent ?? fallback.spendRaw ?? 0),
      averageOrderValue: Number(overview.averageOrderValue ?? 0),
      favoriteService: overview.favoriteService || "Standard Wash & Iron",
      favoritePartner: overview.favoritePartner || "—",
      clv: Number(overview.clv ?? overview.totalSpent ?? fallback.spendRaw ?? 0),
      walletBalance: Number(overview.walletBalance ?? wallet.balance ?? fallback.walletRaw ?? 0),
      loyaltyPoints: Number(overview.loyaltyPoints ?? loyalty.points ?? fallback.loyaltyPoints ?? 0),
      loyaltyLevel: overview.loyaltyLevel || loyalty.level || fallback.loyaltyLevel || "Silver Tier",
      membership: overview.membership || membership.plan || fallback.membership || "Standard",
      referralCode: overview.referralCode || "—",
      referralEarnings: Number(overview.referralEarnings ?? 0),
      referredCount: Number(overview.referredCount ?? 0),
    },
    orders: Array.isArray(r.orders) ? r.orders : [],
    wallet: {
      balance: Number(wallet.balance ?? fallback.walletRaw ?? 0),
      totalCashback: Number(wallet.totalCashback ?? 0),
      totalRefund: Number(wallet.totalRefund ?? 0),
      referralRewards: Number(wallet.referralRewards ?? 0),
      ledger: Array.isArray(wallet.ledger) ? wallet.ledger : [],
    },
    loyalty: {
      points: Number(loyalty.points ?? fallback.loyaltyPoints ?? 0),
      availablePoints: Number(loyalty.availablePoints ?? loyalty.points ?? fallback.loyaltyPoints ?? 0),
      level: loyalty.level || fallback.loyaltyLevel || "Silver Tier",
      nextLevel: loyalty.nextLevel || "Gold Tier",
      progressPercent: Math.min(100, Math.max(0, Number(loyalty.progressPercent ?? 0))),
    },
    membership: {
      plan: membership.plan || (fallback.isVip ? "Gold VIP" : "Standard"),
      startDate: membership.startDate || "—",
      expiryDate: membership.expiryDate || "—",
      status: membership.status || (fallback.isVip ? "Active" : "Not Subscribed"),
      benefits: Array.isArray(membership.benefits) ? membership.benefits : [],
    },
    addresses: Array.isArray(r.addresses) ? r.addresses : [],
    support: Array.isArray(r.support) ? r.support : [],
    notes: Array.isArray(r.notes) ? r.notes : [],
    tags: Array.isArray(r.tags) ? r.tags : Array.isArray(fallback.tags) ? fallback.tags : [],
    activity: Array.isArray(r.activity) ? r.activity : [],
    security: {
      status: security.status || fallback.status,
      registrationDate: security.registrationDate || fallback.joined || "—",
      registrationTimestamp: security.registrationTimestamp || fallback.registrationTimestamp || "",
      lastLoginTimestamp: security.lastLoginTimestamp || fallback.lastLoginTimestamp || "",
      deviceInfo: security.deviceInfo || fallback.deviceInfo || "Mobile App",
      ipAddress: security.ipAddress || "—",
      activeSessions: Number(security.activeSessions ?? 0),
      loginHistory: Array.isArray(security.loginHistory) ? security.loginHistory : [],
    },
  };
}

function CustomerAvatar({
  customer,
  sizeClass = "size-10 rounded-xl text-xs",
  crownSize = "size-2.5",
}: {
  customer: Pick<AdminCustomer, "name" | "photo" | "avatar" | "isVip">;
  sizeClass?: string;
  crownSize?: string;
}) {
  const photoUrl = customer.photo || customer.avatar;
  const initial = (customer.name || "C").trim().charAt(0).toUpperCase();
  return (
    <div
      className={cn(
        "relative flex items-center justify-center bg-gradient-to-br from-emerald-50 to-teal-100 text-emerald-900 font-black border border-emerald-200/80 shadow-2xs shrink-0",
        sizeClass,
      )}
    >
      {photoUrl ? (
        <img
          src={photoUrl}
          alt={customer.name}
          className="size-full object-cover rounded-[inherit]"
          onError={(e) => {
            (e.currentTarget as HTMLElement).style.display = "none";
            const fb = (e.currentTarget.parentElement as HTMLElement)?.querySelector(".avatar-initial");
            if (fb) fb.classList.remove("hidden");
          }}
        />
      ) : null}
      <span className={cn("font-black uppercase", photoUrl ? "avatar-initial hidden" : "")}>{initial}</span>
      {customer.isVip ? (
        <span
          title="VIP Customer"
          className="absolute -top-1.5 -right-1.5 flex size-4.5 items-center justify-center rounded-full bg-amber-400 text-amber-950 border-2 border-white shadow-xs"
        >
          <Crown className={crownSize} />
        </span>
      ) : null}
    </div>
  );
}

function MetricStatCard({
  label,
  value,
  sublabel,
  icon: Icon,
  tone = "zinc",
  active = false,
  onClick,
}: {
  label: string;
  value: string | number;
  sublabel: string;
  icon: ComponentType<{ className?: string }>;
  tone?: "zinc" | "emerald" | "amber" | "sky";
  active?: boolean;
  onClick?: () => void;
}) {
  const iconTones = {
    zinc: "bg-zinc-100 text-zinc-700 border-zinc-200/80",
    emerald: "bg-emerald-50 text-emerald-700 border-emerald-200/70",
    amber: "bg-amber-50 text-amber-700 border-amber-200/70",
    sky: "bg-sky-50 text-sky-700 border-sky-200/70",
  }[tone];

  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "text-left bg-white rounded-2xl p-4 border shadow-2xs transition-all duration-150",
        onClick ? "cursor-pointer hover:border-zinc-300 hover:shadow-sm active:scale-[0.99]" : "cursor-default",
        active ? "border-emerald-500 ring-2 ring-emerald-500/20" : "border-zinc-200/90",
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-bold uppercase tracking-wider text-zinc-500 truncate">{label}</span>
        <span className={cn("flex size-7 items-center justify-center rounded-lg border shrink-0", iconTones)}>
          <Icon className="size-3.5" />
        </span>
      </div>
      <div className="text-2xl font-black text-zinc-950 mt-2 tracking-tight tabular-nums">{value}</div>
      <p className="text-[11px] font-semibold text-zinc-500 mt-1 truncate">{sublabel}</p>
    </button>
  );
}

export function CustomersPage() {
  const queryClient = useQueryClient();
  const search = Route.useSearch();
  const statsQuery = useQuery({ queryKey: ["admin", "customers", "stats"], queryFn: fetchCustomerStats });
  const customers = useQuery({ queryKey: ["admin", "customers"], queryFn: () => fetchCustomers() });

  const [query, setQuery] = useState("");
  const [city, setCity] = useState("all");
  const [statusTab, setStatusTab] = useState("all");
  const [segment, setSegment] = useState("all");
  const [sortBy, setSortBy] = useState<"newest" | "spend" | "wallet" | "orders" | "name" | "active">("newest");
  const [viewMode, setViewMode] = useState<"table" | "cards">("table");
  const [selected, setSelected] = useState<AdminCustomer | null>(null);
  const [showReportsEngine, setShowReportsEngine] = useState(false);
  const [dossierCustomer, setDossierCustomer] = useState<AdminCustomer | null>(null);

  const allCustomers = customers.data ?? [];
  const stats = statsQuery.data;

  // Hydrate selected customer from `?id=...` URL parameter on load or deep link
  useEffect(() => {
    if (!search.id) return;
    if (selected?.id === search.id) return;
    const found = allCustomers.find((c) => c.id === search.id);
    if (found) {
      setSelected(found);
      return;
    }
    // Synthesize minimal placeholder while live 360 fetch completes for direct URL deep links
    if (!customers.isLoading) {
      setSelected({
        id: search.id,
        name: "Loading Customer...",
        phone: "—",
        email: "—",
        city: "",
        zone: "Operational Zone",
        orders: 0,
        completedOrders: 0,
        cancelledOrders: 0,
        spend: "₹0",
        spendRaw: 0,
        wallet: "₹0",
        walletRaw: 0,
        loyaltyPoints: 0,
        loyaltyLevel: "Silver Tier",
        membership: "Standard",
        joined: "—",
        registrationTimestamp: "",
        lastActive: "—",
        lastLoginTimestamp: "",
        lastOrder: "—",
        isVip: false,
        status: "Active",
        tags: [],
        addressCount: 0,
        primaryAddress: "—",
        deviceInfo: "Mobile App",
      });
    }
  }, [search.id, allCustomers, customers.isLoading, selected?.id]);

  // Lock background body scroll when Customer Dossier Modal is open
  useEffect(() => {
    if (!dossierCustomer) return;
    const originalOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = originalOverflow;
    };
  }, [dossierCustomer]);

  const handleOpenCustomer = (cust: AdminCustomer) => {
    setSelected(cust);
    syncCustomerUrlParam(cust.id);
  };

  const handleBackToDirectory = () => {
    setSelected(null);
    syncCustomerUrlParam(null);
  };

  // Real database telemetry aggregations
  const telemetry = useMemo(() => {
    const total = stats?.totalCustomers ?? allCustomers.length;
    const todaySignups =
      stats?.newCustomersToday ?? allCustomers.filter((c) => isDateToday(c.registrationTimestamp)).length;
    const todaySignupsPercent = total > 0 ? ((todaySignups / total) * 100).toFixed(1) : "0.0";
    const repeat = stats?.repeatCustomers ?? allCustomers.filter((c) => c.orders >= 2).length;
    const repeatPercent = total > 0 ? ((repeat / total) * 100).toFixed(1) : "0.0";
    const vip =
      stats?.vipCustomers ??
      stats?.membershipCustomers ??
      allCustomers.filter((c) => c.isVip || (c.membership && c.membership !== "Standard")).length;
    const vipPercent = total > 0 ? ((vip / total) * 100).toFixed(1) : "0.0";
    const totalGmv = stats?.totalRevenue ?? allCustomers.reduce((acc, c) => acc + (c.spendRaw || 0), 0);
    const aov = stats?.averageOrderValue ?? (total > 0 ? Math.round(totalGmv / Math.max(1, total)) : 0);
    const totalWalletFloat = allCustomers.reduce((acc, c) => acc + (c.walletRaw || 0), 0);
    const activeCount = stats?.activeCustomers ?? allCustomers.filter((c) => c.status === "Active").length;

    return {
      total,
      activeCount,
      todaySignups,
      todaySignupsPercent,
      repeat,
      repeatPercent,
      vip,
      vipPercent,
      totalGmv,
      aov,
      totalWalletFloat,
    };
  }, [allCustomers, stats]);

  const areaBreakdown = useMemo(() => {
    const map = new Map<string, { city: string; count: number; active: number; repeat: number; gmv: number }>();
    allCustomers.forEach((c) => {
      const cityName = c.city || "Unassigned";
      const existing = map.get(cityName) || { city: cityName, count: 0, active: 0, repeat: 0, gmv: 0 };
      existing.count += 1;
      if (c.status === "Active") existing.active += 1;
      if (c.orders >= 2) existing.repeat += 1;
      existing.gmv += c.spendRaw || 0;
      map.set(cityName, existing);
    });
    return Array.from(map.values()).sort((a, b) => b.count - a.count);
  }, [allCustomers]);

  const dateWiseBreakdown = useMemo(() => {
    const map = new Map<string, { date: string; signups: number; orders: number; gmv: number }>();
    allCustomers.forEach((c) => {
      const d = (c.registrationTimestamp || c.joined || "").slice(0, 10) || "Earlier";
      const existing = map.get(d) || { date: d, signups: 0, orders: 0, gmv: 0 };
      existing.signups += 1;
      existing.orders += c.orders || 0;
      existing.gmv += c.spendRaw || 0;
      map.set(d, existing);
    });
    return Array.from(map.values()).sort((a, b) => b.date.localeCompare(a.date));
  }, [allCustomers]);

  const blockMutation = useMutation({
    mutationFn: ({ id, blocked }: { id: string; blocked: boolean }) => setCustomerBlocked(id, blocked),
    onSuccess: (_data, vars) => {
      toast.success(vars.blocked ? "Customer blocked from placing orders." : "Customer account unblocked.");
      queryClient.invalidateQueries({ queryKey: ["admin", "customers"] });
      queryClient.invalidateQueries({ queryKey: ["admin", "customers", "stats"] });
      queryClient.invalidateQueries({ queryKey: ["admin", "customer360", vars.id] });
      if (selected && selected.id === vars.id) {
        setSelected((prev) => (prev ? { ...prev, status: vars.blocked ? "Blocked" : "Active" } : null));
      }
    },
    onError: () => {
      toast.error("Failed to update customer status.");
    },
  });

  const cities = useMemo(
    () => Array.from(new Set(allCustomers.map((c) => c.city).filter(Boolean))),
    [allCustomers],
  );

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    const filtered = allCustomers.filter((c) => {
      if (!c) return false;
      const matchesQuery =
        !q ||
        [c.id, c.name, c.phone, c.email, c.city, c.primaryAddress, c.zone]
          .filter(Boolean)
          .join(" ")
          .toLowerCase()
          .includes(q);
      const matchesTab =
        statusTab === "all" ||
        (statusTab === "active" && c.status === "Active") ||
        (statusTab === "blocked" && c.status === "Blocked");
      const matchesCity = city === "all" || String(c.city || "").toLowerCase() === city.toLowerCase();
      const matchesSegment =
        segment === "all" ||
        (segment === "today" && (isDateToday(c.registrationTimestamp) || isDateToday(c.lastLoginTimestamp))) ||
        (segment === "repeat" && c.orders >= 2) ||
        (segment === "vip_only" && (c.isVip || (c.membership && c.membership !== "Standard"))) ||
        (segment === "high_spend" && c.spendRaw >= 500) ||
        (segment === "inactive" && c.orders === 0);
      return matchesQuery && matchesTab && matchesCity && matchesSegment;
    });

    return filtered.sort((a, b) => {
      if (sortBy === "spend") return b.spendRaw - a.spendRaw;
      if (sortBy === "wallet") return b.walletRaw - a.walletRaw;
      if (sortBy === "orders") return b.orders - a.orders;
      if (sortBy === "name") return a.name.localeCompare(b.name);
      if (sortBy === "active") return String(b.lastLoginTimestamp).localeCompare(String(a.lastLoginTimestamp));
      return String(b.registrationTimestamp).localeCompare(String(a.registrationTimestamp));
    });
  }, [allCustomers, query, city, statusTab, segment, sortBy]);

  const hasActiveFilters = Boolean(query.trim() || city !== "all" || statusTab !== "all" || segment !== "all");

  const resetAllFilters = () => {
    setQuery("");
    setCity("all");
    setStatusTab("all");
    setSegment("all");
    setSortBy("newest");
  };

  const handleExportCSV = () => {
    if (rows.length === 0) {
      toast.error("No customers to export.");
      return;
    }
    const headers = [
      "Customer ID",
      "Full Name",
      "Phone",
      "Email",
      "City",
      "Zone",
      "Total Orders",
      "Completed Orders",
      "Cancelled Orders",
      "Total Spend (INR)",
      "Wallet Balance (INR)",
      "Loyalty Points",
      "Loyalty Tier",
      "VIP Membership",
      "First Login / Registered Timestamp",
      "Last Active / Login Timestamp",
      "Status",
      "Primary Address",
    ];
    const csvRows = [headers.join(",")];
    for (const r of rows) {
      csvRows.push(
        [
          `"${r.id}"`,
          `"${r.name}"`,
          `"${r.phone}"`,
          `"${r.email}"`,
          `"${r.city}"`,
          `"${r.zone}"`,
          `"${r.orders}"`,
          `"${r.completedOrders}"`,
          `"${r.cancelledOrders}"`,
          `"${r.spendRaw}"`,
          `"${r.walletRaw}"`,
          `"${r.loyaltyPoints}"`,
          `"${r.loyaltyLevel}"`,
          `"${r.membership}"`,
          `"${r.registrationTimestamp}"`,
          `"${r.lastLoginTimestamp}"`,
          `"${r.status}"`,
          `"${(r.primaryAddress || "").replace(/"/g, '""')}"`,
        ].join(","),
      );
    }
    const blob = new Blob([csvRows.join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `QuickPress_Customers_Master_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success("Complete Customers CSV exported.");
  };

  const handleExportCustomerDossier = (cust: AdminCustomer) => {
    const content = [
      `========================================================================`,
      `          QUICKPRESS OPERATIONS — CUSTOMER 360° DOSSIER REPORT          `,
      `========================================================================`,
      `Report Generated At : ${new Date().toLocaleString("en-IN")}`,
      `Security Seal       : QP-AUDIT-${cust.id.slice(0, 8).toUpperCase()}`,
      `------------------------------------------------------------------------`,
      `1. CUSTOMER IDENTITY & CONTACT`,
      `------------------------------------------------------------------------`,
      `Customer Name       : ${cust.name}`,
      `Customer ID         : ${cust.id}`,
      `Primary Phone       : ${cust.phone}`,
      `Email Address       : ${cust.email}`,
      `City & Zone         : ${cust.city || "—"} (${cust.zone || "Central Zone"})`,
      `Account Status      : ${cust.status}`,
      `VIP Tier            : ${cust.membership || (cust.isVip ? "Gold VIP" : "Standard")}`,
      `Primary Address     : ${cust.primaryAddress}`,
      ``,
      `------------------------------------------------------------------------`,
      `2. FINANCIAL & TRANSACTIONAL METRICS`,
      `------------------------------------------------------------------------`,
      `Total Spend GMV     : ₹${cust.spendRaw.toLocaleString("en-IN")}`,
      `Total Bookings      : ${cust.orders} Orders`,
      `Completed Orders    : ${cust.completedOrders}`,
      `Cancelled Orders    : ${cust.cancelledOrders}`,
      `Stored Wallet Float : ₹${cust.walletRaw.toLocaleString("en-IN")}`,
      `Loyalty Points      : ${cust.loyaltyPoints} Pts (${cust.loyaltyLevel})`,
      ``,
      `------------------------------------------------------------------------`,
      `3. TIMESTAMPS & SECURITY AUDIT TRAIL`,
      `------------------------------------------------------------------------`,
      `Account Registered  : ${formatTimestamp(cust.registrationTimestamp)}`,
      `Last Login / Active : ${formatTimestamp(cust.lastLoginTimestamp)}`,
      `Device Profile      : ${cust.deviceInfo || "Mobile App"}`,
      `========================================================================`,
    ].join("\n");

    const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `QuickPress_Customer_Dossier_${cust.name.replace(/\s+/g, "_")}_${cust.id.slice(0, 8)}.txt`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success("Customer 360° Dossier downloaded.");
  };

  return (
    <AdminShell
      title={selected ? `${selected.name} — Customer 360°` : "Customer Control Center"}
      subtitle={
        selected
          ? `Orders ledger, wallet float, loyalty tier, security audit & direct engagement for ${selected.name}.`
          : "Live customer accounts, lifetime spend telemetry, wallet balances & 360° governance."
      }
      actions={
        <div className="flex items-center gap-2">
          {selected ? (
            <>
              <Button
                variant="outline"
                size="sm"
                onClick={handleBackToDirectory}
                className="h-8 gap-1.5 rounded-xl border-zinc-200 bg-white text-xs font-bold text-zinc-700 hover:bg-zinc-100 shadow-2xs"
              >
                <ArrowLeft className="size-3.5 text-emerald-600" />
                <span>Back to Directory</span>
              </Button>
              <Button
                size="sm"
                onClick={() => setDossierCustomer(selected)}
                className="h-8 gap-1.5 rounded-xl bg-zinc-950 text-xs font-bold text-white hover:bg-zinc-800 shadow-2xs"
              >
                <Printer className="size-3.5 text-emerald-400" />
                <span>Export Dossier</span>
              </Button>
            </>
          ) : (
            <>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setShowReportsEngine((prev) => !prev)}
                className={cn(
                  "h-8 gap-1.5 rounded-xl border-zinc-200 text-xs font-bold transition-all shadow-2xs",
                  showReportsEngine
                    ? "bg-emerald-50 border-emerald-300 text-emerald-900"
                    : "bg-white text-zinc-700 hover:bg-zinc-100",
                )}
              >
                <BarChart3 className="size-3.5 text-emerald-600" />
                <span>{showReportsEngine ? "Hide Intelligence" : "Cohort Reports"}</span>
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  queryClient.invalidateQueries({ queryKey: ["admin", "customers"] });
                  queryClient.invalidateQueries({ queryKey: ["admin", "customers", "stats"] });
                  toast.success("Customer directory refreshed from database.");
                }}
                className="h-8 gap-1.5 rounded-xl border-zinc-200 bg-white text-xs font-bold text-zinc-700 hover:bg-zinc-100 shadow-2xs"
              >
                <RefreshCw className="size-3.5 text-zinc-500" />
                <span>Refresh</span>
              </Button>
              <Button
                size="sm"
                onClick={handleExportCSV}
                className="h-8 gap-1.5 rounded-xl bg-zinc-950 text-xs font-bold text-white hover:bg-zinc-800 shadow-2xs"
              >
                <Download className="size-3.5 text-emerald-400" />
                <span>Export CSV</span>
              </Button>
            </>
          )}
        </div>
      }
    >
      {selected ? (
        <Customer360FullPageView
          customer={selected}
          onBack={handleBackToDirectory}
          onExportDossier={() => setDossierCustomer(selected)}
          onToggleBlock={(id, blocked) => blockMutation.mutate({ id, blocked })}
          blockPending={blockMutation.isPending}
        />
      ) : (
        <div className="space-y-5">
          {/* Expandable Cohort & Area Reports Panel */}
          {showReportsEngine ? (
            <div className="space-y-4 rounded-2xl border border-emerald-200 bg-gradient-to-br from-emerald-50/50 via-white to-teal-50/30 p-5 shadow-xs animate-in fade-in duration-150">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-emerald-100 pb-3">
                <div className="flex items-center gap-2.5">
                  <div className="flex size-9 items-center justify-center rounded-xl bg-emerald-600 text-white shadow-2xs">
                    <BarChart3 className="size-4.5" />
                  </div>
                  <div>
                    <h3 className="font-black text-sm text-zinc-950">Customer Cohort &amp; Geo Intelligence</h3>
                    <p className="text-xs text-zinc-500 font-medium">
                      Live zone concentration, retention cohorts, and daily signup velocity.
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => window.print()}
                    className="h-8 gap-1.5 text-xs font-bold rounded-xl border-zinc-200 bg-white text-zinc-800 hover:bg-zinc-100"
                  >
                    <Printer className="size-3.5 text-emerald-600" />
                    <span>Print Report</span>
                  </Button>
                  <Button
                    size="sm"
                    onClick={handleExportCSV}
                    className="h-8 gap-1.5 text-xs font-bold rounded-xl bg-emerald-700 text-white hover:bg-emerald-800"
                  >
                    <Download className="size-3.5" />
                    <span>Export CSV</span>
                  </Button>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div className="bg-white rounded-2xl border border-zinc-200/90 p-4 shadow-2xs">
                  <div className="flex items-center justify-between pb-2.5 border-b border-zinc-100">
                    <h4 className="text-xs font-black uppercase tracking-wider text-zinc-700 flex items-center gap-1.5">
                      <MapPin className="size-3.5 text-emerald-600" />
                      Area &amp; City Distribution
                    </h4>
                    <span className="text-[11px] font-bold text-zinc-500 tabular-nums">{areaBreakdown.length} Zones</span>
                  </div>
                  <div className="mt-3 max-h-60 overflow-y-auto overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="border-b border-zinc-100 text-zinc-400 font-black text-[10px] uppercase">
                          <th className="pb-2">City / Area</th>
                          <th className="pb-2 text-right">Users</th>
                          <th className="pb-2 text-right">Active</th>
                          <th className="pb-2 text-right">Repeat (2+)</th>
                          <th className="pb-2 text-right">GMV</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-zinc-100 font-medium">
                        {areaBreakdown.map((a) => (
                          <tr key={a.city} className="hover:bg-zinc-50 transition-colors">
                            <td className="py-2 font-bold text-zinc-900">{a.city}</td>
                            <td className="py-2 text-right font-black text-zinc-950 tabular-nums">{a.count}</td>
                            <td className="py-2 text-right font-bold text-emerald-700 tabular-nums">{a.active}</td>
                            <td className="py-2 text-right font-bold text-zinc-600 tabular-nums">{a.repeat}</td>
                            <td className="py-2 text-right font-black text-zinc-900 tabular-nums">
                              ₹{a.gmv.toLocaleString("en-IN")}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                <div className="bg-white rounded-2xl border border-zinc-200/90 p-4 shadow-2xs">
                  <div className="flex items-center justify-between pb-2.5 border-b border-zinc-100">
                    <h4 className="text-xs font-black uppercase tracking-wider text-zinc-700 flex items-center gap-1.5">
                      <Calendar className="size-3.5 text-sky-600" />
                      Daily Registration Cohort
                    </h4>
                    <span className="text-[11px] font-bold text-zinc-500 tabular-nums">
                      {dateWiseBreakdown.length} Dates
                    </span>
                  </div>
                  <div className="mt-3 max-h-60 overflow-y-auto overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="border-b border-zinc-100 text-zinc-400 font-black text-[10px] uppercase">
                          <th className="pb-2">Date</th>
                          <th className="pb-2 text-right">Signups</th>
                          <th className="pb-2 text-right">Orders</th>
                          <th className="pb-2 text-right">GMV</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-zinc-100 font-medium">
                        {dateWiseBreakdown.map((d) => (
                          <tr key={d.date} className="hover:bg-zinc-50 transition-colors">
                            <td className="py-2 font-mono text-zinc-700 font-bold">{d.date}</td>
                            <td className="py-2 text-right font-black text-emerald-700 tabular-nums">+{d.signups}</td>
                            <td className="py-2 text-right font-bold text-zinc-800 tabular-nums">{d.orders}</td>
                            <td className="py-2 text-right font-black text-zinc-950 tabular-nums">
                              ₹{d.gmv.toLocaleString("en-IN")}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            </div>
          ) : null}

          {/* 6-Column Harmonized Telemetry Strip */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            <MetricStatCard
              label="Total Accounts"
              value={telemetry.total.toLocaleString("en-IN")}
              sublabel={`${telemetry.activeCount} active accounts`}
              icon={Users}
              tone="zinc"
              active={segment === "all" && statusTab === "all"}
              onClick={() => {
                setSegment("all");
                setStatusTab("all");
              }}
            />
            <MetricStatCard
              label="Today Signups"
              value={telemetry.todaySignups}
              sublabel={`${telemetry.todaySignupsPercent}% of total base`}
              icon={UserPlus}
              tone="emerald"
              active={segment === "today"}
              onClick={() => setSegment("today")}
            />
            <MetricStatCard
              label="Repeat Buyers"
              value={telemetry.repeat}
              sublabel={`${telemetry.repeatPercent}% repeat (2+ orders)`}
              icon={ShoppingBag}
              tone="sky"
              active={segment === "repeat"}
              onClick={() => setSegment("repeat")}
            />
            <MetricStatCard
              label="VIP Members"
              value={telemetry.vip}
              sublabel={`${telemetry.vipPercent}% membership share`}
              icon={Crown}
              tone="amber"
              active={segment === "vip_only"}
              onClick={() => setSegment("vip_only")}
            />
            <MetricStatCard
              label="Lifetime GMV"
              value={`₹${telemetry.totalGmv.toLocaleString("en-IN")}`}
              sublabel={`Avg order value: ₹${telemetry.aov.toLocaleString("en-IN")}`}
              icon={IndianRupee}
              tone="emerald"
              active={sortBy === "spend"}
              onClick={() => setSortBy("spend")}
            />
            <MetricStatCard
              label="Wallet Float"
              value={`₹${telemetry.totalWalletFloat.toLocaleString("en-IN")}`}
              sublabel="Stored customer credits"
              icon={Wallet}
              tone="zinc"
              active={sortBy === "wallet"}
              onClick={() => setSortBy("wallet")}
            />
          </div>

          {/* Filter, Segment Pills & Search Controls */}
          <SectionCard>
            <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-zinc-100">
              <div className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0 scrollbar-none">
                {[
                  { id: "all", label: "All Accounts", count: allCustomers.length },
                  { id: "today", label: "Today", count: telemetry.todaySignups },
                  { id: "repeat", label: "Repeat (2+)", count: telemetry.repeat },
                  { id: "vip_only", label: "VIP Members", count: telemetry.vip },
                  { id: "high_spend", label: "High Spend ≥₹500", count: allCustomers.filter((c) => c.spendRaw >= 500).length },
                  { id: "inactive", label: "Dormant (0)", count: allCustomers.filter((c) => c.orders === 0).length },
                ].map((pill) => (
                  <button
                    key={pill.id}
                    type="button"
                    onClick={() => setSegment(pill.id)}
                    className={cn(
                      "px-3 py-1.5 rounded-xl text-xs font-bold transition-all shrink-0 cursor-pointer flex items-center gap-1.5",
                      segment === pill.id
                        ? "bg-zinc-950 text-white shadow-2xs"
                        : "bg-white text-zinc-600 hover:text-zinc-950 hover:bg-zinc-50 border border-zinc-200",
                    )}
                  >
                    <span>{pill.label}</span>
                    <span
                      className={cn(
                        "px-1.5 py-0.5 rounded-md text-[10px] leading-none tabular-nums",
                        segment === pill.id ? "bg-zinc-800 text-zinc-100" : "bg-zinc-100 text-zinc-600",
                      )}
                    >
                      {pill.count}
                    </span>
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-2">
                {hasActiveFilters ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={resetAllFilters}
                    className="h-8 gap-1 rounded-xl text-xs font-bold text-zinc-600 hover:text-zinc-950"
                  >
                    <RotateCcw className="size-3" />
                    <span>Reset</span>
                  </Button>
                ) : null}

                <div className="flex items-center border border-zinc-200 rounded-xl p-0.5 bg-zinc-50">
                  <button
                    type="button"
                    onClick={() => setViewMode("table")}
                    title="High-Density Table View"
                    className={cn(
                      "px-2.5 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1 cursor-pointer",
                      viewMode === "table"
                        ? "bg-white shadow-2xs text-zinc-950 border border-zinc-200"
                        : "text-zinc-500 hover:text-zinc-950",
                    )}
                  >
                    <Table className="size-3.5" />
                    <span className="hidden sm:inline">Table</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewMode("cards")}
                    title="Grid Cards View"
                    className={cn(
                      "px-2.5 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1 cursor-pointer",
                      viewMode === "cards"
                        ? "bg-white shadow-2xs text-zinc-950 border border-zinc-200"
                        : "text-zinc-500 hover:text-zinc-950",
                    )}
                  >
                    <LayoutGrid className="size-3.5" />
                    <span className="hidden sm:inline">Cards</span>
                  </button>
                </div>
                <span className="text-xs font-semibold text-zinc-500 hidden md:inline tabular-nums">
                  <strong className="text-zinc-950 font-black">{rows.length}</strong> results
                </span>
              </div>
            </div>

            <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
              <div className="relative lg:col-span-2">
                <Search className="absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-zinc-400" />
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search by customer name, phone, email, address, ID..."
                  className="h-9.5 w-full rounded-xl border border-zinc-200 bg-zinc-50 pl-9 pr-8 text-xs text-zinc-900 placeholder:text-zinc-400 focus:border-emerald-500 focus:bg-white focus:outline-none focus:ring-1 focus:ring-emerald-500 font-medium"
                />
                {query ? (
                  <button
                    type="button"
                    onClick={() => setQuery("")}
                    aria-label="Clear search"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-700"
                  >
                    <X className="size-3.5" />
                  </button>
                ) : null}
              </div>

              <Select value={city} onValueChange={setCity}>
                <SelectTrigger className="h-9.5 rounded-xl bg-zinc-50 border-zinc-200 text-xs font-medium">
                  <SelectValue placeholder="All Cities / Areas" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Cities / Operational Areas</SelectItem>
                  {cities.map((c) => (
                    <SelectItem key={c} value={c}>
                      {c}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              <Select value={statusTab} onValueChange={setStatusTab}>
                <SelectTrigger className="h-9.5 rounded-xl bg-zinc-50 border-zinc-200 text-xs font-medium">
                  <SelectValue placeholder="Account Status" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Account Statuses</SelectItem>
                  <SelectItem value="active">Active Accounts</SelectItem>
                  <SelectItem value="blocked">Blocked / Suspended</SelectItem>
                </SelectContent>
              </Select>

              <Select value={sortBy} onValueChange={(val: any) => setSortBy(val)}>
                <SelectTrigger className="h-9.5 rounded-xl bg-zinc-50 border-zinc-200 text-xs font-medium">
                  <SelectValue placeholder="Sort By" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="newest">Newest Registered</SelectItem>
                  <SelectItem value="active">Recently Active</SelectItem>
                  <SelectItem value="spend">Highest Lifetime Spend</SelectItem>
                  <SelectItem value="wallet">Highest Wallet Float</SelectItem>
                  <SelectItem value="orders">Most Bookings</SelectItem>
                  <SelectItem value="name">Name (A - Z)</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </SectionCard>

          {/* Master Directory Table / Cards */}
          <SectionCard
            title="Customer Accounts Directory"
            description="Select any customer to inspect full Customer 360° telemetry, orders ledger, wallet adjustments, saved addresses, and security sessions."
          >
            {viewMode === "table" ? (
              <DataTable
                loading={customers.isLoading}
                rows={rows}
                onRowClick={handleOpenCustomer}
                emptyMessage="No customer accounts found matching these criteria."
                columns={[
                  {
                    key: "customer",
                    label: "Customer",
                    render: (r) => (
                      <div className="flex items-center gap-3">
                        <CustomerAvatar customer={r} />
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <p className="font-bold text-zinc-950 text-xs truncate">{r.name}</p>
                            {r.isVip ? (
                              <span className="rounded-md bg-amber-100 px-1.5 py-0.5 text-[9px] font-black text-amber-900 border border-amber-200">
                                VIP
                              </span>
                            ) : null}
                          </div>
                          <p className="font-mono text-[10px] text-zinc-400 mt-0.5">#{r.id.slice(0, 16)}</p>
                        </div>
                      </div>
                    ),
                  },
                  {
                    key: "contact",
                    label: "Contact",
                    render: (r) => (
                      <div>
                        <a
                          href={`tel:${r.phone}`}
                          onClick={(e) => e.stopPropagation()}
                          className="font-mono font-bold text-xs text-zinc-800 hover:text-emerald-700 inline-flex items-center gap-1"
                        >
                          <Phone className="size-3 text-emerald-600 shrink-0" />
                          <span>{r.phone || "—"}</span>
                        </a>
                        <p className="text-[10px] text-zinc-400 truncate max-w-[155px] font-mono mt-0.5">
                          {r.email || "—"}
                        </p>
                      </div>
                    ),
                  },
                  {
                    key: "location",
                    label: "Location & Activity",
                    render: (r) => (
                      <div>
                        <span className="inline-flex items-center gap-1 text-xs font-semibold text-zinc-800">
                          <MapPin className="size-3 text-emerald-600 shrink-0" />
                          <span>{r.city || "—"}</span>
                        </span>
                        <p className="text-[10px] text-zinc-400 truncate max-w-[165px] mt-0.5">
                          {formatRelativeTime(r.lastLoginTimestamp)
                            ? `Active ${formatRelativeTime(r.lastLoginTimestamp)}`
                            : r.primaryAddress}
                        </p>
                      </div>
                    ),
                  },
                  {
                    key: "orders",
                    label: "Bookings & GMV",
                    render: (r) => (
                      <div>
                        <div className="flex items-center gap-1.5">
                          <span className="inline-flex items-center rounded-md bg-zinc-100 px-2 py-0.5 text-[11px] font-black text-zinc-800 tabular-nums">
                            {r.orders} orders
                          </span>
                          <span className="font-black text-emerald-700 text-xs tabular-nums">{r.spend}</span>
                        </div>
                        {r.orders > 0 ? (
                          <p className="text-[10px] text-zinc-400 mt-0.5 font-medium tabular-nums">
                            {r.completedOrders} done · {r.cancelledOrders} cancelled
                          </p>
                        ) : null}
                      </div>
                    ),
                  },
                  {
                    key: "walletLoyalty",
                    label: "Wallet & Loyalty",
                    render: (r) => (
                      <div>
                        <p className="font-bold text-zinc-900 text-xs flex items-center gap-1 tabular-nums">
                          <Wallet className="size-3 text-emerald-600 shrink-0" />
                          <span>{r.wallet}</span>
                        </p>
                        <p className="text-[10px] text-amber-700 font-bold mt-0.5 flex items-center gap-1 tabular-nums">
                          <Award className="size-3 shrink-0" />
                          <span>
                            {r.loyaltyPoints} pts ({r.loyaltyLevel})
                          </span>
                        </p>
                      </div>
                    ),
                  },
                  {
                    key: "status",
                    label: "Status",
                    render: (r) => <StatusPill value={r.status} />,
                  },
                  {
                    key: "actions",
                    label: "Actions",
                    className: "text-right",
                    render: (r) => (
                      <div className="flex items-center justify-end gap-1.5" onClick={(e) => e.stopPropagation()}>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => handleOpenCustomer(r)}
                          className="h-7 px-2.5 text-xs font-bold rounded-lg border-zinc-200 bg-white text-zinc-900 hover:bg-zinc-100 shadow-2xs"
                        >
                          <Eye className="size-3 text-emerald-600 mr-1" />
                          <span>360°</span>
                        </Button>
                        <button
                          type="button"
                          onClick={() => blockMutation.mutate({ id: r.id, blocked: r.status === "Active" })}
                          className={cn(
                            "rounded-lg px-2.5 py-1 text-xs font-bold transition-all border cursor-pointer",
                            r.status === "Active"
                              ? "text-rose-600 hover:bg-rose-50 border-rose-200"
                              : "text-emerald-700 hover:bg-emerald-50 border-emerald-200",
                          )}
                        >
                          {r.status === "Active" ? "Block" : "Unblock"}
                        </button>
                      </div>
                    ),
                  },
                ]}
              />
            ) : (
              <div className="p-4 sm:p-5">
                {customers.isLoading ? (
                  <div className="flex h-56 flex-col items-center justify-center gap-2 text-xs font-bold text-zinc-500">
                    <Loader2 className="size-6 animate-spin text-emerald-600" />
                    <span>Loading customer accounts from database...</span>
                  </div>
                ) : rows.length === 0 ? (
                  <div className="flex h-56 flex-col items-center justify-center text-center">
                    <Users className="size-10 text-zinc-300 mb-2" />
                    <p className="text-sm font-black text-zinc-900">No customer accounts match your filters</p>
                    <p className="text-xs text-zinc-500 mt-1">Try resetting filters or broadening your search.</p>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                    {rows.map((r) => (
                      <div
                        key={r.id}
                        onClick={() => handleOpenCustomer(r)}
                        className="bg-white border border-zinc-200/90 hover:border-emerald-300 rounded-2xl p-4 shadow-2xs hover:shadow-sm transition-all duration-150 cursor-pointer flex flex-col justify-between space-y-3 group"
                      >
                        <div className="flex items-start justify-between gap-2 border-b border-zinc-100 pb-3">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <CustomerAvatar customer={r} />
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <p className="font-black text-sm text-zinc-950 group-hover:text-emerald-700 transition-colors truncate">
                                  {r.name}
                                </p>
                                {r.isVip ? (
                                  <span className="inline-flex items-center rounded-md bg-amber-100 px-1.5 py-0.5 text-[9px] font-black text-amber-900 border border-amber-200">
                                    VIP
                                  </span>
                                ) : null}
                              </div>
                              <p className="font-mono text-[10px] text-zinc-400 mt-0.5 truncate">#{r.id.slice(0, 14)}</p>
                            </div>
                          </div>
                          <StatusPill value={r.status} />
                        </div>

                        <div className="grid grid-cols-2 gap-2 text-xs">
                          <div className="rounded-xl bg-zinc-50 px-3 py-2 border border-zinc-100">
                            <span className="text-[10px] text-zinc-400 font-bold uppercase">Spend</span>
                            <p className="font-black text-emerald-700 text-sm tabular-nums">{r.spend}</p>
                          </div>
                          <div className="rounded-xl bg-zinc-50 px-3 py-2 border border-zinc-100">
                            <span className="text-[10px] text-zinc-400 font-bold uppercase">Wallet</span>
                            <p className="font-black text-zinc-900 text-sm tabular-nums">{r.wallet}</p>
                          </div>
                        </div>

                        <div className="space-y-1 text-xs">
                          <div className="flex items-center justify-between text-zinc-600">
                            <span className="text-[11px] text-zinc-400 font-semibold">Contact</span>
                            <span className="font-mono font-bold text-zinc-800">{r.phone}</span>
                          </div>
                          <div className="flex items-center justify-between text-zinc-600">
                            <span className="text-[11px] text-zinc-400 font-semibold">City</span>
                            <span className="font-semibold text-zinc-800">{r.city || "—"}</span>
                          </div>
                          <div className="flex items-center justify-between text-zinc-600">
                            <span className="text-[11px] text-zinc-400 font-semibold">Bookings</span>
                            <span className="font-bold text-zinc-900 tabular-nums">{r.orders} orders</span>
                          </div>
                        </div>

                        <Button
                          size="sm"
                          variant="outline"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleOpenCustomer(r);
                          }}
                          className="h-8 w-full text-xs font-bold rounded-xl border-zinc-200 bg-zinc-50 hover:bg-zinc-100 text-zinc-900 flex items-center justify-center gap-1.5"
                        >
                          <Eye className="size-3.5 text-emerald-600" />
                          <span>Open 360° Profile</span>
                        </Button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </SectionCard>
        </div>
      )}

      {/* Printable Certified Customer 360° Dossier Modal */}
      {dossierCustomer ? (
        <Dialog open={Boolean(dossierCustomer)} onOpenChange={() => setDossierCustomer(null)}>
          <DialogContent className="max-w-2xl bg-white text-zinc-950 border-zinc-200 p-0 overflow-hidden">
            <div className="bg-zinc-50 border-b border-zinc-200 p-5 sm:p-6 flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="flex size-10 items-center justify-center rounded-xl bg-emerald-600 text-white font-black shadow-2xs">
                  QP
                </div>
                <div>
                  <DialogTitle className="text-base font-black text-zinc-950">
                    QuickPress Customer 360° Dossier
                  </DialogTitle>
                  <DialogDescription className="text-xs text-zinc-500">
                    Certified Operations Record · Ref: QP-CUST-{dossierCustomer.id.slice(0, 8).toUpperCase()}
                  </DialogDescription>
                </div>
              </div>
              <div className="text-right">
                <span className="inline-block px-2.5 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800 font-mono text-[10px] font-bold">
                  LIVE AUDIT RECORD
                </span>
                <p className="text-[10px] text-zinc-500 font-mono mt-1">{new Date().toISOString().slice(0, 10)}</p>
              </div>
            </div>

            <div className="p-5 sm:p-6 space-y-4 max-h-[70vh] overflow-y-auto">
              <div className="flex items-center gap-4 bg-zinc-50 p-4 rounded-2xl border border-zinc-200">
                <CustomerAvatar customer={dossierCustomer} sizeClass="size-14 rounded-2xl text-lg" />
                <div className="min-w-0">
                  <h3 className="text-lg font-black text-zinc-950 truncate">{dossierCustomer.name}</h3>
                  <p className="text-xs text-zinc-500 font-mono truncate">ID: #{dossierCustomer.id}</p>
                  <div className="flex items-center gap-1.5 flex-wrap mt-1.5">
                    <StatusPill value={dossierCustomer.status} />
                    <span className="px-2 py-0.5 rounded-md bg-amber-100 text-amber-900 text-[10px] font-bold border border-amber-200">
                      {dossierCustomer.membership || "Standard"}
                    </span>
                    <span className="px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-800 text-[10px] font-bold border border-emerald-200">
                      {dossierCustomer.loyaltyLevel}
                    </span>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 text-xs">
                <div className="bg-white p-3 rounded-xl border border-zinc-200">
                  <span className="text-[10px] font-black uppercase text-zinc-400">Phone</span>
                  <p className="font-bold font-mono text-zinc-900 mt-0.5">{dossierCustomer.phone}</p>
                </div>
                <div className="bg-white p-3 rounded-xl border border-zinc-200">
                  <span className="text-[10px] font-black uppercase text-zinc-400">Email</span>
                  <p className="font-bold text-zinc-900 mt-0.5 truncate">{dossierCustomer.email}</p>
                </div>
                <div className="bg-white p-3 rounded-xl border border-zinc-200">
                  <span className="text-[10px] font-black uppercase text-zinc-400">City &amp; Zone</span>
                  <p className="font-bold text-zinc-900 mt-0.5">{dossierCustomer.city || "—"}</p>
                </div>
                <div className="bg-white p-3 rounded-xl border border-zinc-200">
                  <span className="text-[10px] font-black uppercase text-zinc-400">Primary Address</span>
                  <p className="font-bold text-zinc-900 mt-0.5 truncate">{dossierCustomer.primaryAddress}</p>
                </div>
                <div className="bg-white p-3 rounded-xl border border-zinc-200">
                  <span className="text-[10px] font-black uppercase text-zinc-400">Lifetime Spend GMV</span>
                  <p className="font-black text-emerald-700 mt-0.5 text-sm tabular-nums">
                    ₹{dossierCustomer.spendRaw.toLocaleString("en-IN")}
                  </p>
                </div>
                <div className="bg-white p-3 rounded-xl border border-zinc-200">
                  <span className="text-[10px] font-black uppercase text-zinc-400">Stored Wallet Float</span>
                  <p className="font-black text-zinc-900 mt-0.5 text-sm tabular-nums">
                    ₹{dossierCustomer.walletRaw.toLocaleString("en-IN")}
                  </p>
                </div>
                <div className="bg-white p-3 rounded-xl border border-zinc-200">
                  <span className="text-[10px] font-black uppercase text-zinc-400">Registered At</span>
                  <p className="font-mono text-zinc-700 mt-0.5">{formatTimestamp(dossierCustomer.registrationTimestamp)}</p>
                </div>
                <div className="bg-white p-3 rounded-xl border border-zinc-200">
                  <span className="text-[10px] font-black uppercase text-zinc-400">Last Active</span>
                  <p className="font-mono text-zinc-700 mt-0.5">{formatTimestamp(dossierCustomer.lastLoginTimestamp)}</p>
                </div>
              </div>
            </div>

            <div className="p-4 bg-zinc-50 border-t border-zinc-200 flex items-center justify-between gap-3">
              <Button variant="outline" size="sm" onClick={() => setDossierCustomer(null)} className="h-8 rounded-xl text-xs font-bold">
                Close
              </Button>
              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => handleExportCustomerDossier(dossierCustomer)}
                  className="h-8 gap-1.5 rounded-xl border-zinc-300 text-xs font-bold"
                >
                  <Download className="size-3.5" />
                  <span>Download TXT</span>
                </Button>
                <Button
                  size="sm"
                  onClick={() => window.print()}
                  className="h-8 gap-1.5 rounded-xl bg-zinc-950 text-white text-xs font-bold hover:bg-zinc-800"
                >
                  <Printer className="size-3.5" />
                  <span>Print Dossier</span>
                </Button>
              </div>
            </div>
          </DialogContent>
        </Dialog>
      ) : null}
    </AdminShell>
  );
}

function Customer360FullPageView({
  customer,
  onBack,
  onExportDossier,
  onToggleBlock,
  blockPending,
}: {
  customer: AdminCustomer;
  onBack: () => void;
  onExportDossier: () => void;
  onToggleBlock: (id: string, blocked: boolean) => void;
  blockPending?: boolean;
}) {
  const queryClient = useQueryClient();
  const c360 = useQuery({
    queryKey: ["admin", "customer360", customer.id],
    queryFn: () => fetchCustomer360(customer.id),
    enabled: Boolean(customer?.id),
  });

  const [walletAmount, setWalletAmount] = useState("");
  const [walletReason, setWalletReason] = useState("");
  const [loyaltyPts, setLoyaltyPts] = useState("");
  const [loyaltyReason, setLoyaltyReason] = useState("");
  const [newNote, setNewNote] = useState("");
  const [newTag, setNewTag] = useState("");
  const [notifTitle, setNotifTitle] = useState("");
  const [notifBody, setNotifBody] = useState("");
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const data = useMemo(() => normalizeCustomer360(c360.data, customer), [c360.data, customer]);
  const prof = data.profile;

  const copyValue = (text: string, label: string, key: string) => {
    if (!text || text === "—") return;
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedKey(key);
    toast.success(`${label} copied.`);
    setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1500);
  };

  const walletMutation = useMutation({
    mutationFn: ({ amount, reason }: { amount: number; reason: string }) =>
      adjustCustomerWallet(customer.id, amount, reason),
    onSuccess: () => {
      toast.success("Wallet balance adjusted.");
      setWalletAmount("");
      setWalletReason("");
      queryClient.invalidateQueries({ queryKey: ["admin", "customer360", customer.id] });
      queryClient.invalidateQueries({ queryKey: ["admin", "customers"] });
    },
    onError: (err: any) => toast.error(err?.message || "Failed to adjust wallet balance."),
  });

  const loyaltyMutation = useMutation({
    mutationFn: ({ points, reason }: { points: number; reason: string }) =>
      adjustCustomerLoyalty(customer.id, points, reason),
    onSuccess: () => {
      toast.success("Loyalty points updated.");
      setLoyaltyPts("");
      setLoyaltyReason("");
      queryClient.invalidateQueries({ queryKey: ["admin", "customer360", customer.id] });
      queryClient.invalidateQueries({ queryKey: ["admin", "customers"] });
    },
    onError: () => toast.error("Failed to update loyalty points."),
  });

  const noteMutation = useMutation({
    mutationFn: (note: string) => addCustomerNote(customer.id, note),
    onSuccess: () => {
      toast.success("Internal staff note saved.");
      setNewNote("");
      queryClient.invalidateQueries({ queryKey: ["admin", "customer360", customer.id] });
    },
    onError: () => toast.error("Failed to add note."),
  });

  const tagsMutation = useMutation({
    mutationFn: (nextTags: string[]) => updateCustomerTags(customer.id, nextTags),
    onSuccess: () => {
      toast.success("Customer tags updated.");
      setNewTag("");
      queryClient.invalidateQueries({ queryKey: ["admin", "customer360", customer.id] });
      queryClient.invalidateQueries({ queryKey: ["admin", "customers"] });
    },
    onError: () => toast.error("Failed to update customer tags."),
  });

  const notifMutation = useMutation({
    mutationFn: ({ title, body }: { title: string; body: string }) =>
      sendCustomerNotification(customer.id, title, body),
    onSuccess: () => {
      toast.success("Push notification dispatched.");
      setNotifTitle("");
      setNotifBody("");
    },
    onError: () => toast.error("Failed to send push notification."),
  });

  const logoutMutation = useMutation({
    mutationFn: () => logoutCustomerSessions(customer.id),
    onSuccess: () => toast.success("All active device sessions invalidated."),
    onError: () => toast.error("Failed to invalidate device sessions."),
  });

  const handleAddTag = () => {
    const trimmed = newTag.trim();
    if (!trimmed) return;
    if (data.tags.some((t) => t.toLowerCase() === trimmed.toLowerCase())) {
      setNewTag("");
      return;
    }
    tagsMutation.mutate([...data.tags, trimmed]);
  };

  const handleRemoveTag = (tagToRemove: string) => {
    tagsMutation.mutate(data.tags.filter((t) => t !== tagToRemove));
  };

  const completionRate =
    data.overview.totalOrders > 0
      ? Math.round((data.overview.completedOrders / data.overview.totalOrders) * 100)
      : 0;

  return (
    <div className="space-y-4 pb-12 animate-in fade-in duration-150">
      {/* 1. Breadcrumb & Live Telemetry Sync Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-zinc-200/80">
        <div className="flex items-center gap-2.5 text-xs">
          <Button
            variant="outline"
            size="sm"
            onClick={onBack}
            className="gap-1.5 font-bold text-xs rounded-xl border-zinc-200 bg-white text-zinc-800 hover:bg-zinc-100 h-8 shadow-2xs"
          >
            <ArrowLeft className="size-3.5 text-emerald-600" />
            <span>Customers</span>
          </Button>
          <ChevronRight className="size-3.5 text-zinc-400" />
          <span className="font-bold text-zinc-950 truncate max-w-[200px] sm:max-w-xs">{prof.name}</span>
          <span className="hidden sm:inline-flex items-center gap-1.5 rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 text-[10px] font-bold text-emerald-800">
            <span className="size-1.5 rounded-full bg-emerald-500 animate-pulse" />
            {c360.isFetching ? "Syncing 360°..." : "360° Live"}
          </span>
        </div>

        <Button
          variant="outline"
          size="sm"
          onClick={() => c360.refetch()}
          disabled={c360.isFetching}
          className="h-8 gap-1.5 rounded-xl border-zinc-200 bg-white text-xs font-bold text-zinc-700 hover:bg-zinc-100 shadow-2xs"
        >
          <RefreshCw className={cn("size-3.5 text-zinc-500", c360.isFetching ? "animate-spin" : "")} />
          <span>Sync 360°</span>
        </Button>
      </div>

      {/* 2. Enterprise Customer Hero Card */}
      <div className="bg-white rounded-2xl border border-zinc-200/90 p-5 sm:p-6 shadow-xs space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
          <div className="flex items-start gap-4 min-w-0">
            <CustomerAvatar
              customer={prof}
              sizeClass="size-16 rounded-2xl text-xl border-2"
              crownSize="size-3"
            />
            <div className="min-w-0 space-y-1.5">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-xl font-black text-zinc-950 tracking-tight truncate">{prof.name}</h2>
                <StatusPill value={prof.status} />
                {prof.isVip ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-black text-amber-900 border border-amber-300/80">
                    <Crown className="size-3" /> {data.overview.membership}
                  </span>
                ) : null}
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-bold text-emerald-800 border border-emerald-200">
                  <Award className="size-3" /> {data.loyalty.level}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-600">
                <button
                  type="button"
                  onClick={() => copyValue(prof.id, "Customer ID", "cust-id")}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-100 hover:bg-zinc-200/70 px-2 py-0.5 font-mono text-[11px] font-bold text-zinc-800 border border-zinc-200 cursor-pointer transition-colors"
                >
                  <span>ID: {prof.id}</span>
                  {copiedKey === "cust-id" ? (
                    <Check className="size-3 text-emerald-600" />
                  ) : (
                    <Copy className="size-3 text-zinc-400" />
                  )}
                </button>

                {prof.phone && prof.phone !== "—" ? (
                  <button
                    type="button"
                    onClick={() => copyValue(prof.phone, "Phone", "cust-phone")}
                    className="inline-flex items-center gap-1 rounded-lg bg-zinc-50 hover:bg-zinc-100 px-2 py-0.5 font-mono text-[11px] font-bold text-zinc-800 border border-zinc-200 cursor-pointer"
                  >
                    <Phone className="size-3 text-emerald-600" />
                    <span>{prof.phone}</span>
                  </button>
                ) : null}

                {prof.email && prof.email !== "—" ? (
                  <button
                    type="button"
                    onClick={() => copyValue(prof.email, "Email", "cust-email")}
                    className="inline-flex items-center gap-1 rounded-lg bg-zinc-50 hover:bg-zinc-100 px-2 py-0.5 text-[11px] font-medium text-zinc-700 border border-zinc-200 cursor-pointer truncate max-w-[220px]"
                  >
                    <Mail className="size-3 text-zinc-500 shrink-0" />
                    <span className="truncate">{prof.email}</span>
                  </button>
                ) : null}
              </div>

              <div className="flex flex-wrap items-center gap-3 text-[11px] text-zinc-500 font-medium pt-0.5">
                <span className="inline-flex items-center gap-1">
                  <MapPin className="size-3.5 text-emerald-600" />
                  {prof.city || "—"} ({prof.zone || "Central Zone"})
                </span>
                <span>·</span>
                <span className="inline-flex items-center gap-1">
                  <Smartphone className="size-3.5 text-zinc-400" />
                  {data.security.deviceInfo}
                </span>
                {formatRelativeTime(data.overview.lastLoginAt || prof.lastLoginTimestamp) ? (
                  <>
                    <span>·</span>
                    <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold">
                      <Activity className="size-3" />
                      Active {formatRelativeTime(data.overview.lastLoginAt || prof.lastLoginTimestamp)}
                    </span>
                  </>
                ) : null}
              </div>
            </div>
          </div>

          {/* Action Toolbar */}
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <Button
              size="sm"
              variant="outline"
              onClick={onExportDossier}
              className="h-8 gap-1.5 rounded-xl border-zinc-200 bg-white text-xs font-bold text-zinc-800 hover:bg-zinc-50"
            >
              <Printer className="size-3.5 text-emerald-600" />
              <span>Dossier</span>
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={logoutMutation.isPending}
              onClick={() => logoutMutation.mutate()}
              className="h-8 gap-1.5 rounded-xl border-amber-200 bg-amber-50/50 text-xs font-bold text-amber-900 hover:bg-amber-100"
            >
              <LogOut className="size-3.5" />
              <span>Logout Devices</span>
            </Button>
            <Button
              size="sm"
              variant={prof.status === "Active" ? "outline" : "default"}
              disabled={blockPending}
              onClick={() => onToggleBlock(customer.id, prof.status === "Active")}
              className={cn(
                "h-8 gap-1.5 rounded-xl text-xs font-bold",
                prof.status === "Active"
                  ? "border-rose-200 text-rose-700 hover:bg-rose-50"
                  : "bg-emerald-600 hover:bg-emerald-700 text-white",
              )}
            >
              {prof.status === "Active" ? <ShieldAlert className="size-3.5" /> : <ShieldCheck className="size-3.5" />}
              <span>{prof.status === "Active" ? "Block Account" : "Unblock Account"}</span>
            </Button>
          </div>
        </div>

        {/* 4-Column Performance & Financial KPI Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 pt-4 border-t border-zinc-100">
          <div className="rounded-xl border border-zinc-200/80 bg-zinc-50/60 p-3.5">
            <div className="flex items-center justify-between text-zinc-500">
              <span className="text-[10px] font-black uppercase tracking-wider">Lifetime Spend GMV</span>
              <IndianRupee className="size-3.5 text-emerald-600" />
            </div>
            <p className="text-xl font-black text-zinc-950 mt-1 tabular-nums">
              ₹{data.overview.totalSpent.toLocaleString("en-IN")}
            </p>
            <p className="text-[11px] font-semibold text-emerald-700 mt-0.5 tabular-nums">
              Avg order value: ₹{data.overview.averageOrderValue.toLocaleString("en-IN")}
            </p>
          </div>

          <div className="rounded-xl border border-zinc-200/80 bg-zinc-50/60 p-3.5">
            <div className="flex items-center justify-between text-zinc-500">
              <span className="text-[10px] font-black uppercase tracking-wider">Total Bookings</span>
              <ShoppingBag className="size-3.5 text-sky-600" />
            </div>
            <p className="text-xl font-black text-zinc-950 mt-1 tabular-nums">{data.overview.totalOrders} Orders</p>
            <p className="text-[11px] font-semibold text-zinc-500 mt-0.5 tabular-nums">
              {data.overview.completedOrders} completed ({completionRate}%) · {data.overview.cancelledOrders} cancelled
            </p>
          </div>

          <div className="rounded-xl border border-zinc-200/80 bg-zinc-50/60 p-3.5">
            <div className="flex items-center justify-between text-zinc-500">
              <span className="text-[10px] font-black uppercase tracking-wider">Stored Wallet Float</span>
              <Wallet className="size-3.5 text-emerald-600" />
            </div>
            <p className="text-xl font-black text-zinc-950 mt-1 tabular-nums">
              ₹{data.wallet.balance.toLocaleString("en-IN")}
            </p>
            <p className="text-[11px] font-semibold text-zinc-500 mt-0.5 tabular-nums">
              Cashback ₹{data.wallet.totalCashback} · Refunds ₹{data.wallet.totalRefund}
            </p>
          </div>

          <div className="rounded-xl border border-zinc-200/80 bg-zinc-50/60 p-3.5">
            <div className="flex items-center justify-between text-zinc-500">
              <span className="text-[10px] font-black uppercase tracking-wider">Loyalty &amp; Tier</span>
              <Award className="size-3.5 text-amber-600" />
            </div>
            <p className="text-xl font-black text-amber-800 mt-1 tabular-nums">
              {data.loyalty.points.toLocaleString("en-IN")} Pts
            </p>
            <div className="mt-1.5 flex items-center gap-2">
              <div className="h-1.5 flex-1 rounded-full bg-zinc-200 overflow-hidden">
                <div
                  className="h-full rounded-full bg-amber-500 transition-all"
                  style={{ width: `${data.loyalty.progressPercent}%` }}
                />
              </div>
              <span className="text-[10px] font-bold text-amber-700 tabular-nums">{data.loyalty.progressPercent}%</span>
            </div>
          </div>
        </div>
      </div>

      {/* 3. Lifecycle, Preferences & Tags Summary Row */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="bg-white rounded-2xl border border-zinc-200/90 p-4 shadow-2xs space-y-3">
          <div className="flex items-center justify-between border-b border-zinc-100 pb-2">
            <h3 className="text-xs font-black uppercase tracking-wider text-zinc-600 flex items-center gap-1.5">
              <Clock className="size-3.5 text-emerald-600" />
              Account Lifecycle
            </h3>
            <span className="text-[10px] font-mono text-zinc-400">
              {data.security.activeSessions} active session
            </span>
          </div>
          <div className="space-y-2 text-xs">
            <div className="flex items-center justify-between">
              <span className="text-zinc-500 font-medium">Registered</span>
              <span className="font-mono font-bold text-zinc-900">
                {formatTimestamp(data.overview.firstLoginAt || prof.registrationTimestamp)}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-zinc-500 font-medium">Last Active</span>
              <span className="font-mono font-bold text-emerald-700">
                {formatTimestamp(data.overview.lastLoginAt || prof.lastLoginTimestamp)}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-zinc-500 font-medium">Last Order</span>
              <span className="font-mono font-semibold text-zinc-700">
                {data.overview.lastOrder === "No orders yet" ? "No orders yet" : formatTimestamp(data.overview.lastOrder)}
              </span>
            </div>
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-zinc-200/90 p-4 shadow-2xs space-y-3">
          <div className="flex items-center justify-between border-b border-zinc-100 pb-2">
            <h3 className="text-xs font-black uppercase tracking-wider text-zinc-600 flex items-center gap-1.5">
              <Sparkles className="size-3.5 text-amber-500" />
              Preferences &amp; Referrals
            </h3>
            {data.overview.referralCode !== "—" ? (
              <button
                type="button"
                onClick={() => copyValue(data.overview.referralCode, "Referral Code", "ref-code")}
                className="inline-flex items-center gap-1 rounded-md bg-zinc-100 hover:bg-zinc-200 px-2 py-0.5 font-mono text-[10px] font-bold text-zinc-800 cursor-pointer"
              >
                <span>{data.overview.referralCode}</span>
                <Copy className="size-2.5 text-zinc-500" />
              </button>
            ) : null}
          </div>
          <div className="space-y-2 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="text-zinc-500 font-medium">Top Service</span>
              <span className="font-bold text-zinc-900 truncate">{data.overview.favoriteService}</span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-zinc-500 font-medium flex items-center gap-1">
                <Store className="size-3 text-zinc-400" /> Preferred Store
              </span>
              <span className="font-bold text-zinc-900 truncate">{data.overview.favoritePartner}</span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-zinc-500 font-medium flex items-center gap-1">
                <Gift className="size-3 text-emerald-600" /> Referrals
              </span>
              <span className="font-bold text-emerald-700 tabular-nums">
                {data.overview.referredCount} users · ₹{data.overview.referralEarnings}
              </span>
            </div>
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-zinc-200/90 p-4 shadow-2xs space-y-3">
          <div className="flex items-center justify-between border-b border-zinc-100 pb-2">
            <h3 className="text-xs font-black uppercase tracking-wider text-zinc-600 flex items-center gap-1.5">
              <Tag className="size-3.5 text-sky-600" />
              CRM Segment Tags
            </h3>
            <span className="text-[10px] font-bold text-zinc-400">{data.tags.length} tags</span>
          </div>
          <div className="flex flex-wrap gap-1.5 min-h-[32px]">
            {data.tags.map((tag) => (
              <span
                key={tag}
                className="inline-flex items-center gap-1 rounded-full bg-zinc-100 border border-zinc-200 px-2.5 py-0.5 text-[11px] font-bold text-zinc-800"
              >
                <span>{tag}</span>
                <button
                  type="button"
                  onClick={() => handleRemoveTag(tag)}
                  aria-label={`Remove ${tag}`}
                  className="text-zinc-400 hover:text-rose-600 cursor-pointer"
                >
                  <X className="size-3" />
                </button>
              </span>
            ))}
            {data.tags.length === 0 ? <span className="text-xs text-zinc-400">No tags assigned.</span> : null}
          </div>
          <div className="flex gap-1.5">
            <Input
              placeholder="Add tag (e.g. High-Value)"
              value={newTag}
              onChange={(e) => setNewTag(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  handleAddTag();
                }
              }}
              className="h-8 text-xs"
            />
            <Button
              type="button"
              size="sm"
              disabled={!newTag.trim() || tagsMutation.isPending}
              onClick={handleAddTag}
              className="h-8 px-3 rounded-lg bg-zinc-900 hover:bg-zinc-800 text-white text-xs font-bold"
            >
              Add
            </Button>
          </div>
        </div>
      </div>

      {/* 4. Clean Single-Row Underline Tabs Across Full 360° Details */}
      <div className="bg-white rounded-2xl border border-zinc-200/90 shadow-2xs overflow-hidden">
        <Tabs defaultValue="orders" className="w-full">
          <div className="border-b border-zinc-200 bg-zinc-50/70 px-4 sm:px-5 pt-2">
            <TabsList className="flex flex-nowrap overflow-x-auto h-auto bg-transparent p-0 gap-1 sm:gap-2 justify-start rounded-none scrollbar-none">
              {[
                { value: "orders", label: `Orders (${data.orders.length})` },
                { value: "addresses", label: `Addresses (${data.addresses.length})` },
                { value: "wallet", label: "Wallet & Ledger" },
                { value: "loyalty", label: "Loyalty & Membership" },
                { value: "security", label: "Security & Sessions" },
                { value: "support", label: `Support & Notes (${data.support.length + data.notes.length})` },
                { value: "engage", label: "Activity & Push" },
              ].map((t) => (
                <TabsTrigger
                  key={t.value}
                  value={t.value}
                  className="shrink-0 rounded-none border-b-2 border-transparent px-3 py-2.5 text-xs font-bold text-zinc-500 hover:text-zinc-900 data-[state=active]:border-emerald-600 data-[state=active]:bg-transparent data-[state=active]:text-emerald-800 data-[state=active]:shadow-none"
                >
                  {t.label}
                </TabsTrigger>
              ))}
            </TabsList>
          </div>

          <div className="p-5 sm:p-6">
            {/* TAB 1: ORDERS HISTORY */}
            <TabsContent value="orders" className="mt-0 space-y-4">
              <div className="rounded-xl border border-zinc-200 overflow-hidden">
                <div className="bg-zinc-50 px-4 py-3 border-b border-zinc-200 flex items-center justify-between">
                  <h4 className="text-xs font-black uppercase tracking-wider text-zinc-700">Customer Order Ledger</h4>
                  <span className="text-xs font-bold text-zinc-500 tabular-nums">{data.orders.length} total</span>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-zinc-200 bg-zinc-50/50 text-zinc-400 font-black text-[10px] uppercase">
                        <th className="p-3">Order ID</th>
                        <th className="p-3">Placed On</th>
                        <th className="p-3">Service</th>
                        <th className="p-3">Partner Store</th>
                        <th className="p-3 text-right">Amount</th>
                        <th className="p-3">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-100 font-medium">
                      {data.orders.map((o) => (
                        <tr key={o.id} className="hover:bg-zinc-50 transition-colors">
                          <td className="p-3 font-mono font-bold text-zinc-950">#{o.code || String(o.id).slice(0, 8)}</td>
                          <td className="p-3 font-mono text-zinc-500">{formatTimestamp(o.placedOn)}</td>
                          <td className="p-3 font-bold text-zinc-800">{o.service || "Standard Wash"}</td>
                          <td className="p-3 text-zinc-600">{o.partner || "—"}</td>
                          <td className="p-3 text-right font-black text-zinc-950 tabular-nums">
                            {o.total || (o.amount ? `₹${o.amount}` : "₹0")}
                          </td>
                          <td className="p-3">
                            <StatusPill value={o.status} />
                          </td>
                        </tr>
                      ))}
                      {data.orders.length === 0 ? (
                        <tr>
                          <td colSpan={6} className="p-8 text-center text-xs font-bold text-zinc-400">
                            No orders placed by this customer yet.
                          </td>
                        </tr>
                      ) : null}
                    </tbody>
                  </table>
                </div>
              </div>
            </TabsContent>

            {/* TAB 2: SAVED DELIVERY ADDRESSES */}
            <TabsContent value="addresses" className="mt-0 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {data.addresses.map((addr: any, idx) => (
                  <div key={addr.id || idx} className="p-4 rounded-xl border border-zinc-200 bg-white space-y-1.5 shadow-2xs">
                    <div className="flex items-center justify-between">
                      <span className="px-2 py-0.5 rounded-md bg-zinc-100 font-black text-[10px] uppercase text-zinc-800 border border-zinc-200">
                        {addr.label || addr.type || "Delivery Location"}
                      </span>
                      {addr.isDefault ? (
                        <span className="px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-800 text-[10px] font-bold">
                          Default
                        </span>
                      ) : null}
                    </div>
                    <p className="text-xs font-bold text-zinc-900 mt-1">
                      {addr.fullAddress || addr.formatted || addr.street || prof.primaryAddress || "—"}
                    </p>
                    <p className="text-[11px] text-zinc-500">
                      {addr.area ? `${addr.area}, ` : ""}
                      {addr.city || prof.city || "—"}
                      {addr.pincode ? ` · PIN ${addr.pincode}` : ""}
                    </p>
                    {addr.landmark ? <p className="text-[10px] text-zinc-400">Landmark: {addr.landmark}</p> : null}
                  </div>
                ))}
                {data.addresses.length === 0 ? (
                  <div className="p-4 rounded-xl border border-zinc-200 bg-zinc-50/70 space-y-1.5 sm:col-span-2">
                    <span className="px-2 py-0.5 rounded-md bg-zinc-100 font-black text-[10px] uppercase text-zinc-800 border border-zinc-200">
                      Primary Address
                    </span>
                    <p className="text-xs font-bold text-zinc-900 mt-1">{prof.primaryAddress || "—"}</p>
                    <p className="text-[11px] text-zinc-500">{prof.city || "—"}</p>
                  </div>
                ) : null}
              </div>
            </TabsContent>

            {/* TAB 3: WALLET & FINANCIAL LEDGER */}
            <TabsContent value="wallet" className="mt-0 space-y-4">
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                <div className="rounded-xl border border-zinc-200 p-4 bg-zinc-50 space-y-3">
                  <h4 className="text-xs font-black uppercase text-zinc-700">Adjust Wallet Balance</h4>
                  <div>
                    <Label className="text-[11px] font-bold text-zinc-600">Amount (INR, +credit / -debit)</Label>
                    <Input
                      type="number"
                      placeholder="e.g. 100 or -50"
                      value={walletAmount}
                      onChange={(e) => setWalletAmount(e.target.value)}
                      className="h-9 mt-1 text-xs bg-white"
                    />
                  </div>
                  <div>
                    <Label className="text-[11px] font-bold text-zinc-600">Mandatory Audit Reason</Label>
                    <Input
                      placeholder="e.g. Compensation for pickup delay"
                      value={walletReason}
                      onChange={(e) => setWalletReason(e.target.value)}
                      className="h-9 mt-1 text-xs bg-white"
                    />
                  </div>
                  <Button
                    size="sm"
                    disabled={!walletAmount || !walletReason.trim() || walletMutation.isPending}
                    onClick={() => walletMutation.mutate({ amount: Number(walletAmount), reason: walletReason.trim() })}
                    className="w-full h-9 text-xs font-bold bg-emerald-700 hover:bg-emerald-800 text-white rounded-xl"
                  >
                    {walletMutation.isPending ? "Updating..." : "Confirm Wallet Adjustment"}
                  </Button>
                </div>

                <div className="lg:col-span-2 rounded-xl border border-zinc-200 overflow-hidden bg-white">
                  <div className="bg-zinc-50 px-4 py-2.5 border-b border-zinc-200 flex items-center justify-between">
                    <h4 className="text-xs font-black uppercase text-zinc-700">Wallet Transactions Ledger</h4>
                    <span className="text-[11px] font-bold text-emerald-700 tabular-nums">
                      Balance: ₹{data.wallet.balance.toLocaleString("en-IN")}
                    </span>
                  </div>
                  <div className="max-h-72 overflow-y-auto overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="border-b border-zinc-100 text-zinc-400 font-black text-[10px] uppercase">
                          <th className="p-3">Date</th>
                          <th className="p-3">Type</th>
                          <th className="p-3">Reason</th>
                          <th className="p-3 text-right">Amount</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-zinc-100 font-medium">
                        {data.wallet.ledger.map((l, idx) => (
                          <tr key={l._id || l.id || idx} className="hover:bg-zinc-50">
                            <td className="p-3 font-mono text-zinc-500">{formatTimestamp(l.createdAt)}</td>
                            <td className="p-3 font-bold uppercase text-[10px] text-zinc-700">{l.type}</td>
                            <td className="p-3 text-zinc-700">{l.reason || "Adjustment"}</td>
                            <td
                              className={cn(
                                "p-3 text-right font-black tabular-nums",
                                l.amount >= 0 ? "text-emerald-700" : "text-rose-700",
                              )}
                            >
                              {l.amount >= 0 ? `+₹${l.amount}` : `-₹${Math.abs(l.amount)}`}
                            </td>
                          </tr>
                        ))}
                        {data.wallet.ledger.length === 0 ? (
                          <tr>
                            <td colSpan={4} className="p-6 text-center text-xs font-bold text-zinc-400">
                              No ledger transactions recorded yet.
                            </td>
                          </tr>
                        ) : null}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            </TabsContent>

            {/* TAB 4: LOYALTY & MEMBERSHIP */}
            <TabsContent value="loyalty" className="mt-0 space-y-4">
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div className="rounded-xl border border-zinc-200 p-4 bg-zinc-50 space-y-3">
                  <div className="flex items-center justify-between">
                    <h4 className="text-xs font-black uppercase text-zinc-700">Adjust Loyalty Points</h4>
                    <span className="text-xs font-black text-amber-800 tabular-nums">
                      {data.loyalty.points} pts ({data.loyalty.level})
                    </span>
                  </div>
                  <div>
                    <Label className="text-[11px] font-bold text-zinc-600">Points (+add / -deduct)</Label>
                    <Input
                      type="number"
                      placeholder="e.g. 50 or -20"
                      value={loyaltyPts}
                      onChange={(e) => setLoyaltyPts(e.target.value)}
                      className="h-9 mt-1 text-xs bg-white"
                    />
                  </div>
                  <div>
                    <Label className="text-[11px] font-bold text-zinc-600">Reason</Label>
                    <Input
                      placeholder="e.g. Promotional bonus"
                      value={loyaltyReason}
                      onChange={(e) => setLoyaltyReason(e.target.value)}
                      className="h-9 mt-1 text-xs bg-white"
                    />
                  </div>
                  <Button
                    size="sm"
                    disabled={!loyaltyPts || !loyaltyReason.trim() || loyaltyMutation.isPending}
                    onClick={() =>
                      loyaltyMutation.mutate({ points: Number(loyaltyPts), reason: loyaltyReason.trim() })
                    }
                    className="w-full h-9 text-xs font-bold bg-amber-600 hover:bg-amber-700 text-white rounded-xl"
                  >
                    {loyaltyMutation.isPending ? "Updating..." : "Update Loyalty Points"}
                  </Button>
                </div>

                <div className="rounded-xl border border-zinc-200 p-4 bg-white space-y-3">
                  <div className="flex items-center justify-between border-b border-zinc-100 pb-2">
                    <h4 className="text-xs font-black uppercase text-zinc-700 flex items-center gap-1.5">
                      <Crown className="size-3.5 text-amber-500" />
                      Membership Subscription
                    </h4>
                    <StatusPill value={data.membership.status} />
                  </div>
                  <div className="grid grid-cols-2 gap-3 text-xs">
                    <div>
                      <span className="text-[10px] font-bold uppercase text-zinc-400">Active Plan</span>
                      <p className="font-black text-zinc-950 mt-0.5">{data.membership.plan}</p>
                    </div>
                    <div>
                      <span className="text-[10px] font-bold uppercase text-zinc-400">Next Tier Target</span>
                      <p className="font-bold text-amber-800 mt-0.5">{data.loyalty.nextLevel}</p>
                    </div>
                    <div>
                      <span className="text-[10px] font-bold uppercase text-zinc-400">Start Date</span>
                      <p className="font-mono font-semibold text-zinc-700 mt-0.5">{data.membership.startDate}</p>
                    </div>
                    <div>
                      <span className="text-[10px] font-bold uppercase text-zinc-400">Expiry Date</span>
                      <p className="font-mono font-semibold text-zinc-700 mt-0.5">{data.membership.expiryDate}</p>
                    </div>
                  </div>
                  {data.membership.benefits.length > 0 ? (
                    <div className="pt-2 border-t border-zinc-100">
                      <span className="text-[10px] font-bold uppercase text-zinc-400">Plan Perks</span>
                      <div className="flex flex-wrap gap-1.5 mt-1.5">
                        {data.membership.benefits.map((b) => (
                          <span
                            key={b}
                            className="rounded-lg bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[11px] font-semibold text-emerald-800"
                          >
                            {b}
                          </span>
                        ))}
                      </div>
                    </div>
                  ) : null}
                </div>
              </div>
            </TabsContent>

            {/* TAB 5: SECURITY & SESSIONS */}
            <TabsContent value="security" className="mt-0 space-y-4">
              <div className="rounded-xl border border-zinc-200 bg-white p-4 space-y-2">
                <div className="flex items-center justify-between pb-2 border-b border-zinc-100">
                  <h4 className="text-xs font-black uppercase tracking-wider text-zinc-600 flex items-center gap-1.5">
                    <Shield className="size-3.5 text-emerald-600" />
                    Login &amp; Device Security
                  </h4>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={logoutMutation.isPending}
                    className="h-7 rounded-lg text-xs font-bold border-amber-300 text-amber-900 hover:bg-amber-50"
                    onClick={() => logoutMutation.mutate()}
                  >
                    <LogOut className="size-3 mr-1" />
                    Invalidate Sessions
                  </Button>
                </div>
                <DetailRow
                  label="First Registered Timestamp"
                  value={
                    <span className="font-mono font-bold text-zinc-900">
                      {formatTimestamp(data.security.registrationTimestamp || prof.registrationTimestamp)}
                    </span>
                  }
                />
                <DetailRow
                  label="Last Login / Active Timestamp"
                  value={
                    <span className="font-mono font-bold text-zinc-900">
                      {formatTimestamp(data.security.lastLoginTimestamp || prof.lastLoginTimestamp)}
                    </span>
                  }
                />
                <DetailRow label="Device Profile" value={<span className="font-bold text-zinc-800">{data.security.deviceInfo}</span>} />
                <DetailRow label="Last Known IP" value={<span className="font-mono text-zinc-700">{data.security.ipAddress}</span>} />
              </div>

              <div className="rounded-xl border border-zinc-200 overflow-hidden bg-white">
                <div className="bg-zinc-50 px-4 py-2.5 border-b border-zinc-200">
                  <h4 className="text-xs font-black uppercase text-zinc-700">Recent Login Session History</h4>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-zinc-100 text-zinc-400 font-black text-[10px] uppercase">
                        <th className="p-3">Timestamp</th>
                        <th className="p-3">Event</th>
                        <th className="p-3">Device</th>
                        <th className="p-3">Location / IP</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-100">
                      {data.security.loginHistory.map((h, i) => (
                        <tr key={i} className="hover:bg-zinc-50">
                          <td className="p-3 font-mono text-zinc-600">{formatTimestamp(h.at)}</td>
                          <td className="p-3 font-bold text-zinc-900">{h.action || "Authenticated Login"}</td>
                          <td className="p-3 text-zinc-700">{h.device}</td>
                          <td className="p-3 font-mono text-zinc-500">
                            {h.location ? `${h.location} · ` : ""}
                            {h.ip || "—"}
                          </td>
                        </tr>
                      ))}
                      {data.security.loginHistory.length === 0 ? (
                        <tr>
                          <td colSpan={4} className="p-6 text-center text-xs font-bold text-zinc-400">
                            No recorded session history.
                          </td>
                        </tr>
                      ) : null}
                    </tbody>
                  </table>
                </div>
              </div>
            </TabsContent>

            {/* TAB 6: SUPPORT TICKETS & INTERNAL NOTES */}
            <TabsContent value="support" className="mt-0 space-y-4">
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div className="rounded-xl border border-zinc-200 p-4 bg-white space-y-3">
                  <div className="flex items-center justify-between border-b border-zinc-100 pb-2">
                    <h4 className="text-xs font-black uppercase text-zinc-700 flex items-center gap-1.5">
                      <Ticket className="size-3.5 text-sky-600" />
                      Support Tickets ({data.support.length})
                    </h4>
                  </div>
                  <div className="space-y-2 max-h-64 overflow-y-auto">
                    {data.support.map((t) => (
                      <div key={t.id} className="p-3 rounded-xl border border-zinc-200 bg-zinc-50/70 flex items-center justify-between gap-2 text-xs">
                        <div className="min-w-0">
                          <p className="font-bold text-zinc-900 truncate">{t.subject}</p>
                          <p className="text-[10px] font-mono text-zinc-400 mt-0.5">
                            #{t.id} · {formatTimestamp(t.createdAt)}
                          </p>
                        </div>
                        <StatusPill value={t.status} />
                      </div>
                    ))}
                    {data.support.length === 0 ? (
                      <p className="p-6 text-center text-xs font-semibold text-zinc-400">No support tickets raised.</p>
                    ) : null}
                  </div>
                </div>

                <div className="rounded-xl border border-zinc-200 p-4 bg-white space-y-3">
                  <h4 className="text-xs font-black uppercase text-zinc-700 flex items-center gap-1.5">
                    <MessageSquare className="size-3.5 text-emerald-600" />
                    Internal Staff Notes
                  </h4>
                  <div className="flex gap-2">
                    <Input
                      placeholder="Add internal operational note..."
                      value={newNote}
                      onChange={(e) => setNewNote(e.target.value)}
                      className="h-9 text-xs"
                    />
                    <Button
                      size="sm"
                      disabled={!newNote.trim() || noteMutation.isPending}
                      onClick={() => noteMutation.mutate(newNote.trim())}
                      className="h-9 px-3.5 text-xs font-bold bg-zinc-950 hover:bg-zinc-800 text-white rounded-xl"
                    >
                      Save
                    </Button>
                  </div>
                  <div className="space-y-2 max-h-56 overflow-y-auto">
                    {data.notes.map((n) => (
                      <div key={n.id} className="p-3 rounded-xl border border-zinc-200 bg-zinc-50 text-xs">
                        <p className="font-medium text-zinc-900">{n.note}</p>
                        <p className="text-[10px] text-zinc-400 mt-1 font-mono">
                          {n.author} · {formatTimestamp(n.at)}
                        </p>
                      </div>
                    ))}
                    {data.notes.length === 0 ? (
                      <p className="p-4 text-center text-xs text-zinc-400">No internal staff notes on this customer.</p>
                    ) : null}
                  </div>
                </div>
              </div>
            </TabsContent>

            {/* TAB 7: ACTIVITY TIMELINE & DIRECT PUSH NOTIFICATION */}
            <TabsContent value="engage" className="mt-0 space-y-4">
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div className="rounded-xl border border-zinc-200 p-4 bg-white space-y-3">
                  <h4 className="text-xs font-black uppercase text-zinc-700 flex items-center gap-1.5">
                    <Activity className="size-3.5 text-emerald-600" />
                    Customer Activity Timeline
                  </h4>
                  <div className="space-y-2.5 max-h-64 overflow-y-auto">
                    {data.activity.map((act, idx) => (
                      <div key={idx} className="flex items-start gap-2.5 text-xs border-l-2 border-emerald-200 pl-3 py-0.5">
                        <div className="min-w-0">
                          <p className="font-semibold text-zinc-900">{act.event}</p>
                          <p className="text-[10px] font-mono text-zinc-400 mt-0.5">
                            {act.date} · {act.source}
                          </p>
                        </div>
                      </div>
                    ))}
                    {data.activity.length === 0 ? (
                      <p className="p-6 text-center text-xs text-zinc-400">No recent activity logged.</p>
                    ) : null}
                  </div>
                </div>

                <div className="rounded-xl border border-zinc-200 p-4 bg-zinc-50 space-y-3">
                  <h4 className="text-xs font-black uppercase text-zinc-700 flex items-center gap-1.5">
                    <Bell className="size-3.5 text-emerald-600" />
                    Send Direct Push Notification
                  </h4>
                  <Input
                    placeholder="Notification title..."
                    value={notifTitle}
                    onChange={(e) => setNotifTitle(e.target.value)}
                    className="h-9 text-xs bg-white"
                  />
                  <textarea
                    placeholder="Write message to send directly to this customer..."
                    value={notifBody}
                    onChange={(e) => setNotifBody(e.target.value)}
                    className="w-full h-24 rounded-xl border border-zinc-200 bg-white p-3 text-xs text-zinc-900 focus:outline-none focus:ring-1 focus:ring-emerald-600"
                  />
                  <Button
                    type="button"
                    className="w-full h-9 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white flex items-center justify-center gap-1.5"
                    disabled={!notifTitle.trim() || !notifBody.trim() || notifMutation.isPending}
                    onClick={() => notifMutation.mutate({ title: notifTitle.trim(), body: notifBody.trim() })}
                  >
                    <Send className="size-3.5" />
                    <span>{notifMutation.isPending ? "Sending..." : "Dispatch Push Notification"}</span>
                  </Button>
                </div>
              </div>
            </TabsContent>
          </div>
        </Tabs>
      </div>
    </div>
  );
}
