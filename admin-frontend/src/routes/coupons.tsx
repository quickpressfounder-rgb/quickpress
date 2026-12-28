import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowUpRight,
  Calendar,
  Copy,
  Download,
  Gift,
  History,
  IndianRupee,
  MapPin,
  Percent,
  RefreshCw,
  Search,
  ShoppingBag,
  Tag,
  Trash2,
  TrendingUp,
  Users,
} from "lucide-react";
import { toast } from "sonner";

import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/shared/ui/select";
import { AdminShell } from "../components/AdminShell";
import { DataTable, StatusPill } from "../components/AdminUI";
import { AdaptiveDistributionChart } from "../components/AdminCharts";
import {
  CreateCouponDialog,
  DeleteCouponConfirmDialog,
  EditCouponDialog,
  RedemptionsAuditModal,
  ReferralSettingsForm,
} from "../components/coupons/CouponDialogs";
import {
  PageHeaderBar,
  PanelCard,
  ScopedFilterBar,
  TappableKpiTile,
} from "../components/layout/PagePrimitives";
import { AnimatedCounter } from "@/components/ui/AnimatedCounter";
import { exportCsvData } from "../lib/crm-pdf-export";
import { adminHead } from "../lib/head";
import { useStaffPermissions } from "../lib/rbac";
import { requireAdminSession } from "../lib/require-admin-session";
import { fetchCities } from "../api/cities";
import {
  deleteCoupon,
  fetchAllCouponRedemptions,
  fetchCoupons,
  fetchCouponStats,
  fetchReferralsList,
  fetchReferralSettings,
  fetchReferralStats,
  toggleCouponStatus,
  type Coupon,
} from "../api/coupons";

export const Route = createFileRoute("/coupons")({
  beforeLoad: requireAdminSession,
  head: () =>
    adminHead(
      "Coupons & Promo Campaigns",
      "Manage promo codes, burn shares, caps, and redemption tracking"
    ),
  component: CouponsPage,
});

