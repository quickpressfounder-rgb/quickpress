import { useEffect, useMemo, useState } from "react";
import { createFileRoute, useNavigate, useRouterState } from "@tanstack/react-router";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  Ban,
  CheckCircle2,
  Crown,
  Download,
  ExternalLink,
  RefreshCw,
  Users,
} from "lucide-react";
import { toast } from "sonner";

import { AdminShell } from "../components/AdminShell";
import {
  AdaptiveDistributionChart,
  RevenueAreaChart,
} from "../components/AdminCharts";
import { StatusPill } from "../components/AdminUI";
import { PanelCard, TappableKpiTile } from "../components/layout/PagePrimitives";
import { AnimatedCounter } from "../components/ui/AnimatedCounter";
import { CustomersFilterToolbar } from "../components/customers/CustomersFilterToolbar";
import { CustomerStatusDialog } from "../components/customers/Customer360Dialogs";
import {
  activateCustomer,
  DEFAULT_CUSTOMERS_FILTERS,
  fetchCustomersCommand,
  type AdminCustomer,
  type CustomersFilters,
} from "../api/customers";
import { exportCsvData } from "../lib/crm-pdf-export";
import {
  CUSTOMERS_KPI_LIST,
  formatCustDateTime,
  type CustomersKpiKey,
} from "../lib/customers-kpis";
import { adminHead } from "../lib/head";
import { requireAdminSession } from "../lib/require-admin-session";

export const Route = createFileRoute("/customers/")({
  beforeLoad: requireAdminSession,
  ssr: false,
  head: () =>
    adminHead(
      "Customer Control Center",
      "Customer cohort intelligence, retention segments, spend governance and Customer 360°."
    ),
  component: CustomersCommandPage,
});

