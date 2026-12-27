import { useMemo, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  ArrowLeft,
  Award,
  Ban,
  Bell,
  Calendar,
  CheckCircle2,
  Copy,
  Crown,
  Download,
  ExternalLink,
  IndianRupee,
  KeyRound,
  LogOut,
  Mail,
  MapPin,
  MessageSquare,
  Minus,
  Percent,
  Phone,
  Plus,
  Printer,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  ShoppingBag,
  Smartphone,
  Star,
  Tag,
  Wallet,
  X,
} from "lucide-react";
import { toast } from "sonner";

import { AdminShell } from "../AdminShell";
import { StatusPill } from "../AdminUI";
import { PanelCard, TappableKpiTile } from "../layout/PagePrimitives";
import { AnimatedCounter } from "../ui/AnimatedCounter";
import {
  activateCustomer,
  addCustomerNote,
  adjustCustomerLoyalty,
  adjustCustomerWallet,
  exportCustomerHistory,
  fetchCustomer360,
  logoutCustomerSessions,
  updateCustomerTags,
} from "../../api/customers";
import { exportCsvData, exportCrmProfilePdf } from "../../lib/crm-pdf-export";
import {
  downloadCustomerFullHistoryBundle,
  formatCustDateTime,
  toCustomerTelUri,
} from "../../lib/customers-kpis";
import { adminRoutes } from "../../navigation/admin-routes";
import {
  CustomerCommsDialog,
  CustomerKycDialog,
  CustomerNoticeDialog,
  CustomerRefundDialog,
  CustomerStatusDialog,
  type CommsChannelMode,
} from "./Customer360Dialogs";

type WorkspaceTab =
  | "orders"
  | "wallet_loyalty"
  | "kyc_addresses"
  | "refunds_support"
  | "notices_comms"
  | "security";

