import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Bike,
  Check,
  CheckCircle2,
  Clock,
  Download,
  Edit2,
  Gift,
  IndianRupee,
  MapPin,
  Plus,
  RefreshCw,
  Search,
  Sliders,
  Store,
  Trash2,
  Users,
} from "lucide-react";
import { toast } from "sonner";

import { AdminShell } from "../components/AdminShell";
import { AdaptiveDistributionChart } from "../components/AdminCharts";
import {
  PageHeaderBar,
  PanelCard,
  ScopedFilterBar,
  TappableKpiTile,
} from "../components/layout/PagePrimitives";
import {
  DeleteReferralRuleDialog,
  ReferralRuleDialog,
  type ReferralRuleFormState,
} from "../components/referrals/ReferralRuleDialog";
import { AnimatedCounter } from "@/components/ui/AnimatedCounter";
import { exportCsvData } from "../lib/crm-pdf-export";
import { adminHead } from "../lib/head";
import { useStaffPermissions } from "../lib/rbac";
import { requireAdminSession } from "../lib/require-admin-session";
import {
  deleteMultiRoleReferralRule,
  fetchMultiRoleReferralOverview,
  performReferralLedgerAction,
  upsertMultiRoleReferralRule,
  type MultiRoleReferralRule,
  type MultiRoleType,
} from "../api/coupons";
import { fetchCities, type CityIntelligence } from "../api/cities";

export const Route = createFileRoute("/referrals")({
  beforeLoad: requireAdminSession,
  head: () =>
    adminHead(
      "Multi-Role Referral System",
      "Partner, customer, and rider referral rules and verified payout ledger"
    ),
  component: ReferralsPage,
});

