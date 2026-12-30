import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  AlertCircle,
  AlertTriangle,
  Building2,
  Calendar,
  Check,
  CheckCircle2,
  Download,
  Eye,
  FileDown,
  FileText,
  IndianRupee,
  MapPin,
  MessageSquare,
  Plus,
  RefreshCw,
  Scale,
  Search,
  TrendingUp,
  Truck,
} from "lucide-react";
import { toast } from "sonner";

import { AdminShell } from "../components/AdminShell";
import { StatusPill } from "../components/AdminUI";
import { AdaptiveDistributionChart } from "../components/AdminCharts";
import {
  PageHeaderBar,
  PanelCard,
  ScopedFilterBar,
  TappableKpiTile,
} from "../components/layout/PagePrimitives";
import { B2BClientDossierModal } from "../components/b2b/B2BClientDossierModal";
import {
  AssignLogisticsModal,
  ContractConfigModal,
  GenerateInvoiceModal,
  NewClientModal,
  NewOrderModal,
  RecordPaymentModal,
  RecordWeighInModal,
  ScheduleTrialModal,
} from "../components/b2b/B2BDialogs";
import { AnimatedCounter } from "@/components/ui/AnimatedCounter";
import { exportCsvData } from "../lib/crm-pdf-export";
import { adminHead } from "../lib/head";
import { useStaffPermissions } from "../lib/rbac";
import { requireAdminSession } from "../lib/require-admin-session";
import {
  convertB2BLeadToContract,
  fetchB2BClients,
  fetchB2BInvoices,
  fetchB2BOrders,
  fetchB2BStats,
  getB2BInvoicePdfUrl,
  updateB2BOrderStatus,
  type B2BClient,
  type B2BInvoice,
  type B2BOrder,
} from "../api/b2b-admin-api";

export const Route = createFileRoute("/b2b")({
  beforeLoad: requireAdminSession,
  ssr: false,
  head: () =>
    adminHead("B2B Enterprise Operations", "Commercial laundry contracts, cargo orders and GST invoices."),
  component: B2BEnterprisePage,
  errorComponent: ({ error }) => {
    console.error("[QuickPress Admin B2B Error]", error);
    return (
      <AdminShell title="B2B Enterprise">
        <div className="mx-auto my-12 max-w-md rounded-2xl border border-[#DDE5ED] bg-white p-8 text-center shadow-sm">
          <div className="mx-auto mb-3 flex size-11 items-center justify-center rounded-xl border border-emerald-200 bg-emerald-50 text-sm font-extrabold text-[#048A4C]">
            QP
          </div>
          <h3 className="text-base font-bold text-[#0C0C0C]">Unable to load B2B Operations</h3>
          <p className="mt-1.5 text-sm text-[#4A5568]">
            A temporary issue interrupted loading this section. Reload to continue safely.
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="mt-5 inline-flex h-10 items-center rounded-xl bg-[#05AC5F] px-5 text-xs font-semibold text-white hover:bg-[#048A4C] cursor-pointer"
          >
            Reload View
          </button>
        </div>
      </AdminShell>
    );
  },
});

function formatCurrency(val: number): string {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  }).format(val || 0);
}