export function Customer360Workspace({ customerId }: { customerId: string }) {
  const navigate = useNavigate();
  const qc = useQueryClient();

  const [activeTab, setActiveTab] = useState<WorkspaceTab>("orders");

  // Modals
  const [refundOpen, setRefundOpen] = useState(false);
  const [refundDefaultOrderId, setRefundDefaultOrderId] = useState("");
  const [commsOpen, setCommsOpen] = useState(false);
  const [commsChannel, setCommsChannel] = useState<CommsChannelMode>("push");
  const [noticeOpen, setNoticeOpen] = useState(false);
  const [statusModalMode, setStatusModalMode] = useState<"suspend" | "block" | null>(null);
  const [kycOpen, setKycOpen] = useState(false);

  // Wallet (+/-) form
  const [walletDirection, setWalletDirection] = useState<1 | -1>(1);
  const [walletAmount, setWalletAmount] = useState("");
  const [walletReason, setWalletReason] = useState("");

  // Loyalty (+/-) form
  const [loyaltyDirection, setLoyaltyDirection] = useState<1 | -1>(1);
  const [loyaltyPoints, setLoyaltyPoints] = useState("");
  const [loyaltyReason, setLoyaltyReason] = useState("");

  // Notes & Tags
  const [newNote, setNewNote] = useState("");
  const [newTag, setNewTag] = useState("");
  const [exportingFull, setExportingFull] = useState(false);

  const q360 = useQuery({
    queryKey: ["admin", "customer-360", customerId],
    queryFn: () => fetchCustomer360(customerId),
    enabled: Boolean(customerId),
    staleTime: 15000,
  });

  const data = q360.data;
  const profile = data?.profile;
  const overview = data?.overview;

  const invalidateAll = () => {
    void qc.invalidateQueries({ queryKey: ["admin", "customer-360", customerId] });
    void qc.invalidateQueries({ queryKey: ["admin", "customers"] });
  };

  const activateMut = useMutation({
    mutationFn: () => activateCustomer(customerId),
    onSuccess: () => {
      toast.success("Customer account re-activated");
      invalidateAll();
    },
    onError: (e: any) => toast.error(e?.message || "Failed to activate account"),
  });

  const logoutMut = useMutation({
    mutationFn: () => logoutCustomerSessions(customerId),
    onSuccess: () => {
      toast.success("All active customer device sessions revoked");
      invalidateAll();
    },
    onError: (e: any) => toast.error(e?.message || "Failed to revoke sessions"),
  });

  const walletMut = useMutation({
    mutationFn: () =>
      adjustCustomerWallet(
        customerId,
        walletDirection * Math.abs(Number(walletAmount)),
        walletReason.trim()
      ),
    onSuccess: (res) => {
      toast.success(
        `Wallet updated (${walletDirection > 0 ? "+" : "-"}₹${Math.abs(
          Number(walletAmount)
        )}) · New balance ₹${res.newBalance}`
      );
      setWalletAmount("");
      setWalletReason("");
      invalidateAll();
    },
    onError: (e: any) => toast.error(e?.message || "Wallet adjustment failed"),
  });

  const loyaltyMut = useMutation({
    mutationFn: () =>
      adjustCustomerLoyalty(
        customerId,
        loyaltyDirection * Math.abs(Number(loyaltyPoints)),
        loyaltyReason.trim()
      ),
    onSuccess: (res) => {
      toast.success(
        `Loyalty updated (${loyaltyDirection > 0 ? "+" : "-"}${Math.abs(
          Number(loyaltyPoints)
        )} pts) · New balance ${res.newPoints} pts`
      );
      setLoyaltyPoints("");
      setLoyaltyReason("");
      invalidateAll();
    },
    onError: (e: any) => toast.error(e?.message || "Loyalty adjustment failed"),
  });

  const noteMut = useMutation({
    mutationFn: () => addCustomerNote(customerId, newNote.trim()),
    onSuccess: () => {
      toast.success("Internal CRM note saved");
      setNewNote("");
      invalidateAll();
    },
    onError: (e: any) => toast.error(e?.message || "Failed to save note"),
  });

  const tagsMut = useMutation({
    mutationFn: (tags: string[]) => updateCustomerTags(customerId, tags),
    onSuccess: () => {
      toast.success("Customer tags updated");
      setNewTag("");
      invalidateAll();
    },
    onError: (e: any) => toast.error(e?.message || "Failed to update tags"),
  });

  const handleDownloadFullHistory = async () => {
    setExportingFull(true);
    try {
      const fullPayload = await exportCustomerHistory(customerId);
      downloadCustomerFullHistoryBundle(fullPayload);
      toast.success("Complete Customer History CSV bundle downloaded");
    } catch (e: any) {
      toast.error(e?.message || "Failed to export full history");
    } finally {
      setExportingFull(false);
    }
  };

  const handlePrintDossier = () => {
    if (!data || !profile) return;
    exportCrmProfilePdf("customer", {
      ...profile,
      orders: data.orders,
      ordersCount: overview?.totalOrders ?? data.orders.length,
      totalSpent: overview?.totalSpent ?? profile.spendRaw,
      walletBalance: overview?.walletBalance ?? data.wallet?.balance ?? 0,
      loyaltyPoints: overview?.loyaltyPoints ?? data.loyalty?.points ?? 0,
      loyaltyLevel: overview?.loyaltyLevel ?? data.loyalty?.level ?? "",
      addresses: data.addresses,
      notes: data.notes,
      walletLedger: data.wallet?.ledger,
    });
  };

  const openComms = (mode: CommsChannelMode) => {
    setCommsChannel(mode);
    setCommsOpen(true);
  };

  const openRefund = (orderId = "") => {
    setRefundDefaultOrderId(orderId);
    setRefundOpen(true);
  };

  const copyText = (val: string, label: string) => {
    if (!val || val === "—") return;
    void navigator.clipboard.writeText(val);
    toast.success(`${label} copied`);
  };

  const telHref = toCustomerTelUri(profile?.phone);
  const currentTags = useMemo(
    () => (Array.isArray(data?.tags) ? data.tags : profile?.tags || []),
    [data?.tags, profile?.tags]
  );

  return (
    <AdminShell
      title={profile ? `${profile.name} — Customer 360°` : "Customer 360° Workspace"}
    >
      <div className="space-y-5">
        {/* Top Breadcrumb + Utility Actions */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs font-medium text-[#717680]">
            <button
              type="button"
              onClick={() => void navigate({ to: adminRoutes.customers })}
              className="inline-flex items-center gap-1 rounded-lg border border-[#d5d7da] bg-white px-2.5 py-1.5 text-[#171717] hover:bg-[#fafafa] cursor-pointer"
            >
              <ArrowLeft className="size-3.5" />
              <span>Customers</span>
            </button>
            <span>/</span>
            <span className="text-[#171717] font-semibold">
              {profile?.name || customerId}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void q360.refetch()}
              disabled={q360.isFetching}
              className="inline-flex items-center gap-1.5 h-8 rounded-lg border border-[#d5d7da] bg-white px-3 text-xs font-medium text-[#171717] hover:bg-[#fafafa] cursor-pointer"
            >
              <RefreshCw className={`size-3.5 ${q360.isFetching ? "animate-spin" : ""}`} />
              <span>Refresh</span>
            </button>

            <button
              type="button"
              onClick={handlePrintDossier}
              disabled={!data}
              className="inline-flex items-center gap-1.5 h-8 rounded-lg border border-[#d5d7da] bg-white px-3 text-xs font-medium text-[#171717] hover:bg-[#fafafa] disabled:opacity-50 cursor-pointer"
            >
              <Printer className="size-3.5" />
              <span>Print Dossier</span>
            </button>

            <button
              type="button"
              onClick={() => void handleDownloadFullHistory()}
              disabled={!data || exportingFull}
              className="inline-flex items-center gap-1.5 h-8 rounded-lg bg-[#286cf0] px-3 text-xs font-medium text-white hover:bg-[#1e5bd8] disabled:opacity-50 cursor-pointer"
            >
              <Download className="size-3.5" />
              <span>{exportingFull ? "Preparing..." : "Download Full History"}</span>
            </button>
          </div>
        </div>

        {q360.isError ? (
          <div className="flex items-center gap-2 rounded-lg border border-[#eb4137]/30 bg-[#eb4137]/5 px-4 py-3 text-xs font-medium text-[#eb4137]">
            <AlertCircle className="size-4 shrink-0" />
            <span>Failed to load Customer 360° profile. Verify the customer ID or click Refresh.</span>
          </div>
        ) : null}

        {q360.isLoading && !data ? (
          <div className="space-y-4">
            <div className="h-36 rounded-lg border border-[#e5e5e5] bg-white animate-pulse" />
            <div className="grid grid-cols-2 lg:grid-cols-6 gap-3">
              {Array.from({ length: 6 }).map((_, i) => (
                <div key={i} className="h-24 rounded-lg border border-[#e5e5e5] bg-white animate-pulse" />
              ))}
            </div>
          </div>
        ) : null}

        {data && profile && overview ? (
          <>
            {/* Customer Identity & Instant Command Header */}
            <div className="rounded-lg border border-[#e5e5e5] bg-white p-5 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="flex items-start gap-3.5 min-w-0">
                  {profile.photo ? (
                    <img
                      src={profile.photo}
                      alt={profile.name}
                      className="size-14 rounded-xl object-cover border border-[#e5e5e5] shrink-0"
                    />
                  ) : (
                    <div className="flex size-14 items-center justify-center rounded-xl border border-[#e5e5e5] bg-[#fafafa] text-lg font-bold text-[#286cf0] shrink-0">
                      {profile.name.charAt(0).toUpperCase()}
                    </div>
                  )}

                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h1 className="text-lg font-semibold text-[#171717] truncate">
                        {profile.name}
                      </h1>
                      <StatusPill status={profile.status} />
                      {profile.isVip ? (
                        <span className="inline-flex items-center gap-1 rounded-full border border-[#f59e0b]/40 bg-[#f59e0b]/10 px-2.5 py-0.5 text-[11px] font-semibold text-[#b45309]">
                          <Crown className="size-3" />
                          <span>{overview.membership || "VIP"}</span>
                        </span>
                      ) : null}
                      <span className="rounded-md border border-[#e5e5e5] bg-[#fafafa] px-2 py-0.5 text-[11px] font-medium text-[#717680]">
                        {overview.loyaltyLevel}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#717680]">
                      <button
                        type="button"
                        onClick={() => copyText(profile.id, "Customer ID")}
                        className="inline-flex items-center gap-1 font-mono hover:text-[#171717] cursor-pointer"
                      >
                        <span>ID: {profile.id}</span>
                        <Copy className="size-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => copyText(profile.phone, "Phone")}
                        className="inline-flex items-center gap-1 hover:text-[#171717] cursor-pointer"
                      >
                        <Phone className="size-3" />
                        <span>{profile.phone}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => copyText(profile.email, "Email")}
                        className="inline-flex items-center gap-1 hover:text-[#171717] cursor-pointer"
                      >
                        <Mail className="size-3" />
                        <span>{profile.email}</span>
                      </button>
                      <span className="inline-flex items-center gap-1">
                        <MapPin className="size-3" />
                        <span>{profile.city || "Unmapped City"}</span>
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Calendar className="size-3" />
                        <span>Joined {formatCustDateTime(overview.firstLoginAt || profile.joined)}</span>
                      </span>
                    </div>

                    {data.security?.statusReason && profile.status !== "Active" ? (
                      <p className="text-xs font-medium text-[#eb4137] pt-0.5">
                        Reason ({profile.status}): {data.security.statusReason}
                      </p>
                    ) : null}
                  </div>
                </div>

                {/* Account Governance Actions */}
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {profile.status !== "Active" ? (
                    <button
                      type="button"
                      disabled={activateMut.isPending}
                      onClick={() => activateMut.mutate()}
                      className="inline-flex items-center gap-1.5 h-8 rounded-lg bg-[#248b53] px-3 text-xs font-medium text-white hover:bg-[#1e7445] cursor-pointer"
                    >
                      <CheckCircle2 className="size-3.5" />
                      <span>Activate Account</span>
                    </button>
                  ) : null}

                  {profile.status !== "Suspended" ? (
                    <button
                      type="button"
                      onClick={() => setStatusModalMode("suspend")}
                      className="inline-flex items-center gap-1.5 h-8 rounded-lg border border-[#f59e0b]/40 bg-[#f59e0b]/10 px-3 text-xs font-medium text-[#b45309] hover:bg-[#f59e0b]/20 cursor-pointer"
                    >
                      <ShieldAlert className="size-3.5" />
                      <span>Suspend</span>
                    </button>
                  ) : null}

                  {profile.status !== "Blocked" ? (
                    <button
                      type="button"
                      onClick={() => setStatusModalMode("block")}
                      className="inline-flex items-center gap-1.5 h-8 rounded-lg border border-[#eb4137]/40 bg-[#eb4137]/10 px-3 text-xs font-medium text-[#eb4137] hover:bg-[#eb4137]/20 cursor-pointer"
                    >
                      <Ban className="size-3.5" />
                      <span>Block</span>
                    </button>
                  ) : null}

                  <button
                    type="button"
                    disabled={logoutMut.isPending}
                    onClick={() => logoutMut.mutate()}
                    className="inline-flex items-center gap-1.5 h-8 rounded-lg border border-[#d5d7da] bg-white px-3 text-xs font-medium text-[#171717] hover:bg-[#fafafa] cursor-pointer"
                  >
                    <LogOut className="size-3.5" />
                    <span>Logout Devices</span>
                  </button>
                </div>
              </div>

              {/* Direct Communication & Financial Quick Actions Bar */}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-[#e5e5e5]">
                <div className="flex flex-wrap items-center gap-2">
                  {telHref ? (
                    <a
                      href={telHref}
                      className="inline-flex items-center gap-1.5 h-8 rounded-lg border border-[#d5d7da] bg-white px-3 text-xs font-medium text-[#171717] hover:bg-[#fafafa]"
                    >
                      <Phone className="size-3.5 text-[#286cf0]" />
                      <span>Call</span>
                    </a>
                  ) : null}

                  <button
                    type="button"
                    onClick={() => openComms("whatsapp")}
                    className="inline-flex items-center gap-1.5 h-8 rounded-lg border border-[#248b53]/30 bg-[#248b53]/10 px-3 text-xs font-medium text-[#248b53] hover:bg-[#248b53]/20 cursor-pointer"
                  >
                    <MessageSquare className="size-3.5" />
                    <span>Send WhatsApp</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => openComms("email")}
                    className="inline-flex items-center gap-1.5 h-8 rounded-lg border border-[#d5d7da] bg-white px-3 text-xs font-medium text-[#171717] hover:bg-[#fafafa] cursor-pointer"
                  >
                    <Mail className="size-3.5 text-[#286cf0]" />
                    <span>Send Email</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => openComms("push")}
                    className="inline-flex items-center gap-1.5 h-8 rounded-lg border border-[#286cf0]/30 bg-[#286cf0]/10 px-3 text-xs font-medium text-[#286cf0] hover:bg-[#286cf0]/20 cursor-pointer"
                  >
                    <Bell className="size-3.5" />
                    <span>Push Notification</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setNoticeOpen(true)}
                    className="inline-flex items-center gap-1.5 h-8 rounded-lg border border-[#d5d7da] bg-white px-3 text-xs font-medium text-[#171717] hover:bg-[#fafafa] cursor-pointer"
                  >
                    <ShieldAlert className="size-3.5 text-[#f59e0b]" />
                    <span>Post Notice</span>
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setActiveTab("wallet_loyalty")}
                    className="inline-flex items-center gap-1.5 h-8 rounded-lg border border-[#d5d7da] bg-white px-3 text-xs font-medium text-[#171717] hover:bg-[#fafafa] cursor-pointer"
                  >
                    <Wallet className="size-3.5 text-[#286cf0]" />
                    <span>Wallet / Loyalty (+/-)</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => openRefund("")}
                    className="inline-flex items-center gap-1.5 h-8 rounded-lg border border-[#eb4137]/30 bg-[#eb4137]/10 px-3 text-xs font-medium text-[#eb4137] hover:bg-[#eb4137]/20 cursor-pointer"
                  >
                    <RotateCcw className="size-3.5" />
                    <span>Issue Refund</span>
                  </button>
                </div>
              </div>
            </div>

            {/* 6 Customer 360 KPI Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3.5">
              <TappableKpiTile
                label="Total Spend"
                value={<AnimatedCounter value={Number(overview.totalSpent || 0)} format="inr" />}
                subtext={`Avg ₹${Math.round(overview.averageOrderValue || 0).toLocaleString("en-IN")}/order`}
                icon={<IndianRupee className="size-4" />}
                tone="primary"
                onClick={() => setActiveTab("orders")}
              />
              <TappableKpiTile
                label="Total Discount Claimed"
                value={<AnimatedCounter value={Number(overview.totalDiscountClaimed || 0)} format="inr" />}
                subtext={`Coupon ₹${Math.round(overview.couponDiscountTotal || 0).toLocaleString("en-IN")} · Member ₹${Math.round(overview.memberDiscountTotal || 0).toLocaleString("en-IN")}`}
                icon={<Percent className="size-4" />}
                onClick={() => setActiveTab("orders")}
              />
              <TappableKpiTile
                label="Total Orders"
                value={<AnimatedCounter value={Number(overview.totalOrders || 0)} format="number" />}
                subtext={`${overview.completedOrders} delivered · ${overview.cancelledOrders} cancelled`}
                icon={<ShoppingBag className="size-4" />}
                onClick={() => setActiveTab("orders")}
              />
              <TappableKpiTile
                label="Wallet Balance"
                value={<AnimatedCounter value={Number(overview.walletBalance || 0)} format="inr" />}
                subtext={`Cashback ₹${Math.round(data.wallet?.totalCashback || 0)} · Ref ₹${overview.referralEarnings || 0}`}
                icon={<Wallet className="size-4" />}
                onClick={() => setActiveTab("wallet_loyalty")}
              />
              <TappableKpiTile
                label="Loyalty Points"
                value={<AnimatedCounter value={Number(overview.loyaltyPoints || 0)} format="number" />}
                subtext={`${overview.loyaltyLevel} (${data.loyalty?.progressPercent ?? 0}%)`}
                icon={<Award className="size-4" />}
                onClick={() => setActiveTab("wallet_loyalty")}
              />
              <TappableKpiTile
                label="Refunds Received"
                value={<AnimatedCounter value={Number(overview.totalRefunded || 0)} format="inr" />}
                subtext={`${(data.refunds || []).length} refund record(s)`}
                icon={<RotateCcw className="size-4" />}
                tone={(overview.totalRefunded || 0) > 0 ? "danger" : "default"}
                onClick={() => setActiveTab("refunds_support")}
              />
            </div>

            {/* 6 Workspace Navigation Tabs */}
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar border-b border-[#e5e5e5] pb-2">
              {(
                [
                  { id: "orders", label: `Orders & Discounts (${data.orders.length})` },
                  { id: "wallet_loyalty", label: "Wallet (+/-) & Loyalty (+/-)" },
                  { id: "kyc_addresses", label: `KYC & Addresses (${data.addresses.length})` },
                  {
                    id: "refunds_support",
                    label: `Refunds & Support (${(data.refunds || []).length + data.support.length})`,
                  },
                  {
                    id: "notices_comms",
                    label: `Notices & Comms (${(data.notices || []).length + (data.communications || []).length})`,
                  },
                  { id: "security", label: "Sessions & Security" },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`shrink-0 rounded-lg px-3.5 py-2 text-xs font-medium transition-colors cursor-pointer ${
                    activeTab === tab.id
                      ? "bg-[#171717] text-white"
                      : "bg-white border border-[#e5e5e5] text-[#717680] hover:text-[#171717]"
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {/* TAB 1: ORDERS & DISCOUNTS */}
            {activeTab === "orders" ? (
              <div className="space-y-4">
                <div className="grid grid-cols-1 md:grid-cols-4 gap-3.5">
                  <div className="rounded-lg border border-[#e5e5e5] bg-white p-4">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-[#717680]">
                      Favorite Service
                    </p>
                    <p className="mt-1 text-sm font-semibold text-[#171717]">
                      {overview.favoriteService || "—"}
                    </p>
                  </div>
                  <div className="rounded-lg border border-[#e5e5e5] bg-white p-4">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-[#717680]">
                      Preferred Partner
                    </p>
                    <p className="mt-1 text-sm font-semibold text-[#171717]">
                      {overview.favoritePartner || "—"}
                    </p>
                  </div>
                  <div className="rounded-lg border border-[#e5e5e5] bg-white p-4">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-[#717680]">
                      Membership Plan
                    </p>
                    <p className="mt-1 text-sm font-semibold text-[#171717]">
                      {data.membership?.plan || "Standard"} ({data.membership?.status || "Inactive"})
                    </p>
                  </div>
                  <div className="rounded-lg border border-[#e5e5e5] bg-white p-4">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-[#717680]">
                      Referral Code
                    </p>
                    <p className="mt-1 text-sm font-mono font-semibold text-[#286cf0]">
                      {overview.referralCode || "—"} ({overview.referredCount || 0} referred)
                    </p>
                  </div>
                </div>

                <PanelCard
                  title={`Customer Order History (${data.orders.length})`}
                  actions={
                    <button
                      type="button"
                      disabled={data.orders.length === 0}
                      onClick={() => exportCsvData(`customer_${profile.id}_orders`, data.orders)}
                      className="inline-flex items-center gap-1.5 h-8 rounded-lg border border-[#d5d7da] bg-white px-3 text-xs font-medium text-[#171717] hover:bg-[#fafafa] disabled:opacity-50 cursor-pointer"
                    >
                      <Download className="size-3.5" />
                      <span>Export Orders CSV</span>
                    </button>
                  }
                >
                  <div className="overflow-x-auto">
                    <table className="table-default">
                      <thead>
                        <tr>
                          <th>Order</th>
                          <th>Service & Store</th>
                          <th>Placed On</th>
                          <th>Order Total</th>
                          <th>Discount / Coupon</th>
                          <th>Payment</th>
                          <th>Status</th>
                          <th className="text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody>
                        {data.orders.length === 0 ? (
                          <tr>
                            <td colSpan={8} className="text-center py-8 text-xs text-[#717680]">
                              No orders placed yet by this customer.
                            </td>
                          </tr>
                        ) : (
                          data.orders.map((o) => (
                            <tr key={o.id}>
                              <td className="font-mono font-semibold text-[#286cf0]">
                                {o.code || o.id}
                              </td>
                              <td>
                                <div className="font-medium text-[#171717]">{o.service || "Laundry"}</div>
                                <div className="text-[11px] text-[#717680]">{o.partner || "—"}</div>
                              </td>
                              <td className="text-xs text-[#717680]">
                                {formatCustDateTime(o.placedOn)}
                              </td>
                              <td className="font-semibold tabular-nums text-[#171717]">
                                {o.total || `₹${o.amount ?? 0}`}
                              </td>
                              <td className="text-xs">
                                {Number(o.discount || 0) > 0 ? (
                                  <div>
                                    <span className="font-semibold text-[#248b53]">
                                      -₹{Number(o.discount).toLocaleString("en-IN")}
                                    </span>
                                    {o.couponCode ? (
                                      <span className="ml-1.5 rounded bg-[#f5f5f5] px-1.5 py-0.5 font-mono text-[10px] text-[#171717]">
                                        {o.couponCode}
                                      </span>
                                    ) : null}
                                  </div>
                                ) : (
                                  <span className="text-[#717680]">₹0</span>
                                )}
                              </td>
                              <td className="text-xs uppercase font-medium text-[#717680]">
                                {o.paymentStatus || "—"}
                              </td>
                              <td>
                                <StatusPill status={o.status} />
                              </td>
                              <td className="text-right">
                                <div className="inline-flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => openRefund(o.id)}
                                    className="inline-flex items-center gap-1 h-7 rounded-md border border-[#eb4137]/30 bg-white px-2 text-[11px] font-medium text-[#eb4137] hover:bg-[#eb4137]/5 cursor-pointer"
                                  >
                                    <RotateCcw className="size-3" />
                                    <span>Refund</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      void navigate({
                                        to: "/orders/$orderId" as any,
                                        params: { orderId: o.id } as any,
                                      })
                                    }
                                    className="inline-flex items-center gap-1 h-7 rounded-md bg-[#286cf0] px-2.5 text-[11px] font-medium text-white hover:bg-[#1e5bd8] cursor-pointer"
                                  >
                                    <span>Order 360°</span>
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
            ) : null}

            {/* TAB 2: WALLET (+/-) & LOYALTY (+/-) — EXCLUSIVELY INSIDE CUSTOMER 360° */}
            {activeTab === "wallet_loyalty" ? (
              <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
                {/* Wallet (+/-) Governance Panel */}
                <PanelCard
                  title="Wallet Balance & (+/-) Adjustments"
                  actions={
                    <span className="text-sm font-bold tabular-nums text-[#286cf0]">
                      Balance: ₹{Number(data.wallet?.balance || 0).toLocaleString("en-IN")}
                    </span>
                  }
                >
                  <div className="space-y-4">
                    <div className="grid grid-cols-3 gap-2.5 text-xs">
                      <div className="rounded-lg border border-[#e5e5e5] bg-[#fafafa] p-3">
                        <p className="text-[#717680]">Total Cashback</p>
                        <p className="mt-0.5 font-semibold tabular-nums text-[#171717]">
                          ₹{Number(data.wallet?.totalCashback || 0).toLocaleString("en-IN")}
                        </p>
                      </div>
                      <div className="rounded-lg border border-[#e5e5e5] bg-[#fafafa] p-3">
                        <p className="text-[#717680]">Refund Credits</p>
                        <p className="mt-0.5 font-semibold tabular-nums text-[#171717]">
                          ₹{Number(data.wallet?.totalRefund || 0).toLocaleString("en-IN")}
                        </p>
                      </div>
                      <div className="rounded-lg border border-[#e5e5e5] bg-[#fafafa] p-3">
                        <p className="text-[#717680]">Referral Rewards</p>
                        <p className="mt-0.5 font-semibold tabular-nums text-[#171717]">
                          ₹{Number(data.wallet?.referralRewards || 0).toLocaleString("en-IN")}
                        </p>
                      </div>
                    </div>

                    <div className="rounded-lg border border-[#e5e5e5] bg-[#fafafa] p-4 space-y-3 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-[#171717]">
                          Adjust Customer Wallet (+/-)
                        </span>
                        <div className="inline-flex rounded-lg border border-[#d5d7da] bg-white p-0.5">
                          <button
                            type="button"
                            onClick={() => setWalletDirection(1)}
                            className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium cursor-pointer ${
                              walletDirection === 1
                                ? "bg-[#248b53] text-white"
                                : "text-[#717680]"
                            }`}
                          >
                            <Plus className="size-3" />
                            <span>Add (+)</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setWalletDirection(-1)}
                            className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium cursor-pointer ${
                              walletDirection === -1
                                ? "bg-[#eb4137] text-white"
                                : "text-[#717680]"
                            }`}
                          >
                            <Minus className="size-3" />
                            <span>Deduct (-)</span>
                          </button>
                        </div>
                      </div>

                      <div className="flex flex-wrap gap-1.5">
                        {[50, 100, 250, 500].map((preset) => (
                          <button
                            key={preset}
                            type="button"
                            onClick={() => setWalletAmount(String(preset))}
                            className="rounded-md border border-[#d5d7da] bg-white px-2.5 py-1 font-medium text-[#171717] hover:border-[#286cf0] cursor-pointer"
                          >
                            {walletDirection > 0 ? `+₹${preset}` : `-₹${preset}`}
                          </button>
                        ))}
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                        <input
                          type="number"
                          min="1"
                          step="1"
                          value={walletAmount}
                          onChange={(e) => setWalletAmount(e.target.value)}
                          placeholder="Amount ₹"
                          className="h-9 rounded-lg border border-[#d5d7da] bg-white px-3 text-xs text-[#171717] focus:border-[#286cf0] focus:outline-none"
                        />
                        <input
                          value={walletReason}
                          onChange={(e) => setWalletReason(e.target.value)}
                          placeholder="Reason (e.g. Goodwill credit / Reversal)"
                          className="sm:col-span-2 h-9 rounded-lg border border-[#d5d7da] bg-white px-3 text-xs text-[#171717] focus:border-[#286cf0] focus:outline-none"
                        />
                      </div>

                      <div className="flex justify-end">
                        <button
                          type="button"
                          disabled={
                            !(Number(walletAmount) > 0) ||
                            !walletReason.trim() ||
                            walletMut.isPending
                          }
                          onClick={() => walletMut.mutate()}
                          className={`inline-flex items-center gap-1.5 h-8 rounded-lg px-3.5 text-xs font-medium text-white disabled:opacity-50 cursor-pointer ${
                            walletDirection > 0
                              ? "bg-[#248b53] hover:bg-[#1e7445]"
                              : "bg-[#eb4137] hover:bg-[#d33329]"
                          }`}
                        >
                          {walletDirection > 0 ? (
                            <Plus className="size-3.5" />
                          ) : (
                            <Minus className="size-3.5" />
                          )}
                          <span>
                            {walletMut.isPending
                              ? "Updating..."
                              : walletDirection > 0
                              ? "Credit Wallet"
                              : "Deduct Wallet"}
                          </span>
                        </button>
                      </div>
                    </div>

                    <div className="overflow-x-auto max-h-80 overflow-y-auto">
                      <table className="table-default">
                        <thead>
                          <tr>
                            <th>Type</th>
                            <th>Amount</th>
                            <th>Balance After</th>
                            <th>Reason</th>
                            <th>Timestamp</th>
                          </tr>
                        </thead>
                        <tbody>
                          {(data.wallet?.ledger || []).length === 0 ? (
                            <tr>
                              <td colSpan={5} className="text-center py-6 text-xs text-[#717680]">
                                No wallet transactions recorded yet.
                              </td>
                            </tr>
                          ) : (
                            (data.wallet?.ledger || []).map((tx, idx) => {
                              const typeStr = String(tx.type || "").toLowerCase();
                              const isDebit =
                                Number(tx.amount || 0) < 0 ||
                                typeStr.includes("debit") ||
                                typeStr.includes("order-payment");
                              return (
                                <tr key={tx.id || tx._id || idx}>
                                  <td>
                                    <StatusPill status={tx.type || "Transaction"} />
                                  </td>
                                  <td
                                    className={`font-semibold tabular-nums ${
                                      !isDebit ? "text-[#248b53]" : "text-[#eb4137]"
                                    }`}
                                  >
                                    {isDebit ? "-" : "+"}₹
                                    {Math.abs(Number(tx.amount || 0)).toLocaleString("en-IN")}
                                  </td>
                                  <td className="tabular-nums text-[#717680]">
                                    {tx.balanceAfter !== undefined && tx.balanceAfter !== null
                                      ? `₹${Number(tx.balanceAfter).toLocaleString("en-IN")}`
                                      : "—"}
                                  </td>
                                  <td className="text-xs text-[#171717]">{tx.reason || "—"}</td>
                                  <td className="text-xs text-[#717680]">
                                    {formatCustDateTime(tx.createdAt)}
                                  </td>
                                </tr>
                              );
                            })
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </PanelCard>

                {/* Loyalty (+/-) Governance Panel */}
                <PanelCard
                  title="Loyalty Points, Tier & (+/-) Adjustments"
                  actions={
                    <div className="text-right">
                      <span className="text-sm font-bold tabular-nums text-[#286cf0]">
                        {Number(data.loyalty?.points || 0).toLocaleString("en-IN")} pts
                      </span>
                      {(data.loyalty?.pendingPoints || 0) > 0 ? (
                        <p className="text-[11px] font-medium text-[#717680]">
                          +{data.loyalty?.pendingPoints} pending delivery unlock
                        </p>
                      ) : null}
                    </div>
                  }
                >
                  <div className="space-y-4">
                    <div className="rounded-lg border border-[#e5e5e5] bg-[#fafafa] p-3.5 text-xs space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-[#171717]">
                          Current Tier: {data.loyalty?.level || "Bronze Tier"}
                        </span>
                        <span className="text-[#717680]">
                          Next: {data.loyalty?.nextLevel || "Silver Tier"} (
                          {data.loyalty?.progressPercent ?? 0}%)
                        </span>
                      </div>
                      <div className="h-2 w-full rounded-full bg-[#e5e5e5] overflow-hidden">
                        <div
                          className="h-full rounded-full bg-[#286cf0] transition-all"
                          style={{
                            width: `${Math.min(
                              100,
                              Math.max(4, Number(data.loyalty?.progressPercent ?? 0))
                            )}%`,
                          }}
                        />
                      </div>
                    </div>

                    <div className="rounded-lg border border-[#e5e5e5] bg-[#fafafa] p-4 space-y-3 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-[#171717]">
                          Adjust Loyalty Points (+/-)
                        </span>
                        <div className="inline-flex rounded-lg border border-[#d5d7da] bg-white p-0.5">
                          <button
                            type="button"
                            onClick={() => setLoyaltyDirection(1)}
                            className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium cursor-pointer ${
                              loyaltyDirection === 1
                                ? "bg-[#248b53] text-white"
                                : "text-[#717680]"
                            }`}
                          >
                            <Plus className="size-3" />
                            <span>Award (+)</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setLoyaltyDirection(-1)}
                            className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium cursor-pointer ${
                              loyaltyDirection === -1
                                ? "bg-[#eb4137] text-white"
                                : "text-[#717680]"
                            }`}
                          >
                            <Minus className="size-3" />
                            <span>Deduct (-)</span>
                          </button>
                        </div>
                      </div>

                      <div className="flex flex-wrap gap-1.5">
                        {[50, 100, 250, 500].map((preset) => (
                          <button
                            key={preset}
                            type="button"
                            onClick={() => setLoyaltyPoints(String(preset))}
                            className="rounded-md border border-[#d5d7da] bg-white px-2.5 py-1 font-medium text-[#171717] hover:border-[#286cf0] cursor-pointer"
                          >
                            {loyaltyDirection > 0 ? `+${preset} pts` : `-${preset} pts`}
                          </button>
                        ))}
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                        <input
                          type="number"
                          min="1"
                          step="1"
                          value={loyaltyPoints}
                          onChange={(e) => setLoyaltyPoints(e.target.value)}
                          placeholder="Points"
                          className="h-9 rounded-lg border border-[#d5d7da] bg-white px-3 text-xs text-[#171717] focus:border-[#286cf0] focus:outline-none"
                        />
                        <input
                          value={loyaltyReason}
                          onChange={(e) => setLoyaltyReason(e.target.value)}
                          placeholder="Reason (e.g. Milestone bonus / Adjustment)"
                          className="sm:col-span-2 h-9 rounded-lg border border-[#d5d7da] bg-white px-3 text-xs text-[#171717] focus:border-[#286cf0] focus:outline-none"
                        />
                      </div>

                      <div className="flex justify-end">
                        <button
                          type="button"
                          disabled={
                            !(Number(loyaltyPoints) > 0) ||
                            !loyaltyReason.trim() ||
                            loyaltyMut.isPending
                          }
                          onClick={() => loyaltyMut.mutate()}
                          className={`inline-flex items-center gap-1.5 h-8 rounded-lg px-3.5 text-xs font-medium text-white disabled:opacity-50 cursor-pointer ${
                            loyaltyDirection > 0
                              ? "bg-[#286cf0] hover:bg-[#1e5bd8]"
                              : "bg-[#eb4137] hover:bg-[#d33329]"
                          }`}
                        >
                          {loyaltyDirection > 0 ? (
                            <Plus className="size-3.5" />
                          ) : (
                            <Minus className="size-3.5" />
                          )}
                          <span>
                            {loyaltyMut.isPending
                              ? "Updating..."
                              : loyaltyDirection > 0
                              ? "Add Loyalty Points"
                              : "Deduct Loyalty Points"}
                          </span>
                        </button>
                      </div>
                    </div>

                    <div className="overflow-x-auto max-h-80 overflow-y-auto">
                      <table className="table-default">
                        <thead>
                          <tr>
                            <th>Action</th>
                            <th>Points</th>
                            <th>Balance After</th>
                            <th>Reason</th>
                            <th>Timestamp</th>
                          </tr>
                        </thead>
                        <tbody>
                          {(data.loyalty?.ledger || []).length === 0 ? (
                            <tr>
                              <td colSpan={5} className="text-center py-6 text-xs text-[#717680]">
                                No loyalty adjustments recorded yet.
                              </td>
                            </tr>
                          ) : (
                            (data.loyalty?.ledger || []).map((row) => (
                              <tr key={row.id}>
                                <td className="capitalize font-medium text-[#171717]">
                                  {row.action}
                                </td>
                                <td
                                  className={`font-semibold tabular-nums ${
                                    row.points >= 0 ? "text-[#248b53]" : "text-[#eb4137]"
                                  }`}
                                >
                                  {row.points >= 0 ? `+${row.points}` : row.points} pts
                                </td>
                                <td className="tabular-nums text-[#717680]">
                                  {row.newPoints} pts
                                </td>
                                <td className="text-xs text-[#171717]">{row.reason}</td>
                                <td className="text-xs text-[#717680]">
                                  {formatCustDateTime(row.createdAt)}
                                </td>
                              </tr>
                            ))
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </PanelCard>
              </div>
            ) : null}

            {/* TAB 3: KYC & SAVED ADDRESSES */}
            {activeTab === "kyc_addresses" ? (
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
                <PanelCard
                  title="KYC & Identity Verification"
                  actions={
                    <button
                      type="button"
                      onClick={() => setKycOpen(true)}
                      className="inline-flex items-center gap-1 h-8 rounded-lg bg-[#286cf0] px-3 text-xs font-medium text-white hover:bg-[#1e5bd8] cursor-pointer"
                    >
                      <ShieldCheck className="size-3.5" />
                      <span>Edit / Verify KYC</span>
                    </button>
                  }
                >
                  <div className="space-y-3 text-xs">
                    <div className="flex items-center justify-between py-1.5 border-b border-[#e5e5e5]">
                      <span className="text-[#717680]">Verification Status</span>
                      <StatusPill status={data.kyc?.kycStatus || "Pending Verification"} />
                    </div>
                    <div className="flex items-center justify-between py-1.5 border-b border-[#e5e5e5]">
                      <span className="text-[#717680]">Phone OTP Verified</span>
                      <span className="font-semibold text-[#171717]">
                        {data.kyc?.phoneVerified ? "Verified" : "Pending"}
                      </span>
                    </div>
                    <div className="flex items-center justify-between py-1.5 border-b border-[#e5e5e5]">
                      <span className="text-[#717680]">Email Verified</span>
                      <span className="font-semibold text-[#171717]">
                        {data.kyc?.emailVerified ? "Verified" : "Pending"}
                      </span>
                    </div>
                    <div className="flex items-center justify-between py-1.5 border-b border-[#e5e5e5]">
                      <span className="text-[#717680]">DPDP Privacy Consent</span>
                      <span className="font-semibold text-[#171717]">
                        {data.kyc?.dpdpConsent ? "Accepted" : "Not Recorded"}
                      </span>
                    </div>
                    <div className="flex items-center justify-between py-1.5 border-b border-[#e5e5e5]">
                      <span className="text-[#717680]">ID Document</span>
                      <span className="font-semibold text-[#171717]">
                        {data.kyc?.idType || "—"} {data.kyc?.idNumber ? `· ${data.kyc.idNumber}` : ""}
                      </span>
                    </div>
                    <div className="flex items-center justify-between py-1.5 border-b border-[#e5e5e5]">
                      <span className="text-[#717680]">Billing GSTIN</span>
                      <span className="font-mono font-semibold text-[#171717]">
                        {data.kyc?.gstin || "Not Provided"}
                      </span>
                    </div>
                    {data.kyc?.verifiedAt ? (
                      <div className="flex items-center justify-between py-1.5 border-b border-[#e5e5e5]">
                        <span className="text-[#717680]">Verified By</span>
                        <span className="font-medium text-[#171717]">
                          {data.kyc.verifiedBy || "Admin"} ({formatCustDateTime(data.kyc.verifiedAt)})
                        </span>
                      </div>
                    ) : null}
                    {data.kyc?.kycNotes ? (
                      <div className="rounded-lg border border-[#e5e5e5] bg-[#fafafa] p-3 text-[#717680]">
                        Notes: <span className="text-[#171717]">{data.kyc.kycNotes}</span>
                      </div>
                    ) : null}
                  </div>
                </PanelCard>

                <PanelCard
                  title={`Saved Delivery Addresses (${data.addresses.length})`}
                  className="lg:col-span-2"
                >
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {data.addresses.length === 0 ? (
                      <div className="md:col-span-2 text-center py-8 text-xs text-[#717680]">
                        No saved addresses found for this customer.
                      </div>
                    ) : (
                      data.addresses.map((addr) => (
                        <div
                          key={addr.id}
                          className="rounded-lg border border-[#e5e5e5] bg-[#fafafa] p-4 space-y-1.5 text-xs"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="inline-flex items-center gap-1.5 font-semibold text-[#171717]">
                              <MapPin className="size-3.5 text-[#286cf0]" />
                              <span>{addr.label || addr.type || "Address"}</span>
                            </span>
                            {addr.isDefault ? (
                              <span className="rounded-full bg-[#286cf0]/10 px-2 py-0.5 text-[10px] font-semibold text-[#286cf0]">
                                Default
                              </span>
                            ) : null}
                          </div>
                          <p className="text-[#171717] leading-relaxed">
                            {addr.fullAddress || addr.formatted || "—"}
                          </p>
                          <p className="text-[#717680]">
                            City: <span className="font-medium text-[#171717]">{addr.city || "—"}</span>
                            {" · "}
                            PIN: <span className="font-mono font-medium text-[#171717]">{addr.pincode || "—"}</span>
                          </p>
                          {addr.landmark ? (
                            <p className="text-[#717680]">Landmark: {addr.landmark}</p>
                          ) : null}
                        </div>
                      ))
                    )}
                  </div>
                </PanelCard>
              </div>
            ) : null}

            {/* TAB 4: REFUNDS, SUPPORT & MUTUAL REVIEWS */}
            {activeTab === "refunds_support" ? (
              <div className="space-y-5">
                <PanelCard
                  title={`Issued Refunds (${(data.refunds || []).length})`}
                  actions={
                    <button
                      type="button"
                      onClick={() => openRefund("")}
                      className="inline-flex items-center gap-1.5 h-8 rounded-lg bg-[#eb4137] px-3 text-xs font-medium text-white hover:bg-[#d33329] cursor-pointer"
                    >
                      <RotateCcw className="size-3.5" />
                      <span>Issue Refund</span>
                    </button>
                  }
                >
                  <div className="overflow-x-auto">
                    <table className="table-default">
                      <thead>
                        <tr>
                          <th>Refund #</th>
                          <th>Order ID</th>
                          <th>Amount</th>
                          <th>Method</th>
                          <th>Reason</th>
                          <th>Status</th>
                          <th>Date</th>
                        </tr>
                      </thead>
                      <tbody>
                        {(data.refunds || []).length === 0 ? (
                          <tr>
                            <td colSpan={7} className="text-center py-6 text-xs text-[#717680]">
                              No refunds issued for this customer.
                            </td>
                          </tr>
                        ) : (
                          (data.refunds || []).map((ref, idx) => (
                            <tr key={ref.id || ref._id || idx}>
                              <td className="font-mono font-semibold text-[#171717]">
                                {ref.refundNumber || ref.id || "—"}
                              </td>
                              <td className="font-mono text-xs text-[#286cf0]">
                                {ref.orderId || "General"}
                              </td>
                              <td className="font-semibold tabular-nums text-[#eb4137]">
                                ₹{Number(ref.amount || 0).toLocaleString("en-IN")}
                              </td>
                              <td className="uppercase text-xs font-medium text-[#717680]">
                                {ref.method || "—"}
                              </td>
                              <td className="text-xs text-[#171717]">{ref.reason || "—"}</td>
                              <td>
                                <StatusPill status={ref.status || "Pending"} />
                              </td>
                              <td className="text-xs text-[#717680]">
                                {formatCustDateTime(ref.createdAt)}
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </PanelCard>

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                  <PanelCard title={`Support Tickets (${data.support.length})`}>
                    <div className="overflow-x-auto">
                      <table className="table-default">
                        <thead>
                          <tr>
                            <th>Ticket</th>
                            <th>Subject</th>
                            <th>Priority</th>
                            <th>Status</th>
                            <th>Created</th>
                          </tr>
                        </thead>
                        <tbody>
                          {data.support.length === 0 ? (
                            <tr>
                              <td colSpan={5} className="text-center py-6 text-xs text-[#717680]">
                                No support tickets logged.
                              </td>
                            </tr>
                          ) : (
                            data.support.map((t) => (
                              <tr key={t.id}>
                                <td className="font-mono text-xs text-[#171717]">{t.id}</td>
                                <td className="text-xs font-medium text-[#171717]">{t.subject}</td>
                                <td className="text-xs capitalize text-[#717680]">{t.priority || "normal"}</td>
                                <td>
                                  <StatusPill status={t.status} />
                                </td>
                                <td className="text-xs text-[#717680]">
                                  {formatCustDateTime(t.createdAt)}
                                </td>
                              </tr>
                            ))
                          )}
                        </tbody>
                      </table>
                    </div>
                  </PanelCard>

                  <PanelCard title={`360° Reviews & Courtesy (${(data.reviews || []).length})`}>
                    <div className="space-y-2.5">
                      {(data.reviews || []).length === 0 ? (
                        <p className="text-center py-6 text-xs text-[#717680]">
                          No mutual review entries associated with this customer yet.
                        </p>
                      ) : (
                        (data.reviews || []).map((rv, idx) => (
                          <div
                            key={String(rv["id"] || idx)}
                            className="rounded-lg border border-[#e5e5e5] bg-[#fafafa] p-3 text-xs space-y-1"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-semibold text-[#171717]">
                                {String(rv["orderCode"] || rv["orderId"] || "Order Review")} ·{" "}
                                {String(rv["direction"] || rv["role"] || "Review")}
                              </span>
                              <span className="inline-flex items-center gap-1 font-bold text-[#f59e0b]">
                                <Star className="size-3.5 fill-current" />
                                <span>{Number(rv["rating"] || 5).toFixed(1)}</span>
                              </span>
                            </div>
                            {rv["comment"] ? (
                              <p className="text-[#171717]">{String(rv["comment"])}</p>
                            ) : null}
                            <p className="text-[#717680]">
                              {formatCustDateTime(String(rv["createdAt"] || ""))}
                            </p>
                          </div>
                        ))
                      )}
                    </div>
                  </PanelCard>
                </div>
              </div>
            ) : null}

            {/* TAB 5: NOTICES, OUTREACH COMMS, NOTES & TAGS */}
            {activeTab === "notices_comms" ? (
              <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
                <PanelCard
                  title={`Account Notices (${(data.notices || []).length})`}
                  actions={
                    <button
                      type="button"
                      onClick={() => setNoticeOpen(true)}
                      className="inline-flex items-center gap-1.5 h-8 rounded-lg bg-[#171717] px-3 text-xs font-medium text-white hover:bg-[#333] cursor-pointer"
                    >
                      <Plus className="size-3.5" />
                      <span>Post Notice</span>
                    </button>
                  }
                >
                  <div className="space-y-2.5">
                    {(data.notices || []).length === 0 ? (
                      <p className="text-center py-6 text-xs text-[#717680]">
                        No formal account notices posted.
                      </p>
                    ) : (
                      (data.notices || []).map((n, idx) => (
                        <div
                          key={n.id || n._id || idx}
                          className="rounded-lg border border-[#e5e5e5] bg-[#fafafa] p-3.5 text-xs space-y-1"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-[#171717]">{n.title}</span>
                            <StatusPill status={n.severity || "info"} />
                          </div>
                          <p className="text-[#171717]">{n.message}</p>
                          <p className="text-[#717680]">
                            {n.author || "Admin"} · {formatCustDateTime(n.createdAt)}
                          </p>
                        </div>
                      ))
                    )}
                  </div>
                </PanelCard>

                <PanelCard
                  title={`Outreach Log — Push / WhatsApp / Email (${(data.communications || []).length})`}
                  actions={
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => openComms("push")}
                        className="h-7 rounded-md bg-[#286cf0] px-2.5 text-[11px] font-medium text-white cursor-pointer"
                      >
                        Push
                      </button>
                      <button
                        type="button"
                        onClick={() => openComms("whatsapp")}
                        className="h-7 rounded-md bg-[#248b53] px-2.5 text-[11px] font-medium text-white cursor-pointer"
                      >
                        WhatsApp
                      </button>
                      <button
                        type="button"
                        onClick={() => openComms("email")}
                        className="h-7 rounded-md border border-[#d5d7da] bg-white px-2.5 text-[11px] font-medium text-[#171717] cursor-pointer"
                      >
                        Email
                      </button>
                    </div>
                  }
                >
                  <div className="space-y-2.5 max-h-96 overflow-y-auto">
                    {(data.communications || []).length === 0 ? (
                      <p className="text-center py-6 text-xs text-[#717680]">
                        No Push, WhatsApp, or Email dispatches logged yet.
                      </p>
                    ) : (
                      (data.communications || []).map((c) => (
                        <div
                          key={c.id}
                          className="rounded-lg border border-[#e5e5e5] bg-[#fafafa] p-3.5 text-xs space-y-1"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-[#171717]">
                              [{c.channel.toUpperCase()}] {c.title}
                            </span>
                            <StatusPill status={c.deliveryStatus || "sent"} />
                          </div>
                          <p className="text-[#171717]">{c.message}</p>
                          <p className="text-[#717680]">
                            {c.sentBy} · {formatCustDateTime(c.createdAt)}
                          </p>
                        </div>
                      ))
                    )}
                  </div>
                </PanelCard>

                {/* CRM Notes */}
                <PanelCard title={`Internal CRM Notes (${data.notes.length})`}>
                  <div className="space-y-3 text-xs">
                    <div className="flex gap-2">
                      <input
                        value={newNote}
                        onChange={(e) => setNewNote(e.target.value)}
                        placeholder="Add private ops note..."
                        className="h-9 flex-1 rounded-lg border border-[#d5d7da] px-3 text-xs text-[#171717] focus:border-[#286cf0] focus:outline-none"
                      />
                      <button
                        type="button"
                        disabled={!newNote.trim() || noteMut.isPending}
                        onClick={() => noteMut.mutate()}
                        className="h-9 rounded-lg bg-[#286cf0] px-3.5 text-xs font-medium text-white hover:bg-[#1e5bd8] disabled:opacity-50 cursor-pointer"
                      >
                        Add Note
                      </button>
                    </div>

                    <div className="space-y-2">
                      {data.notes.map((n) => (
                        <div
                          key={n.id}
                          className="rounded-lg border border-[#e5e5e5] bg-[#fafafa] p-3"
                        >
                          <p className="text-[#171717]">{n.note}</p>
                          <p className="mt-1 text-[11px] text-[#717680]">
                            {n.author} · {formatCustDateTime(n.at)}
                          </p>
                        </div>
                      ))}
                    </div>
                  </div>
                </PanelCard>

                {/* CRM Tags */}
                <PanelCard title="Customer Segment Tags">
                  <div className="space-y-3 text-xs">
                    <div className="flex gap-2">
                      <input
                        value={newTag}
                        onChange={(e) => setNewTag(e.target.value)}
                        placeholder="Add tag (e.g. Corporate, Priority)..."
                        className="h-9 flex-1 rounded-lg border border-[#d5d7da] px-3 text-xs text-[#171717] focus:border-[#286cf0] focus:outline-none"
                      />
                      <button
                        type="button"
                        disabled={!newTag.trim() || tagsMut.isPending}
                        onClick={() => {
                          const t = newTag.trim();
                          if (!t || currentTags.includes(t)) return;
                          tagsMut.mutate([...currentTags, t]);
                        }}
                        className="h-9 rounded-lg bg-[#171717] px-3.5 text-xs font-medium text-white hover:bg-[#333] disabled:opacity-50 cursor-pointer"
                      >
                        Add Tag
                      </button>
                    </div>

                    <div className="flex flex-wrap gap-2">
                      {currentTags.map((tg) => (
                        <span
                          key={tg}
                          className="inline-flex items-center gap-1.5 rounded-full border border-[#e5e5e5] bg-[#fafafa] px-3 py-1 text-xs font-medium text-[#171717]"
                        >
                          <Tag className="size-3 text-[#286cf0]" />
                          <span>{tg}</span>
                          <button
                            type="button"
                            onClick={() =>
                              tagsMut.mutate(currentTags.filter((x) => x !== tg))
                            }
                            className="text-[#717680] hover:text-[#eb4137] cursor-pointer"
                          >
                            <X className="size-3" />
                          </button>
                        </span>
                      ))}
                    </div>
                  </div>
                </PanelCard>
              </div>
            ) : null}

            {/* TAB 6: SESSIONS & SECURITY */}
            {activeTab === "security" ? (
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
                <PanelCard title="Account Security & Device State">
                  <div className="space-y-3 text-xs">
                    <div className="flex items-center justify-between py-1.5 border-b border-[#e5e5e5]">
                      <span className="text-[#717680]">Account State</span>
                      <StatusPill status={data.security?.status || profile.status} />
                    </div>
                    <div className="flex items-center justify-between py-1.5 border-b border-[#e5e5e5]">
                      <span className="text-[#717680]">Active Device Sessions</span>
                      <span className="font-semibold text-[#171717]">
                        {data.security?.activeSessions ?? 0}
                      </span>
                    </div>
                    <div className="flex items-center justify-between py-1.5 border-b border-[#e5e5e5]">
                      <span className="text-[#717680]">Primary Device</span>
                      <span className="inline-flex items-center gap-1 font-medium text-[#171717]">
                        <Smartphone className="size-3.5 text-[#717680]" />
                        <span>{data.security?.deviceInfo || profile.deviceInfo}</span>
                      </span>
                    </div>
                    <div className="flex items-center justify-between py-1.5 border-b border-[#e5e5e5]">
                      <span className="text-[#717680]">Last Known IP</span>
                      <span className="font-mono text-[#171717]">
                        {data.security?.ipAddress || "—"}
                      </span>
                    </div>
                    <div className="flex items-center justify-between py-1.5 border-b border-[#e5e5e5]">
                      <span className="text-[#717680]">Registered On</span>
                      <span className="text-[#171717]">
                        {formatCustDateTime(data.security?.registrationTimestamp)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between py-1.5">
                      <span className="text-[#717680]">Last Seen</span>
                      <span className="text-[#171717]">
                        {formatCustDateTime(data.security?.lastLoginTimestamp)}
                      </span>
                    </div>

                    <button
                      type="button"
                      disabled={logoutMut.isPending}
                      onClick={() => logoutMut.mutate()}
                      className="w-full inline-flex items-center justify-center gap-1.5 h-9 rounded-lg border border-[#d5d7da] bg-[#fafafa] text-xs font-medium text-[#171717] hover:bg-[#f0f0f0] cursor-pointer"
                    >
                      <KeyRound className="size-3.5" />
                      <span>Force Logout All Sessions</span>
                    </button>
                  </div>
                </PanelCard>

                <PanelCard
                  title="Recent Activity & Login Audit Trail"
                  className="lg:col-span-2"
                >
                  <div className="overflow-x-auto">
                    <table className="table-default">
                      <thead>
                        <tr>
                          <th>Timestamp</th>
                          <th>Event / Device</th>
                          <th>Source / IP</th>
                        </tr>
                      </thead>
                      <tbody>
                        {data.activity.map((act, idx) => (
                          <tr key={idx}>
                            <td className="text-xs text-[#717680]">
                              {formatCustDateTime(act.date)}
                            </td>
                            <td className="text-xs font-medium text-[#171717]">
                              {act.event}
                            </td>
                            <td className="text-xs text-[#717680]">{act.source}</td>
                          </tr>
                        ))}
                        {(data.security?.loginHistory || []).map((lh, idx) => (
                          <tr key={`lh-${idx}`}>
                            <td className="text-xs text-[#717680]">
                              {formatCustDateTime(lh.at)}
                            </td>
                            <td className="text-xs font-medium text-[#171717]">
                              {lh.action || lh.device}
                            </td>
                            <td className="text-xs font-mono text-[#717680]">{lh.ip}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </PanelCard>
              </div>
            ) : null}
          </>
        ) : null}
      </div>

      {/* Interactive Governance Dialogs */}
      {profile && data ? (
        <>
          <CustomerRefundDialog
            open={refundOpen}
            customerId={customerId}
            customerName={profile.name}
            orders={data.orders}
            defaultOrderId={refundDefaultOrderId}
            onClose={() => setRefundOpen(false)}
          />
          <CustomerCommsDialog
            open={commsOpen}
            initialChannel={commsChannel}
            customerId={customerId}
            customerName={profile.name}
            phone={profile.phone}
            email={profile.email}
            onClose={() => setCommsOpen(false)}
          />
          <CustomerNoticeDialog
            open={noticeOpen}
            customerId={customerId}
            customerName={profile.name}
            onClose={() => setNoticeOpen(false)}
          />
          <CustomerStatusDialog
            open={statusModalMode !== null}
            mode={statusModalMode || "suspend"}
            customerId={customerId}
            customerName={profile.name}
            onClose={() => setStatusModalMode(null)}
          />
          <CustomerKycDialog
            open={kycOpen}
            customerId={customerId}
            customerName={profile.name}
            initialKyc={data.kyc}
            onClose={() => setKycOpen(false)}
          />
        </>
      ) : null}
    </AdminShell>
  );
}