export function ReferralsPage() {
  const queryClient = useQueryClient();
  const { allCities, allowedCities, canRead, canPay } = useStaffPermissions();
  const allowRead = canRead("referrals");
  const allowPay = canPay("referrals") || canPay("finance-engine");

  const [selectedRole, setSelectedRole] = useState<MultiRoleType | "all">("partner");
  const [selectedCity, setSelectedCity] = useState<string>("All Cities");
  const [selectedStatus, setSelectedStatus] = useState<string>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [isRuleModalOpen, setIsRuleModalOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<MultiRoleReferralRule | null>(null);

  const [ruleForm, setRuleForm] = useState<ReferralRuleFormState>({
    role: "partner",
    city: "All Cities",
    referrerReward: 500,
    targetOrdersCount: 10,
    minOrderValue: 199,
    headline: "Refer a Partner & Earn ₹500",
    subheadline: "Unlocked after referred partner completes 10 orders",
    enabled: true,
  });

  const { data: citiesList = [] } = useQuery<CityIntelligence[]>({
    queryKey: ["admin", "cities-list"],
    queryFn: fetchCities,
    staleTime: 5 * 60 * 1000,
    enabled: allowRead,
  });

  const allowedCitySet = useMemo(
    () => new Set(allowedCities.map((c) => c.trim().toLowerCase())),
    [allowedCities]
  );

  const availableCities = useMemo(() => {
    const list: string[] = [];
    if (allCities || allowedCitySet.size === 0) {
      list.push("All Cities");
    }
    citiesList.forEach((c) => {
      const name = c.city || c.name;
      if (!name) return;
      if (!allCities && allowedCitySet.size > 0 && !allowedCitySet.has(name.trim().toLowerCase())) return;
      if (!list.includes(name)) list.push(name);
    });
    if (allCities) {
      ["Delhi NCR", "Mumbai", "Bengaluru", "Hyderabad", "Pune"].forEach((d) => {
        if (!list.includes(d)) list.push(d);
      });
    }
    return list.length ? list : ["All Cities"];
  }, [citiesList, allCities, allowedCitySet]);

  const { data: overview, isLoading, isFetching, refetch } = useQuery({
    queryKey: ["admin", "multi-role-referral-overview", selectedRole, selectedCity, selectedStatus],
    queryFn: () =>
      fetchMultiRoleReferralOverview({
        ...(selectedRole !== "all" ? { role: selectedRole } : {}),
        ...(selectedCity !== "All Cities" ? { city: selectedCity } : {}),
        ...(selectedStatus !== "all" ? { status: selectedStatus } : {}),
      }),
    enabled: allowRead,
  });

  const rules = overview?.rules ?? [];
  const ledger = overview?.ledger ?? [];
  const stats = overview?.stats;

  const upsertRuleMutation = useMutation({
    mutationFn: (payload: Partial<MultiRoleReferralRule>) => upsertMultiRoleReferralRule(payload),
    onSuccess: (saved) => {
      toast.success(`Referral rule saved for ${saved.role.toUpperCase()} (${saved.city}).`);
      setIsRuleModalOpen(false);
      void queryClient.invalidateQueries({ queryKey: ["admin", "multi-role-referral-overview"] });
    },
    onError: (err: any) => toast.error(err?.message || "Failed to save referral rule."),
  });

  const deleteRuleMutation = useMutation({
    mutationFn: (ruleId: string) => deleteMultiRoleReferralRule(ruleId),
    onSuccess: () => {
      toast.success("Referral rule deleted.");
      setDeleteTarget(null);
      void queryClient.invalidateQueries({ queryKey: ["admin", "multi-role-referral-overview"] });
    },
    onError: (err: any) => toast.error(err?.message || "Failed to delete referral rule."),
  });

  const ledgerActionMutation = useMutation({
    mutationFn: ({ ledgerId, action }: { ledgerId: string; action: "unlock" | "credit" | "cancel" }) =>
      performReferralLedgerAction(ledgerId, action),
    onSuccess: (res) => {
      toast.success(res.message || "Referral ledger updated.");
      void queryClient.invalidateQueries({ queryKey: ["admin", "multi-role-referral-overview"] });
    },
    onError: (err: any) => toast.error(err?.message || "Failed to update referral."),
  });

  const filteredLedger = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    if (!q) return ledger;
    return ledger.filter(
      (item) =>
        item.referrerName.toLowerCase().includes(q) ||
        item.referrerPhone.includes(q) ||
        item.refereeName.toLowerCase().includes(q) ||
        item.refereePhone.includes(q) ||
        item.code.toLowerCase().includes(q) ||
        item.city.toLowerCase().includes(q)
    );
  }, [ledger, searchQuery]);

  const roleChartData = useMemo(
    () => [
      { label: "Partner Invites", value: Number(stats?.totalPartnerInvites ?? 0) },
      { label: "Rider Invites", value: Number(stats?.totalRiderInvites ?? 0) },
      { label: "Customer Invites", value: Number(stats?.totalCustomerInvites ?? 0) },
    ],
    [stats]
  );

  const activeRuleForCurrentTab = useMemo(() => {
    if (selectedRole === "all") return null;
    const exact = rules.find((r) => r.role === selectedRole && r.city.toLowerCase() === selectedCity.toLowerCase());
    if (exact) return exact;
    return rules.find((r) => r.role === selectedRole && (r.city === "All Cities" || !r.city));
  }, [rules, selectedRole, selectedCity]);

  const openCreateRuleModal = (rolePreset?: MultiRoleType) => {
    const targetRole = rolePreset || (selectedRole === "all" ? "partner" : selectedRole);
    setRuleForm({
      role: targetRole,
      city: selectedCity === "All Cities" ? "All Cities" : selectedCity,
      referrerReward: targetRole === "partner" ? 500 : targetRole === "rider" ? 300 : 100,
      targetOrdersCount: targetRole === "partner" ? 10 : targetRole === "rider" ? 20 : 1,
      minOrderValue: 199,
      headline:
        targetRole === "partner"
          ? "Refer a Partner & Earn ₹500"
          : targetRole === "rider"
            ? "Refer a Captain & Earn ₹300"
            : "Invite Friends, Earn ₹100",
      subheadline:
        targetRole === "partner"
          ? "Unlocks after referred partner completes 10 orders."
          : targetRole === "rider"
            ? "Unlocks after referred rider completes 20 trips."
            : "Unlocks after friend completes their first order.",
      enabled: true,
    });
    setIsRuleModalOpen(true);
  };

  const openEditRuleModal = (rule: MultiRoleReferralRule) => {
    setRuleForm({
      id: rule.id,
      role: rule.role,
      city: rule.city,
      referrerReward: rule.referrerReward,
      targetOrdersCount: rule.targetOrdersCount,
      minOrderValue: rule.minOrderValue,
      headline: rule.headline || "",
      subheadline: rule.subheadline || "",
      enabled: rule.enabled,
    });
    setIsRuleModalOpen(true);
  };

  const handleSaveRule = (e: React.FormEvent) => {
    e.preventDefault();
    upsertRuleMutation.mutate({
      role: ruleForm.role,
      city: ruleForm.city,
      referrerReward: Number(ruleForm.referrerReward),
      targetOrdersCount: Number(ruleForm.targetOrdersCount),
      minOrderValue: Number(ruleForm.minOrderValue),
      headline: ruleForm.headline,
      subheadline: ruleForm.subheadline,
      enabled: ruleForm.enabled,
    });
  };

  const handleExportCsv = () => {
    exportCsvData(
      `quickpress_referrals_${selectedRole}_${new Date().toISOString().slice(0, 10)}.csv`,
      filteredLedger.map((r) => ({
        ReferralID: r.id,
        Role: r.refereeRole,
        City: r.city,
        Code: r.code,
        ReferrerName: r.referrerName,
        ReferrerPhone: r.referrerPhone,
        RefereeName: r.refereeName,
        RefereePhone: r.refereePhone,
        CompletedOrders: r.completedOrders,
        TargetOrders: r.targetOrders,
        RewardINR: r.rewardAmount,
        Status: r.status,
        CreatedAt: r.createdAt,
        SettlementCycleId: r.settlementCycleId || "",
      }))
    );
    toast.success("Referral ledger CSV exported.");
  };

  const unlockedTotal =
    Number(stats?.unlockedPartnerRewards ?? 0) +
    Number(stats?.unlockedRiderRewards ?? 0) +
    Number(stats?.unlockedCustomerRewards ?? 0);

  const hasFilters = selectedRole !== "all" || selectedCity !== "All Cities" || selectedStatus !== "all" || Boolean(searchQuery);

  return (
    <AdminShell title="Referral System">
      <div className="space-y-4 pb-16">
        <PageHeaderBar
          eyebrow="PARTNER, CAPTAIN & CUSTOMER GROWTH"
          title="Multi-Role Referral System"
          dateLabel={`${rules.length} active city rules · ₹${(stats?.totalDisbursedToSettlements ?? 0).toLocaleString("en-IN")} settled`}
          actions={
            <>
              <button
                type="button"
                onClick={() => refetch()}
                disabled={isFetching}
                className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[#d5d7da] bg-white px-3 text-xs font-medium text-[#171717] hover:bg-[#fafafa] cursor-pointer"
              >
                <RefreshCw className={`size-3.5 ${isFetching ? "animate-spin text-[#286cf0]" : "text-[#717680]"}`} />
                <span>Refresh</span>
              </button>
              <button
                type="button"
                onClick={handleExportCsv}
                className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[#d5d7da] bg-white px-3 text-xs font-medium text-[#171717] hover:bg-[#fafafa] cursor-pointer"
              >
                <Download className="size-3.5 text-[#05ac5f]" />
                <span>Export CSV</span>
              </button>
              {allowPay && (
                <button
                  type="button"
                  onClick={() => openCreateRuleModal()}
                  className="inline-flex h-8 items-center gap-1.5 rounded-md bg-[#286cf0] px-3 text-xs font-medium text-white hover:bg-[#1e5cd4] cursor-pointer"
                >
                  <Plus className="size-3.5" />
                  <span>Set Referral Rule</span>
                </button>
              )}
            </>
          }
        />

        {/* 6 Tappable Eyris KPI Tiles */}
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
          <TappableKpiTile
            label="Partner Referrals"
            value={<AnimatedCounter value={Number(stats?.totalPartnerInvites ?? 0)} format="number" suffix=" Stores" />}
            subtext={`${stats?.unlockedPartnerRewards ?? 0} unlocked`}
            icon={<Store className="size-4 text-[#286cf0]" />}
            tone="primary"
            active={selectedRole === "partner"}
            onClick={() => setSelectedRole("partner")}
          />
          <TappableKpiTile
            label="Rider Referrals"
            value={<AnimatedCounter value={Number(stats?.totalRiderInvites ?? 0)} format="number" suffix=" Riders" />}
            subtext={`${stats?.unlockedRiderRewards ?? 0} unlocked`}
            icon={<Bike className="size-4 text-[#05ac5f]" />}
            active={selectedRole === "rider"}
            onClick={() => setSelectedRole("rider")}
          />
          <TappableKpiTile
            label="Customer Referrals"
            value={<AnimatedCounter value={Number(stats?.totalCustomerInvites ?? 0)} format="number" suffix=" Users" />}
            subtext={`${stats?.unlockedCustomerRewards ?? 0} 1st orders`}
            icon={<Users className="size-4 text-[#286cf0]" />}
            active={selectedRole === "customer"}
            onClick={() => setSelectedRole("customer")}
          />
          <TappableKpiTile
            label="Unlocked Rewards"
            value={<AnimatedCounter value={unlockedTotal} format="number" />}
            subtext="Ready for disbursement"
            icon={<CheckCircle2 className="size-4 text-[#05ac5f]" />}
            active={selectedStatus === "unlocked"}
            onClick={() => setSelectedStatus("unlocked")}
          />
          <TappableKpiTile
            label="Settlement Disbursed"
            value={<AnimatedCounter value={Number(stats?.totalDisbursedToSettlements ?? 0)} format="inr" />}
            subtext="Credited to weekly payouts"
            icon={<IndianRupee className="size-4 text-[#05ac5f]" />}
            active={selectedStatus === "settled"}
            onClick={() => setSelectedStatus("settled")}
          />
          <TappableKpiTile
            label="Configured Rules"
            value={<AnimatedCounter value={rules.length} format="number" />}
            subtext={`${rules.filter((r) => r.enabled).length} enabled`}
            icon={<Gift className="size-4 text-[#286cf0]" />}
            onClick={() => setSelectedRole("all")}
          />
        </div>

        {/* Single-line Scoped Filter Bar */}
        <ScopedFilterBar
          singleLine
          showReset={hasFilters}
          onReset={() => {
            setSelectedRole("all");
            setSelectedCity(availableCities[0] || "All Cities");
            setSelectedStatus("all");
            setSearchQuery("");
          }}
        >
          <div className="flex items-center gap-1 rounded-md border border-[#e5e5e5] bg-[#fafafa] p-0.5 shrink-0">
            {(
              [
                { id: "partner", label: "Partner", icon: Store },
                { id: "rider", label: "Rider", icon: Bike },
                { id: "customer", label: "Customer", icon: Users },
                { id: "all", label: "All Roles", icon: Gift },
              ] as const
            ).map((r) => {
              const Icon = r.icon;
              return (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => setSelectedRole(r.id)}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded text-xs font-medium cursor-pointer ${selectedRole === r.id ? "bg-white text-[#286cf0] shadow-2xs border border-[#e5e5e5]" : "text-[#717680] hover:text-[#171717]"
                    }`}
                >
                  <Icon className="size-3.5" />
                  <span>{r.label}</span>
                </button>
              );
            })}
          </div>

          <div className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[#d5d7da] bg-white px-2.5 shrink-0">
            <MapPin className="size-3.5 text-[#717680]" />
            <select
              value={selectedCity}
              onChange={(e) => setSelectedCity(e.target.value)}
              className="bg-transparent text-xs font-medium text-[#171717] focus:outline-none cursor-pointer"
            >
              {availableCities.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </div>

          <div className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[#d5d7da] bg-white px-2.5 shrink-0">
            <Sliders className="size-3.5 text-[#717680]" />
            <select
              value={selectedStatus}
              onChange={(e) => setSelectedStatus(e.target.value)}
              className="bg-transparent text-xs font-medium text-[#171717] focus:outline-none cursor-pointer"
            >
              <option value="all">All Status</option>
              <option value="pending_milestone">Pending Milestone</option>
              <option value="unlocked">Unlocked</option>
              <option value="claimed_to_cycle">In Weekly Cycle</option>
              <option value="settled">Settled</option>
            </select>
          </div>

          <div className="relative ml-auto min-w-[200px]">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-[#717680]" />
            <input
              type="text"
              placeholder="Search name, phone, code..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="h-8 w-full rounded-md border border-[#d5d7da] bg-white pl-8 pr-3 text-xs"
            />
          </div>
        </ScopedFilterBar>

        {/* Active Rule Banner + Volume Chart */}
        <div className="grid gap-4 lg:grid-cols-3">
          {selectedRole !== "all" && (
            <div className="lg:col-span-2 rounded-lg border border-[#e5e5e5] bg-white p-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
              <div className="space-y-1.5">
                <div className="flex items-center gap-2">
                  <span className="inline-flex items-center rounded bg-[#286cf0] px-2 py-0.5 text-[11px] font-semibold text-white uppercase">
                    {selectedRole} Rule
                  </span>
                  <span className="inline-flex items-center rounded border border-[#e5e5e5] bg-[#fafafa] px-2 py-0.5 text-[11px] font-medium text-[#171717]">
                    {activeRuleForCurrentTab?.city || selectedCity}
                  </span>
                  {activeRuleForCurrentTab?.enabled === false && (
                    <span className="inline-flex items-center rounded bg-[#fef3f2] border border-[#fecdca] px-2 py-0.5 text-[11px] font-medium text-[#b42318]">
                      Inactive
                    </span>
                  )}
                </div>
                <div className="text-sm font-semibold text-[#171717]">
                  {activeRuleForCurrentTab?.headline || `Refer a ${selectedRole} & Earn ₹${activeRuleForCurrentTab?.referrerReward ?? 500}`}
                </div>
                <div className="text-xs text-[#717680]">
                  Reward <strong className="text-[#171717]">₹{activeRuleForCurrentTab?.referrerReward ?? 500}</strong> unlocks after{" "}
                  <strong className="text-[#171717]">{activeRuleForCurrentTab?.targetOrdersCount ?? 10} delivered orders</strong>.
                </div>
              </div>

              {allowPay && (
                activeRuleForCurrentTab ? (
                  <button
                    type="button"
                    onClick={() => openEditRuleModal(activeRuleForCurrentTab)}
                    className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[#d5d7da] bg-white px-3 text-xs font-medium text-[#171717] hover:bg-[#fafafa] cursor-pointer shrink-0"
                  >
                    <Edit2 className="size-3.5" />
                    <span>Edit Rule</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => openCreateRuleModal(selectedRole as MultiRoleType)}
                    className="inline-flex h-8 items-center gap-1.5 rounded-md bg-[#286cf0] px-3 text-xs font-medium text-white hover:bg-[#1e5cd4] cursor-pointer shrink-0"
                  >
                    <Plus className="size-3.5" />
                    <span>Configure {selectedCity}</span>
                  </button>
                )
              )}
            </div>
          )}

          <div className={selectedRole === "all" ? "lg:col-span-3" : ""}>
            <PanelCard title="Invites by Role" icon={<Gift className="size-4 text-[#286cf0]" />}>
              <AdaptiveDistributionChart
                data={roleChartData}
                loading={isLoading}
                mode="bar"
                centerLabel="Invites"
                valueFormat="number"
                heightClass="h-40"
              />
            </PanelCard>
          </div>
        </div>

        {/* Milestone Ledger */}
        <PanelCard title={`Referral Milestone Ledger (${filteredLedger.length})`} icon={<CheckCircle2 className="size-4 text-[#05ac5f]" />}>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="bg-[#fafafa] border-b border-[#e5e5e5] text-[#717680] font-semibold uppercase text-[10px]">
                  <th className="py-2.5 px-3">Referrer</th>
                  <th className="py-2.5 px-3">Referee</th>
                  <th className="py-2.5 px-3">City</th>
                  <th className="py-2.5 px-3">Code</th>
                  <th className="py-2.5 px-3">Progress</th>
                  <th className="py-2.5 px-3">Reward</th>
                  <th className="py-2.5 px-3">Status</th>
                  <th className="py-2.5 px-3">Date</th>
                  <th className="py-2.5 px-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#f0f0f0]">
                {isLoading ? (
                  <tr>
                    <td colSpan={9} className="py-10 text-center text-[#717680]">Loading referral records...</td>
                  </tr>
                ) : filteredLedger.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="py-10 text-center text-[#717680]">No referral records match current filters.</td>
                  </tr>
                ) : (
                  filteredLedger.map((item) => {
                    const pct = Math.min(100, Math.round((item.completedOrders / (item.targetOrders || 1)) * 100));
                    return (
                      <tr key={item.id} className="hover:bg-[#fafafa]">
                        <td className="py-2.5 px-3">
                          <div className="font-semibold text-[#171717]">{item.referrerName}</div>
                          <div className="text-[11px] text-[#717680]">{item.referrerPhone} · {item.referrerRole}</div>
                        </td>
                        <td className="py-2.5 px-3">
                          <div className="font-semibold text-[#171717]">{item.refereeName}</div>
                          <div className="text-[11px] text-[#717680]">{item.refereePhone} · {item.refereeRole}</div>
                        </td>
                        <td className="py-2.5 px-3 text-[#717680]">{item.city || "All Cities"}</td>
                        <td className="py-2.5 px-3">
                          <code className="rounded bg-[#fafafa] px-2 py-0.5 font-mono font-semibold text-[#171717] border border-[#e5e5e5]">
                            {item.code}
                          </code>
                        </td>
                        <td className="py-2.5 px-3 min-w-[150px]">
                          <div className="flex justify-between text-[11px] text-[#717680] mb-1 tabular-nums">
                            <span>{item.completedOrders}/{item.targetOrders} orders</span>
                            <span className="font-semibold text-[#171717]">{pct}%</span>
                          </div>
                          <div className="w-full bg-[#f0f0f0] h-1.5 rounded-full overflow-hidden">
                            <div
                              className={`h-full rounded-full ${pct === 100 ? "bg-[#05ac5f]" : "bg-[#286cf0]"}`}
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </td>
                        <td className="py-2.5 px-3 font-semibold text-[#171717] tabular-nums">
                          ₹{item.rewardAmount.toLocaleString("en-IN")}
                        </td>
                        <td className="py-2.5 px-3">
                          {item.status === "claimed_to_cycle" ? (
                            <span className="inline-flex items-center gap-1 rounded bg-[#eff4ff] px-2 py-0.5 text-[11px] font-medium text-[#286cf0]">
                              <Check className="size-3" /> Weekly Cycle
                            </span>
                          ) : item.status === "unlocked" ? (
                            <span className="inline-flex items-center gap-1 rounded bg-[#ecfdf3] border border-[#abefc6] px-2 py-0.5 text-[11px] font-medium text-[#027a48]">
                              <CheckCircle2 className="size-3" /> Unlocked
                            </span>
                          ) : item.status === "settled" ? (
                            <span className="inline-flex items-center gap-1 rounded bg-[#fafafa] border border-[#e5e5e5] px-2 py-0.5 text-[11px] font-medium text-[#171717]">
                              Settled
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 rounded bg-[#fffaeb] border border-[#fedf89] px-2 py-0.5 text-[11px] font-medium text-[#b54708]">
                              <Clock className="size-3" /> Pending
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-[11px] text-[#717680] whitespace-nowrap">
                          {item.createdAt ? new Date(item.createdAt).toLocaleDateString("en-IN", { day: "numeric", month: "short" }) : "—"}
                        </td>
                        <td className="py-2.5 px-3 text-right whitespace-nowrap">
                          {item.status === "pending_milestone" ? (
                            <button
                              type="button"
                              disabled={!allowPay || ledgerActionMutation.isPending}
                              onClick={() => ledgerActionMutation.mutate({ ledgerId: item.id, action: "unlock" })}
                              className="px-2.5 py-1 text-[11px] font-medium text-[#171717] bg-white border border-[#d5d7da] hover:bg-[#fafafa] rounded disabled:opacity-40 cursor-pointer"
                            >
                              Force Unlock
                            </button>
                          ) : item.status === "unlocked" ? (
                            <button
                              type="button"
                              disabled={!allowPay || ledgerActionMutation.isPending}
                              onClick={() => ledgerActionMutation.mutate({ ledgerId: item.id, action: "credit" })}
                              className="px-2.5 py-1 text-[11px] font-medium text-white bg-[#05ac5f] hover:bg-[#048a4c] rounded disabled:opacity-40 cursor-pointer"
                            >
                              Disburse
                            </button>
                          ) : (
                            <span className="text-[11px] font-medium text-[#027a48]">Settled</span>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </PanelCard>

        {/* Active City Rules Table */}
        <PanelCard
          title={`Configured City Referral Rules (${rules.length})`}
          icon={<Sliders className="size-4 text-[#286cf0]" />}
          actions={
            allowPay ? (
              <button
                type="button"
                onClick={() => openCreateRuleModal()}
                className="inline-flex h-7 items-center gap-1 rounded border border-[#d5d7da] bg-white px-2.5 text-[11px] font-medium text-[#171717] hover:bg-[#fafafa] cursor-pointer"
              >
                <Plus className="size-3" />
                <span>Add City Rule</span>
              </button>
            ) : null
          }
        >
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="bg-[#fafafa] border-b border-[#e5e5e5] text-[#717680] font-semibold uppercase text-[10px]">
                  <th className="py-2 px-3">Role</th>
                  <th className="py-2 px-3">City</th>
                  <th className="py-2 px-3">Reward</th>
                  <th className="py-2 px-3">Milestone</th>
                  <th className="py-2 px-3">Min Order</th>
                  <th className="py-2 px-3">Status</th>
                  <th className="py-2 px-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#f0f0f0]">
                {rules.map((r) => (
                  <tr key={r.id} className="hover:bg-[#fafafa]">
                    <td className="py-2 px-3 font-semibold text-[#171717] uppercase">{r.role}</td>
                    <td className="py-2 px-3 font-medium text-[#171717]">{r.city}</td>
                    <td className="py-2 px-3 font-semibold text-[#05ac5f] tabular-nums">₹{r.referrerReward}</td>
                    <td className="py-2 px-3 text-[#717680]">{r.targetOrdersCount} orders</td>
                    <td className="py-2 px-3 text-[#717680] tabular-nums">₹{r.minOrderValue}</td>
                    <td className="py-2 px-3">
                      <span
                        className={`inline-block text-[10px] font-semibold px-2 py-0.5 rounded border ${r.enabled ? "text-[#027a48] bg-[#ecfdf3] border-[#abefc6]" : "text-[#717680] bg-[#fafafa] border-[#e5e5e5]"
                          }`}
                      >
                        {r.enabled ? "Active" : "Disabled"}
                      </span>
                    </td>
                    <td className="py-2 px-3 text-right space-x-1">
                      <button
                        type="button"
                        disabled={!allowPay}
                        onClick={() => openEditRuleModal(r)}
                        className="inline-flex h-7 w-7 items-center justify-center rounded border border-[#e5e5e5] bg-white text-[#717680] hover:text-[#171717] disabled:opacity-40 cursor-pointer"
                      >
                        <Edit2 className="size-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={!allowPay}
                        onClick={() => setDeleteTarget(r)}
                        className="inline-flex h-7 w-7 items-center justify-center rounded border border-[#fecdca] bg-[#fef3f2] text-[#b42318] disabled:opacity-40 cursor-pointer"
                      >
                        <Trash2 className="size-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </PanelCard>
      </div>

      <ReferralRuleDialog
        open={isRuleModalOpen}
        ruleForm={ruleForm}
        setRuleForm={setRuleForm}
        availableCities={availableCities}
        isPending={upsertRuleMutation.isPending}
        onClose={() => setIsRuleModalOpen(false)}
        onSubmit={handleSaveRule}
      />

      <DeleteReferralRuleDialog
        rule={deleteTarget}
        isPending={deleteRuleMutation.isPending}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => deleteTarget && deleteRuleMutation.mutate(deleteTarget.id)}
      />
    </AdminShell>
  );
}
