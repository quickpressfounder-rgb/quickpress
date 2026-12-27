import { useMemo, useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Activity,
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  Ban,
  Building2,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  ExternalLink,
  Eye,
  FileCheck,
  FileText,
  History,
  IndianRupee,
  Landmark,
  Layers,
  MapPin,
  MessageSquare,
  PackageCheck,
  PauseCircle,
  Percent,
  Phone,
  PlayCircle,
  Printer,
  RefreshCw,
  Send,
  ShieldCheck,
  Star,
  Store,
  TrendingUp,
  Truck,
  UserRound,
  Wallet,
  X,
} from "lucide-react";
import { toast } from "sonner";

import { PanelCard, TappableKpiTile } from "../layout/PagePrimitives";
import { AnimatedCounter } from "../ui/AnimatedCounter";
import {
  addPartnerNote,
  fetchPartner360,
  resendPartnerAgreement,
  unblockPartner,
} from "../../api/partners";
import { formatGstModeLabel, formatInr, formatPartnerTrack } from "../../lib/partners-kpis";
import { exportCsvData } from "../../lib/crm-pdf-export";
import { adminRoutes } from "../../navigation/admin-routes";
import { PartnerRequestsHistoryBox } from "./PartnerRequestsHistoryBox";
import {
  ApprovePartnerDialog,
  CommissionRateDialog,
  KycTrackGstDialog,
  LocationGpsDialog,
  NotifyPartnerDialog,
  PhotoLightboxDialog,
  RejectPartnerDialog,
  SuspendBlockPartnerDialog,
  WalletAdjustDialog,
} from "./PartnerManagementDialogs";

type TabId =
  | "overview"
  | "legal"
  | "orders"
  | "wallet"
  | "services"
  | "reviews"
  | "history";