function B2BEnterprisePage() {
  const { allCities, allowedCities, canRead, canEdit, canPay } = useStaffPermissions();
  const allowEdit = canEdit("b2b");
  const allowPay = canPay("b2b") || canPay("finance-engine");

  const [activeTab, setActiveTab] = useState<"clients" | "orders" | "invoices" | "leads">("clients");
  const [searchQuery, setSearchQuery] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [clientView, setClientView] = useState<"cards" | "table">("cards");

  const [selectedClientForContract, setSelectedClientForContract] = useState<B2BClient | null>(null);
  const [isNewClientOpen, setIsNewClientOpen] = useState(false);
  const [isNewOrderOpen, setIsNewOrderOpen] = useState(false);
  const [selectedOrderForLogistics, setSelectedOrderForLogistics] = useState<B2BOrder | null>(null);
  const [selectedOrderForWeighIn, setSelectedOrderForWeighIn] = useState<B2BOrder | null>(null);
  const [selectedInvoiceForPayment, setSelectedInvoiceForPayment] = useState<B2BInvoice | null>(null);
  const [selectedLeadForTrial, setSelectedLeadForTrial] = useState<B2BClient | null>(null);
  const [selectedClientForInvoice, setSelectedClientForInvoice] = useState<B2BClient | null>(null);
  const [selectedClientForDossier, setSelectedClientForDossier] = useState<B2BClient | null>(null);

  const { data: stats, refetch: refetchStats } = useQuery({
    queryKey: ["b2b-admin-stats"],
    queryFn: fetchB2BStats,
    enabled: canRead("b2b"),
    refetchInterval: 30000,
  });

  const { data: clientsData, isLoading: clientsLoading, refetch: refetchClients } = useQuery({
    queryKey: ["b2b-admin-clients", searchQuery, categoryFilter, statusFilter],
    queryFn: () => fetchB2BClients({ query: searchQuery, category: categoryFilter, status: statusFilter }),
    enabled: canRead("b2b"),
  });

  const { data: ordersData, isLoading: ordersLoading, refetch: refetchOrders } = useQuery({
    queryKey: ["b2b-admin-orders", statusFilter],
    queryFn: () => fetchB2BOrders({ status: statusFilter }),
    enabled: canRead("b2b"),
  });

  const { data: invoicesData, isLoading: invoicesLoading, refetch: refetchInvoices } = useQuery({
    queryKey: ["b2b-admin-invoices", statusFilter],
    queryFn: () => fetchB2BInvoices({ status: statusFilter }),
    enabled: canRead("b2b"),
  });

  const allowedCitySet = useMemo(
    () => new Set(allowedCities.map((c) => c.trim().toLowerCase())),
    [allowedCities]
  );

  const clients = useMemo(() => {
    const raw = clientsData?.items || [];
    if (allCities || allowedCitySet.size === 0) return raw;
    return raw.filter((c) => !c.city || allowedCitySet.has(c.city.trim().toLowerCase()));
  }, [clientsData, allCities, allowedCitySet]);

  const orders = useMemo(() => {
    const raw = ordersData?.items || [];
    const q = searchQuery.trim().toLowerCase();
    return raw.filter((o) => {
      if (!q) return true;
      return (
        o.orderCode?.toLowerCase().includes(q) ||
        o.businessName?.toLowerCase().includes(q)
      );
    });
  }, [ordersData, searchQuery]);

  const invoices = useMemo(() => {
    const raw = invoicesData?.items || [];
    const q = searchQuery.trim().toLowerCase();
    return raw.filter((i) => {
      if (!q) return true;
      return (
        i.invoiceNumber?.toLowerCase().includes(q) ||
        i.businessName?.toLowerCase().includes(q) ||
        i.gstin?.toLowerCase().includes(q)
      );
    });
  }, [invoicesData, searchQuery]);

  const leads = useMemo(() => clients.filter((c) => c.status !== "CONTRACT_ACTIVE"), [clients]);
  const contractedClients = useMemo(
    () => clients.filter((c) => c.status === "CONTRACT_ACTIVE"),
    [clients]
  );

  const agingChartData = useMemo(
    () => [
      { label: "0-15d Current", value: Number(stats?.agingBuckets?.current_0_15 || 0) },
      { label: "16-30d Due Soon", value: Number(stats?.agingBuckets?.due_16_30 || 0) },
      { label: "31-60d Overdue", value: Number(stats?.agingBuckets?.overdue_31_60 || 0) },
      { label: ">60d Critical", value: Number(stats?.agingBuckets?.critical_60_plus || 0) },
    ],
    [stats]
  );

  const handleRefreshAll = () => {
    refetchStats();
    refetchClients();
    refetchOrders();
    refetchInvoices();
    toast.success("B2B Enterprise data refreshed.");
  };

  const handleExportCurrentTab = () => {
    if (activeTab === "clients" || activeTab === "leads") {
      const list = activeTab === "clients" ? contractedClients : leads;
      exportCsvData(`QuickPress_B2B_${activeTab}_${new Date().toISOString().slice(0, 10)}.csv`,
        list.map((c) => ({
          B2B_ID: c.b2bId,
          Business: c.businessName,
          Category: c.category,
          City: c.city,
          GSTIN: c.gstin || "",
          Contact: c.contactName,
          Phone: c.phone,
          BaseRatePerKg: c.contract?.baseRatePerKg || 32,
          CreditLimit: c.contract?.creditLimit || 0,
          CurrentBalance: c.currentBalance || 0,
          Status: c.status,
        }))
      );
    } else if (activeTab === "orders") {
      exportCsvData(`QuickPress_B2B_Orders_${new Date().toISOString().slice(0, 10)}.csv`,
        orders.map((o) => ({
          OrderCode: o.orderCode,
          Client: o.businessName,
          Status: o.status,
          EstimatedKg: o.estimatedKg,
          DoorstepKg: o.doorstepScaleKg || 0,
          HubNetKg: o.netKg || 0,
          VariancePct: o.variancePercent || 0,
          PickupDate: o.pickupDate,
        }))
      );
    } else {
      exportCsvData(`QuickPress_B2B_Invoices_${new Date().toISOString().slice(0, 10)}.csv`,
        invoices.map((i) => ({
          InvoiceNumber: i.invoiceNumber,
          Business: i.businessName,
          Period: i.billingPeriod,
          TotalKg: i.totalKg,
          Subtotal: i.subtotal,
          TaxTotal: i.taxTotal,
          GrandTotal: i.totalAmount,
          BalanceDue: i.balanceDue ?? i.totalAmount,
          Status: i.status,
        }))
      );
    }
    toast.success("CSV exported.");
  };

  async function handleConvertLead(b2bId: string) {
    if (!allowEdit) return;
    try {
      await convertB2BLeadToContract(b2bId);
      toast.success("Lead activated as Commercial Contract.");
      refetchClients();
      refetchStats();
    } catch (err: any) {
      toast.error(err?.message || "Failed to convert lead");
    }
  }

  async function handleMarkDelivered(orderCode: string) {
    if (!allowEdit) return;
    try {
      await updateB2BOrderStatus(orderCode, "DELIVERED");
      toast.success(`Order ${orderCode} marked Delivered.`);
      refetchOrders();
      refetchStats();
    } catch (err: any) {
      toast.error(err?.message || "Failed to update order status");
    }
  }

  function handleSendWhatsAppReminder(inv: B2BInvoice) {
    const phone = inv.phone?.replace(/[^0-9]/g, "") || "";
    const cleanPhone = phone.startsWith("91") ? phone : `91${phone}`;
    const text = encodeURIComponent(
      `Dear ${inv.businessName}, reminder for Tax Invoice ${inv.invoiceNumber} (${inv.billingPeriod}). Balance Due: ₹${inv.balanceDue || inv.totalAmount}. Due: ${inv.dueDate?.slice(0, 10)}. — QuickPress Enterprise`
    );
    window.open(`https://wa.me/${cleanPhone}?text=${text}`, "_blank");
  }

  const hasFilters = Boolean(searchQuery) || categoryFilter !== "all" || statusFilter !== "all";
  const pendingInvoicesCount = invoices.filter((i) => i.status !== "PAID").length;

  return (
    <AdminShell title="B2B Enterprise">
      <div className="space-y-4 pb-16">
        <PageHeaderBar
          eyebrow="COMMERCIAL CONTRACTS & CARGO"
          title="B2B Enterprise Operations"
          dateLabel={`${contractedClients.length} active accounts · ${orders.length} bulk orders · ${pendingInvoicesCount} unpaid GST invoices`}
          actions={
            <>
              <button
                type="button"
                onClick={handleRefreshAll}
                className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[#d5d7da] bg-white px-3 text-xs font-medium text-[#171717] hover:bg-[#fafafa] cursor-pointer"
              >
                <RefreshCw className="size-3.5 text-[#717680]" />
                <span>Refresh</span>
              </button>
              <button
                type="button"
                onClick={handleExportCurrentTab}
                className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[#d5d7da] bg-white px-3 text-xs font-medium text-[#171717] hover:bg-[#fafafa] cursor-pointer"
              >
                <FileDown className="size-3.5 text-[#05ac5f]" />
                <span>Export CSV</span>
              </button>
              {allowEdit && (
                <>
                  <button
                    type="button"
                    onClick={() => setIsNewOrderOpen(true)}
                    className="inline-flex h-8 items-center gap-1.5 rounded-md bg-[#05ac5f] px-3 text-xs font-medium text-white hover:bg-[#048a4c] cursor-pointer"
                  >
                    <Truck className="size-3.5" />
                    <span>Bulk Dispatch</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsNewClientOpen(true)}
                    className="inline-flex h-8 items-center gap-1.5 rounded-md bg-[#286cf0] px-3 text-xs font-medium text-white hover:bg-[#1e5cd4] cursor-pointer"
                  >
                    <Plus className="size-3.5" />
                    <span>Onboard Client</span>
                  </button>
                </>
              )}
            </>
          }
        />

        {/* 6 Tappable Eyris KPIs */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
          <TappableKpiTile
            label="Active Accounts"
            value={<AnimatedCounter value={Number(stats?.activeAccounts || contractedClients.length)} format="number" />}
            subtext={`${stats?.totalClientsCount || clients.length} total registered`}
            icon={<Building2 className="size-4 text-[#286cf0]" />}
            tone="primary"
            active={activeTab === "clients"}
            onClick={() => setActiveTab("clients")}
          />
          <TappableKpiTile
            label="Today Volume"
            value={<AnimatedCounter value={Number(stats?.todayVolumeKg || 0)} format="number" suffix=" kg" />}
            subtext="Commercial scale intake"
            icon={<Scale className="size-4 text-[#05ac5f]" />}
            onClick={() => setActiveTab("orders")}
          />
          <TappableKpiTile
            label="Monthly Billing GMV"
            value={<AnimatedCounter value={Number(stats?.monthlyBillingGmv || 0)} format="inr" />}
            subtext="Current billing cycle"
            icon={<IndianRupee className="size-4 text-[#05ac5f]" />}
            onClick={() => setActiveTab("invoices")}
          />
          <TappableKpiTile
            label="Outstanding A/R"
            value={<AnimatedCounter value={Number(stats?.outstandingAr || 0)} format="inr" />}
            subtext={`${pendingInvoicesCount} unpaid GST invoices`}
            icon={<AlertCircle className="size-4 text-[#f59e0b]" />}
            tone={Number(stats?.outstandingAr || 0) > 50000 ? "warning" : "default"}
            active={activeTab === "invoices"}
            onClick={() => setActiveTab("invoices")}
          />
          <TappableKpiTile
            label="Cargo In-Transit"
            value={<AnimatedCounter value={Number(stats?.activeCargoDispatches || 0)} format="number" suffix=" Trips" />}
            subtext="Active fleet vans"
            icon={<Truck className="size-4 text-[#286cf0]" />}
            active={activeTab === "orders"}
            onClick={() => setActiveTab("orders")}
          />
          <TappableKpiTile
            label="Inbound Leads"
            value={<AnimatedCounter value={leads.length} format="number" />}
            subtext="Pending trials & onboarding"
            icon={<TrendingUp className="size-4 text-[#286cf0]" />}
            active={activeTab === "leads"}
            onClick={() => setActiveTab("leads")}
          />
        </div>

        {/* Single-line Scoped Filter & Tabs */}
        <ScopedFilterBar
          singleLine
          showReset={hasFilters}
          onReset={() => {
            setSearchQuery("");
            setCategoryFilter("all");
            setStatusFilter("all");
          }}
        >
          <div className="flex items-center gap-1 rounded-md border border-[#e5e5e5] bg-[#fafafa] p-0.5 shrink-0">
            {(
              [
                { id: "clients", label: `Clients (${contractedClients.length})` },
                { id: "orders", label: `Bulk Orders (${orders.length})` },
                { id: "invoices", label: `GST Invoices (${invoices.length})` },
                { id: "leads", label: `Leads (${leads.length})` },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  setActiveTab(t.id);
                  setStatusFilter("all");
                }}
                className={`px-2.5 py-1 text-xs font-medium rounded transition-colors cursor-pointer ${
                  activeTab === t.id
                    ? "bg-white text-[#286cf0] shadow-2xs border border-[#e5e5e5]"
                    : "text-[#717680] hover:text-[#171717]"
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          {activeTab === "clients" && (
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              aria-label="Filter by industry"
              className="h-8 rounded-md border border-[#d5d7da] bg-white px-2.5 text-xs font-medium text-[#171717] shrink-0"
            >
              <option value="all">All Verticals</option>
              {["Hotel", "Hospital", "Hostel", "Restaurant", "Salon", "Corporate"].map((cat) => (
                <option key={cat} value={cat}>{cat}</option>
              ))}
            </select>
          )}

          {activeTab === "orders" && (
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              aria-label="Filter order status"
              className="h-8 rounded-md border border-[#d5d7da] bg-white px-2.5 text-xs font-medium text-[#171717] shrink-0"
            >
              <option value="all">All Order Status</option>
              {[
                "SCHEDULED",
                "DISPATCHED_PICKUP",
                "PICKED_UP",
                "AT_HUB_PROCESSING",
                "READY_FOR_DELIVERY",
                "DELIVERED",
              ].map((st) => (
                <option key={st} value={st}>{st.replace(/_/g, " ")}</option>
              ))}
            </select>
          )}

          {activeTab === "invoices" && (
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              aria-label="Filter invoice status"
              className="h-8 rounded-md border border-[#d5d7da] bg-white px-2.5 text-xs font-medium text-[#171717] shrink-0"
            >
              <option value="all">All Invoice Status</option>
              <option value="UNPAID">Unpaid</option>
              <option value="PARTIAL">Partial</option>
              <option value="PAID">Paid</option>
            </select>
          )}

          <div className="relative ml-auto min-w-[210px]">
            <Search className="size-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-[#717680]" />
            <input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search client, GSTIN, order..."
              className="h-8 w-full rounded-md border border-[#d5d7da] bg-white pl-8 pr-3 text-xs text-[#171717] placeholder:text-[#717680] focus:border-[#286cf0] focus:outline-none"
            />
          </div>
        </ScopedFilterBar>

        {/* TAB 1: COMMERCIAL CLIENTS */}
        {activeTab === "clients" && (
          <PanelCard
            title={`Commercial Accounts (${contractedClients.length})`}
            icon={<Building2 className="size-4 text-[#286cf0]" />}
            actions={
              <div className="flex items-center rounded border border-[#e5e5e5] bg-[#fafafa] p-0.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => setClientView("cards")}
                  className={`px-2 py-0.5 rounded font-medium cursor-pointer ${clientView === "cards" ? "bg-white text-[#171717] shadow-2xs" : "text-[#717680]"}`}
                >
                  Cards
                </button>
                <button
                  type="button"
                  onClick={() => setClientView("table")}
                  className={`px-2 py-0.5 rounded font-medium cursor-pointer ${clientView === "table" ? "bg-white text-[#171717] shadow-2xs" : "text-[#717680]"}`}
                >
                  Table
                </button>
              </div>
            }
          >
            {clientsLoading ? (
              <div className="py-12 text-center text-xs text-[#717680]">Loading accounts...</div>
            ) : contractedClients.length === 0 ? (
              <div className="py-12 text-center text-xs text-[#717680]">No commercial contracts found.</div>
            ) : clientView === "table" ? (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#fafafa] border-b border-[#e5e5e5] text-[#717680] font-semibold uppercase text-[10px]">
                    <tr>
                      <th className="py-2.5 px-3">Account</th>
                      <th className="py-2.5 px-3">City / GSTIN</th>
                      <th className="py-2.5 px-3">Contact</th>
                      <th className="py-2.5 px-3 text-right">Rate</th>
                      <th className="py-2.5 px-3 text-right">Credit Usage</th>
                      <th className="py-2.5 px-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#f0f0f0]">
                    {contractedClients.map((client) => {
                      const limit = client.contract?.creditLimit || 50000;
                      const bal = client.currentBalance || 0;
                      return (
                        <tr key={client.b2bId || client.id} className="hover:bg-[#fafafa]">
                          <td className="py-2.5 px-3">
                            <span className="font-semibold text-[#171717] block">{client.businessName}</span>
                            <span className="text-[11px] font-mono text-[#717680]">{client.b2bId} · {client.category}</span>
                          </td>
                          <td className="py-2.5 px-3">
                            <span className="text-[#171717] block">{client.city}</span>
                            <span className="text-[11px] font-mono text-[#717680]">{client.gstin || "Exempt"}</span>
                          </td>
                          <td className="py-2.5 px-3">
                            <span className="text-[#171717] block">{client.contactName}</span>
                            <span className="text-[11px] text-[#717680]">{client.phone}</span>
                          </td>
                          <td className="py-2.5 px-3 text-right font-semibold tabular-nums">
                            ₹{client.contract?.baseRatePerKg || 32}/kg
                          </td>
                          <td className="py-2.5 px-3 text-right tabular-nums">
                            <span className="font-semibold">{formatCurrency(bal)}</span>
                            <span className="text-[11px] text-[#717680] block">/ {formatCurrency(limit)}</span>
                          </td>
                          <td className="py-2.5 px-3 text-right">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => setSelectedClientForDossier(client)}
                                className="h-7 px-2 rounded border border-[#d5d7da] bg-white text-[11px] font-medium text-[#171717] hover:bg-[#fafafa] cursor-pointer"
                              >
                                360°
                              </button>
                              <button
                                type="button"
                                disabled={!allowEdit}
                                onClick={() => setSelectedClientForContract(client)}
                                className="h-7 px-2 rounded border border-[#d5d7da] bg-white text-[11px] font-medium text-[#171717] hover:bg-[#fafafa] disabled:opacity-40 cursor-pointer"
                              >
                                Rates
                              </button>
                              <button
                                type="button"
                                disabled={!allowPay}
                                onClick={() => setSelectedClientForInvoice(client)}
                                className="h-7 px-2 rounded bg-[#286cf0] text-[11px] font-medium text-white hover:bg-[#1e5cd4] disabled:opacity-40 cursor-pointer"
                              >
                                Bill GST
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
                {contractedClients.map((client) => {
                  const contract = client.contract || ({} as any);
                  const limit = contract.creditLimit || 50000;
                  const balance = client.currentBalance || 0;
                  const utilPercent = Math.min(100, Math.round((balance / limit) * 100));
                  const isHoldTriggered = contract.autoHoldEnabled && balance > limit;

                  return (
                    <div
                      key={client.b2bId || client.id}
                      className="bg-white rounded-lg border border-[#e5e5e5] p-4 space-y-3 hover:border-[#d5d7da] transition-colors"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="flex items-center gap-1.5">
                            <span className="text-[10px] font-semibold uppercase px-1.5 py-0.5 rounded bg-[#fafafa] border border-[#e5e5e5] text-[#717680]">
                              {client.category || "Commercial"}
                            </span>
                            <span className="text-[10px] font-mono font-semibold text-[#027a48] bg-[#ecfdf3] border border-[#abefc6] px-1.5 py-0.5 rounded">
                              {client.b2bId}
                            </span>
                          </div>
                          <h4 className="font-semibold text-[#171717] text-sm mt-1.5">{client.businessName}</h4>
                          <p className="text-[11px] text-[#717680] flex items-center gap-1 mt-0.5">
                            <MapPin className="size-3 shrink-0" />
                            <span className="truncate">{client.address}, {client.city}</span>
                          </p>
                        </div>
                        <StatusPill value={client.status} />
                      </div>

                      <div className="bg-[#fafafa] rounded-md p-2.5 text-xs space-y-1 border border-[#e5e5e5]">
                        <div className="flex justify-between">
                          <span className="text-[11px] text-[#717680]">GSTIN</span>
                          <span className="font-mono font-medium text-[#171717]">{client.gstin || "Exempt"}</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-[11px] text-[#717680]">Contact</span>
                          <span className="font-medium text-[#171717]">{client.contactName} ({client.phone})</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-[11px] text-[#717680]">Hub</span>
                          <span className="font-medium text-[#171717]">{client.assignedHubName || "Central Hub"}</span>
                        </div>
                      </div>

                      <div className="grid grid-cols-3 gap-2 text-xs">
                        <div>
                          <span className="text-[10px] uppercase font-medium text-[#717680] block">Rate</span>
                          <span className="font-semibold text-[#171717] tabular-nums">₹{contract.baseRatePerKg || 32}/kg</span>
                        </div>
                        <div>
                          <span className="text-[10px] uppercase font-medium text-[#717680] block">Terms</span>
                          <span className="font-medium text-[#171717]">{contract.creditTerms || "NET_15"}</span>
                        </div>
                        <div>
                          <span className="text-[10px] uppercase font-medium text-[#717680] block">SLA</span>
                          <span className="font-semibold text-[#05ac5f]">{client.sla || "24h"}</span>
                        </div>
                      </div>

                      <div className="space-y-1">
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="text-[#717680] tabular-nums">
                            {formatCurrency(balance)} / {formatCurrency(limit)}
                          </span>
                          <span className={`font-semibold ${isHoldTriggered ? "text-[#eb4137] inline-flex items-center gap-1" : "text-[#171717]"}`}>
                            {isHoldTriggered ? (
                              <>
                                <AlertTriangle className="size-3" /> HOLD
                              </>
                            ) : (
                              `${utilPercent}%`
                            )}
                          </span>
                        </div>
                        <div className="w-full bg-[#f0f0f0] h-1.5 rounded-full overflow-hidden">
                          <div
                            className={`h-full rounded-full ${isHoldTriggered ? "bg-[#eb4137]" : utilPercent > 80 ? "bg-[#f59e0b]" : "bg-[#05ac5f]"}`}
                            style={{ width: `${utilPercent}%` }}
                          />
                        </div>
                      </div>

                      <div className="pt-2 border-t border-[#f0f0f0] flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setSelectedClientForDossier(client)}
                          className="inline-flex h-8 items-center gap-1 rounded-md border border-[#d5d7da] bg-white px-2.5 text-xs font-medium text-[#171717] hover:bg-[#fafafa] cursor-pointer"
                        >
                          <Eye className="size-3.5 text-[#717680]" />
                          <span>Full Record</span>
                        </button>
                        <button
                          type="button"
                          disabled={!allowEdit}
                          onClick={() => setSelectedClientForContract(client)}
                          className="flex-1 h-8 rounded-md border border-[#d5d7da] bg-white px-2.5 text-xs font-medium text-[#171717] hover:bg-[#fafafa] disabled:opacity-40 cursor-pointer"
                        >
                          Rates
                        </button>
                        <button
                          type="button"
                          disabled={!allowPay}
                          onClick={() => setSelectedClientForInvoice(client)}
                          className="h-8 rounded-md bg-[#286cf0] px-2.5 text-xs font-medium text-white hover:bg-[#1e5cd4] disabled:opacity-40 cursor-pointer"
                        >
                          Bill GST
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </PanelCard>
        )}

        {/* TAB 2: BULK ORDERS */}
        {activeTab === "orders" && (
          <PanelCard
            title={`Live Bulk Cargo Dispatches (${orders.length})`}
            icon={<Truck className="size-4 text-[#286cf0]" />}
            actions={
              allowEdit ? (
                <button
                  type="button"
                  onClick={() => setIsNewOrderOpen(true)}
                  className="inline-flex h-7 items-center gap-1 rounded-md bg-[#05ac5f] px-2.5 text-[11px] font-medium text-white hover:bg-[#048a4c] cursor-pointer"
                >
                  <Plus className="size-3" />
                  <span>Schedule Pickup</span>
                </button>
              ) : null
            }
          >
            {ordersLoading ? (
              <div className="py-12 text-center text-xs text-[#717680]">Loading bulk orders...</div>
            ) : orders.length === 0 ? (
              <div className="py-12 text-center text-xs text-[#717680]">No bulk orders match filter.</div>
            ) : (
              <div className="space-y-3">
                {orders.map((order) => {
                  const isVarianceAlert = order.varianceStatus === "ALERT";
                  const isDelivered = order.status === "DELIVERED";

                  return (
                    <div key={order.orderCode || order.id} className="bg-white rounded-lg border border-[#e5e5e5] p-4 space-y-3">
                      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono font-semibold text-sm text-[#171717]">{order.orderCode}</span>
                            <span className="text-[10px] font-semibold uppercase px-1.5 py-0.5 rounded bg-[#fafafa] border border-[#e5e5e5] text-[#717680]">
                              {order.category}
                            </span>
                            <StatusPill value={order.status} />
                            {isVarianceAlert && (
                              <span className="text-[11px] font-semibold px-2 py-0.5 rounded bg-[#fef3f2] text-[#b42318] border border-[#fecdca] inline-flex items-center gap-1">
                                <AlertTriangle className="size-3" />
                                Variance {order.variancePercent}%
                              </span>
                            )}
                          </div>
                          <h4 className="font-semibold text-[#171717] text-sm">{order.businessName}</h4>
                          <p className="text-[11px] text-[#717680]">
                            Slot: {order.pickupDate} ({order.pickupSlot}) ·{" "}
                            <span className="text-[#05ac5f] font-medium">{order.sla}</span>
                          </p>
                        </div>

                        <div className="flex items-center gap-2 flex-wrap">
                          <button
                            type="button"
                            disabled={!allowEdit}
                            onClick={() => setSelectedOrderForLogistics(order)}
                            className="inline-flex h-8 items-center gap-1 rounded-md border border-[#d5d7da] bg-white px-2.5 text-xs font-medium text-[#171717] hover:bg-[#fafafa] disabled:opacity-40 cursor-pointer"
                          >
                            <Truck className="size-3.5 text-[#286cf0]" />
                            <span>Assign Driver</span>
                          </button>
                          <button
                            type="button"
                            disabled={!allowEdit}
                            onClick={() => setSelectedOrderForWeighIn(order)}
                            className="inline-flex h-8 items-center gap-1 rounded-md border border-[#d5d7da] bg-white px-2.5 text-xs font-medium text-[#171717] hover:bg-[#fafafa] disabled:opacity-40 cursor-pointer"
                          >
                            <Scale className="size-3.5 text-[#286cf0]" />
                            <span>Record Scale</span>
                          </button>
                          {!isDelivered && (
                            <button
                              type="button"
                              disabled={!allowEdit}
                              onClick={() => handleMarkDelivered(order.orderCode)}
                              className="inline-flex h-8 items-center gap-1 rounded-md bg-[#05ac5f] px-2.5 text-xs font-medium text-white hover:bg-[#048a4c] disabled:opacity-40 cursor-pointer"
                            >
                              <CheckCircle2 className="size-3.5" />
                              <span>Delivery POD</span>
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-3 gap-3 bg-[#fafafa] rounded-md p-3 border border-[#e5e5e5] text-xs">
                        <div>
                          <span className="text-[10px] uppercase font-semibold text-[#717680] block">Weigh-In</span>
                          <p className="text-[#171717] mt-1">
                            Doorstep: <span className="font-semibold">{order.doorstepScaleKg ? `${order.doorstepScaleKg} kg` : "Pending"}</span>
                          </p>
                          <p className="text-[#171717]">
                            Hub Net: <span className="font-semibold">{order.netKg ? `${order.netKg} kg` : "Pending"}</span>
                          </p>
                        </div>

                        <div>
                          <span className="text-[10px] uppercase font-semibold text-[#717680] block">
                            Bags ({order.bagCount || 1})
                          </span>
                          <div className="mt-1 flex flex-wrap gap-1">
                            {(order.bagBarcodes || []).map((code) => (
                              <span key={code} className="font-mono text-[10px] bg-white border border-[#e5e5e5] px-1.5 py-0.5 rounded text-[#171717]">
                                {code}
                              </span>
                            ))}
                          </div>
                        </div>

                        <div>
                          <span className="text-[10px] uppercase font-semibold text-[#717680] block">Logistics</span>
                          <p className="font-semibold text-[#171717] mt-1">
                            {order.assignedDriver?.name || "Unassigned"} ·{" "}
                            <span className="text-[#717680] uppercase text-[10px]">{order.assignedDriver?.vehicleType || "cargo"}</span>
                          </p>
                          <p className="text-[#717680] text-[11px]">Hub: {order.assignedHub?.name || "Central Hub"}</p>
                        </div>
                      </div>

                      {order.pod && (
                        <div className="bg-[#ecfdf3] rounded-md p-2.5 border border-[#abefc6] text-xs flex items-center justify-between text-[#027a48]">
                          <span className="font-medium inline-flex items-center gap-1.5">
                            <CheckCircle2 className="size-3.5" />
                            Storekeeper: {order.pod.storekeeperName}
                          </span>
                          <span className="font-mono text-[11px]">{order.pod.deliveredAt?.slice(0, 16).replace("T", " ")}</span>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </PanelCard>
        )}

        {/* TAB 3: GST INVOICES & A/R */}
        {activeTab === "invoices" && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
              <div className="grid grid-cols-2 gap-3">
                <div className="bg-white p-3.5 rounded-lg border border-[#e5e5e5]">
                  <span className="text-[10px] uppercase font-semibold text-[#717680] block">0–15 Days Current</span>
                  <span className="text-base font-semibold text-[#05ac5f] tabular-nums">{formatCurrency(stats?.agingBuckets?.current_0_15 || 0)}</span>
                </div>
                <div className="bg-white p-3.5 rounded-lg border border-[#e5e5e5]">
                  <span className="text-[10px] uppercase font-semibold text-[#717680] block">16–30 Days Due</span>
                  <span className="text-base font-semibold text-[#f59e0b] tabular-nums">{formatCurrency(stats?.agingBuckets?.due_16_30 || 0)}</span>
                </div>
                <div className="bg-white p-3.5 rounded-lg border border-[#e5e5e5]">
                  <span className="text-[10px] uppercase font-semibold text-[#717680] block">31–60 Days Overdue</span>
                  <span className="text-base font-semibold text-[#eb4137] tabular-nums">{formatCurrency(stats?.agingBuckets?.overdue_31_60 || 0)}</span>
                </div>
                <div className="bg-white p-3.5 rounded-lg border border-[#e5e5e5]">
                  <span className="text-[10px] uppercase font-semibold text-[#717680] block">&gt;60 Days Critical</span>
                  <span className="text-base font-semibold text-[#b42318] tabular-nums">{formatCurrency(stats?.agingBuckets?.critical_60_plus || 0)}</span>
                </div>
              </div>

              <div className="lg:col-span-2">
                <PanelCard title="Receivables Aging Schedule" icon={<FileText className="size-4 text-[#286cf0]" />}>
                  <AdaptiveDistributionChart
                    data={agingChartData}
                    loading={invoicesLoading}
                    mode="bar"
                    centerLabel="Receivable"
                    valueFormat="inr"
                    heightClass="h-44"
                  />
                </PanelCard>
              </div>
            </div>

            <PanelCard title={`GST Tax Invoices (${invoices.length})`} icon={<FileText className="size-4 text-[#286cf0]" />}>
              {invoicesLoading ? (
                <div className="py-12 text-center text-xs text-[#717680]">Loading invoices...</div>
              ) : invoices.length === 0 ? (
                <div className="py-12 text-center text-xs text-[#717680]">No commercial invoices generated yet.</div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-[#fafafa] border-b border-[#e5e5e5] text-[#717680] font-semibold uppercase text-[10px]">
                      <tr>
                        <th className="py-2.5 px-3">Invoice & Client</th>
                        <th className="py-2.5 px-3">Period</th>
                        <th className="py-2.5 px-3 text-right">Kg</th>
                        <th className="py-2.5 px-3 text-right">Subtotal</th>
                        <th className="py-2.5 px-3 text-right">18% GST</th>
                        <th className="py-2.5 px-3 text-right">Total</th>
                        <th className="py-2.5 px-3 text-center">Status</th>
                        <th className="py-2.5 px-3 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#f0f0f0]">
                      {invoices.map((inv) => {
                        const isPaid = inv.status === "PAID";
                        return (
                          <tr key={inv.invoiceNumber || inv.id} className="hover:bg-[#fafafa]">
                            <td className="py-2.5 px-3">
                              <span className="font-mono font-semibold text-[#171717] block">{inv.invoiceNumber}</span>
                              <span className="text-[#171717] font-medium">{inv.businessName}</span>
                              <span className="text-[11px] text-[#717680] block font-mono">GSTIN: {inv.gstin || "Exempt"}</span>
                            </td>
                            <td className="py-2.5 px-3 text-[#717680]">
                              <span className="text-[#171717] font-medium">{inv.billingPeriod}</span>
                              <span className="block text-[11px]">Due: {inv.dueDate?.slice(0, 10)}</span>
                            </td>
                            <td className="py-2.5 px-3 text-right font-medium tabular-nums">{inv.totalKg} kg</td>
                            <td className="py-2.5 px-3 text-right tabular-nums">{formatCurrency(inv.subtotal)}</td>
                            <td className="py-2.5 px-3 text-right text-[#717680] tabular-nums">{formatCurrency(inv.taxTotal)}</td>
                            <td className="py-2.5 px-3 text-right font-semibold text-[#171717] tabular-nums">
                              {formatCurrency(inv.totalAmount)}
                              {!isPaid && (
                                <span className="block text-[11px] text-[#eb4137]">Due: {formatCurrency(inv.balanceDue || inv.totalAmount)}</span>
                              )}
                            </td>
                            <td className="py-2.5 px-3 text-center"><StatusPill value={inv.status} /></td>
                            <td className="py-2.5 px-3 text-right">
                              <div className="inline-flex items-center gap-1.5">
                                <a
                                  href={getB2BInvoicePdfUrl(inv.invoiceNumber)}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex h-7 items-center gap-1 px-2 rounded border border-[#d5d7da] bg-white text-[#171717] hover:bg-[#fafafa] font-medium text-[11px]"
                                >
                                  <Download className="size-3" />
                                  PDF
                                </a>
                                {!isPaid && (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() => handleSendWhatsAppReminder(inv)}
                                      className="inline-flex h-7 items-center gap-1 px-2 rounded border border-[#abefc6] bg-[#ecfdf3] text-[#027a48] hover:bg-[#d1fadf] font-medium text-[11px] cursor-pointer"
                                    >
                                      <MessageSquare className="size-3" />
                                      WA
                                    </button>
                                    <button
                                      type="button"
                                      disabled={!allowPay}
                                      onClick={() => setSelectedInvoiceForPayment(inv)}
                                      className="inline-flex h-7 items-center px-2 rounded bg-[#286cf0] text-white hover:bg-[#1e5cd4] disabled:opacity-40 font-medium text-[11px] cursor-pointer"
                                    >
                                      Record UTR
                                    </button>
                                  </>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </PanelCard>
          </div>
        )}

        {/* TAB 4: INBOUND LEADS */}
        {activeTab === "leads" && (
          <PanelCard title={`Inbound Leads Pipeline (${leads.length})`} icon={<TrendingUp className="size-4 text-[#286cf0]" />}>
            {leads.length === 0 ? (
              <div className="py-12 text-center text-xs text-[#717680]">No inbound B2B leads pending.</div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
                {leads.map((lead) => (
                  <div key={lead.b2bId || lead.id} className="bg-white rounded-lg border border-[#e5e5e5] p-4 space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-1.5">
                          <span className="text-[10px] font-semibold uppercase px-1.5 py-0.5 rounded bg-[#fafafa] border border-[#e5e5e5] text-[#717680]">
                            {lead.category}
                          </span>
                          <span className="text-[10px] font-mono font-semibold text-[#286cf0] bg-[#eff4ff] px-1.5 py-0.5 rounded">
                            {lead.b2bId}
                          </span>
                        </div>
                        <h4 className="font-semibold text-[#171717] text-sm mt-1.5">{lead.businessName}</h4>
                        <p className="text-[11px] text-[#717680]">{lead.contactName} ({lead.designation || "SPOC"})</p>
                      </div>
                      <StatusPill value={lead.status} />
                    </div>

                    <div className="bg-[#fafafa] rounded-md p-2.5 text-xs space-y-1 border border-[#e5e5e5]">
                      <div className="flex justify-between"><span className="text-[#717680]">Volume</span><span className="font-semibold text-[#171717]">{lead.dailyVolume || "150-300 kg/day"}</span></div>
                      <div className="flex justify-between"><span className="text-[#717680]">Frequency</span><span className="font-medium text-[#171717]">{lead.frequency || "Daily 1x"}</span></div>
                      <div className="flex justify-between"><span className="text-[#717680]">Phone</span><span className="font-semibold text-[#171717]">{lead.phone}</span></div>
                      <div className="flex justify-between"><span className="text-[#717680]">Location</span><span className="font-medium text-[#171717] truncate max-w-[160px]">{lead.address}, {lead.city}</span></div>
                    </div>

                    <div className="pt-2 border-t border-[#f0f0f0] flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setSelectedClientForDossier(lead)}
                        className="inline-flex h-8 items-center gap-1 rounded-md border border-[#d5d7da] bg-white px-2.5 text-xs font-medium text-[#171717] hover:bg-[#fafafa] cursor-pointer"
                      >
                        <Eye className="size-3.5 text-[#717680]" />
                        <span>Record</span>
                      </button>
                      <button
                        type="button"
                        disabled={!allowEdit}
                        onClick={() => setSelectedLeadForTrial(lead)}
                        className="flex-1 inline-flex h-8 items-center justify-center gap-1 rounded-md border border-[#d5d7da] bg-white px-2.5 text-xs font-medium text-[#171717] hover:bg-[#fafafa] disabled:opacity-40 cursor-pointer"
                      >
                        <Calendar className="size-3.5 text-[#286cf0]" />
                        <span>Trial (20kg)</span>
                      </button>
                      <button
                        type="button"
                        disabled={!allowEdit}
                        onClick={() => handleConvertLead(lead.b2bId)}
                        className="inline-flex h-8 items-center gap-1 rounded-md bg-[#05ac5f] px-2.5 text-xs font-medium text-white hover:bg-[#048a4c] disabled:opacity-40 cursor-pointer"
                      >
                        <Check className="size-3.5" />
                        <span>Activate</span>
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </PanelCard>
        )}

        {selectedClientForContract && (
          <ContractConfigModal
            client={selectedClientForContract}
            onClose={() => setSelectedClientForContract(null)}
            onSuccess={() => {
              setSelectedClientForContract(null);
              refetchClients();
              refetchStats();
            }}
          />
        )}

        {isNewClientOpen && (
          <NewClientModal
            {...(!allCities && allowedCities[0] ? { defaultCity: allowedCities[0] } : {})}
            onClose={() => setIsNewClientOpen(false)}
            onSuccess={() => {
              setIsNewClientOpen(false);
              refetchClients();
              refetchStats();
            }}
          />
        )}

        {isNewOrderOpen && (
          <NewOrderModal
            clients={contractedClients}
            onClose={() => setIsNewOrderOpen(false)}
            onSuccess={() => {
              setIsNewOrderOpen(false);
              refetchOrders();
              refetchStats();
            }}
          />
        )}

        {selectedOrderForLogistics && (
          <AssignLogisticsModal
            order={selectedOrderForLogistics}
            onClose={() => setSelectedOrderForLogistics(null)}
            onSuccess={() => {
              setSelectedOrderForLogistics(null);
              refetchOrders();
              refetchStats();
            }}
          />
        )}

        {selectedOrderForWeighIn && (
          <RecordWeighInModal
            order={selectedOrderForWeighIn}
            onClose={() => setSelectedOrderForWeighIn(null)}
            onSuccess={() => {
              setSelectedOrderForWeighIn(null);
              refetchOrders();
              refetchStats();
            }}
          />
        )}

        {selectedInvoiceForPayment && (
          <RecordPaymentModal
            invoice={selectedInvoiceForPayment}
            onClose={() => setSelectedInvoiceForPayment(null)}
            onSuccess={() => {
              setSelectedInvoiceForPayment(null);
              refetchInvoices();
              refetchStats();
              refetchClients();
            }}
          />
        )}

        {selectedLeadForTrial && (
          <ScheduleTrialModal
            lead={selectedLeadForTrial}
            onClose={() => setSelectedLeadForTrial(null)}
            onSuccess={() => {
              setSelectedLeadForTrial(null);
              refetchClients();
              refetchStats();
            }}
          />
        )}

        {selectedClientForInvoice && (
          <GenerateInvoiceModal
            client={selectedClientForInvoice}
            onClose={() => setSelectedClientForInvoice(null)}
            onSuccess={() => {
              setSelectedClientForInvoice(null);
              refetchInvoices();
              refetchClients();
              refetchStats();
            }}
          />
        )}

        {selectedClientForDossier && (
          <B2BClientDossierModal
            client={selectedClientForDossier}
            allowEdit={allowEdit}
            allowPay={allowPay}
            onClose={() => setSelectedClientForDossier(null)}
            onScheduleTrial={(c) => {
              setSelectedLeadForTrial(c);
              setSelectedClientForDossier(null);
            }}
            onConfigureRates={(c) => {
              setSelectedClientForContract(c);
              setSelectedClientForDossier(null);
            }}
            onGenerateInvoice={(c) => {
              setSelectedClientForInvoice(c);
              setSelectedClientForDossier(null);
            }}
            onConvertLead={async (b2bId) => {
              await handleConvertLead(b2bId);
              setSelectedClientForDossier(null);
            }}
          />
        )}
      </div>
    </AdminShell>
  );
}
