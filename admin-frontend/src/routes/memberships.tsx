import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Award,
  Check,
  Coins,
  Crown,
  Download,
  Edit2,
  Package,
  Percent,
  Plus,
  Power,
  RefreshCw,
  Search,
  ShieldCheck,
  Tag,
  Trash2,
  TrendingUp,
  Truck,
  UserPlus,
  Users,
  Zap,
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
import { DataTable } from "../components/AdminUI";
import { AdaptiveDistributionChart } from "../components/AdminCharts";
import {
  PageHeaderBar,
  PanelCard,
  ScopedFilterBar,
  TappableKpiTile,
} from "../components/layout/PagePrimitives";
import {
  BENEFIT_TEMPLATES,
  GrantMembershipModal,
  MembershipPlanModal,
  RevokeMembershipDialog,
  type GrantFormState,
} from "../components/memberships/MembershipDialogs";
import { AnimatedCounter } from "@/components/ui/AnimatedCounter";
import { exportCsvData } from "../lib/crm-pdf-export";
import { adminHead } from "../lib/head";
import { useStaffPermissions } from "../lib/rbac";
import { requireAdminSession } from "../lib/require-admin-session";
import {
  createMembershipPlan,
  deleteMembershipPlan,
  extendCustomerMembership,
  fetchAdminMembershipPlans,
  fetchMembershipStats,
  fetchMembershipSubscribers,
  fetchMembershipTransactions,
  grantCustomerMembership,
  revokeCustomerMembership,
  updateCustomerMembershipAccountStatus,
  updateMembershipPlan,
  type AdminGrantPayload,
  type AdminPlanPayload,
  type MembershipPlan,
  type MembershipSubscriberItem,
} from "../api/memberships";

export const Route = createFileRoute("/memberships")({
  beforeLoad: requireAdminSession,
  head: () =>
    adminHead("Memberships (Quick+)", "VIP membership tiers, subscribers and billing ledger."),
  component: MembershipsScreen,
});