function formatTimestamp(ts?: string | null): string {
  if (!ts) return "—";
  try {
    const d = new Date(ts);
    if (Number.isNaN(d.getTime())) return String(ts);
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

export function Partner360Workspace({ partnerId }: { partnerId: string }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [activeTab, setActiveTab] = useState<TabId>("overview");
  const [orderSearch, setOrderSearch] = useState("");
  const [orderStatusFilter, setOrderStatusFilter] = useState("all");
  const [activityCat, setActivityCat] = useState("all");
  const [newNote, setNewNote] = useState("");

  // Dialog states
  const [approveOpen, setApproveOpen] = useState(false);
  const [rejectOpen, setRejectOpen] = useState(false);
  const [suspendBlockMode, setSuspendBlockMode] = useState<"suspend" | "block" | null>(null);
  const [walletOpen, setWalletOpen] = useState(false);
  const [kycModalOpen, setKycModalOpen] = useState(false);
  const [commissionModalOpen, setCommissionModalOpen] = useState(false);
  const [locationModalOpen, setLocationModalOpen] = useState(false);
  const [notifyOpen, setNotifyOpen] = useState(false);
  const [lightbox, setLightbox] = useState<{ src: string; title: string } | null>(null);

  const p360Query = useQuery({
    queryKey: ["admin", "partners", "360", partnerId],
    queryFn: () => fetchPartner360(partnerId),
    staleTime: 15000,
  });

  const invalidate = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["admin", "partners"] }),
      queryClient.invalidateQueries({ queryKey: ["admin", "partner-approvals"] }),
      queryClient.refetchQueries({ queryKey: ["admin", "partners", "command"] }),
      p360Query.refetch(),
    ]);
  };

  const unblockMutation = useMutation({
    mutationFn: () => unblockPartner(partnerId, "Admin restored partner access"),
    onSuccess: () => {
      toast.success("Partner store restored & activated!");
      invalidate();
    },
    onError: (err: any) => toast.error(err?.message || "Failed to unblock partner."),
  });

  const resendMutation = useMutation({
    mutationFn: () => resendPartnerAgreement(partnerId),
    onSuccess: (res) => {
      toast.success(res?.message || "Merchant agreement link sent.");
      invalidate();
    },
    onError: (err: any) => toast.error(err?.message || "Failed to send agreement email."),
  });

  const noteMutation = useMutation({
    mutationFn: (text: string) => addPartnerNote(partnerId, text),
    onSuccess: () => {
      toast.success("Admin note saved to audit ledger.");
      setNewNote("");
      invalidate();
    },
    onError: (err: any) => toast.error(err?.message || "Failed to add note."),
  });

  const data = p360Query.data;
  const h = data?.header;
  const ov = data?.overview;
  const kyc = data?.kyc;
  const wallet = data?.wallet;

  const commRatePct = Number(
    (h as any)?.commissionRatePct ??
      data?.commission?.currentRate ??
      (Number(h?.commissionRate ?? 0.25) > 1
        ? Number(h?.commissionRate)
        : Math.round(Number(h?.commissionRate ?? 0.25) * 100))
  );
  const partnerSharePct = Number(
    (h as any)?.partnerSharePct ?? Math.max(0, 100 - commRatePct)
  );

  const filteredOrders = useMemo(() => {
    const list = data?.orders || [];
    const q = orderSearch.trim().toLowerCase();
    return list.filter((o) => {
      if (orderStatusFilter !== "all") {
        const st = String(o.status || "").toLowerCase();
        if (orderStatusFilter === "delivered" && st !== "delivered") return false;
        if (orderStatusFilter === "cancelled" && st !== "cancelled") return false;
        if (orderStatusFilter === "active" && (st === "delivered" || st === "cancelled")) return false;
      }
      if (q) {
        const hay = `${o.id} ${o.customer} ${o.services} ${o.rider} ${o.status}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [data?.orders, orderSearch, orderStatusFilter]);

  const photoItems = useMemo(() => {
    if (!h) return [];
    const items = [
      { title: "Store Owner Photo", tag: "Owner Selfie", url: h.ownerPhoto, num: h.ownerName },
      { title: "Storefront Logo", tag: "Branding", url: h.logo, num: h.businessName },
      { title: "Store Facade Banner", tag: "Storefront", url: h.banner, num: h.city },
      { title: "Aadhaar Front", tag: "UIDAI Front", url: h.aadhaarFront, num: h.aadhaar ? `XXXX ${h.aadhaar.slice(-4)}` : "—" },
      { title: "Aadhaar Back", tag: "Address KYC", url: h.aadhaarBack, num: h.pincode || "—" },
      { title: "PAN Card Photo", tag: "Tax PAN", url: h.panCard, num: h.pan || "Pending" },
      { title: "Cancelled Cheque", tag: "Bank Proof", url: h.chequePhoto, num: h.bankName || "—" },
      { title: "Digital E-Signature", tag: "SLA Sign", url: h.signatureUrl, num: kyc?.agreementVersion || "SLA" },
      ...((h as any).franchiseNocUrl
        ? [{ title: "Franchise NOC", tag: "Collab NOC", url: String((h as any).franchiseNocUrl), num: h.parentBrandName || "NOC" }]
        : []),
      ...((h.gallery || []).slice(0, 4).map((gUrl, idx) => ({
        title: `Machinery / Shop #${idx + 1}`,
        tag: "Facility Photo",
        url: gUrl,
        num: "Shop Floor",
      }))),
    ];
    return items;
  }, [h, kyc?.agreementVersion]);

  const exportFullDossier = () => {
    if (!data || !h || !ov) return;
    const lines = [
      "QUICKPRESS STORE 360° AUDIT DOSSIER",
      `Store: ${h.businessName} (#${h.id})`,
      `Owner: ${h.ownerName} · Phone: ${h.phone} · Email: ${h.email || "—"}`,
      `City/Address: ${h.address || ""}, ${h.city} (${h.pincode || "—"})`,
      `Track: ${formatPartnerTrack(h.partnerType)} | GST: ${formatGstModeLabel((kyc as any)?.gstRegistrationType)} | Fleet: ${h.usesOwnRiders ? "Own Store Riders" : "QuickPress Captain Fleet"}`,
      `Commission: ${commRatePct}% | Partner Share: ${partnerSharePct}% | MOV: ₹${h.minimumOrderValue || 249}`,
      `Lifetime GMV: ₹${ov.lifetimeGmv ?? ov.grossRevenue} | Lifetime Earnings: ₹${ov.lifetimeEarnings ?? ov.partnerEarnings} | Today Earnings: ₹${ov.todayEarnings ?? 0}`,
      `Live Wallet Balance: ₹${wallet?.balance ?? 0} | Settled Payout: ₹${ov.settledPayout ?? 0} | Pending Settlement: ₹${ov.pendingPayout ?? 0}`,
      `PAN: ${h.pan || "Pending"} | GSTIN: ${kyc?.gstin || "Unregistered"} | Bank: ${h.bankName || "—"} (${h.accountNumber || "—"} / ${h.ifsc || "—"})`,
    ].join("\n");
    const blob = new Blob([lines], { type: "text/plain;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `Store_360_${h.businessName.replace(/\s+/g, "_")}_${h.id}.txt`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success("Store 360° audit summary downloaded.");
  };

  if (p360Query.isLoading && !data) {
    return (
      <div className="rounded-2xl border border-border bg-card p-16 text-center space-y-3">
        <RefreshCw className="size-7 text-primary animate-spin mx-auto" />
        <p className="text-sm font-black text-foreground">Loading Store 360° Workspace...</p>
      </div>
    );
  }

  if (p360Query.isError || !h || !ov) {
    return (
      <div className="rounded-2xl border border-destructive/35 bg-destructive/10 p-8 text-center space-y-3">
        <AlertCircle className="size-8 text-destructive mx-auto" />
        <p className="text-sm font-black text-destructive">
          Partner store #{partnerId} could not be loaded.
        </p>
        <button
          type="button"
          onClick={() => void navigate({ to: adminRoutes.partners })}
          className="inline-flex items-center gap-1.5 h-9 rounded-xl bg-primary px-4 text-xs font-bold text-primary-foreground cursor-pointer"
        >
          <ArrowLeft className="size-3.5" />
          <span>Back to Partners Directory</span>
        </button>
      </div>
    );
  }

  const isSuspendedOrBlocked =
    h.status === "TEMPORARILY_SUSPENDED" || h.status === "PERMANENTLY_BLOCKED";

  return (
    <div className="space-y-5">
      {/* Breadcrumb + Top Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-xs font-bold text-muted-foreground">
          <button
            type="button"
            onClick={() => void navigate({ to: adminRoutes.partners })}
            className="inline-flex items-center gap-1 rounded-xl border border-border bg-card px-2.5 py-1.5 text-foreground hover:bg-accent cursor-pointer"
          >
            <ArrowLeft className="size-3.5" />
            <span>Partners Directory</span>
          </button>
          <span>/</span>
          <span className="text-foreground font-black truncate max-w-[260px]">
            {h.businessName}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void p360Query.refetch()}
            className="inline-flex items-center gap-1.5 h-8 rounded-xl border border-border bg-card px-3 text-xs font-bold text-foreground hover:bg-accent cursor-pointer"
          >
            <RefreshCw className={`size-3.5 ${p360Query.isFetching ? "animate-spin" : ""}`} />
            <span>Refresh</span>
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 h-8 rounded-xl border border-border bg-card px-3 text-xs font-bold text-foreground hover:bg-accent cursor-pointer"
          >
            <Printer className="size-3.5" />
            <span>Print</span>
          </button>
          <button
            type="button"
            onClick={exportFullDossier}
            className="inline-flex items-center gap-1.5 h-8 rounded-xl bg-primary px-3 text-xs font-bold text-primary-foreground hover:opacity-95 cursor-pointer"
          >
            <Download className="size-3.5" />
            <span>Export Dossier</span>
          </button>
        </div>
      </div>

      {/* Store Hero Header + Instant Governance Actions */}
      <div className="rounded-2xl border border-border bg-card p-5 space-y-4 shadow-2xs">
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4">
          <div className="flex items-start gap-4 min-w-0">
            <button
              type="button"
              onClick={() => {
                const src = h.logo || h.ownerPhoto;
                if (src) setLightbox({ src, title: h.businessName });
              }}
              className="relative size-16 rounded-2xl border border-border bg-background flex items-center justify-center font-black text-xl text-primary overflow-hidden shrink-0 cursor-pointer"
            >
              {h.logo || h.ownerPhoto ? (
                <img src={h.logo || h.ownerPhoto} alt={h.businessName} className="w-full h-full object-cover" />
              ) : (
                <span>{h.businessName.slice(0, 2).toUpperCase()}</span>
              )}
              <span
                className={`absolute -bottom-0.5 -right-0.5 size-3.5 rounded-full border-2 border-background ${
                  h.isOnline ? "bg-primary" : "bg-muted-foreground/50"
                }`}
              />
            </button>

            <div className="min-w-0 space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-xl font-black text-foreground tracking-tight truncate">
                  {h.businessName}
                </h2>
                <span
                  className={`rounded-lg border px-2 py-0.5 text-[10px] font-black uppercase ${
                    h.status === "ACTIVE"
                      ? "border-primary/40 bg-background text-primary"
                      : isSuspendedOrBlocked || h.status === "REJECTED"
                      ? "border-destructive/40 bg-destructive/10 text-destructive"
                      : "border-amber-500/40 bg-background text-amber-700"
                  }`}
                >
                  {h.status.replace(/_/g, " ")}
                </span>
                <span className="rounded-lg border border-border bg-background px-2 py-0.5 text-[10px] font-bold text-foreground">
                  {h.isOnline ? "Online & Open" : "Offline"}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard?.writeText(h.id);
                    toast.success("Partner ID copied");
                  }}
                  className="inline-flex items-center gap-1 rounded-lg border border-border bg-background px-2 py-0.5 text-[10px] font-mono font-bold text-muted-foreground hover:text-foreground cursor-pointer"
                >
                  <span>#{h.id}</span>
                  <Copy className="size-3" />
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-semibold text-muted-foreground">
                <span className="inline-flex items-center gap-1 text-foreground">
                  <UserRound className="size-3.5 text-primary" />
                  {h.ownerName}
                </span>
                {h.phone ? (
                  <a href={`tel:${h.phone}`} className="inline-flex items-center gap-1 hover:text-primary font-mono">
                    <Phone className="size-3.5 text-primary" />
                    {h.phone}
                  </a>
                ) : null}
                <span>{h.email || "No email"}</span>
                <span className="inline-flex items-center gap-1">
                  <MapPin className="size-3.5 text-primary" />
                  {h.address ? `${h.address}, ` : ""}
                  {h.city} {h.pincode ? `(${h.pincode})` : ""}
                </span>
              </div>
            </div>
          </div>

          {/* Instant Action Bar — Approve, Reject, Wallet Topup, KYC, Suspend, Block */}
          <div className="flex flex-wrap items-center gap-2 shrink-0 pt-2 xl:pt-0 border-t xl:border-t-0 border-border/70">
            {h.status !== "ACTIVE" ? (
              <button
                type="button"
                onClick={() => setApproveOpen(true)}
                className="inline-flex items-center gap-1.5 h-8.5 rounded-xl bg-primary px-3.5 text-xs font-bold text-primary-foreground hover:opacity-95 cursor-pointer"
              >
                <Check className="size-3.5" />
                <span>Approve Store</span>
              </button>
            ) : null}

            {isSuspendedOrBlocked ? (
              <button
                type="button"
                disabled={unblockMutation.isPending}
                onClick={() => unblockMutation.mutate()}
                className="inline-flex items-center gap-1.5 h-8.5 rounded-xl bg-primary px-3.5 text-xs font-bold text-primary-foreground hover:opacity-95 cursor-pointer"
              >
                <PlayCircle className="size-3.5" />
                <span>Restore / Unblock</span>
              </button>
            ) : null}

            {h.status !== "REJECTED" ? (
              <button
                type="button"
                onClick={() => setRejectOpen(true)}
                className="inline-flex items-center gap-1 h-8.5 rounded-xl border border-destructive/40 bg-background px-3 text-xs font-bold text-destructive hover:bg-destructive/10 cursor-pointer"
              >
                <X className="size-3.5" />
                <span>Reject</span>
              </button>
            ) : null}

            <button
              type="button"
              onClick={() => setWalletOpen(true)}
              className="inline-flex items-center gap-1.5 h-8.5 rounded-xl border border-primary/40 bg-background px-3 text-xs font-bold text-primary hover:bg-accent cursor-pointer"
            >
              <Wallet className="size-3.5" />
              <span>Wallet Top-Up</span>
            </button>

            <button
              type="button"
              onClick={() => setKycModalOpen(true)}
              className="inline-flex items-center gap-1.5 h-8.5 rounded-xl border border-border bg-background px-3 text-xs font-bold text-foreground hover:bg-accent cursor-pointer"
            >
              <ShieldCheck className="size-3.5 text-primary" />
              <span>KYC · GST · Track</span>
            </button>

            {h.status === "ACTIVE" ? (
              <button
                type="button"
                onClick={() => setSuspendBlockMode("suspend")}
                className="inline-flex items-center gap-1 h-8.5 rounded-xl border border-amber-500/40 bg-background px-3 text-xs font-bold text-amber-700 hover:bg-accent cursor-pointer"
              >
                <PauseCircle className="size-3.5" />
                <span>Suspend</span>
              </button>
            ) : null}

            {h.status !== "PERMANENTLY_BLOCKED" ? (
              <button
                type="button"
                onClick={() => setSuspendBlockMode("block")}
                className="inline-flex items-center gap-1 h-8.5 rounded-xl border border-destructive/40 bg-background px-3 text-xs font-bold text-destructive hover:bg-destructive/10 cursor-pointer"
              >
                <Ban className="size-3.5" />
                <span>Block</span>
              </button>
            ) : null}

            <button
              type="button"
              onClick={() => setNotifyOpen(true)}
              className="inline-flex items-center gap-1 h-8.5 rounded-xl border border-border bg-background px-3 text-xs font-bold text-foreground hover:bg-accent cursor-pointer"
            >
              <Send className="size-3.5 text-primary" />
              <span>Notify</span>
            </button>
          </div>
        </div>

        {/* Track · GST · Fleet · Rate & MOV Governance Strip (Store 360°) */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-3 border-t border-border/70">
          <div className="rounded-xl border border-border bg-background p-3 flex items-start justify-between gap-2">
            <div>
              <p className="text-[10px] font-bold uppercase text-muted-foreground">Track &amp; Brand</p>
              <p className="mt-1 text-xs font-black text-foreground">
                {formatPartnerTrack(h.partnerType)}
                {h.parentBrandName ? ` · ${h.parentBrandName}` : ""}
              </p>
              <p className="mt-0.5 text-[11px] font-semibold text-muted-foreground">
                {h.partnerType === "franchise_collab"
                  ? h.franchiseNocVerified
                    ? "Franchise NOC Verified ✓"
                    : "NOC Pending Verification"
                  : h.tumbleDryerVerified
                  ? "4h Express Tumble Dryer Verified ✓"
                  : "Standard Turnaround Store"}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setKycModalOpen(true)}
              className="rounded-lg border border-border bg-card px-2 py-1 text-[10px] font-bold text-primary hover:bg-accent cursor-pointer shrink-0"
            >
              Edit
            </button>
          </div>

          <div className="rounded-xl border border-border bg-background p-3">
            <div className="flex items-center justify-between gap-2">
              <p className="text-[10px] font-bold uppercase text-muted-foreground">GST &amp; FY ₹20L Monitor</p>
              <span className="text-[10px] font-mono font-bold text-primary">
                TDS {(h as any).tdsRatePct ?? 0.1}%
              </span>
            </div>
            <p className="mt-1 text-xs font-black text-foreground">
              {formatGstModeLabel((kyc as any)?.gstRegistrationType)}
            </p>
            <div className="mt-1.5 flex items-center justify-between text-[10px] font-semibold text-muted-foreground">
              <span>FY Item GMV: {formatInr(Number((h as any).fyGmv || 0))}</span>
              <span>{Number((h as any).fyGmvUtilizationPct || 0)}% of ₹20L</span>
            </div>
          </div>

          <div className="rounded-xl border border-border bg-background p-3 flex items-start justify-between gap-2">
            <div>
              <p className="text-[10px] font-bold uppercase text-muted-foreground">Fleet &amp; MOV Floor</p>
              <p className="mt-1 text-xs font-black text-foreground">
                {h.usesOwnRiders ? "Own Store Riders (Self-Delivery)" : "QuickPress Captain Fleet"}
              </p>
              <p className="mt-0.5 text-[11px] font-semibold text-muted-foreground">
                MOV ₹{h.minimumOrderValue || 249}+ · Subsidy:{" "}
                <strong className="text-foreground capitalize">{h.deliverySubsidyOwner || "partner"}</strong>
              </p>
            </div>
            <button
              type="button"
              onClick={() => setKycModalOpen(true)}
              className="rounded-lg border border-border bg-card px-2 py-1 text-[10px] font-bold text-primary hover:bg-accent cursor-pointer shrink-0"
            >
              MOV
            </button>
          </div>

          <div className="rounded-xl border border-border bg-background p-3 flex items-center justify-between gap-2">
            <div>
              <p className="text-[10px] font-bold uppercase text-muted-foreground">Rate · Commission &amp; MOV</p>
              <p className="mt-1 text-xs font-black text-foreground tabular-nums">
                {commRatePct}% Comm · {partnerSharePct}% Store
              </p>
              <p className="mt-0.5 text-[11px] font-semibold text-muted-foreground tabular-nums">
                MOV ₹{h.minimumOrderValue || 249}+ · KYC:{" "}
                <strong className="text-foreground">{kyc?.status || h.kycStatus}</strong>
              </p>
            </div>
            <button
              type="button"
              onClick={() => setCommissionModalOpen(true)}
              className="rounded-lg border border-border bg-card px-2.5 py-1.5 text-[11px] font-bold text-primary hover:bg-accent cursor-pointer shrink-0"
            >
              Edit %
            </button>
          </div>
        </div>
      </div>

      {/* 6-Card Financial & Operational Telemetry Strip */}
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
        <TappableKpiTile
          label="Lifetime Earnings"
          icon={<TrendingUp className="size-3.5" />}
          tone="primary"
          value={
            <AnimatedCounter
              value={Number(ov.lifetimeEarnings ?? ov.partnerEarnings ?? 0)}
              format="inr"
            />
          }
          subtext={`Settled ${formatInr(ov.settledPayout ?? 0)} · Due ${formatInr(ov.pendingPayout ?? 0)}`}
          onClick={() => setActiveTab("wallet")}
        />
        <TappableKpiTile
          label="Today's Earnings"
          icon={<Clock className="size-3.5" />}
          tone="primary"
          value={<AnimatedCounter value={Number(ov.todayEarnings ?? 0)} format="inr" />}
          subtext={`Today ${ov.todayOrders ?? 0} orders · GMV ${formatInr(ov.todayGmv ?? 0)}`}
          onClick={() => setActiveTab("orders")}
        />
        <TappableKpiTile
          label="Live Wallet Balance"
          icon={<Wallet className="size-3.5" />}
          value={<AnimatedCounter value={Number(wallet?.balance ?? wallet?.currentBalance ?? 0)} format="inr" />}
          subtext="Tap for Ledger & Top-Up →"
          onClick={() => setActiveTab("wallet")}
        />
        <TappableKpiTile
          label="Reconciled Gross GMV"
          icon={<IndianRupee className="size-3.5" />}
          value={<AnimatedCounter value={Number(ov.lifetimeGmv ?? ov.grossRevenue ?? 0)} format="inr" />}
          subtext={`AOV ${formatInr(ov.aov ?? 0)} · Comm ${formatInr(ov.commission ?? 0)}`}
          onClick={() => setActiveTab("orders")}
        />
        <TappableKpiTile
          label="Orders & Fulfillment"
          icon={<PackageCheck className="size-3.5" />}
          value={<AnimatedCounter value={Number(ov.totalOrders ?? 0)} format="number" />}
          subtext={`${ov.completedOrders ?? 0} Deliv · ${ov.activeOrders ?? 0} Live · ${ov.cancelledOrders ?? 0} Canc`}
          onClick={() => setActiveTab("orders")}
        />
        <TappableKpiTile
          label="Rating & Complaints"
          icon={<Star className="size-3.5 text-amber-500 fill-amber-500" />}
          tone={(data?.complaints?.openCount || 0) > 0 ? "danger" : "default"}
          value={<span>{Number(ov.rating || 5).toFixed(1)} / 5.0</span>}
          subtext={`${data?.ratings?.totalReviews ?? 0} reviews · ${data?.complaints?.openCount ?? 0}/${data?.complaints?.totalCount ?? 0} complaints`}
          onClick={() => setActiveTab("reviews")}
        />
      </div>

      {/* Tabs Container */}
      <div className="rounded-2xl border border-border bg-background overflow-hidden shadow-2xs">
        <div className="border-b border-border bg-card px-4 overflow-x-auto no-scrollbar">
          <div className="flex items-center gap-1 min-w-max">
            {(
              [
                { id: "overview", label: "Overview & Facility", icon: Building2 },
                { id: "legal", label: "All Legal, Bank & Photos", icon: FileCheck },
                { id: "orders", label: `Orders History (${(data?.orders || []).length})`, icon: Truck },
                { id: "wallet", label: "Wallet & Payouts", icon: Landmark },
                { id: "services", label: `Services & Own Fleet (${(data?.ownFleetStaff || []).length})`, icon: Layers },
                { id: "reviews", label: `Reviews & Complaints (${(data?.complaints?.totalCount || 0)})`, icon: MessageSquare },
                { id: "history", label: `Approval History & Notes (${(data?.approvalRequests || []).length})`, icon: History },
              ] as const
            ).map((t) => {
              const Icon = t.icon;
              const active = activeTab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setActiveTab(t.id)}
                  className={`inline-flex items-center gap-1.5 border-b-2 px-3.5 py-3 text-xs font-bold whitespace-nowrap cursor-pointer transition-colors ${
                    active
                      ? "border-primary text-primary"
                      : "border-transparent text-muted-foreground hover:text-foreground"
                  }`}
                >
                  <Icon className="size-3.5" />
                  <span>{t.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="p-5">
          {/* TAB 1: OVERVIEW & FACILITY */}
          {activeTab === "overview" && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <PanelCard
                title="Store Owner & Territory Location"
                description="Identity, dispatch coordinates & covered pincodes"
                icon={<MapPin className="size-4" />}
                actions={
                  <button
                    type="button"
                    onClick={() => setLocationModalOpen(true)}
                    className="rounded-lg border border-border bg-background px-2.5 py-1 text-[11px] font-bold text-primary hover:bg-accent cursor-pointer"
                  >
                    Edit GPS &amp; Address
                  </button>
                }
              >
                <div className="space-y-2 text-xs">
                  {[
                    ["Owner Name", h.ownerName],
                    ["Phone", h.phone || "—"],
                    ["Email", h.email || "—"],
                    ["DOB / Gender", `${h.dob || "—"} / ${h.gender || "—"}`],
                    ["Address", h.address || "—"],
                    ["City / Area", `${h.city} · ${h.area || h.zone || "Central"}`],
                    ["Service Pincodes", (h.servicePincodes || []).join(", ") || h.pincode || "—"],
                    [
                      "GPS Coordinates",
                      h.latitude != null && h.longitude != null
                        ? `${Number(h.latitude).toFixed(5)}, ${Number(h.longitude).toFixed(5)}`
                        : "Not Pinned",
                    ],
                  ].map(([k, v]) => (
                    <div key={k} className="flex justify-between gap-4 py-1.5 border-b border-border/60 last:border-0">
                      <span className="font-semibold text-muted-foreground">{k}</span>
                      <span className="font-bold text-foreground text-right">{v}</span>
                    </div>
                  ))}
                </div>
              </PanelCard>

              <PanelCard
                title="Machinery, Capacity & SLA Specifications"
                description="Commercial hardware, turnaround SLA & session metadata"
                icon={<Store className="size-4" />}
              >
                <div className="space-y-2 text-xs">
                  {[
                    ["Operational Hours", h.operationalHours || "09:00 AM - 09:00 PM"],
                    ["Turnaround SLA", `${h.turnaroundHours ?? 24} Hours`],
                    ["Delivery Radius", `${h.deliveryRadiusKm ?? 10} km`],
                    ["Workshop Floor Area", `${data?.specs?.floorAreaSqFt ?? 1200} sq. ft.`],
                    ["Commercial Washers", `${data?.specs?.washersCount ?? 6} Units (${data?.specs?.washersCapacityKg ?? 60} kg)`],
                    ["Commercial Dryers", `${data?.specs?.dryersCount ?? 4} Units (${data?.specs?.dryersCapacityKg ?? 40} kg)`],
                    ["Steam Boiler", data?.specs?.steamBoilerType || "Automatic Heavy Steam Boiler"],
                    ["Joined / Last Active", `${formatTimestamp(h.registrationTimestamp)} · ${h.lastActive}`],
                  ].map(([k, v]) => (
                    <div key={k} className="flex justify-between gap-4 py-1.5 border-b border-border/60 last:border-0">
                      <span className="font-semibold text-muted-foreground">{k}</span>
                      <span className="font-bold text-foreground text-right">{v}</span>
                    </div>
                  ))}
                </div>
              </PanelCard>
            </div>
          )}

          {/* TAB 2: ALL LEGAL, BANK & PHOTOS */}
          {activeTab === "legal" && (
            <div className="space-y-5">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <PanelCard
                  title="Statutory KYC, PAN & GSTIN Details"
                  description="Sec 194-O TDS, Option A GST & Digital SLA compliance"
                  icon={<ShieldCheck className="size-4" />}
                  actions={
                    <button
                      type="button"
                      onClick={() => setKycModalOpen(true)}
                      className="rounded-lg border border-border bg-background px-2.5 py-1 text-[11px] font-bold text-primary hover:bg-accent cursor-pointer"
                    >
                      Edit KYC / GST
                    </button>
                  }
                >
                  <div className="space-y-2 text-xs">
                    {[
                      ["KYC Status", kyc?.status || h.kycStatus],
                      ["GST Mode", formatGstModeLabel((kyc as any)?.gstRegistrationType)],
                      ["GSTIN", kyc?.gstin || "Unregistered (<₹20L)"],
                      ["Business PAN", `${h.pan || "Missing"} (${(h as any).tdsRatePct ?? 0.1}% TDS)`],
                      ["UIDAI Aadhaar", kyc?.aadhaarMasked || (h.aadhaar ? `XXXX XXXX ${h.aadhaar.slice(-4)}` : "Pending")],
                      ["SLA Version", kyc?.agreementVersion || "QP-SLA-2026-v4.2"],
                      ["SLA Signed", h.agreementStatus === "APPROVED" || data?.agreement?.signed ? `Executed ✓ (${formatTimestamp(h.agreementSignedAt || kyc?.signedAt)})` : "Pending Merchant Signature"],
                    ].map(([k, v]) => (
                      <div key={k} className="flex justify-between gap-4 py-1.5 border-b border-border/60 last:border-0">
                        <span className="font-semibold text-muted-foreground">{k}</span>
                        <span className="font-bold text-foreground text-right">{v}</span>
                      </div>
                    ))}
                  </div>
                  {!(h.agreementStatus === "APPROVED" || data?.agreement?.signed) ? (
                    <div className="mt-3 pt-3 border-t border-border/60 flex justify-end">
                      <button
                        type="button"
                        disabled={resendMutation.isPending}
                        onClick={() => resendMutation.mutate()}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-3 py-1.5 text-xs font-bold text-primary-foreground cursor-pointer"
                      >
                        <Send className="size-3.5" />
                        <span>Resend SLA Signing Link</span>
                      </button>
                    </div>
                  ) : null}
                </PanelCard>

                <PanelCard
                  title="Settlement Bank Account (NPCI)"
                  description="Verified beneficiary account for payout transfers"
                  icon={<Landmark className="size-4" />}
                >
                  <div className="space-y-2 text-xs">
                    {[
                      ["Bank Name", h.bankName || "Not Provided"],
                      ["Account Holder", h.accountHolder || h.ownerName],
                      ["Account Number", h.accountNumber || "Not Provided"],
                      ["IFSC Code", h.ifsc || "—"],
                      ["Bank Verified", kyc?.bankVerified ? "NPCI Verified ✓" : "Pending Verification"],
                    ].map(([k, v]) => (
                      <div key={k} className="flex justify-between gap-4 py-1.5 border-b border-border/60 last:border-0">
                        <span className="font-semibold text-muted-foreground">{k}</span>
                        <span className="font-mono font-bold text-foreground text-right">{v}</span>
                      </div>
                    ))}
                  </div>
                </PanelCard>
              </div>

              <PanelCard
                title={`All Uploaded Legal Documents & Store Photos (${photoItems.filter((i) => i.url).length}/${photoItems.length})`}
                description="Click any photo to zoom high-resolution proof in lightbox"
                icon={<Eye className="size-4" />}
              >
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                  {photoItems.map((doc) => (
                    <div
                      key={doc.title}
                      className="rounded-xl border border-border bg-card p-3 flex flex-col justify-between gap-2"
                    >
                      <div>
                        <div className="flex items-center justify-between text-[10px] font-bold uppercase text-muted-foreground">
                          <span>{doc.tag}</span>
                          <span className={doc.url ? "text-primary" : ""}>
                            {doc.url ? "Uploaded ✓" : "Missing"}
                          </span>
                        </div>
                        <p className="text-xs font-black text-foreground mt-1 mb-2 truncate">{doc.title}</p>
                        {doc.url ? (
                          <button
                            type="button"
                            onClick={() => setLightbox({ src: doc.url!, title: doc.title })}
                            className="group relative aspect-[4/3] w-full rounded-lg border border-border bg-background overflow-hidden cursor-pointer"
                          >
                            <img
                              src={doc.url}
                              alt={doc.title}
                              className="w-full h-full object-cover group-hover:scale-105 transition-transform"
                            />
                          </button>
                        ) : (
                          <div className="aspect-[4/3] w-full rounded-lg border border-dashed border-border bg-background flex items-center justify-center text-[11px] text-muted-foreground">
                            No Photo
                          </div>
                        )}
                      </div>
                      <div className="flex items-center justify-between text-[10px] font-mono text-muted-foreground">
                        <span className="truncate max-w-[140px]">{doc.num}</span>
                        {doc.url ? (
                          <button
                            type="button"
                            onClick={() => setLightbox({ src: doc.url!, title: doc.title })}
                            className="font-bold text-primary hover:underline cursor-pointer"
                          >
                            Zoom
                          </button>
                        ) : null}
                      </div>
                    </div>
                  ))}
                </div>
              </PanelCard>
            </div>
          )}

          {/* TAB 3: ORDERS HISTORY */}
          {activeTab === "orders" && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    value={orderSearch}
                    onChange={(e) => setOrderSearch(e.target.value)}
                    placeholder="Search #QP order, customer, rider..."
                    className="h-8 w-64 rounded-xl border border-input bg-card px-3 text-xs font-semibold"
                  />
                  <select
                    value={orderStatusFilter}
                    onChange={(e) => setOrderStatusFilter(e.target.value)}
                    className="h-8 rounded-xl border border-input bg-card px-2.5 text-xs font-bold"
                  >
                    <option value="all">All Statuses</option>
                    <option value="delivered">Delivered</option>
                    <option value="active">Active / In-Flight</option>
                    <option value="cancelled">Cancelled</option>
                  </select>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    if (filteredOrders.length > 0) exportCsvData(`partner_orders_${h.id}`, filteredOrders);
                  }}
                  className="inline-flex items-center gap-1.5 h-8 rounded-xl border border-border bg-card px-3 text-xs font-bold cursor-pointer"
                >
                  <Download className="size-3.5" />
                  <span>Export Orders CSV</span>
                </button>
              </div>

              {filteredOrders.length === 0 ? (
                <div className="py-10 text-center text-xs font-medium text-muted-foreground">
                  No orders found in this partner filter.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-border bg-card text-[11px] font-black uppercase tracking-wider text-muted-foreground">
                        <th className="py-2.5 px-3">Order</th>
                        <th className="py-2.5 px-3">Customer</th>
                        <th className="py-2.5 px-3">Service</th>
                        <th className="py-2.5 px-3 text-right">GMV</th>
                        <th className="py-2.5 px-3 text-right">Store Share</th>
                        <th className="py-2.5 px-3 text-right">Commission</th>
                        <th className="py-2.5 px-3">Payment</th>
                        <th className="py-2.5 px-3">Status / Fleet</th>
                        <th className="py-2.5 px-3 text-right">Order 360°</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/70 text-xs">
                      {filteredOrders.map((o) => (
                        <tr key={o.id} className="hover:bg-accent/25">
                          <td className="py-2.5 px-3 font-mono font-black text-foreground">
                            #{o.id}
                          </td>
                          <td className="py-2.5 px-3 font-bold">{o.customer}</td>
                          <td className="py-2.5 px-3 text-muted-foreground">
                            {o.services} ({o.itemsCount || 1})
                          </td>
                          <td className="py-2.5 px-3 text-right font-black tabular-nums">
                            {formatInr(o.amount)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-black tabular-nums text-primary">
                            {formatInr(o.partnerEarnings)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-semibold tabular-nums text-muted-foreground">
                            {formatInr(o.commission)}
                          </td>
                          <td className="py-2.5 px-3">
                            <span className="rounded-md border border-border bg-card px-1.5 py-0.5 text-[10px] font-bold">
                              {(o as any).paymentMode || "COD"} · {o.paymentStatus}
                            </span>
                          </td>
                          <td className="py-2.5 px-3">
                            <p className="font-bold capitalize">{String(o.status).replace(/_/g, " ")}</p>
                            <p className="text-[10px] text-muted-foreground">{o.rider}</p>
                          </td>
                          <td className="py-2.5 px-3 text-right">
                            <Link
                              to="/orders/$orderId"
                              params={{ orderId: o.id }}
                              className="inline-flex items-center gap-1 rounded-lg border border-border bg-background px-2 py-1 text-[10px] font-bold text-primary hover:bg-accent"
                            >
                              <span>Inspect</span>
                              <ExternalLink className="size-2.5" />
                            </Link>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {/* TAB 4: WALLET & PAYOUTS */}
          {activeTab === "wallet" && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-card p-4">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 flex-1">
                  <div>
                    <p className="text-[10px] font-bold uppercase text-muted-foreground">Live Wallet Balance</p>
                    <p className="text-xl font-black tabular-nums text-primary">
                      {formatInr(wallet?.balance ?? wallet?.currentBalance ?? 0)}
                    </p>
                  </div>
                  <div>
                    <p className="text-[10px] font-bold uppercase text-muted-foreground">Lifetime Net Earned</p>
                    <p className="text-xl font-black tabular-nums text-foreground">
                      {formatInr(ov.lifetimeEarnings ?? ov.partnerEarnings ?? 0)}
                    </p>
                  </div>
                  <div>
                    <p className="text-[10px] font-bold uppercase text-muted-foreground">Settled Bank Transfers</p>
                    <p className="text-xl font-black tabular-nums text-foreground">
                      {formatInr(ov.settledPayout ?? 0)}
                    </p>
                  </div>
                  <div>
                    <p className="text-[10px] font-bold uppercase text-muted-foreground">Pending Settlement</p>
                    <p className="text-xl font-black tabular-nums text-amber-700">
                      {formatInr(ov.pendingPayout ?? 0)}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setWalletOpen(true)}
                  className="inline-flex items-center gap-1.5 h-9 rounded-xl bg-primary px-4 text-xs font-bold text-primary-foreground hover:opacity-95 cursor-pointer shrink-0"
                >
                  <Wallet className="size-3.5" />
                  <span>Top-Up / Adjust Wallet</span>
                </button>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <PanelCard
                  title="Wallet Ledger & Manual Top-Ups"
                  description="Synchronized across Admin adjustments & Partner wallet"
                >
                  {(wallet?.transactions || []).length === 0 ? (
                    <p className="py-6 text-center text-xs text-muted-foreground">
                      No wallet transactions recorded yet.
                    </p>
                  ) : (
                    <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                      {(wallet?.transactions || []).map((tx) => (
                        <div
                          key={tx.id}
                          className="flex items-center justify-between rounded-xl border border-border bg-card px-3 py-2 text-xs"
                        >
                          <div className="min-w-0">
                            <p className="font-bold text-foreground truncate">{tx.ref}</p>
                            <p className="text-[10px] font-mono text-muted-foreground">
                              {tx.type} · {tx.date}
                            </p>
                          </div>
                          <span
                            className={`font-black tabular-nums shrink-0 ${
                              Number(tx.amount) >= 0 ? "text-primary" : "text-destructive"
                            }`}
                          >
                            {Number(tx.amount) >= 0 ? "+" : ""}
                            {formatInr(tx.amount)}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </PanelCard>

                <PanelCard
                  title="UTR Bank Settlement Payouts"
                  description={`Beneficiary: ${h.bankName || "—"} (${h.accountNumber || "—"})`}
                >
                  {(data?.settlements || []).length === 0 ? (
                    <p className="py-6 text-center text-xs text-muted-foreground">
                      No completed bank settlements yet.
                    </p>
                  ) : (
                    <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                      {(data?.settlements || []).map((s) => (
                        <div
                          key={s.id}
                          className="flex items-center justify-between rounded-xl border border-border bg-card px-3 py-2 text-xs"
                        >
                          <div>
                            <p className="font-mono font-bold text-foreground">
                              {s.id} · {s.utr || s.paymentReference}
                            </p>
                            <p className="text-[10px] text-muted-foreground">
                              {s.ordersCount || s.ordersIncluded} orders · {s.date}
                            </p>
                          </div>
                          <div className="text-right">
                            <p className="font-black tabular-nums text-primary">{formatInr(s.amount)}</p>
                            <p className="text-[10px] font-bold text-muted-foreground">{s.status}</p>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </PanelCard>
              </div>
            </div>
          )}

          {/* TAB 5: SERVICES & OWN FLEET */}
          {activeTab === "services" && (
            <div className="space-y-5">
              <div className="rounded-xl border border-primary/35 bg-card p-4 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-xs font-black text-foreground">
                    Live Store Commission Agreement: {partnerSharePct}% Store / {commRatePct}% QuickPress
                  </p>
                  <p className="text-[11px] font-medium text-muted-foreground">
                    Synced with Finance Engine overrides &amp; Checkout pricing
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setCommissionModalOpen(true)}
                  className="inline-flex items-center gap-1 h-8 rounded-xl border border-border bg-background px-3 text-xs font-bold text-primary cursor-pointer"
                >
                  <Percent className="size-3.5" />
                  <span>Change Commission %</span>
                </button>
              </div>

              <PanelCard title={`Configured Services (${(data?.services || []).length})`}>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  {(data?.services || []).map((svc: any, idx: number) => (
                    <div key={svc.id || svc.name || idx} className="rounded-xl border border-border bg-card p-3.5">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-black text-foreground truncate">{svc.name}</span>
                        <span className="text-[10px] font-bold text-primary">
                          {svc.enabled !== false ? "Active" : "Paused"}
                        </span>
                      </div>
                      <p className="mt-1.5 text-lg font-black tabular-nums text-foreground">
                        {String(svc.price).includes("/") ? `₹${svc.price}` : `₹${svc.price}/${svc.unit || "kg"}`}
                      </p>
                      <p className="text-[10px] font-semibold text-muted-foreground mt-1">
                        {svc.orders || 0} matched orders
                      </p>
                    </div>
                  ))}
                </div>
              </PanelCard>

              <PanelCard
                title={`Own-Fleet Store Staff Riders (${(data?.ownFleetStaff || []).length})`}
                description="Store staff delivery riders linked to this laundromat"
                icon={<Truck className="size-4" />}
              >
                {(data?.ownFleetStaff || []).length === 0 ? (
                  <p className="py-6 text-center text-xs text-muted-foreground">
                    No own-fleet delivery staff linked ({h.usesOwnRiders ? "Partner can add staff in Partner App" : "Using QuickPress Captain Fleet"}).
                  </p>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                    {(data?.ownFleetStaff || []).map((st) => (
                      <div
                        key={st.id}
                        className="rounded-xl border border-border bg-card p-3.5 flex items-center justify-between gap-2"
                      >
                        <div>
                          <p className="text-xs font-black text-foreground">{st.name}</p>
                          <p className="text-[11px] font-mono text-muted-foreground">{st.phone}</p>
                          <p className="text-[10px] font-semibold text-muted-foreground mt-0.5">
                            {st.vehicle} · {st.trips} trips · COD ₹{st.cashOnHand}
                          </p>
                        </div>
                        <Link
                          to="/crm/$entityType/$entityId"
                          params={{ entityType: "rider", entityId: st.id }}
                          className="rounded-lg border border-border bg-background px-2.5 py-1 text-[10px] font-bold text-primary hover:bg-accent"
                        >
                          360°
                        </Link>
                      </div>
                    ))}
                  </div>
                )}
              </PanelCard>
            </div>
          )}

          {/* TAB 6: REVIEWS & COMPLAINTS */}
          {activeTab === "reviews" && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <PanelCard
                title={`Customer & Captain Reviews (${(data?.ratings?.reviews || []).length})`}
                description={`Average Score: ${Number(ov.rating || 5).toFixed(1)} / 5.0`}
                icon={<Star className="size-4 text-amber-500 fill-amber-500" />}
              >
                {(data?.ratings?.reviews || []).length === 0 ? (
                  <p className="py-8 text-center text-xs text-muted-foreground">
                    No customer reviews submitted yet for this store.
                  </p>
                ) : (
                  <div className="space-y-2.5 max-h-96 overflow-y-auto pr-1">
                    {(data?.ratings?.reviews || []).map((rv: any, idx: number) => (
                      <div key={rv.id || idx} className="rounded-xl border border-border bg-card p-3">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-black text-foreground">
                            {rv.customer}
                          </span>
                          <span className="inline-flex items-center gap-1 rounded-md border border-border bg-background px-2 py-0.5 text-[11px] font-black">
                            <Star className="size-3 text-amber-500 fill-amber-500" />
                            {Number(rv.rating || 5).toFixed(1)}
                          </span>
                        </div>
                        <p className="mt-1.5 text-xs font-medium text-foreground/90">{rv.comment}</p>
                        <p className="mt-1 text-[10px] font-mono text-muted-foreground">
                          {rv.orderCode ? `#${rv.orderCode} · ` : ""}
                          {rv.date}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </PanelCard>

              <PanelCard
                title={`Store Complaints & Support Tickets (${data?.complaints?.totalCount ?? 0})`}
                description={`Open: ${data?.complaints?.openCount ?? 0} · Resolved: ${data?.complaints?.resolvedCount ?? 0}`}
                icon={<AlertTriangle className="size-4 text-destructive" />}
              >
                {(data?.complaints?.list || []).length === 0 ? (
                  <p className="py-8 text-center text-xs text-muted-foreground">
                    Zero complaints filed against this store.
                  </p>
                ) : (
                  <div className="space-y-2.5 max-h-96 overflow-y-auto pr-1">
                    {(data?.complaints?.list || []).map((tk: any) => (
                      <div key={tk.id} className="rounded-xl border border-border bg-card p-3">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-black text-foreground">{tk.subject}</span>
                          <span
                            className={`rounded-md border px-2 py-0.5 text-[10px] font-black ${
                              String(tk.status).toLowerCase() === "resolved"
                                ? "border-primary/35 bg-background text-primary"
                                : "border-destructive/35 bg-destructive/10 text-destructive"
                            }`}
                          >
                            {tk.status}
                          </span>
                        </div>
                        <p className="mt-1 text-[10px] font-mono text-muted-foreground">
                          {tk.id} · Priority: {tk.priority} · {tk.date}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </PanelCard>
            </div>
          )}

          {/* TAB 7: APPROVAL HISTORY, ACTIVITY & NOTES */}
          {activeTab === "history" && (
            <div className="space-y-5">
              <PartnerRequestsHistoryBox partnerIdFilter={h.id} />

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <PanelCard
                  title="Internal Admin Notes"
                  description="Append verification or operational observations"
                >
                  <div className="space-y-3">
                    <div className="flex gap-2">
                      <input
                        value={newNote}
                        onChange={(e) => setNewNote(e.target.value)}
                        placeholder="Add verification note or risk remark..."
                        className="h-9 flex-1 rounded-xl border border-input bg-card px-3 text-xs font-semibold"
                      />
                      <button
                        type="button"
                        disabled={!newNote.trim() || noteMutation.isPending}
                        onClick={() => newNote.trim() && noteMutation.mutate(newNote.trim())}
                        className="h-9 rounded-xl bg-primary px-4 text-xs font-bold text-primary-foreground cursor-pointer disabled:opacity-50"
                      >
                        Save
                      </button>
                    </div>
                    <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                      {(data?.internalNotes || []).map((n) => (
                        <div key={n.id} className="rounded-xl border border-border bg-card p-3 text-xs">
                          <p className="font-semibold text-foreground">{n.note}</p>
                          <p className="text-[10px] font-mono text-muted-foreground mt-1">
                            {n.author} · {n.at}
                          </p>
                        </div>
                      ))}
                    </div>
                  </div>
                </PanelCard>

                <PanelCard
                  title={`Store Activity Events (${(data?.activity || []).length})`}
                  description="Live orders, KYC & status event stream"
                  actions={
                    <select
                      value={activityCat}
                      onChange={(e) => setActivityCat(e.target.value)}
                      className="h-7 rounded-lg border border-input bg-background px-2 text-[11px] font-bold"
                    >
                      <option value="all">All</option>
                      <option value="orders">Orders</option>
                      <option value="kyc">KYC</option>
                      <option value="finance">Finance</option>
                      <option value="security">Security</option>
                    </select>
                  }
                >
                  <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                    {(data?.activity || [])
                      .filter((a) => activityCat === "all" || a.category === activityCat)
                      .slice(0, 30)
                      .map((act) => (
                        <div key={act.id} className="rounded-xl border border-border bg-card p-2.5 text-xs">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-bold text-foreground truncate">{act.title}</span>
                            <span className="text-[10px] font-mono text-muted-foreground shrink-0">
                              {act.timestamp}
                            </span>
                          </div>
                          <p className="text-[11px] text-muted-foreground mt-0.5">{act.description}</p>
                        </div>
                      ))}
                  </div>
                </PanelCard>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Action Modals */}
      <ApprovePartnerDialog
        target={approveOpen ? { id: h.id, name: h.businessName, pan: h.pan || "" } : null}
        onClose={() => setApproveOpen(false)}
        onApproved={invalidate}
      />

      <RejectPartnerDialog
        target={rejectOpen ? { id: h.id, name: h.businessName } : null}
        onClose={() => setRejectOpen(false)}
        onDone={invalidate}
      />

      <SuspendBlockPartnerDialog
        mode={suspendBlockMode}
        target={suspendBlockMode ? { id: h.id, name: h.businessName } : null}
        onClose={() => setSuspendBlockMode(null)}
        onDone={invalidate}
      />

      <WalletAdjustDialog
        target={
          walletOpen
            ? {
                id: h.id,
                name: h.businessName,
                currentBalance: Number(wallet?.balance ?? wallet?.currentBalance ?? 0),
              }
            : null
        }
        onClose={() => setWalletOpen(false)}
        onDone={invalidate}
      />

      <KycTrackGstDialog
        target={
          kycModalOpen
            ? {
                id: h.id,
                name: h.businessName,
                kycStatus: kyc?.status || "Verified",
                entityType: (h as any).entityType || "individual_huf",
                gstRegistrationType: (kyc as any)?.gstRegistrationType || "unregistered",
                gstin: kyc?.gstin || "",
                pan: h.pan || "",
                partnerType: h.partnerType || "independent",
                parentBrandName: h.parentBrandName || "",
                franchiseNocVerified: Boolean(h.franchiseNocVerified),
                tumbleDryerVerified: Boolean(h.tumbleDryerVerified),
                minimumOrderValue: Number(h.minimumOrderValue || 249),
                deliveryFleetMode: h.deliveryFleetMode || "quickpress_fleet",
                deliverySubsidyOwner: h.deliverySubsidyOwner || "partner",
              }
            : null
        }
        onClose={() => setKycModalOpen(false)}
        onDone={invalidate}
      />

      <CommissionRateDialog
        target={
          commissionModalOpen
            ? { id: h.id, name: h.businessName, currentPct: commRatePct }
            : null
        }
        onClose={() => setCommissionModalOpen(false)}
        onDone={invalidate}
      />

      <LocationGpsDialog
        target={
          locationModalOpen
            ? {
                id: h.id,
                name: h.businessName,
                address: h.address || "",
                area: h.area || "",
                city: h.city || "",
                pincode: h.pincode || "",
                latitude: h.latitude ?? null,
                longitude: h.longitude ?? null,
              }
            : null
        }
        onClose={() => setLocationModalOpen(false)}
        onDone={invalidate}
      />

      <NotifyPartnerDialog
        target={notifyOpen ? { id: h.id, name: h.businessName } : null}
        onClose={() => setNotifyOpen(false)}
      />

      <PhotoLightboxDialog image={lightbox} onClose={() => setLightbox(null)} />
    </div>
  );
}