export function CouponsPage() {
  const queryClient = useQueryClient();
  const { allCities, allowedCities, canRead, canEdit, canPay, canDelete } = useStaffPermissions();
  const allowRead = canRead("coupons");
  const allowEdit = canEdit("coupons");
  const allowDelete = canDelete("coupons");
  const allowReferralPay = canPay("referrals") || canPay("finance-engine");

  const [selectedCity, setSelectedCity] = useState("All Cities");
  const [activeTab, setActiveTab] = useState<
    "coupons" | "redemptions_ledger" | "city_performance" | "referral_program" | "referral_history"
  >("coupons");

  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [typeFilter, setTypeFilter] = useState("all");
  const [dateFilter, setDateFilter] = useState<"all" | "active_today" | "expiring_7d" | "expiring_30d" | "expired">("all");
  const [sortBy, setSortBy] = useState<"used_desc" | "savings_desc" | "value_desc" | "expiry_asc" | "newest">("used_desc");

  const [ledgerSearch, setLedgerSearch] = useState("");
  const [ledgerCouponFilter, setLedgerCouponFilter] = useState("all");
  const [ledgerCityFilter, setLedgerCityFilter] = useState("all");
  const [ledgerDateFilter, setLedgerDateFilter] = useState<"all" | "today" | "yesterday" | "7d" | "30d">("all");

  const [editCoupon, setEditCoupon] = useState<Coupon | null>(null);
  const [inspectCoupon, setInspectCoupon] = useState<Coupon | null>(null);
  const [deleteCouponTarget, setDeleteCouponTarget] = useState<Coupon | null>(null);

  const citiesQuery = useQuery({ queryKey: ["admin", "cities", "list"], queryFn: fetchCities, enabled: allowRead });
  const couponsQuery = useQuery({
    queryKey: ["admin", "coupons", selectedCity],
    queryFn: () => fetchCoupons(selectedCity),
    enabled: allowRead,
  });
  const allRedemptionsQuery = useQuery({
    queryKey: ["admin", "coupons", "all-redemptions"],
    queryFn: fetchAllCouponRedemptions,
    enabled: allowRead,
  });
  useQuery({ queryKey: ["admin", "coupons", "stats"], queryFn: fetchCouponStats, enabled: allowRead });
  const refSettings = useQuery({ queryKey: ["admin", "referral-settings"], queryFn: fetchReferralSettings, enabled: allowRead });
  useQuery({ queryKey: ["admin", "referral-stats"], queryFn: fetchReferralStats, enabled: allowRead });
  const refList = useQuery({ queryKey: ["admin", "referral-list"], queryFn: fetchReferralsList, enabled: allowRead });

  const allowedCitySet = useMemo(
    () => new Set(allowedCities.map((c) => c.trim().toLowerCase())),
    [allowedCities]
  );

  const availableCities = useMemo(() => {
    const raw = citiesQuery.data ?? [];
    if (allCities || allowedCitySet.size === 0) return raw;
    return raw.filter((c) => allowedCitySet.has(c.city.trim().toLowerCase()));
  }, [citiesQuery.data, allCities, allowedCitySet]);

  const allCoupons = couponsQuery.data ?? [];
  const allRedemptions = allRedemptionsQuery.data ?? [];
  const referralsList = refList.data?.items ?? [];

  const deleteMutation = useMutation({
    mutationFn: (id: string) => deleteCoupon(id),
    onSuccess: () => {
      toast.success("Coupon deleted.");
      queryClient.invalidateQueries({ queryKey: ["admin", "coupons"] });
      queryClient.invalidateQueries({ queryKey: ["admin", "coupons", "stats"] });
    },
    onError: (err: any) => toast.error(err?.message || "Failed to delete coupon."),
  });

  const toggleStatusMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: "Active" | "Paused" | "Expired" }) =>
      toggleCouponStatus(id, status),
    onSuccess: (_, variables) => {
      toast.success(`Coupon set to ${variables.status}.`);
      queryClient.invalidateQueries({ queryKey: ["admin", "coupons"] });
      queryClient.invalidateQueries({ queryKey: ["admin", "coupons", "stats"] });
    },
    onError: (err: any) => toast.error(err?.message || "Failed to update status."),
  });

  const metrics = useMemo(() => {
    const total = allCoupons.length;
    const active = allCoupons.filter((c) => c.status === "Active").length;
    const totalRedemptions = allRedemptions.length > 0 ? allRedemptions.length : allCoupons.reduce((s, c) => s + (c.used || 0), 0);
    const totalSavings = allRedemptions.length > 0 ? allRedemptions.reduce((s, r) => s + (r.discountAmount || 0), 0) : allCoupons.reduce((s, c) => s + (c.totalDiscountGiven || 0), 0);
    const totalGmv = allRedemptions.length > 0 ? allRedemptions.reduce((s, r) => s + (r.orderAmount || 0), 0) : allCoupons.reduce((s, c) => s + (c.totalOrderRevenue || 0), 0);
    const usersSet = new Set<string>();
    allRedemptions.forEach((r) => {
      if (r.userId) usersSet.add(r.userId);
      else if (r.userPhone) usersSet.add(r.userPhone);
    });
    const uniqueUsers = usersSet.size > 0 ? usersSet.size : allCoupons.reduce((s, c) => s + (c.uniqueUsers || 0), 0);
    const avgDiscount = totalRedemptions > 0 ? totalSavings / totalRedemptions : 0;
    return { total, active, totalRedemptions, totalSavings, totalGmv, uniqueUsers, avgDiscount };
  }, [allCoupons, allRedemptions]);

  const matchesDateFilter = (validTillStr?: string, filter: string = "all") => {
    if (filter === "all" || !validTillStr) return true;
    const expiry = new Date(validTillStr);
    const now = new Date();
    now.setHours(0, 0, 0, 0);
    if (isNaN(expiry.getTime())) return true;
    if (filter === "expired") return expiry.getTime() < now.getTime();
    if (filter === "active_today") return expiry.getTime() >= now.getTime();
    const diffDays = (expiry.getTime() - now.getTime()) / 86400000;
    if (filter === "expiring_7d") return diffDays >= 0 && diffDays <= 7;
    if (filter === "expiring_30d") return diffDays >= 0 && diffDays <= 30;
    return true;
  };

  const matchesLedgerDateFilter = (isoStr?: string, filter: string = "all") => {
    if (filter === "all" || !isoStr) return true;
    const d = new Date(isoStr);
    const now = new Date();
    if (isNaN(d.getTime())) return true;
    if (filter === "today") return d.toDateString() === now.toDateString();
    if (filter === "yesterday") {
      const y = new Date(now);
      y.setDate(y.getDate() - 1);
      return d.toDateString() === y.toDateString();
    }
    if (filter === "7d") return now.getTime() - d.getTime() <= 7 * 86400000;
    if (filter === "30d") return now.getTime() - d.getTime() <= 30 * 86400000;
    return true;
  };

  const filteredCoupons = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const result = allCoupons.filter((c) => {
      const matchSearch =
        !q || [c.code, c.value, c.audience, c.description || "", ...(c.cities || []), ...(c.pincodes || [])].join(" ").toLowerCase().includes(q);
      const matchStatus = statusFilter === "all" || c.status.toLowerCase() === statusFilter.toLowerCase();
      const matchType = typeFilter === "all" || c.type.toLowerCase() === typeFilter.toLowerCase();
      const matchCity =
        selectedCity === "All Cities" || !c.cities || c.cities.length === 0 || c.cities.includes(selectedCity);
      const matchDate = matchesDateFilter(c.validTill, dateFilter);
      return matchSearch && matchStatus && matchType && matchCity && matchDate;
    });

    return [...result].sort((a, b) => {
      if (sortBy === "used_desc") return (b.used || 0) - (a.used || 0);
      if (sortBy === "savings_desc") return (b.totalDiscountGiven || 0) - (a.totalDiscountGiven || 0);
      if (sortBy === "value_desc") {
        const valA = parseFloat(a.value) || a.discountPct || a.flatDiscount || 0;
        const valB = parseFloat(b.value) || b.discountPct || b.flatDiscount || 0;
        return valB - valA;
      }
      if (sortBy === "expiry_asc") return new Date(a.validTill).getTime() - new Date(b.validTill).getTime();
      return new Date(b.startDate || "").getTime() - new Date(a.startDate || "").getTime();
    });
  }, [allCoupons, searchQuery, statusFilter, typeFilter, selectedCity, dateFilter, sortBy]);

  const filteredRedemptions = useMemo(() => {
    const q = ledgerSearch.trim().toLowerCase();
    return allRedemptions.filter((r) => {
      const matchSearch =
        !q || [r.userName, r.userPhone, r.orderId, r.couponCode, r.city, r.pincode].filter(Boolean).join(" ").toLowerCase().includes(q);
      const matchCoupon = ledgerCouponFilter === "all" || r.couponCode.toUpperCase() === ledgerCouponFilter.toUpperCase();
      const matchCity = ledgerCityFilter === "all" || (r.city && r.city.toLowerCase() === ledgerCityFilter.toLowerCase());
      const matchDate = matchesLedgerDateFilter(r.redeemedAt, ledgerDateFilter);
      return matchSearch && matchCoupon && matchCity && matchDate;
    });
  }, [allRedemptions, ledgerSearch, ledgerCouponFilter, ledgerCityFilter, ledgerDateFilter]);

  const cityBurnChart = useMemo(
    () =>
      availableCities.map((cityObj) => {
        const cityCoupons = allCoupons.filter((c) => !c.cities || c.cities.length === 0 || c.cities.includes(cityObj.city));
        return {
          label: cityObj.city,
          value: cityCoupons.reduce((sum, c) => sum + (c.totalDiscountGiven || 0), 0),
        };
      }),
    [availableCities, allCoupons]
  );

  const distinctCouponCodes = useMemo(() => {
    const set = new Set<string>();
    allRedemptions.forEach((r) => r.couponCode && set.add(r.couponCode.toUpperCase().trim()));
    return Array.from(set).sort();
  }, [allRedemptions]);

  const distinctRedemptionCities = useMemo(() => {
    const set = new Set<string>();
    allRedemptions.forEach((r) => r.city && r.city.trim() && set.add(r.city.trim()));
    return Array.from(set).sort();
  }, [allRedemptions]);

  const isCouponFiltered =
    searchQuery.trim() !== "" || statusFilter !== "all" || typeFilter !== "all" || selectedCity !== "All Cities" || dateFilter !== "all" || sortBy !== "used_desc";

  const isLedgerFiltered =
    ledgerSearch.trim() !== "" || ledgerCouponFilter !== "all" || ledgerCityFilter !== "all" || ledgerDateFilter !== "all";

  const handleExportCSV = () => {
    exportCsvData(
      `QuickPress_Coupons_${new Date().toISOString().slice(0, 10)}.csv`,
      filteredCoupons.map((c) => ({
        Code: c.code,
        Offer: c.value,
        Type: c.type,
        MinOrder: c.minOrder,
        MaxDiscount: c.maxDiscount || 0,
        Cities: (c.cities || []).join("; ") || "All Cities",
        Used: c.used,
        Limit: c.limit,
        TotalSavings: c.totalDiscountGiven || 0,
        ValidTill: c.validTill,
        Status: c.status,
      }))
    );
    toast.success("Coupons CSV exported.");
  };

  const handleExportLedgerCSV = () => {
    exportCsvData(
      `QuickPress_Redemptions_${new Date().toISOString().slice(0, 10)}.csv`,
      filteredRedemptions.map((r) => ({
        Customer: r.userName,
        Phone: r.userPhone,
        OrderId: r.orderId,
        CouponCode: r.couponCode,
        City: r.city || "",
        OrderValue: r.orderAmount.toFixed(2),
        DiscountDisbursed: r.discountAmount.toFixed(2),
        RedeemedAt: r.redeemedAt,
      }))
    );
    toast.success("Redemptions CSV exported.");
  };

  return (
    <AdminShell title="Coupons & Promos">
      <div className="space-y-4 pb-16">
        <PageHeaderBar
          eyebrow="PROMOTIONS & DISCOUNT ENGINE"
          title="Coupons, Subsidies & Redemptions"
          dateLabel={`${metrics.active} active campaigns · ₹${metrics.totalSavings.toLocaleString("en-IN")} subsidies disbursed`}
          actions={
            <>
              <Select value={selectedCity} onValueChange={setSelectedCity}>
                <SelectTrigger className="h-8 w-40 rounded-md border-[#d5d7da] bg-white text-xs font-medium">
                  <MapPin className="size-3.5 mr-1 text-[#286cf0]" />
                  <SelectValue placeholder="All Cities" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="All Cities">All Cities</SelectItem>
                  {availableCities.map((c) => (
                    <SelectItem key={c.id} value={c.city}>{c.city}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <button
                type="button"
                onClick={() => {
                  couponsQuery.refetch();
                  allRedemptionsQuery.refetch();
                }}
                className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[#d5d7da] bg-white px-3 text-xs font-medium text-[#171717] hover:bg-[#fafafa] cursor-pointer"
              >
                <RefreshCw className={`size-3.5 ${couponsQuery.isRefetching ? "animate-spin text-[#286cf0]" : "text-[#717680]"}`} />
                <span>Refresh</span>
              </button>
              <button
                type="button"
                onClick={activeTab === "redemptions_ledger" ? handleExportLedgerCSV : handleExportCSV}
                className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[#d5d7da] bg-white px-3 text-xs font-medium text-[#171717] hover:bg-[#fafafa] cursor-pointer"
              >
                <Download className="size-3.5 text-[#05ac5f]" />
                <span>Export CSV</span>
              </button>
              <CreateCouponDialog
                availableCities={availableCities}
                defaultCity={selectedCity !== "All Cities" ? selectedCity : undefined}
                disabled={!allowEdit}
              />
            </>
          }
        />

        {/* 6 Tappable Eyris KPI Tiles */}
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
          <TappableKpiTile
            label="Active Campaigns"
            value={<AnimatedCounter value={metrics.active} format="number" />}
            subtext={`${metrics.total} total configured`}
            icon={<Tag className="size-4 text-[#286cf0]" />}
            tone="primary"
            active={activeTab === "coupons" && statusFilter === "Active"}
            onClick={() => {
              setActiveTab("coupons");
              setStatusFilter("Active");
            }}
          />
          <TappableKpiTile
            label="Total Redemptions"
            value={<AnimatedCounter value={metrics.totalRedemptions} format="number" />}
            subtext="Verified order checkouts"
            icon={<History className="size-4 text-[#05ac5f]" />}
            active={activeTab === "redemptions_ledger"}
            onClick={() => setActiveTab("redemptions_ledger")}
          />
          <TappableKpiTile
            label="Discount Burn"
            value={<AnimatedCounter value={metrics.totalSavings} format="inr" />}
            subtext="Promotional subsidy"
            icon={<IndianRupee className="size-4 text-[#f59e0b]" />}
            tone="warning"
            onClick={() => setActiveTab("redemptions_ledger")}
          />
          <TappableKpiTile
            label="Generated GMV"
            value={<AnimatedCounter value={metrics.totalGmv} format="inr" />}
            subtext="Orders with promo applied"
            icon={<ShoppingBag className="size-4 text-[#05ac5f]" />}
            onClick={() => setActiveTab("city_performance")}
          />
          <TappableKpiTile
            label="Unique Redeemers"
            value={<AnimatedCounter value={metrics.uniqueUsers} format="number" />}
            subtext="Distinct customers"
            icon={<Users className="size-4 text-[#286cf0]" />}
            onClick={() => setActiveTab("redemptions_ledger")}
          />
          <TappableKpiTile
            label="Avg Discount / Order"
            value={<AnimatedCounter value={metrics.avgDiscount} format="inr" />}
            subtext="Per redeemed order"
            icon={<Percent className="size-4 text-[#286cf0]" />}
            onClick={() => setActiveTab("coupons")}
          />
        </div>

        {/* Navigation Strip */}
        <div className="flex flex-wrap items-center gap-1 rounded-lg border border-[#e5e5e5] bg-white p-1.5">
          {(
            [
              { id: "coupons", label: `Coupons Directory (${filteredCoupons.length})`, icon: Tag },
              { id: "redemptions_ledger", label: `Redemptions (${allRedemptions.length})`, icon: History },
              { id: "city_performance", label: `City Penetration (${availableCities.length})`, icon: MapPin },
              { id: "referral_program", label: "Customer Referral Rules", icon: Gift },
              { id: "referral_history", label: `Referral Log (${referralsList.length})`, icon: Users },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer ${
                  activeTab === tab.id ? "bg-[#eff4ff] text-[#286cf0] font-semibold" : "text-[#717680] hover:text-[#171717] hover:bg-[#fafafa]"
                }`}
              >
                <Icon className="size-3.5" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {/* TAB 1: COUPONS DIRECTORY */}
        {activeTab === "coupons" && (
          <div className="space-y-4">
            <ScopedFilterBar
              singleLine
              showReset={isCouponFiltered}
              onReset={() => {
                setSearchQuery("");
                setStatusFilter("all");
                setTypeFilter("all");
                setSelectedCity("All Cities");
                setDateFilter("all");
                setSortBy("used_desc");
              }}
            >
              <div className="relative min-w-[200px]">
                <Search className="absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-[#717680]" />
                <input
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search code, audience, city..."
                  className="h-8 w-full rounded-md border border-[#d5d7da] bg-white pl-8 pr-3 text-xs"
                />
              </div>

              <Select value={statusFilter} onValueChange={setStatusFilter}>
                <SelectTrigger className="h-8 w-32 rounded-md bg-white text-xs border-[#d5d7da] shrink-0"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Status</SelectItem>
                  <SelectItem value="Active">Active</SelectItem>
                  <SelectItem value="Paused">Paused</SelectItem>
                  <SelectItem value="Expired">Expired</SelectItem>
                </SelectContent>
              </Select>

              <Select value={typeFilter} onValueChange={setTypeFilter}>
                <SelectTrigger className="h-8 w-36 rounded-md bg-white text-xs border-[#d5d7da] shrink-0"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Types</SelectItem>
                  <SelectItem value="percentage">% Percentage</SelectItem>
                  <SelectItem value="flat">₹ Flat</SelectItem>
                  <SelectItem value="free_delivery">Free Delivery</SelectItem>
                </SelectContent>
              </Select>

              <Select value={dateFilter} onValueChange={(v: any) => setDateFilter(v)}>
                <SelectTrigger className="h-8 w-36 rounded-md bg-white text-xs border-[#d5d7da] shrink-0"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Validity</SelectItem>
                  <SelectItem value="active_today">Active Today</SelectItem>
                  <SelectItem value="expiring_7d">Expiring 7D</SelectItem>
                  <SelectItem value="expiring_30d">Expiring 30D</SelectItem>
                  <SelectItem value="expired">Expired</SelectItem>
                </SelectContent>
              </Select>

              <Select value={sortBy} onValueChange={(v: any) => setSortBy(v)}>
                <SelectTrigger className="h-8 w-40 rounded-md bg-white text-xs border-[#d5d7da] shrink-0 ml-auto"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="used_desc">Most Redeemed</SelectItem>
                  <SelectItem value="savings_desc">Highest Savings</SelectItem>
                  <SelectItem value="value_desc">Highest Value</SelectItem>
                  <SelectItem value="expiry_asc">Expiring Soon</SelectItem>
                  <SelectItem value="newest">Newest</SelectItem>
                </SelectContent>
              </Select>
            </ScopedFilterBar>

            <PanelCard title={`Promo Discount Directory (${filteredCoupons.length})`} icon={<Tag className="size-4 text-[#286cf0]" />}>
              <DataTable
                loading={couponsQuery.isLoading}
                rows={filteredCoupons}
                emptyMessage="No promo codes configured."
                columns={[
                  {
                    key: "code",
                    label: "Coupon Code",
                    render: (c) => (
                      <div className="space-y-0.5">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="font-mono text-xs font-semibold text-[#171717] bg-[#fafafa] px-2 py-0.5 rounded border border-[#e5e5e5]">
                            {c.code}
                          </span>
                          {c.badge && (
                            <span className="rounded bg-[#eff4ff] text-[#286cf0] px-1.5 py-0.5 text-[10px] font-semibold">
                              {c.badge}
                            </span>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              navigator.clipboard.writeText(c.code);
                              toast.success(`Copied ${c.code}`);
                            }}
                            className="text-[#717680] hover:text-[#286cf0] cursor-pointer"
                          >
                            <Copy className="size-3" />
                          </button>
                        </div>
                        <p className="text-[11px] text-[#717680] line-clamp-1 max-w-[220px]">
                          {c.audience} · {c.perUserLimit || 1}x/user
                        </p>
                      </div>
                    ),
                  },
                  {
                    key: "value",
                    label: "Offer",
                    render: (c) => (
                      <div className="text-xs">
                        <span className="inline-block rounded bg-[#ecfdf3] px-2 py-0.5 font-semibold text-[#027a48] border border-[#abefc6]">
                          {c.value}
                        </span>
                        <p className="text-[11px] text-[#717680] mt-0.5">Min ₹{c.minOrder}{c.maxDiscount ? ` · Cap ₹${c.maxDiscount}` : ""}</p>
                      </div>
                    ),
                  },
                  {
                    key: "territory",
                    label: "Territory",
                    render: (c) =>
                      !c.cities || c.cities.length === 0 ? (
                        <span className="text-xs font-medium text-[#286cf0]">All Cities</span>
                      ) : (
                        <div className="flex flex-wrap gap-1 max-w-[160px]">
                          {c.cities.map((ct: string) => (
                            <span key={ct} className="rounded bg-[#fafafa] border border-[#e5e5e5] px-1.5 py-0.5 text-[10px] font-medium text-[#171717]">
                              {ct}
                            </span>
                          ))}
                        </div>
                      ),
                  },
                  {
                    key: "usage",
                    label: "Usage",
                    render: (c) => {
                      const pct = Math.min(100, Math.round((c.used / (c.limit || 500)) * 100));
                      return (
                        <div className="w-36 text-xs space-y-1">
                          <div className="flex justify-between text-[11px] text-[#717680] tabular-nums">
                            <span>{c.used}/{c.limit}</span>
                            <span className="font-semibold text-[#171717]">{pct}%</span>
                          </div>
                          <div className="h-1.5 w-full rounded-full bg-[#f0f0f0] overflow-hidden">
                            <div className="h-full rounded-full bg-[#286cf0]" style={{ width: `${pct}%` }} />
                          </div>
                          <p className="text-[10px] text-[#717680] tabular-nums">₹{(c.totalDiscountGiven || 0).toFixed(0)} saved</p>
                        </div>
                      );
                    },
                  },
                  {
                    key: "validTill",
                    label: "Valid Till",
                    render: (c) => (
                      <div className="text-xs flex items-center gap-1 text-[#171717]">
                        <Calendar className="size-3 text-[#717680]" />
                        <span>{c.validTill}</span>
                      </div>
                    ),
                  },
                  {
                    key: "status",
                    label: "Status",
                    render: (c) => {
                      const isActive = c.status === "Active";
                      return (
                        <button
                          type="button"
                          disabled={!allowEdit}
                          onClick={() => toggleStatusMutation.mutate({ id: c.id, status: isActive ? "Paused" : "Active" })}
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium border cursor-pointer disabled:opacity-50 ${
                            isActive ? "bg-[#ecfdf3] text-[#027a48] border-[#abefc6]" : "bg-[#fffaeb] text-[#b54708] border-[#fedf89]"
                          }`}
                        >
                          {c.status}
                        </button>
                      );
                    },
                  },
                  {
                    key: "actions",
                    label: "Actions",
                    render: (c) => (
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => setInspectCoupon(c)}
                          className="inline-flex h-7 items-center gap-1 rounded border border-[#d5d7da] bg-white px-2 text-[11px] font-medium text-[#171717] hover:bg-[#fafafa] cursor-pointer"
                        >
                          <Users className="size-3 text-[#286cf0]" />
                          <span>{c.used}</span>
                        </button>
                        <button
                          type="button"
                          disabled={!allowEdit}
                          onClick={() => setEditCoupon(c)}
                          className="inline-flex h-7 items-center rounded border border-[#d5d7da] bg-white px-2 text-[11px] font-medium text-[#171717] hover:bg-[#fafafa] disabled:opacity-40 cursor-pointer"
                        >
                          Edit
                        </button>
                        {allowDelete && (
                          <button
                            type="button"
                            onClick={() => setDeleteCouponTarget(c)}
                            className="inline-flex h-7 w-7 items-center justify-center rounded border border-[#fecdca] bg-[#fef3f2] text-[#b42318] hover:bg-[#fee4e2] cursor-pointer"
                          >
                            <Trash2 className="size-3" />
                          </button>
                        )}
                      </div>
                    ),
                  },
                ]}
              />
            </PanelCard>
          </div>
        )}

        {/* TAB 2: REDEMPTIONS LEDGER */}
        {activeTab === "redemptions_ledger" && (
          <div className="space-y-4">
            <ScopedFilterBar
              singleLine
              showReset={isLedgerFiltered}
              onReset={() => {
                setLedgerSearch("");
                setLedgerCouponFilter("all");
                setLedgerCityFilter("all");
                setLedgerDateFilter("all");
              }}
            >
              <div className="relative min-w-[200px]">
                <Search className="absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-[#717680]" />
                <input
                  value={ledgerSearch}
                  onChange={(e) => setLedgerSearch(e.target.value)}
                  placeholder="Search customer, phone, order, code..."
                  className="h-8 w-full rounded-md border border-[#d5d7da] bg-white pl-8 pr-3 text-xs"
                />
              </div>

              <Select value={ledgerCouponFilter} onValueChange={setLedgerCouponFilter}>
                <SelectTrigger className="h-8 w-36 rounded-md bg-white text-xs border-[#d5d7da] shrink-0"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Codes</SelectItem>
                  {distinctCouponCodes.map((code) => (
                    <SelectItem key={code} value={code}>{code}</SelectItem>
                  ))}
                </SelectContent>
              </Select>

              <Select value={ledgerCityFilter} onValueChange={setLedgerCityFilter}>
                <SelectTrigger className="h-8 w-36 rounded-md bg-white text-xs border-[#d5d7da] shrink-0"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Cities</SelectItem>
                  {distinctRedemptionCities.map((city) => (
                    <SelectItem key={city} value={city}>{city}</SelectItem>
                  ))}
                </SelectContent>
              </Select>

              <Select value={ledgerDateFilter} onValueChange={(v: any) => setLedgerDateFilter(v)}>
                <SelectTrigger className="h-8 w-32 rounded-md bg-white text-xs border-[#d5d7da] shrink-0"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Time</SelectItem>
                  <SelectItem value="today">Today</SelectItem>
                  <SelectItem value="yesterday">Yesterday</SelectItem>
                  <SelectItem value="7d">7D</SelectItem>
                  <SelectItem value="30d">30D</SelectItem>
                </SelectContent>
              </Select>
            </ScopedFilterBar>

            <PanelCard title={`Redemption Audit Trail (${filteredRedemptions.length})`} icon={<History className="size-4 text-[#286cf0]" />}>
              <DataTable
                loading={allRedemptionsQuery.isLoading}
                rows={filteredRedemptions}
                emptyMessage="No redemption history matches filter."
                columns={[
                  {
                    key: "user",
                    label: "Customer",
                    render: (r) => (
                      <div>
                        <span className="font-semibold text-xs text-[#171717] block">{r.userName}</span>
                        <span className="text-[11px] text-[#717680] font-mono">{r.userPhone}</span>
                      </div>
                    ),
                  },
                  { key: "code", label: "Coupon", render: (r) => <span className="font-mono text-xs font-semibold text-[#286cf0]">{r.couponCode}</span> },
                  { key: "orderId", label: "Order", render: (r) => <span className="font-mono text-xs text-[#171717]">#{r.orderId}</span> },
                  { key: "city", label: "City", render: (r) => <span className="text-xs text-[#717680]">{r.city || "—"}</span> },
                  { key: "orderAmount", label: "Order GMV", render: (r) => <span className="font-medium text-xs tabular-nums">₹{r.orderAmount.toFixed(2)}</span> },
                  {
                    key: "discountAmount",
                    label: "Discount",
                    render: (r) => <span className="font-semibold text-xs text-[#05ac5f] tabular-nums">-₹{r.discountAmount.toFixed(2)}</span>,
                  },
                  { key: "redeemedAt", label: "Date", render: (r) => <span className="text-xs text-[#717680]">{r.redeemedAt.slice(0, 16).replace("T", " ")}</span> },
                ]}
              />
            </PanelCard>
          </div>
        )}

        {/* TAB 3: CITY PENETRATION */}
        {activeTab === "city_performance" && (
          <div className="space-y-4">
            <PanelCard title="City-Wise Discount Subsidy Burn" icon={<TrendingUp className="size-4 text-[#286cf0]" />}>
              <AdaptiveDistributionChart
                data={cityBurnChart}
                loading={couponsQuery.isLoading}
                mode="bar"
                centerLabel="Subsidy Burn"
                valueFormat="inr"
                heightClass="h-56"
              />
            </PanelCard>

            <PanelCard title={`City Breakdown (${availableCities.length})`} icon={<MapPin className="size-4 text-[#286cf0]" />}>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {availableCities.map((cityObj) => {
                  const cityCoupons = allCoupons.filter((c) => !c.cities || c.cities.length === 0 || c.cities.includes(cityObj.city));
                  const cityUsed = cityCoupons.reduce((s, c) => s + (c.used || 0), 0);
                  const cityDiscount = cityCoupons.reduce((s, c) => s + (c.totalDiscountGiven || 0), 0);
                  const activeCount = cityCoupons.filter((c) => c.status === "Active").length;
                  return (
                    <div key={cityObj.id} className="rounded-lg border border-[#e5e5e5] bg-white p-4 space-y-3">
                      <div className="flex items-center justify-between border-b border-[#f0f0f0] pb-2">
                        <div>
                          <h4 className="font-semibold text-sm text-[#171717]">{cityObj.city}</h4>
                          <p className="text-[11px] text-[#717680]">{cityObj.state} · {cityObj.tier}</p>
                        </div>
                        <span className="rounded bg-[#ecfdf3] border border-[#abefc6] text-[#027a48] text-[11px] font-medium px-2 py-0.5">
                          {activeCount} Active
                        </span>
                      </div>
                      <div className="grid grid-cols-2 gap-2 text-xs">
                        <div className="rounded bg-[#fafafa] border border-[#e5e5e5] p-2.5">
                          <span className="text-[10px] text-[#717680] block">Redemptions</span>
                          <span className="font-semibold text-sm text-[#171717] tabular-nums">{cityUsed}</span>
                        </div>
                        <div className="rounded bg-[#ecfdf3] border border-[#abefc6] p-2.5">
                          <span className="text-[10px] text-[#027a48] block">Subsidy</span>
                          <span className="font-semibold text-sm text-[#027a48] tabular-nums">₹{cityDiscount.toFixed(0)}</span>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedCity(cityObj.city);
                          setActiveTab("coupons");
                        }}
                        className="inline-flex h-7 items-center gap-1 rounded border border-[#d5d7da] bg-white px-2.5 text-[11px] font-medium text-[#171717] hover:bg-[#fafafa] cursor-pointer"
                      >
                        <span>Filter City Coupons</span>
                        <ArrowUpRight className="size-3" />
                      </button>
                    </div>
                  );
                })}
              </div>
            </PanelCard>
          </div>
        )}

        {/* TAB 4: CUSTOMER REFERRAL RULES */}
        {activeTab === "referral_program" && (
          <ReferralSettingsForm initialSettings={refSettings.data} canSave={allowReferralPay} />
        )}

        {/* TAB 5: CUSTOMER REFERRAL HISTORY */}
        {activeTab === "referral_history" && (
          <PanelCard title={`Customer Referral History (${referralsList.length})`} icon={<Users className="size-4 text-[#286cf0]" />}>
            <DataTable
              loading={refList.isLoading}
              rows={referralsList}
              emptyMessage="No referral conversions logged yet."
              columns={[
                {
                  key: "referrer",
                  label: "Referrer",
                  render: (r: any) => (
                    <div>
                      <span className="font-semibold text-xs text-[#171717] block">{r.referrer || r.referrerName || "Customer"}</span>
                      <span className="text-[11px] text-[#717680] font-mono">{r.referrerPhone || ""}</span>
                    </div>
                  ),
                },
                {
                  key: "referee",
                  label: "Referee",
                  render: (r: any) => (
                    <div>
                      <span className="font-semibold text-xs text-[#171717] block">{r.referee || r.refereeName || "Friend"}</span>
                      <span className="text-[11px] text-[#717680] font-mono">{r.refereePhone || ""}</span>
                    </div>
                  ),
                },
                {
                  key: "reward",
                  label: "Reward",
                  render: (r: any) => (
                    <span className="font-semibold text-xs text-[#027a48] bg-[#ecfdf3] px-2 py-0.5 rounded border border-[#abefc6] tabular-nums">
                      ₹{r.rewardAmount || 100}
                    </span>
                  ),
                },
                { key: "status", label: "Status", render: (r: any) => <StatusPill status={r.status || "Converted"} /> },
                { key: "date", label: "Date", render: (r: any) => <span className="text-xs text-[#717680]">{r.date || r.createdAt || "Recent"}</span> },
              ]}
            />
          </PanelCard>
        )}
      </div>

      {editCoupon && (
        <EditCouponDialog
          coupon={editCoupon}
          availableCities={availableCities}
          allowDelete={allowDelete}
          onClose={() => setEditCoupon(null)}
        />
      )}

      {inspectCoupon && <RedemptionsAuditModal coupon={inspectCoupon} onClose={() => setInspectCoupon(null)} />}

      <DeleteCouponConfirmDialog
        coupon={deleteCouponTarget}
        isPending={deleteMutation.isPending}
        onClose={() => setDeleteCouponTarget(null)}
        onConfirm={() => {
          if (!deleteCouponTarget) return;
          deleteMutation.mutate(deleteCouponTarget.id || (deleteCouponTarget as any)._id);
          setDeleteCouponTarget(null);
        }}
      />
    </AdminShell>
  );
}