function MembershipsScreen() {
  const queryClient = useQueryClient();
  const { allCities, allowedCities, canRead, canEdit, canPay } = useStaffPermissions();
  const allowRead = canRead("memberships");
  const allowEdit = canEdit("memberships");
  const allowPay = canPay("memberships") || canPay("finance-engine");

  const [activeTab, setActiveTab] = useState<"plans" | "subscribers" | "transactions">("plans");
  const [planModalOpen, setPlanModalOpen] = useState(false);
  const [editingPlanId, setEditingPlanId] = useState<string | null>(null);
  const [planForm, setPlanForm] = useState<AdminPlanPayload>({
    name: "",
    tagline: "",
    monthlyPrice: 199,
    quarterlyPrice: 549,
    yearlyPrice: 1990,
    validityDays: 30,
    yearlyValidityDays: 365,
    popular: false,
    status: "Active",
    badge: "",
    color: "amber",
    order: 1,
    discountPercent: 15,
    cashbackPercent: 5,
    freeDeliveryMinOrder: 99,
    freePickup: true,
    priorityProcessing: true,
    surgeWaiver: false,
    supportTier: "Priority Chat & Phone",
    monthlyOrderLimit: 15,
    freeExpressCount: 3,
    description: "",
    benefits: [],
  });

  const [grantModalOpen, setGrantModalOpen] = useState(false);
  const [grantForm, setGrantForm] = useState<GrantFormState>({
    userId: "",
    planId: "gold",
    cycle: "monthly",
    days: 30,
    reason: "Promotional VIP Membership Grant",
    mode: "grant",
  });
  const [revokeTarget, setRevokeTarget] = useState<{ userId: string; userName: string } | null>(null);
  const [archivePlanId, setArchivePlanId] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [tierFilter, setTierFilter] = useState("all");
  const [includeAllAccounts, setIncludeAllAccounts] = useState(true);

  const statsQuery = useQuery({ queryKey: ["admin", "memberships", "stats"], queryFn: fetchMembershipStats, enabled: allowRead });
  const plansQuery = useQuery({ queryKey: ["admin", "memberships", "plans"], queryFn: () => fetchAdminMembershipPlans(true), enabled: allowRead });
  const subscribersQuery = useQuery({
    queryKey: ["admin", "memberships", "subscribers", searchQuery, statusFilter, tierFilter, includeAllAccounts],
    queryFn: () =>
      fetchMembershipSubscribers({
        q: searchQuery || undefined,
        status: statusFilter !== "all" ? statusFilter : undefined,
        planId: tierFilter !== "all" ? tierFilter : undefined,
        includeAll: includeAllAccounts,
        limit: 150,
      }),
    enabled: allowRead,
  });
  const allAccountsQuery = useQuery({
    queryKey: ["admin", "memberships", "all-accounts"],
    queryFn: () => fetchMembershipSubscribers({ includeAll: true, limit: 200 }),
    enabled: allowRead && grantModalOpen,
  });
  const transactionsQuery = useQuery({
    queryKey: ["admin", "memberships", "transactions"],
    queryFn: () => fetchMembershipTransactions({ limit: 100 }),
    enabled: allowRead,
  });

  const stats = statsQuery.data;
  const plans = (plansQuery.data || []).filter((p) => p.id !== "free");
  const allowedCitySet = useMemo(
    () => new Set(allowedCities.map((c) => c.trim().toLowerCase())),
    [allowedCities]
  );
  const subscribers = useMemo(() => {
    const raw = subscribersQuery.data?.items || [];
    if (allCities || allowedCitySet.size === 0) return raw;
    return raw.filter((s) => !s.city || allowedCitySet.has(s.city.trim().toLowerCase()));
  }, [subscribersQuery.data, allCities, allowedCitySet]);
  const transactions = transactionsQuery.data?.items || [];

  const tierDistributionData = useMemo(() => {
    const breakdown = stats?.tierBreakdown || {};
    return Object.entries(breakdown).map(([label, value]) => ({
      label,
      value: Number(value || 0),
    }));
  }, [stats]);

  const savePlanMutation = useMutation({
    mutationFn: (payload: AdminPlanPayload) =>
      editingPlanId ? updateMembershipPlan(editingPlanId, payload) : createMembershipPlan(payload),
    onSuccess: () => {
      toast.success(editingPlanId ? "Membership tier updated." : "Membership tier created.");
      setPlanModalOpen(false);
      queryClient.invalidateQueries({ queryKey: ["admin", "memberships"] });
    },
    onError: (err: any) => toast.error(err?.message || "Failed to save plan."),
  });

  const deletePlanMutation = useMutation({
    mutationFn: (planId: string) => deleteMembershipPlan(planId),
    onSuccess: () => {
      toast.success("Membership tier archived.");
      setArchivePlanId(null);
      queryClient.invalidateQueries({ queryKey: ["admin", "memberships"] });
    },
    onError: (err: any) => toast.error(err?.message || "Failed to archive plan."),
  });

  const grantMutation = useMutation({
    mutationFn: (data: { userId: string; payload: AdminGrantPayload; mode: "grant" | "extend" }) =>
      data.mode === "extend"
        ? extendCustomerMembership(data.userId, data.payload)
        : grantCustomerMembership(data.userId, data.payload),
    onSuccess: (res, vars) => {
      toast.success(
        vars.mode === "extend"
          ? `Membership extended (+${vars.payload.validityDays || 30}d). Expires ${res.expiresAt ? new Date(res.expiresAt).toLocaleDateString("en-IN") : "soon"}.`
          : `VIP Membership (${res.planName}) activated for ${res.userName}.`
      );
      setGrantModalOpen(false);
      queryClient.invalidateQueries({ queryKey: ["admin", "memberships"] });
    },
    onError: (err: any) => toast.error(err?.message || "Failed to apply membership."),
  });

  const revokeMutation = useMutation({
    mutationFn: (data: { userId: string; reason: string }) => revokeCustomerMembership(data.userId, data.reason),
    onSuccess: () => {
      toast.success("VIP Membership revoked and customer account reverted to Free.");
      setRevokeTarget(null);
      queryClient.invalidateQueries({ queryKey: ["admin", "memberships"] });
    },
    onError: (err: any) => toast.error(err?.message || "Failed to revoke membership."),
  });

  const accountStatusMutation = useMutation({
    mutationFn: (data: { userId: string; status: "active" | "suspended"; reason?: string }) =>
      updateCustomerMembershipAccountStatus(data.userId, data.status, data.reason),
    onSuccess: (res) => {
      toast.success(
        res.newStatus === "active"
          ? "Customer account activated successfully."
          : "Customer account deactivated & active session locked."
      );
      queryClient.invalidateQueries({ queryKey: ["admin", "memberships"] });
      queryClient.invalidateQueries({ queryKey: ["admin", "customers"] });
    },
    onError: (err: any) => toast.error(err?.message || "Failed to update account status."),
  });

  const handleOpenCreate = () => {
    setEditingPlanId(null);
    setPlanForm({
      name: "",
      tagline: "",
      monthlyPrice: 199,
      quarterlyPrice: 549,
      yearlyPrice: 1990,
      validityDays: 30,
      yearlyValidityDays: 365,
      popular: false,
      status: "Active",
      badge: "",
      color: "emerald",
      order: plans.length + 1,
      discountPercent: 15,
      cashbackPercent: 5,
      freeDeliveryMinOrder: 99,
      freePickup: true,
      priorityProcessing: true,
      surgeWaiver: false,
      supportTier: "Priority Support",
      monthlyOrderLimit: 15,
      freeExpressCount: 3,
      description: "",
      benefits: BENEFIT_TEMPLATES.slice(0, 4),
    });
    setPlanModalOpen(true);
  };

  const handleOpenEdit = (plan: MembershipPlan) => {
    setEditingPlanId(plan.id);
    setPlanForm({
      id: plan.id,
      name: plan.name,
      tagline: plan.tagline,
      monthlyPrice: plan.monthlyPrice,
      quarterlyPrice: plan.quarterlyPrice || Math.round(plan.monthlyPrice * 2.8),
      yearlyPrice: plan.yearlyPrice,
      validityDays: plan.validityDays,
      yearlyValidityDays: plan.yearlyValidityDays,
      popular: plan.popular,
      status: plan.status as any,
      badge: plan.badge,
      color: plan.color,
      order: plan.order,
      discountPercent: plan.discountPercent,
      cashbackPercent: plan.cashbackPercent || 0,
      freeDeliveryMinOrder: plan.freeDeliveryMinOrder,
      freePickup: plan.freePickup,
      priorityProcessing: plan.priorityProcessing,
      surgeWaiver: Boolean(plan.surgeWaiver),
      supportTier: plan.supportTier,
      monthlyOrderLimit: plan.monthlyOrderLimit || 0,
      freeExpressCount: plan.freeExpressCount || 0,
      description: plan.description || "",
      benefits: plan.benefits || [],
    });
    setPlanModalOpen(true);
  };

  const handleExportTransactionsCSV = () => {
    exportCsvData(
      `membership_transactions_${new Date().toISOString().slice(0, 10)}.csv`,
      transactions.map((t) => ({
        TransactionID: t.id,
        UserID: (t as any).userId || "",
        Plan: t.planName,
        EventType: t.type,
        Cycle: t.billingCycle,
        AmountINR: t.amount,
        Status: t.paymentStatus,
        Reference: t.paymentReference || "",
        Date: t.subscribedAt || "",
      }))
    );
    toast.success("Transactions CSV exported.");
  };

  const hasSubFilter = Boolean(searchQuery) || statusFilter !== "all" || tierFilter !== "all";

  return (
    <AdminShell title="Memberships">
      <div className="space-y-4 pb-16">
        <PageHeaderBar
          eyebrow="SUBSCRIPTIONS & RETENTION"
          title="Memberships (Quick+)"
          dateLabel={`${stats?.activeMembers || 0} active VIP members · MRR ₹${(stats?.monthlyRecurringRevenue || 0).toLocaleString("en-IN")}`}
          actions={
            <>
              <button
                type="button"
                onClick={() => queryClient.invalidateQueries({ queryKey: ["admin", "memberships"] })}
                className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[#d5d7da] bg-white px-3 text-xs font-medium text-[#171717] hover:bg-[#fafafa] cursor-pointer"
              >
                <RefreshCw className={`size-3.5 ${plansQuery.isRefetching ? "animate-spin text-[#286cf0]" : "text-[#717680]"}`} />
                <span>Refresh</span>
              </button>
              <button
                type="button"
                onClick={handleExportTransactionsCSV}
                className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[#d5d7da] bg-white px-3 text-xs font-medium text-[#171717] hover:bg-[#fafafa] cursor-pointer"
              >
                <Download className="size-3.5 text-[#05ac5f]" />
                <span>Export Ledger</span>
              </button>
              {allowPay && (
                <button
                  type="button"
                  onClick={() => {
                    setGrantForm({
                      userId: "",
                      planId: plans[0]?.id || "gold",
                      cycle: "monthly",
                      days: 30,
                      reason: "Promotional VIP Membership Grant",
                      mode: "grant",
                    });
                    setGrantModalOpen(true);
                  }}
                  className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[#d5d7da] bg-white px-3 text-xs font-medium text-[#171717] hover:bg-[#fafafa] cursor-pointer"
                >
                  <UserPlus className="size-3.5 text-[#05ac5f]" />
                  <span>Grant VIP</span>
                </button>
              )}
              {allowEdit && (
                <button
                  type="button"
                  onClick={handleOpenCreate}
                  className="inline-flex h-8 items-center gap-1.5 rounded-md bg-[#286cf0] px-3 text-xs font-medium text-white hover:bg-[#1e5cd4] cursor-pointer"
                >
                  <Plus className="size-3.5" />
                  <span>Create Tier</span>
                </button>
              )}
            </>
          }
        />

        {/* 6 Tappable Eyris KPIs */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-6">
          <TappableKpiTile
            label="Active VIP Members"
            value={<AnimatedCounter value={Number(stats?.activeMembers || 0)} format="number" />}
            subtext={`${stats?.totalSubscribers || 0} lifetime`}
            icon={<Users className="size-4 text-[#286cf0]" />}
            tone="primary"
            active={activeTab === "subscribers"}
            onClick={() => setActiveTab("subscribers")}
          />
          <TappableKpiTile
            label="Monthly Recurring (MRR)"
            value={<AnimatedCounter value={Number(stats?.monthlyRecurringRevenue || 0)} format="inr" />}
            subtext="Current monthly run"
            icon={<TrendingUp className="size-4 text-[#05ac5f]" />}
            onClick={() => setActiveTab("transactions")}
          />
          <TappableKpiTile
            label="Annual Run Rate (ARR)"
            value={<AnimatedCounter value={Number(stats?.annualRunRate || 0)} format="inr" />}
            subtext="12-month projection"
            icon={<Coins className="size-4 text-[#286cf0]" />}
            onClick={() => setActiveTab("transactions")}
          />
          <TappableKpiTile
            label="Member Savings"
            value={<AnimatedCounter value={Number(stats?.totalSavingsGiven || 0)} format="inr" />}
            subtext="Perks disbursed"
            icon={<Percent className="size-4 text-[#05ac5f]" />}
            onClick={() => setActiveTab("plans")}
          />
          <TappableKpiTile
            label="VIP Orders Placed"
            value={<AnimatedCounter value={Number(stats?.memberOrdersCount || 0)} format="number" />}
            subtext="Via VIP pass"
            icon={<Package className="size-4 text-[#286cf0]" />}
            onClick={() => setActiveTab("subscribers")}
          />
          <TappableKpiTile
            label="Renewals Due Soon"
            value={<AnimatedCounter value={Number(stats?.expiringSoonCount || 0)} format="number" />}
            subtext={`Top tier: ${stats?.topPlanName || "Gold"}`}
            icon={<Crown className="size-4 text-[#f59e0b]" />}
            tone={(stats?.expiringSoonCount || 0) > 0 ? "warning" : "default"}
            onClick={() => setActiveTab("subscribers")}
          />
        </div>

        {/* Clean Tab Switcher */}
        <div className="flex flex-wrap items-center gap-1 rounded-lg border border-[#e5e5e5] bg-white p-1.5">
          {(
            [
              { id: "plans", label: `Membership Tiers (${plans.length})`, icon: Crown },
              { id: "subscribers", label: `Subscribers (${subscribersQuery.data?.total || subscribers.length})`, icon: Users },
              { id: "transactions", label: `Billing Ledger (${transactionsQuery.data?.total || transactions.length})`, icon: Coins },
            ] as const
          ).map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setActiveTab(t.id)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer ${
                  activeTab === t.id ? "bg-[#eff4ff] text-[#286cf0] font-semibold" : "text-[#717680] hover:text-[#171717] hover:bg-[#fafafa]"
                }`}
              >
                <Icon className="size-3.5" />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>

        {/* TAB 1: PLANS */}
        {activeTab === "plans" && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
              {plans.map((plan) => {
                const isActive = plan.status === "Active";
                return (
                  <div
                    key={plan.id}
                    className={`flex flex-col justify-between rounded-lg border bg-white p-4 ${
                      plan.popular ? "border-[#286cf0]" : "border-[#e5e5e5]"
                    }`}
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5">
                          <span
                            className={`inline-flex items-center rounded px-2 py-0.5 text-[10px] font-semibold uppercase border ${
                              isActive ? "bg-[#ecfdf3] text-[#027a48] border-[#abefc6]" : "bg-[#fafafa] text-[#717680] border-[#e5e5e5]"
                            }`}
                          >
                            {plan.status}
                          </span>
                          {plan.badge && (
                            <span className="rounded px-2 py-0.5 text-[10px] font-semibold uppercase bg-[#eff4ff] text-[#286cf0] border border-[#d5e3ff]">
                              {plan.badge}
                            </span>
                          )}
                        </div>

                        {allowEdit && (
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => handleOpenEdit(plan)}
                              className="inline-flex h-7 w-7 items-center justify-center rounded border border-[#e5e5e5] bg-white text-[#717680] hover:text-[#171717] cursor-pointer"
                            >
                              <Edit2 className="size-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setArchivePlanId(plan.id)}
                              className="inline-flex h-7 w-7 items-center justify-center rounded border border-[#fecdca] bg-[#fef3f2] text-[#b42318] cursor-pointer"
                            >
                              <Trash2 className="size-3.5" />
                            </button>
                          </div>
                        )}
                      </div>

                      <div className="mt-3">
                        <div className="flex items-center gap-2">
                          <div className="flex size-8 items-center justify-center rounded-md bg-[#eff4ff] text-[#286cf0]">
                            <Crown className="size-4" />
                          </div>
                          <div>
                            <h3 className="text-base font-semibold text-[#171717]">{plan.name}</h3>
                            <span className="text-[10px] font-mono text-[#717680] uppercase">{plan.id}</span>
                          </div>
                        </div>
                        <p className="mt-2 text-xs text-[#717680] min-h-[32px]">{plan.tagline || "VIP savings & priority queue"}</p>
                      </div>

                      <div className="mt-3 rounded-md bg-[#fafafa] p-3 border border-[#e5e5e5]">
                        <div className="flex items-baseline justify-between">
                          <div>
                            <span className="text-xl font-semibold text-[#171717] tabular-nums">₹{plan.monthlyPrice}</span>
                            <span className="text-xs text-[#717680]">/mo</span>
                          </div>
                          {plan.yearlyPrice > 0 && (
                            <span className="text-xs font-semibold text-[#171717] tabular-nums">₹{plan.yearlyPrice}/yr</span>
                          )}
                        </div>
                        {plan.yearlySavings > 0 && (
                          <div className="mt-1.5 inline-flex items-center gap-1 rounded bg-[#ecfdf3] px-2 py-0.5 text-[10px] font-semibold text-[#027a48]">
                            <Tag className="size-2.5" />
                            <span>Save ₹{plan.yearlySavings}/yr</span>
                          </div>
                        )}
                      </div>

                      <div className="mt-3 space-y-1.5 border-t border-[#f0f0f0] pt-3 text-xs">
                        <div className="grid grid-cols-2 gap-1.5">
                          <div className="flex items-center gap-1.5 text-[#171717]"><Percent className="size-3 text-[#05ac5f]" /> {plan.discountPercent}% Off</div>
                          <div className="flex items-center gap-1.5 text-[#171717]"><Truck className="size-3 text-[#05ac5f]" /> {plan.freeDeliveryMinOrder === 0 ? "Free Del" : `>₹${plan.freeDeliveryMinOrder}`}</div>
                          <div className="flex items-center gap-1.5 text-[#171717]"><Package className="size-3 text-[#286cf0]" /> {plan.freePickup ? "Free Pickup" : "Std Pickup"}</div>
                          <div className="flex items-center gap-1.5 text-[#171717]"><Zap className="size-3 text-[#f59e0b]" /> {plan.freeExpressCount || 0} Express</div>
                        </div>
                        {plan.surgeWaiver && (
                          <div className="flex items-center gap-1.5 text-[#286cf0] font-medium">
                            <ShieldCheck className="size-3" /> 100% Surge Waiver
                          </div>
                        )}
                        {plan.benefits?.slice(0, 3).map((b) => (
                          <div key={b.id} className="flex items-center gap-1.5 text-[11px] text-[#717680]">
                            <Check className="size-3 text-[#05ac5f] shrink-0" />
                            <span className="truncate">{b.title}</span>
                          </div>
                        ))}
                      </div>
                    </div>

                    <div className="mt-4 pt-3 border-t border-[#f0f0f0] flex items-center justify-between">
                      <span className="text-[11px] font-medium text-[#717680] tabular-nums">
                        {stats?.tierBreakdown?.[plan.name] || 0} active
                      </span>
                      <button
                        type="button"
                        disabled={!allowEdit}
                        onClick={() => handleOpenEdit(plan)}
                        className="h-7 rounded border border-[#d5d7da] bg-white px-2.5 text-[11px] font-medium text-[#171717] hover:bg-[#fafafa] disabled:opacity-40 cursor-pointer"
                      >
                        Configure
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            {tierDistributionData.length > 0 && (
              <PanelCard title="Active Subscribers by Tier" icon={<Award className="size-4 text-[#286cf0]" />}>
                <AdaptiveDistributionChart
                  data={tierDistributionData}
                  loading={statsQuery.isLoading}
                  mode="bar"
                  centerLabel="Members"
                  valueFormat="number"
                  heightClass="h-48"
                />
              </PanelCard>
            )}
          </div>
        )}

        {/* TAB 2: SUBSCRIBERS */}
        {activeTab === "subscribers" && (
          <div className="space-y-4">
            <ScopedFilterBar
              singleLine
              showReset={hasSubFilter}
              onReset={() => {
                setSearchQuery("");
                setStatusFilter("all");
                setTierFilter("all");
              }}
            >
              <div className="relative min-w-[220px] flex-1 max-w-sm">
                <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-[#717680]" />
                <input
                  placeholder="Search name, phone, email, ID..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="h-8 w-full rounded-md border border-[#d5d7da] bg-white pl-8 pr-3 text-xs"
                />
              </div>

              <Select value={statusFilter} onValueChange={setStatusFilter}>
                <SelectTrigger className="h-8 w-36 rounded-md bg-white text-xs border-[#d5d7da] shrink-0"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Status</SelectItem>
                  <SelectItem value="active">Active VIP</SelectItem>
                  <SelectItem value="expired">Expired VIP</SelectItem>
                  <SelectItem value="cancelled">Revoked / Cancelled</SelectItem>
                  <SelectItem value="none">No VIP Plan</SelectItem>
                </SelectContent>
              </Select>

              <Select value={tierFilter} onValueChange={setTierFilter}>
                <SelectTrigger className="h-8 w-36 rounded-md bg-white text-xs border-[#d5d7da] shrink-0"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Tiers</SelectItem>
                  {plans.map((p) => (
                    <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>

              <button
                type="button"
                onClick={() => setIncludeAllAccounts((v) => !v)}
                className={`inline-flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-xs font-medium shrink-0 cursor-pointer ${
                  includeAllAccounts
                    ? "border-[#abefc6] bg-[#ecfdf3] text-[#027a48]"
                    : "border-[#d5d7da] bg-white text-[#717680]"
                }`}
              >
                <Users className="size-3.5" />
                <span>{includeAllAccounts ? "All Customer Accounts" : "VIP Members Only"}</span>
              </button>
            </ScopedFilterBar>

            <PanelCard title={`Customer Accounts & VIP Directory (${subscribers.length})`} icon={<Users className="size-4 text-[#286cf0]" />}>
              <DataTable
                loading={subscribersQuery.isLoading}
                rows={subscribers}
                emptyMessage="No customer accounts found."
                columns={[
                  {
                    key: "customer",
                    label: "Customer",
                    render: (row: MembershipSubscriberItem) => (
                      <div>
                        <p className="font-semibold text-xs text-[#171717]">{row.userName}</p>
                        <p className="text-[11px] text-[#717680] font-mono">{row.userPhone || row.userEmail || row.userId}</p>
                        {row.city && <span className="text-[10px] font-medium text-[#286cf0]">{row.city}</span>}
                      </div>
                    ),
                  },
                  {
                    key: "plan",
                    label: "VIP Tier",
                    render: (row: MembershipSubscriberItem) => (
                      <div>
                        <span className="font-semibold text-xs text-[#171717] block">{row.planName}</span>
                        <span className="text-[10px] uppercase text-[#717680]">
                          {row.planId === "free" ? "Standard Account" : row.billingCycle}
                        </span>
                      </div>
                    ),
                  },
                  {
                    key: "validity",
                    label: "Validity",
                    render: (row: MembershipSubscriberItem) => (
                      <div className="text-xs">
                        {row.planId === "free" || row.status === "none" ? (
                          <span className="text-[11px] text-[#717680]">Not Subscribed</span>
                        ) : (
                          <>
                            <span className="text-[#171717] block">
                              {row.expiresAt ? new Date(row.expiresAt).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "—"}
                            </span>
                            <span className={`text-[10px] font-semibold ${row.status === "active" ? "text-[#05ac5f]" : "text-[#eb4137]"}`}>
                              {row.status === "active" ? `${row.remainingDays}d left` : row.status}
                            </span>
                          </>
                        )}
                      </div>
                    ),
                  },
                  {
                    key: "orders",
                    label: "Orders & Savings",
                    render: (row: MembershipSubscriberItem) => (
                      <div className="text-xs tabular-nums">
                        <span className="font-medium text-[#171717] block">{row.totalOrders || 0} orders</span>
                        <span className="text-[11px] text-[#05ac5f] font-semibold">₹{(row.totalSaved || 0).toFixed(0)} saved</span>
                      </div>
                    ),
                  },
                  {
                    key: "status",
                    label: "VIP · Account Status",
                    render: (row: MembershipSubscriberItem) => {
                      const acctActive = (row.accountStatus || "active") === "active";
                      return (
                        <div className="flex flex-col gap-1 items-start">
                          <span
                            className={`inline-flex px-2 py-0.5 rounded-full text-[10px] font-semibold border uppercase ${
                              row.status === "active" ? "bg-[#ecfdf3] text-[#027a48] border-[#abefc6]" : "bg-[#fafafa] text-[#717680] border-[#e5e5e5]"
                            }`}
                          >
                            VIP: {row.status === "none" ? "NONE" : row.status}
                          </span>
                          <span
                            className={`inline-flex px-2 py-0.5 rounded-full text-[10px] font-semibold border uppercase ${
                              acctActive ? "bg-[#eff4ff] text-[#286cf0] border-[#d5e3ff]" : "bg-[#fef3f2] text-[#b42318] border-[#fecdca]"
                            }`}
                          >
                            ACCT: {row.accountStatus || "active"}
                          </span>
                        </div>
                      );
                    },
                  },
                  {
                    key: "actions",
                    label: "Actions",
                    render: (row: MembershipSubscriberItem) => {
                      const isVipActive = row.status === "active";
                      const isAcctActive = (row.accountStatus || "active") === "active";
                      return (
                        <div className="flex flex-wrap items-center justify-end gap-1.5">
                          <button
                            type="button"
                            disabled={!allowPay}
                            onClick={() => {
                              setGrantForm({
                                userId: row.userId,
                                userName: row.userName,
                                planId: row.planId !== "free" ? row.planId : plans[0]?.id || "gold",
                                cycle: (row.billingCycle as any) === "yearly" ? "yearly" : "monthly",
                                days: 30,
                                reason: isVipActive ? "Admin Plan Extension (+30d)" : "Admin VIP Activation",
                                mode: isVipActive ? "extend" : "grant",
                              });
                              setGrantModalOpen(true);
                            }}
                            className="h-7 rounded border border-[#d5d7da] bg-white px-2 text-[11px] font-medium text-[#171717] hover:bg-[#fafafa] disabled:opacity-40 cursor-pointer"
                          >
                            {isVipActive ? "Extend" : "Activate VIP"}
                          </button>
                          {isVipActive && (
                            <button
                              type="button"
                              disabled={!allowPay}
                              onClick={() => setRevokeTarget({ userId: row.userId, userName: row.userName })}
                              className="h-7 rounded border border-[#fecdca] bg-[#fef3f2] px-2 text-[11px] font-medium text-[#b42318] disabled:opacity-40 cursor-pointer"
                            >
                              Revoke
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={!allowEdit || accountStatusMutation.isPending}
                            onClick={() =>
                              accountStatusMutation.mutate({
                                userId: row.userId,
                                status: isAcctActive ? "suspended" : "active",
                                reason: isAcctActive
                                  ? "Account deactivated by Admin from Memberships Hub"
                                  : "Account reactivated by Admin from Memberships Hub",
                              })
                            }
                            title={isAcctActive ? "Deactivate customer account" : "Activate customer account"}
                            className={`inline-flex h-7 items-center gap-1 rounded border px-2 text-[11px] font-medium disabled:opacity-40 cursor-pointer ${
                              isAcctActive
                                ? "border-[#fecdca] bg-white text-[#b42318] hover:bg-[#fef3f2]"
                                : "border-[#abefc6] bg-[#ecfdf3] text-[#027a48] hover:bg-[#d1fadf]"
                            }`}
                          >
                            <Power className="size-3" />
                            <span>{isAcctActive ? "Deactivate" : "Activate"}</span>
                          </button>
                        </div>
                      );
                    },
                  },
                ]}
              />
            </PanelCard>
          </div>
        )}

        {/* TAB 3: BILLING LEDGER */}
        {activeTab === "transactions" && (
          <PanelCard title={`Billing Ledger (${transactions.length})`} icon={<Coins className="size-4 text-[#286cf0]" />}>
            <DataTable
              loading={transactionsQuery.isLoading}
              rows={transactions}
              emptyMessage="No subscription billing transactions recorded yet."
              columns={[
                {
                  key: "id",
                  label: "Transaction",
                  render: (row: any) => (
                    <div>
                      <span className="font-mono text-xs font-semibold text-[#171717]">{row.id}</span>
                      {row.paymentReference && <p className="text-[11px] text-[#717680] truncate max-w-[180px]">{row.paymentReference}</p>}
                    </div>
                  ),
                },
                {
                  key: "plan",
                  label: "Tier & Event",
                  render: (row: any) => (
                    <div>
                      <span className="font-semibold text-xs text-[#171717] block">{row.planName}</span>
                      <span className="text-[10px] font-semibold uppercase text-[#286cf0]">{row.type}</span>
                    </div>
                  ),
                },
                { key: "billingCycle", label: "Cycle", render: (row: any) => <span className="text-xs capitalize text-[#717680]">{row.billingCycle}</span> },
                { key: "amount", label: "Amount", render: (row: any) => <span className="text-xs font-semibold tabular-nums">{row.amount === 0 ? "Free Grant" : `₹${row.amount}`}</span> },
                {
                  key: "paymentStatus",
                  label: "Status",
                  render: (row: any) => {
                    const ok = row.paymentStatus === "paid" || row.paymentStatus === "free";
                    return (
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase border ${ok ? "bg-[#ecfdf3] text-[#027a48] border-[#abefc6]" : "bg-[#fef3f2] text-[#b42318] border-[#fecdca]"}`}>
                        {row.paymentStatus}
                      </span>
                    );
                  },
                },
                { key: "date", label: "Date", render: (row: any) => <span className="text-xs text-[#717680]">{row.subscribedAt ? new Date(row.subscribedAt).toLocaleString("en-IN") : "—"}</span> },
              ]}
            />
          </PanelCard>
        )}
      </div>

      <MembershipPlanModal
        open={planModalOpen}
        editingPlanId={editingPlanId}
        planForm={planForm}
        setPlanForm={setPlanForm}
        isPending={savePlanMutation.isPending}
        onClose={() => setPlanModalOpen(false)}
        onSave={() => savePlanMutation.mutate(planForm)}
      />

      <GrantMembershipModal
        open={grantModalOpen}
        plans={plans}
        accounts={allAccountsQuery.data?.items || subscribers}
        grantForm={grantForm}
        setGrantForm={setGrantForm}
        isPending={grantMutation.isPending}
        onClose={() => setGrantModalOpen(false)}
        onConfirm={(data) => grantMutation.mutate(data)}
      />

      <RevokeMembershipDialog
        target={revokeTarget}
        isPending={revokeMutation.isPending}
        onClose={() => setRevokeTarget(null)}
        onConfirm={(userId, reason) => revokeMutation.mutate({ userId, reason })}
      />

      {archivePlanId && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-sm rounded-lg border border-[#e5e5e5] bg-white p-5 space-y-4">
            <div>
              <h4 className="text-sm font-semibold text-[#171717]">Archive Membership Tier?</h4>
              <p className="text-xs text-[#717680] mt-1">Existing active members keep access until expiry.</p>
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setArchivePlanId(null)} className="h-8 rounded-md border border-[#d5d7da] bg-white px-3 text-xs font-medium text-[#171717] cursor-pointer">
                Cancel
              </button>
              <button
                type="button"
                disabled={deletePlanMutation.isPending}
                onClick={() => deletePlanMutation.mutate(archivePlanId)}
                className="h-8 rounded-md bg-[#eb4137] px-3 text-xs font-medium text-white cursor-pointer"
              >
                {deletePlanMutation.isPending ? "Archiving..." : "Archive"}
              </button>
            </div>
          </div>
        </div>
      )}
    </AdminShell>
  );
}