function CustomersCommandPage() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const rawSearch = useRouterState({
    select: (s) => (s.location.search || {}) as Record<string, any>,
  });

  // Backwards-compatible redirect for ?id=<customerId> links
  const legacyId = rawSearch["id"] ? String(rawSearch["id"]).trim() : "";
  useEffect(() => {
    if (legacyId) {
      void navigate({
        to: "/customers/$customerId" as any,
        params: { customerId: legacyId } as any,
        replace: true,
      });
    }
  }, [legacyId, navigate]);

  const filters: CustomersFilters = useMemo(
    () => ({
      ...DEFAULT_CUSTOMERS_FILTERS,
      timeframe: (rawSearch["timeframe"] as CustomersFilters["timeframe"]) || "all",
      dateFrom: (rawSearch["dateFrom"] as string) || "",
      dateTo: (rawSearch["dateTo"] as string) || "",
      segment: (rawSearch["segment"] as string) || "all",
      status: (rawSearch["status"] as string) || "all",
      city: (rawSearch["city"] as string) || "all",
      sortBy: (rawSearch["sortBy"] as CustomersFilters["sortBy"]) || "newest",
      q: (rawSearch["q"] as string) || "",
    }),
    [rawSearch]
  );

  const [debouncedQ, setDebouncedQ] = useState(filters.q);
  useEffect(() => {
    const t = setTimeout(() => setDebouncedQ(filters.q), 180);
    return () => clearTimeout(t);
  }, [filters.q]);

  const [distTab, setDistTab] = useState<"segment" | "city">("segment");
  const [distMode, setDistMode] = useState<"ring" | "bar">("ring");
  const [suspendTarget, setSuspendTarget] = useState<{
    id: string;
    name: string;
    mode: "suspend" | "block";
  } | null>(null);

  const updateFilters = (next: CustomersFilters) => {
    void navigate({
      to: "/customers/" as any,
      search: {
        timeframe: next.timeframe,
        dateFrom: next.dateFrom || undefined,
        dateTo: next.dateTo || undefined,
        segment: next.segment !== "all" ? next.segment : undefined,
        status: next.status !== "all" ? next.status : undefined,
        city: next.city !== "all" ? next.city : undefined,
        sortBy: next.sortBy !== "newest" ? next.sortBy : undefined,
        q: next.q.trim() || undefined,
      } as any,
    });
  };

  const openKpiPage = (kpiKey: CustomersKpiKey) => {
    void navigate({
      to: "/customers/kpi/$kpiKey" as any,
      params: { kpiKey } as any,
      search: {
        timeframe: filters.timeframe,
        dateFrom: filters.dateFrom || undefined,
        dateTo: filters.dateTo || undefined,
        segment: filters.segment !== "all" ? filters.segment : undefined,
        status: filters.status !== "all" ? filters.status : undefined,
        city: filters.city !== "all" ? filters.city : undefined,
        q: filters.q.trim() || undefined,
      } as any,
    });
  };

  const cmdQuery = useQuery({
    queryKey: ["admin", "customers", "command", { ...filters, q: debouncedQ }],
    queryFn: () => fetchCustomersCommand({ ...filters, q: debouncedQ }),
    placeholderData: keepPreviousData,
    staleTime: 15000,
    enabled: !legacyId,
  });

  const activateMut = useMutation({
    mutationFn: (id: string) => activateCustomer(id),
    onSuccess: () => {
      toast.success("Customer account activated");
      void qc.invalidateQueries({ queryKey: ["admin", "customers"] });
    },
    onError: (e: any) => toast.error(e?.message || "Failed to activate customer"),
  });

  const data = cmdQuery.data;
  const summary = data?.summary;
  const items: AdminCustomer[] = data?.items || [];
  const facets = data?.facets || { cities: [] };

  const revenueTrendData = useMemo(
    () =>
      (data?.charts?.dailySeries || []).map((d) => ({
        label: d.date.slice(5),
        value: Number(d.revenue || 0),
        secondary: Number(d.orders || 0),
      })),
    [data?.charts?.dailySeries]
  );

  const distChartData = useMemo(() => {
    if (distTab === "city") return data?.charts?.cityDistribution || [];
    return data?.charts?.segmentDistribution || [];
  }, [distTab, data?.charts]);

  const kpiCards = useMemo(() => {
    const s = summary;
    const vals: Record<CustomersKpiKey, { value: number; subtext: string }> = {
      total_customers: {
        value: Number(s?.totalCustomers || 0),
        subtext: `${s?.activeCount || 0} active · ${s?.allTimeTotal || 0} all-time`,
      },
      today_customers: {
        value: Number(s?.todayCount || 0),
        subtext: `Registered today (IST)`,
      },
      vip_customers: {
        value: Number(s?.vipCount || 0),
        subtext: `₹500+ spend or Quick+ member`,
      },
      repeat_customers: {
        value: Number(s?.repeatCount || 0),
        subtext: `${s?.repeatRate || 0}% retention rate`,
      },
      customer_gmv: {
        value: Number(s?.totalGmv || 0),
        subtext: `${s?.totalOrders || 0} orders · AOV ₹${Math.round(s?.aov || 0).toLocaleString("en-IN")}`,
      },
      blocked_suspended: {
        value: Number(s?.blockedOrSuspendedCount || 0),
        subtext: `${s?.suspendedCount || 0} suspended · ${s?.dormantCount || 0} dormant`,
      },
    };
    return CUSTOMERS_KPI_LIST.map((meta) => ({
      ...meta,
      ...(vals[meta.key] || { value: 0, subtext: "" }),
    }));
  }, [summary]);

  if (legacyId) {
    return (
      <AdminShell title="Opening Customer 360°">
        <div className="h-48 rounded-lg border border-[#e5e5e5] bg-white animate-pulse" />
      </AdminShell>
    );
  }

  return (
    <AdminShell title="Customer Control Center">
      <div className="space-y-5">
        {/* Compact Action Row */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs text-[#717680]">
            <Users className="size-4 text-[#286cf0]" />
            <span>
              <strong className="text-[#171717] font-semibold">
                {summary?.totalCustomers ?? items.length}
              </strong>{" "}
              matched customers · Click any KPI or row to inspect Customer 360°
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void cmdQuery.refetch()}
              disabled={cmdQuery.isFetching}
              className="inline-flex items-center gap-1.5 h-8 rounded-lg border border-[#d5d7da] bg-white px-3 text-xs font-medium text-[#171717] hover:bg-[#fafafa] cursor-pointer"
            >
              <RefreshCw className={`size-3.5 ${cmdQuery.isFetching ? "animate-spin" : ""}`} />
              <span>Refresh</span>
            </button>

            <button
              type="button"
              disabled={items.length === 0}
              onClick={() =>
                exportCsvData(
                  `quickpress_customers_${filters.timeframe}`,
                  items.map((c) => ({
                    id: c.id,
                    name: c.name,
                    phone: c.phone,
                    email: c.email,
                    city: c.city,
                    orders: c.orders,
                    completedOrders: c.completedOrders,
                    spend: c.spendRaw,
                    discountClaimed: c.discountClaimed || 0,
                    status: c.status,
                    joined: c.joined,
                  }))
                )
              }
              className="inline-flex items-center gap-1.5 h-8 rounded-lg bg-[#286cf0] px-3 text-xs font-medium text-white hover:bg-[#1e5bd8] disabled:opacity-50 cursor-pointer"
            >
              <Download className="size-3.5" />
              <span>Export CSV</span>
            </button>
          </div>
        </div>

        <CustomersFilterToolbar
          filters={filters}
          cities={facets.cities}
          onChange={updateFilters}
          onReset={() => updateFilters(DEFAULT_CUSTOMERS_FILTERS)}
        />

        {cmdQuery.isError ? (
          <div className="flex items-center gap-2 rounded-lg border border-[#eb4137]/30 bg-[#eb4137]/5 px-4 py-3 text-xs font-medium text-[#eb4137]">
            <AlertCircle className="size-4 shrink-0" />
            <span>Failed to load Customer Control Center metrics. Click Refresh to retry.</span>
          </div>
        ) : null}

        {/* 6 Tappable Cohort KPI Cards (Wallet/Loyalty live strictly inside Customer 360°) */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3.5">
          {kpiCards.map((k) => {
            const Icon = k.icon;
            return (
              <TappableKpiTile
                key={k.key}
                label={k.shortLabel}
                value={
                  <AnimatedCounter
                    value={k.value}
                    format={k.isCount ? "number" : "inr"}
                  />
                }
                subtext={k.subtext}
                icon={<Icon className="size-4" />}
                tone={
                  k.key === "customer_gmv"
                    ? "primary"
                    : k.key === "blocked_suspended" && k.value > 0
                    ? "danger"
                    : "default"
                }
                onClick={() => openKpiPage(k.key)}
              />
            );
          })}
        </div>

        {/* Analytics Charts Row */}
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
          <PanelCard
            title="Customer Order GMV & Volume Trend"
            className="xl:col-span-7"
          >
            <RevenueAreaChart
              data={revenueTrendData}
              loading={cmdQuery.isLoading && !data}
            />
          </PanelCard>

          <PanelCard
            title={
              distTab === "city" ? "Customers by City" : "Cohort Mix Distribution"
            }
            className="xl:col-span-5"
            actions={
              <div className="flex items-center gap-1.5">
                <div className="inline-flex rounded-lg border border-[#e5e5e5] bg-[#f5f5f5] p-0.5 text-[11px] font-medium">
                  <button
                    type="button"
                    onClick={() => setDistTab("segment")}
                    className={`rounded-md px-2 py-0.5 cursor-pointer ${
                      distTab === "segment" ? "bg-white text-[#171717]" : "text-[#717680]"
                    }`}
                  >
                    Cohorts
                  </button>
                  <button
                    type="button"
                    onClick={() => setDistTab("city")}
                    className={`rounded-md px-2 py-0.5 cursor-pointer ${
                      distTab === "city" ? "bg-white text-[#171717]" : "text-[#717680]"
                    }`}
                  >
                    Cities
                  </button>
                </div>

                <div className="inline-flex rounded-lg border border-[#e5e5e5] bg-[#f5f5f5] p-0.5 text-[11px] font-medium">
                  <button
                    type="button"
                    onClick={() => setDistMode("ring")}
                    className={`rounded-md px-2 py-0.5 cursor-pointer ${
                      distMode === "ring" ? "bg-white text-[#171717]" : "text-[#717680]"
                    }`}
                  >
                    Ring
                  </button>
                  <button
                    type="button"
                    onClick={() => setDistMode("bar")}
                    className={`rounded-md px-2 py-0.5 cursor-pointer ${
                      distMode === "bar" ? "bg-white text-[#171717]" : "text-[#717680]"
                    }`}
                  >
                    Bar
                  </button>
                </div>
              </div>
            }
          >
            <AdaptiveDistributionChart
              data={distChartData}
              loading={cmdQuery.isLoading && !data}
              mode={distMode}
              centerLabel="Customers"
              valueFormat="number"
            />
          </PanelCard>
        </div>

        {/* Quick Cohort Strip + Customer Directory Table (Wallet & Loyalty omitted cleanly) */}
        <PanelCard
          title={`Customer Directory (${items.length})`}
          actions={
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: "all", label: "All" },
                  { id: "today", label: "Today Signups" },
                  { id: "vip", label: "VIP & Quick+" },
                  { id: "repeat", label: "Repeat (2+)" },
                  { id: "high_spend", label: "High Spend" },
                  { id: "dormant", label: "Dormant" },
                ] as const
              ).map((pill) => {
                const active = filters.segment === pill.id && filters.status === "all";
                return (
                  <button
                    key={pill.id}
                    type="button"
                    onClick={() =>
                      updateFilters({ ...filters, segment: pill.id, status: "all" })
                    }
                    className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer ${
                      active
                        ? "bg-[#171717] text-white"
                        : "border border-[#e5e5e5] bg-white text-[#717680] hover:text-[#171717]"
                    }`}
                  >
                    {pill.label}
                  </button>
                );
              })}
              <button
                type="button"
                onClick={() =>
                  updateFilters({
                    ...filters,
                    segment: "all",
                    status: filters.status === "Blocked" ? "all" : "Blocked",
                  })
                }
                className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer ${
                  filters.status === "Blocked"
                    ? "bg-[#eb4137] text-white"
                    : "border border-[#e5e5e5] bg-white text-[#717680] hover:text-[#eb4137]"
                }`}
              >
                Blocked
              </button>
            </div>
          }
        >
          <div className="overflow-x-auto">
            <table className="table-default">
              <thead>
                <tr>
                  <th>Customer</th>
                  <th>Contact</th>
                  <th>City & Addresses</th>
                  <th>Orders</th>
                  <th>Lifetime Spend & Savings</th>
                  <th>Last Activity</th>
                  <th>Status</th>
                  <th className="text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {cmdQuery.isLoading && !data ? (
                  <tr>
                    <td colSpan={8} className="text-center py-8 text-xs text-[#717680]">
                      Loading customer records...
                    </td>
                  </tr>
                ) : items.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="text-center py-10 text-xs text-[#717680]">
                      No customers match your active cohort filters.
                    </td>
                  </tr>
                ) : (
                  items.map((c) => (
                    <tr key={c.id} className="group">
                      <td>
                        <div className="flex items-center gap-2.5">
                          {c.photo ? (
                            <img
                              src={c.photo}
                              alt={c.name}
                              className="size-8 rounded-full object-cover border border-[#e5e5e5] shrink-0"
                            />
                          ) : (
                            <div className="flex size-8 items-center justify-center rounded-full border border-[#e5e5e5] bg-[#fafafa] text-xs font-bold text-[#286cf0] shrink-0">
                              {c.name.charAt(0).toUpperCase()}
                            </div>
                          )}
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() =>
                                  void navigate({
                                    to: "/customers/$customerId" as any,
                                    params: { customerId: c.id } as any,
                                  })
                                }
                                className="font-semibold text-[#171717] hover:text-[#286cf0] truncate cursor-pointer text-left"
                              >
                                {c.name}
                              </button>
                              {c.isVip ? (
                                <Crown
                                  className="size-3.5 text-[#f59e0b] shrink-0"
                                  aria-label="VIP Customer"
                                />
                              ) : null}
                            </div>
                            <p className="font-mono text-[11px] text-[#717680] truncate">
                              {c.id}
                            </p>
                          </div>
                        </div>
                      </td>

                      <td>
                        <div className="text-xs font-medium text-[#171717]">{c.phone}</div>
                        <div className="text-[11px] text-[#717680] truncate max-w-[180px]">
                          {c.email}
                        </div>
                      </td>

                      <td>
                        <div className="text-xs font-medium text-[#171717]">
                          {c.city || "Unmapped"}
                        </div>
                        <div className="text-[11px] text-[#717680]">
                          {c.addressCount} saved addr
                        </div>
                      </td>

                      <td>
                        <div className="text-xs font-semibold tabular-nums text-[#171717]">
                          {c.orders} orders
                        </div>
                        <div className="text-[11px] text-[#717680]">
                          {c.completedOrders} delivered
                        </div>
                      </td>

                      <td>
                        <div className="text-xs font-semibold tabular-nums text-[#171717]">
                          {c.spend}
                        </div>
                        <div className="text-[11px] text-[#248b53]">
                          {c.discountClaimed && c.discountClaimed > 0
                            ? `Saved ₹${c.discountClaimed.toLocaleString("en-IN")}`
                            : "₹0 discount"}
                        </div>
                      </td>

                      <td>
                        <div className="text-xs text-[#171717]">
                          {c.lastOrder && c.lastOrder !== "—"
                            ? `Order ${c.lastOrder}`
                            : "No orders"}
                        </div>
                        <div className="text-[11px] text-[#717680]">
                          Seen {formatCustDateTime(c.lastLoginTimestamp || c.joined)}
                        </div>
                      </td>

                      <td>
                        <StatusPill status={c.status} />
                      </td>

                      <td className="text-right">
                        <div className="inline-flex items-center gap-1.5">
                          {c.status !== "Active" ? (
                            <button
                              type="button"
                              disabled={activateMut.isPending}
                              onClick={() => activateMut.mutate(c.id)}
                              title="Re-activate Account"
                              className="inline-flex items-center gap-1 h-7 rounded-md border border-[#248b53]/30 bg-[#248b53]/10 px-2 text-[11px] font-medium text-[#248b53] hover:bg-[#248b53]/20 cursor-pointer"
                            >
                              <CheckCircle2 className="size-3" />
                              <span>Activate</span>
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() =>
                                setSuspendTarget({
                                  id: c.id,
                                  name: c.name,
                                  mode: "suspend",
                                })
                              }
                              title="Suspend Customer"
                              className="inline-flex items-center gap-1 h-7 rounded-md border border-[#d5d7da] bg-white px-2 text-[11px] font-medium text-[#717680] hover:text-[#b45309] hover:border-[#f59e0b] cursor-pointer"
                            >
                              <Ban className="size-3" />
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() =>
                              void navigate({
                                to: "/customers/$customerId" as any,
                                params: { customerId: c.id } as any,
                              })
                            }
                            className="inline-flex items-center gap-1 h-7 rounded-md bg-[#286cf0] px-2.5 text-[11px] font-medium text-white hover:bg-[#1e5bd8] cursor-pointer"
                          >
                            <span>360°</span>
                            <ExternalLink className="size-3" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </PanelCard>
      </div>

      {suspendTarget ? (
        <CustomerStatusDialog
          open
          mode={suspendTarget.mode}
          customerId={suspendTarget.id}
          customerName={suspendTarget.name}
          onClose={() => setSuspendTarget(null)}
        />
      ) : null}
    </AdminShell>
  );
}
