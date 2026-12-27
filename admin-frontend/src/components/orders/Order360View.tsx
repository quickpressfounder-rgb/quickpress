import { useEffect, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  Clock,
  Copy,
  Download,
  ExternalLink,
  Eye,
  FileCheck2,
  IndianRupee,
  Loader2,
  MapPin,
  MessageSquare,
  Phone,
  RefreshCw,
  RotateCcw,
  Send,
  ShieldAlert,
  ShoppingBag,
  Star,
  Store,
  Truck,
  User,
  Wallet,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/shared/ui/button";
import { Input } from "@/shared/ui/input";
import { Separator } from "@/shared/ui/separator";
import { PanelCard } from "../layout/PagePrimitives";
import { AdminBagCustodySection } from "./AdminBagCustodySection";
import { AdminDefectInspectionSection } from "./AdminDefectInspectionSection";
import {
  AssignPartnerDialog,
  AssignRiderDialog,
  CancelOrderDialog,
  ChangeOrderStatusDialog,
  InvoicePreviewDialog,
  IssueRefundDialog,
  MarkOrderPaymentDialog,
  NotifyOrderPartyDialog,
} from "./OrderActionDialogs";
import {
  addOrderNote,
  downloadOrderInvoicePdfBlob,
  fetchOrder,
  fetchOrderRiderLedger,
  type AdminOrder,
} from "../../api/orders";
import { fetchOrder360Reviews } from "../../api/reviews";
import type { AdminPartner } from "../../api/partners";
import type { AdminRider } from "../../api/riders";
import { parseOrderAmount } from "../../lib/orders-kpis";
import { onRealtimeEvent } from "../../api/core/socket-client";

export function Order360View({
  orderId,
  initialOrder,
  availablePartners,
  availableRiders,
  onBack,
}: {
  orderId: string;
  initialOrder?: AdminOrder | undefined;
  availablePartners: AdminPartner[];
  availableRiders: AdminRider[];
  onBack: () => void;
}) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const detailQuery = useQuery({
    queryKey: ["admin", "orders", orderId],
    queryFn: () => fetchOrder(orderId),
    placeholderData: keepPreviousData,
  });

  const ledgerQuery = useQuery({
    queryKey: ["admin", "order-rider-ledger", orderId],
    queryFn: () => fetchOrderRiderLedger(orderId),
    staleTime: 25000,
  });

  const reviewsQuery = useQuery({
    queryKey: ["admin", "order-reviews-360", orderId],
    queryFn: () => fetchOrder360Reviews(orderId),
    placeholderData: keepPreviousData,
  });

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const unsub = onRealtimeEvent("order.status_changed", (payload) => {
      const pId = String((payload as any)?.orderId || (payload as any)?.id || (payload as any)?.code || "");
      if (!pId || pId === orderId) {
        if (timer) clearTimeout(timer);
        timer = setTimeout(() => {
          void queryClient.invalidateQueries({ queryKey: ["admin", "orders", orderId] });
          void queryClient.invalidateQueries({ queryKey: ["admin", "order-rider-ledger", orderId] });
        }, 400);
      }
    });
    return () => {
      if (timer) clearTimeout(timer);
      unsub();
    };
  }, [orderId, queryClient]);

  const [partnerOpen, setPartnerOpen] = useState(false);
  const [riderOpen, setRiderOpen] = useState(false);
  const [statusModalOpen, setStatusModalOpen] = useState(false);
  const [markPaidOpen, setMarkPaidOpen] = useState(false);
  const [refundOpen, setRefundOpen] = useState(false);
  const [notifyOpen, setNotifyOpen] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [invoiceOpen, setInvoiceOpen] = useState(false);
  const [downloadingInvoice, setDownloadingInvoice] = useState(false);
  const [noteInput, setNoteInput] = useState("");
  const [localAuditOverride, setLocalAuditOverride] = useState<any[] | null>(null);

  const noteMutation = useMutation({
    mutationFn: (text: string) => addOrderNote(orderId, text),
    onSuccess: (res) => {
      setLocalAuditOverride(res.auditTrail || null);
      setNoteInput("");
      toast.success("Escalation note logged to immutable order audit trail");
      void queryClient.invalidateQueries({ queryKey: ["admin", "orders", orderId] });
    },
    onError: (err: any) => toast.error(err?.message || "Failed to save note"),
  });

  const refreshOrder = () => {
    setLocalAuditOverride(null);
    void queryClient.invalidateQueries({ queryKey: ["admin", "orders"] });
    void queryClient.invalidateQueries({ queryKey: ["admin", "orders", orderId] });
    void queryClient.invalidateQueries({ queryKey: ["admin", "order-rider-ledger", orderId] });
    void queryClient.invalidateQueries({ queryKey: ["admin", "dashboard"] });
    void queryClient.invalidateQueries({ queryKey: ["finance-v2"] });
  };

  if (detailQuery.isLoading && !detailQuery.data && !initialOrder) {
    return (
      <div className="flex h-64 items-center justify-center rounded-2xl border border-border bg-card">
        <Loader2 className="size-6 animate-spin text-primary mr-2" />
        <span className="text-xs font-bold text-muted-foreground">Loading Order #{orderId} 360° telemetry...</span>
      </div>
    );
  }

  const data = detailQuery.data;
  const order = data || initialOrder;

  if (!order) {
    return (
      <div className="rounded-2xl border border-destructive/30 bg-card p-8 text-center space-y-3">
        <AlertTriangle className="size-8 text-destructive mx-auto" />
        <p className="text-sm font-black text-foreground">Order #{orderId} not found</p>
        <Button size="sm" variant="outline" onClick={onBack}>
          Back to Orders Directory
        </Button>
      </div>
    );
  }

  const currentStatus = data?.status ?? order.status;
  const isCancelled = String(currentStatus).toLowerCase() === "cancelled";
  const isDelivered = currentStatus === "Delivered";
  const isRefunded = Boolean(data?.financials?.isRefunded || currentStatus === "Refunded");
  const fin = data?.financials ?? order.financials;
  const isOwnFleetOrder = Boolean(fin?.usesOwnRiders);
  const is2Way = Boolean(data?.isReassigned || order.isReassigned || (data?.rider1 && data?.rider2));
  const isPaymentPaid = Boolean(fin?.paymentReceived ?? data?.paymentReceived ?? order.paymentReceived);
  const grandTotalVal = Number(data?.rawTotals?.grandTotal ?? fin?.grandTotal ?? parseOrderAmount(order.total));
  const itemsSubtotalVal = Number(data?.rawTotals?.subtotal ?? fin?.itemsSubtotal ?? 0);

  const partnerInfo = data?.partnerData || {
    id: order.partnerId || "",
    name: order.partner || "Partner Store",
    phone: "",
    address: "",
    city: order.city || "",
    lat: null,
    lng: null,
    partnerType: order.partnerTrack || "independent",
    deliveryFleetMode: isOwnFleetOrder ? "partner_own_fleet" : "quickpress_fleet",
  };

  const rider1 = data?.rider1 || {
    id: order.riderId || "",
    name: data?.ownRiderStaff?.name
      ? `${data.ownRiderStaff.name} (Own Fleet)`
      : isOwnFleetOrder
      ? "Own Store Fleet"
      : order.rider !== "Unassigned"
      ? order.rider
      : "Unassigned",
    phone: data?.ownRiderStaff?.phone || "",
    vehicle: isOwnFleetOrder ? "Partner Store Staff" : "Delivery Bike",
    plate: "",
    payout: fin?.riderPayout ?? 0,
  };
  const rider2 = data?.rider2;
  const ledgerRows = (data?.riderLedger && data.riderLedger.length > 0 ? data.riderLedger : ledgerQuery.data) || [];
  const slaFlags = data?.slaFlags || null;
  const auditEntries = localAuditOverride || data?.auditTrail || [];

  const copyToClipboard = (text: string, label: string) => {
    if (!text) {
      toast.error(`No ${label.toLowerCase()} on record`);
      return;
    }
    navigator.clipboard.writeText(text);
    toast.success(`${label} copied`);
  };

  const handleDownloadInvoice = async () => {
    setDownloadingInvoice(true);
    try {
      const fn = await downloadOrderInvoicePdfBlob(order.id, `QuickPress_Invoice_${order.id}.pdf`);
      toast.success(`Invoice ${fn} downloaded`);
    } catch (err: any) {
      toast.error(err?.message || "Failed to download Tax Invoice PDF");
    } finally {
      setDownloadingInvoice(false);
    }
  };

  const customerMapLink =
    data?.customerCoords?.lat != null && data?.customerCoords?.lng != null
      ? `https://www.google.com/maps/search/?api=1&query=${data.customerCoords.lat},${data.customerCoords.lng}`
      : partnerInfo.lat != null && partnerInfo.lng != null
      ? `https://www.google.com/maps/search/?api=1&query=${partnerInfo.lat},${partnerInfo.lng}`
      : "";

  return (
    <div className="space-y-5">
      {/* 1. HEADER & COMPLETE OPERATIONAL ACTION BAR */}
      <div className="rounded-2xl border border-border bg-card p-5 shadow-2xs space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <Button variant="outline" size="sm" onClick={onBack} className="size-9 p-0 rounded-xl shrink-0">
              <ArrowLeft className="size-4" />
            </Button>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-base font-black text-foreground">#{order.id}</span>
                <span
                  className={`rounded-full border px-2.5 py-0.5 text-[11px] font-black uppercase ${
                    isDelivered
                      ? "border-primary/35 bg-accent text-primary"
                      : isCancelled || isRefunded
                      ? "border-destructive/35 bg-destructive/10 text-destructive"
                      : "border-border bg-background text-foreground"
                  }`}
                >
                  {currentStatus}
                </span>
                {isOwnFleetOrder && (
                  <span className="rounded-md border border-border bg-background px-2 py-0.5 text-[10px] font-bold text-foreground">
                    Partner Own Fleet
                  </span>
                )}
                {is2Way && (
                  <span className="rounded-md border border-amber-300 bg-amber-50 px-2 py-0.5 text-[10px] font-black text-amber-800">
                    2-Way Split Logistics
                  </span>
                )}
                {partnerInfo.partnerType === "franchise_collab" && (
                  <span className="rounded-md border border-primary/30 bg-accent px-2 py-0.5 text-[10px] font-bold text-primary">
                    Franchise Collab
                  </span>
                )}
              </div>
              <p className="text-xs text-muted-foreground mt-1">
                Placed: <strong className="text-foreground">{order.placedAt}</strong> · Territory:{" "}
                <strong className="text-foreground">{order.city}</strong> · Amount:{" "}
                <strong className="text-primary">₹{grandTotalVal.toLocaleString("en-IN")}</strong>
                {data?.distanceKm && data.distanceKm > 0 ? ` · Est. Route: ${data.distanceKm} km` : ""}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" size="sm" onClick={() => setPartnerOpen(true)} className="h-8 text-xs font-bold gap-1.5">
              <Store className="size-3.5 text-primary" /> Re-assign Store
            </Button>
            {!isOwnFleetOrder && (
              <Button variant="outline" size="sm" onClick={() => setRiderOpen(true)} className="h-8 text-xs font-bold gap-1.5">
                <Truck className="size-3.5 text-primary" /> Re-assign Rider
              </Button>
            )}
            <Button variant="outline" size="sm" onClick={() => setStatusModalOpen(true)} className="h-8 text-xs font-bold gap-1.5">
              <RefreshCw className="size-3.5 text-primary" /> Change Status
            </Button>
            {!isPaymentPaid && !isCancelled && !isRefunded && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => setMarkPaidOpen(true)}
                className="h-8 text-xs font-bold gap-1.5 border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100"
              >
                <IndianRupee className="size-3.5" /> Mark COD Paid
              </Button>
            )}
            {isPaymentPaid && !isRefunded && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => setRefundOpen(true)}
                className="h-8 text-xs font-bold gap-1.5 border-destructive/35 text-destructive hover:bg-destructive/10"
              >
                <RotateCcw className="size-3.5" /> Issue Refund
              </Button>
            )}
            <Button variant="outline" size="sm" onClick={() => setNotifyOpen(true)} className="h-8 text-xs font-bold gap-1.5">
              <MessageSquare className="size-3.5 text-primary" /> WhatsApp / Notify
            </Button>
            {!isCancelled && !isDelivered && !isRefunded && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => setCancelOpen(true)}
                className="h-8 text-xs font-bold gap-1.5 border-destructive/35 text-destructive hover:bg-destructive/10"
              >
                <XCircle className="size-3.5" /> Cancel
              </Button>
            )}
            <Button variant="outline" size="sm" onClick={() => setInvoiceOpen(true)} className="h-8 text-xs font-bold gap-1.5">
              <Eye className="size-3.5" /> Invoice
            </Button>
            <Button size="sm" onClick={handleDownloadInvoice} disabled={downloadingInvoice} className="h-8 text-xs font-bold gap-1.5">
              {downloadingInvoice ? <Loader2 className="size-3.5 animate-spin" /> : <Download className="size-3.5" />}
              <span>PDF</span>
            </Button>
          </div>
        </div>

        {slaFlags && slaFlags["isSlaAtRisk"] && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-300 bg-amber-50/80 px-3.5 py-2 text-xs text-amber-900">
            <div className="flex items-center gap-2 font-bold">
              <AlertTriangle className="size-4 text-amber-700 shrink-0" />
              <span>
                SLA Watchdog Alert:{" "}
                {Array.isArray(slaFlags["reasons"])
                  ? (slaFlags["reasons"] as string[]).join(" · ")
                  : String(slaFlags["primaryReason"] || "Attention needed")}
              </span>
            </div>
            <span className="font-mono text-[11px] font-bold">Age: {slaFlags["ageMinutes"] ?? 0} mins</span>
          </div>
        )}
      </div>

      {/* 2. LIFECYCLE MILESTONE STEPPER */}
      <PanelCard
        title="Live Order Flow & Lifecycle Milestones"
        description="Verified stage completion & IST timestamps synced across Customer, Store & Captain apps"
        icon={<Clock className="size-4" />}
      >
        <div className="overflow-x-auto pb-2">
          <div className="min-w-[820px] flex items-center justify-between relative">
            {(data?.timeline || []).map((step, idx, arr) => {
              const isDone = step.done;
              const isCurrent = isDone && (idx === arr.length - 1 || !arr[idx + 1]?.done);
              return (
                <div key={idx} className="flex-1 flex flex-col items-center relative text-center px-1">
                  {idx < arr.length - 1 && (
                    <div
                      className={`absolute top-4 left-1/2 w-full h-1 -z-0 ${
                        arr[idx + 1]?.done ? "bg-primary" : "bg-border"
                      }`}
                    />
                  )}
                  <div
                    className={`size-8 rounded-full flex items-center justify-center text-xs font-black z-10 ${
                      isDone
                        ? isCurrent
                          ? "bg-primary text-primary-foreground ring-4 ring-primary/20"
                          : "bg-primary text-primary-foreground"
                        : "bg-background text-muted-foreground border border-border"
                    }`}
                  >
                    {isDone ? <Check className="size-4 stroke-[3]" /> : idx + 1}
                  </div>
                  <p className={`mt-2 text-xs font-bold leading-tight ${isDone ? "text-foreground" : "text-muted-foreground"}`}>
                    {step.label}
                  </p>
                  <p className={`text-[10px] font-mono mt-0.5 ${isDone ? "text-primary font-semibold" : "text-muted-foreground"}`}>
                    {step.at !== "—" ? step.at : "Pending"}
                  </p>
                </div>
              );
            })}
          </div>
        </div>
      </PanelCard>

      {/* 3. MAIN 12-COLUMN GRID */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* LEFT COLUMN (7 COLS) */}
        <div className="lg:col-span-7 space-y-5">
          {data?.garmentDefects && data.garmentDefects.length > 0 && (
            <AdminDefectInspectionSection
              orderId={order.id}
              orderCode={order.id}
              defects={data.garmentDefects}
              onDefectUpdated={refreshOrder}
            />
          )}

          <AdminBagCustodySection order={data || order} />

          {/* Garment Items Table */}
          <PanelCard
            title="Garment Items & Laundry Services"
            description={`${(data?.items || []).length} line items · sanitized service classification`}
            icon={<ShoppingBag className="size-4" />}
          >
            <div className="-mx-5 -my-5 overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-border bg-card text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                  <tr>
                    <th className="py-2.5 px-4">Item Description</th>
                    <th className="py-2.5 px-3">Service Type</th>
                    <th className="py-2.5 px-3 text-center">Qty</th>
                    <th className="py-2.5 px-3 text-right">Unit Rate</th>
                    <th className="py-2.5 px-4 text-right">Line Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/70">
                  {(data?.items || []).length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-6 text-center text-muted-foreground">
                        No itemized garments recorded on this order.
                      </td>
                    </tr>
                  ) : (
                    (data?.items || []).map((item, idx) => (
                      <tr key={idx} className="hover:bg-accent/30">
                        <td className="py-2.5 px-4 font-bold text-foreground">{item.name}</td>
                        <td className="py-2.5 px-3 text-foreground/85 font-medium">{item.service || order.service}</td>
                        <td className="py-2.5 px-3 text-center font-black tabular-nums">{item.qty}</td>
                        <td className="py-2.5 px-3 text-right font-mono text-muted-foreground">{item.unitPrice || "—"}</td>
                        <td className="py-2.5 px-4 text-right font-black tabular-nums">{item.price}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
            {itemsSubtotalVal > 0 && (
              <div className="mt-4 pt-3 border-t border-border flex items-center justify-between text-xs">
                <span className="text-muted-foreground font-semibold">Reconciled Items Subtotal</span>
                <span className="font-black text-foreground tabular-nums">
                  ₹{itemsSubtotalVal.toLocaleString("en-IN")}
                </span>
              </div>
            )}
          </PanelCard>

          {/* Financial Billing + 3-Way Dividing Settlement Ledger */}
          <PanelCard
            title="Route Distance, Billing & Settlement Ledger"
            description="Complete double-entry split between Partner Store, Delivery Captain & Platform"
            icon={<IndianRupee className="size-4" />}
          >
            {(() => {
              const isVoidedFin = Boolean(fin?.isCancelled || fin?.isRefunded || isCancelled || isRefunded);
              const partnerShareVal = isVoidedFin ? 0 : Math.round(fin?.partnerPayout ?? 0);
              const riderShareVal = isVoidedFin ? 0 : Math.round(fin?.riderPayout ?? 0);
              const platformCommVal = isVoidedFin ? 0 : Math.round(fin?.platformCommission ?? 0);
              const platformFeeVal = isVoidedFin ? 0 : Math.round(fin?.platformFee ?? 0);
              const gstVal = isVoidedFin ? 0 : Math.round(fin?.gstAmount ?? 0);
              const totalAllocated = Math.round(
                partnerShareVal + riderShareVal + platformCommVal + platformFeeVal + gstVal
              );
              const stlStatusRaw = String(
                data?.settlementStatus || order.settlementStatus || data?.settlement?.status || "PENDING"
              ).toUpperCase();

              return (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="rounded-xl border border-border bg-card p-4 space-y-2 text-xs">
                    <p className="text-[10px] font-black uppercase tracking-wider text-muted-foreground">
                      Customer Billing
                    </p>
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">Items Subtotal</span>
                      <span className="font-bold tabular-nums">₹{itemsSubtotalVal.toLocaleString("en-IN")}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">Delivery Fee</span>
                      <span className="font-bold tabular-nums">
                        ₹{(data?.rawTotals?.deliveryFee ?? fin?.deliveryFee ?? 0).toLocaleString("en-IN")}
                      </span>
                    </div>
                    {(data?.rawTotals?.platformFee ?? fin?.platformFee ?? 0) > 0 && (
                      <div className="flex justify-between">
                        <span className="text-muted-foreground">Platform Fee</span>
                        <span className="font-bold tabular-nums">
                          ₹{(data?.rawTotals?.platformFee ?? fin?.platformFee ?? 0).toLocaleString("en-IN")}
                        </span>
                      </div>
                    )}
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">GST / Taxes</span>
                      <span className="font-bold tabular-nums">
                        ₹{(data?.rawTotals?.tax ?? fin?.gstAmount ?? 0).toLocaleString("en-IN")}
                      </span>
                    </div>
                    <div className="flex justify-between text-primary">
                      <span>Discount / Coupon</span>
                      <span className="font-bold tabular-nums">
                        -₹{(data?.rawTotals?.discount ?? 0).toLocaleString("en-IN")}
                      </span>
                    </div>
                    <Separator />
                    <div className="flex justify-between text-sm font-black pt-0.5">
                      <span>Grand Total</span>
                      <span className="text-primary tabular-nums">₹{grandTotalVal.toLocaleString("en-IN")}</span>
                    </div>
                    <p className="text-[10px] font-mono text-muted-foreground">
                      Mode: {data?.payment ?? order.payment} · {isPaymentPaid ? "Payment Confirmed" : "Awaiting Payment"}
                    </p>
                  </div>

                  <div className="rounded-xl border border-border bg-card p-4 space-y-2.5 text-xs">
                    <div className="flex items-center justify-between">
                      <p className="text-[10px] font-black uppercase tracking-wider text-muted-foreground">
                        3-Way Split &amp; Escrow
                      </p>
                      <span
                        className={`rounded-md border px-2 py-0.5 text-[10px] font-black ${
                          isVoidedFin
                            ? "border-destructive/30 bg-destructive/10 text-destructive"
                            : stlStatusRaw === "SETTLED"
                            ? "border-primary/30 bg-accent text-primary"
                            : "border-amber-300 bg-amber-50 text-amber-800"
                        }`}
                      >
                        {fin?.isRefunded ? "Refunded" : isVoidedFin ? "Voided" : stlStatusRaw}
                      </span>
                    </div>

                    <div className="rounded-lg border border-border bg-background p-2.5 grid grid-cols-2 gap-2">
                      <div>
                        <p className="text-[9px] font-bold uppercase text-muted-foreground">Method</p>
                        <p className="font-bold text-foreground truncate">
                          {data?.payment ?? order.payment}
                          {isOwnFleetOrder ? " · Own Fleet" : ""}
                        </p>
                      </div>
                      <div>
                        <p className="text-[9px] font-bold uppercase text-muted-foreground">Txn / UTR</p>
                        <p className="font-mono font-bold text-foreground truncate">
                          {data?.transactionId || order.transactionId || data?.settlement?.utr || "—"}
                        </p>
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <div className="flex justify-between">
                        <span className="text-muted-foreground">1. Partner Store Share</span>
                        <span className="font-black tabular-nums">₹{partnerShareVal.toLocaleString("en-IN")}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-muted-foreground">
                          2. Captain Fee {isOwnFleetOrder ? "(Own Fleet ₹0)" : ""}
                        </span>
                        <span className="font-black tabular-nums">₹{riderShareVal.toLocaleString("en-IN")}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-muted-foreground">
                          3. Platform Comm ({fin?.commissionRatePct ?? 0}%) + Fee + GST
                        </span>
                        <span className="font-black tabular-nums">
                          ₹{(platformCommVal + platformFeeVal + gstVal).toLocaleString("en-IN")}
                        </span>
                      </div>
                    </div>

                    <div className="rounded-lg border border-border bg-background p-2 flex justify-between font-black">
                      <span className="text-muted-foreground">Allocated Total</span>
                      <span className="tabular-nums">₹{(totalAllocated || grandTotalVal).toLocaleString("en-IN")}</span>
                    </div>
                  </div>
                </div>
              );
            })()}
          </PanelCard>

          {/* Captain Leg Earnings Ledger */}
          <PanelCard
            title="Captain Earnings Ledger (Leg 1 Pickup vs Leg 2 Delivery)"
            description="Immutable per-leg rider earnings unlock & reassignment pool deductions"
            icon={<Wallet className="size-4" />}
          >
            {ledgerRows.length === 0 ? (
              <p className="text-xs text-muted-foreground">
                {isOwnFleetOrder
                  ? "Own-Fleet Store order — ₹0 QuickPress Captain ledger entries."
                  : "No captain leg earnings unlocked yet for this order."}
              </p>
            ) : (
              <div className="-mx-5 -my-5 overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-border bg-card text-[10px] font-bold uppercase text-muted-foreground">
                    <tr>
                      <th className="py-2 px-4">Leg</th>
                      <th className="py-2 px-3">Rider ID</th>
                      <th className="py-2 px-3 text-right">Base</th>
                      <th className="py-2 px-3 text-right">Deduct / Transfer</th>
                      <th className="py-2 px-3 text-right">Final</th>
                      <th className="py-2 px-4">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/70">
                    {ledgerRows.map((entry: any, idx: number) => (
                      <tr key={entry["id"] || idx}>
                        <td className="py-2 px-4 font-bold">{entry["trip_type"] || "LEG"}</td>
                        <td className="py-2 px-3 font-mono text-muted-foreground">{entry["rider_id"]}</td>
                        <td className="py-2 px-3 text-right tabular-nums">₹{entry["base_earning"] ?? 0}</td>
                        <td className="py-2 px-3 text-right tabular-nums">
                          {Number(entry["deduction"] || 0) > 0
                            ? `-₹${entry["deduction"]}`
                            : Number(entry["transfer_amount"] || 0) > 0
                            ? `+₹${entry["transfer_amount"]}`
                            : "₹0"}
                        </td>
                        <td className="py-2 px-3 text-right font-black text-primary tabular-nums">
                          ₹{entry["final_earning"] ?? 0}
                        </td>
                        <td className="py-2 px-4 font-bold">{entry["status"] || "RECORDED"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </PanelCard>

          {/* 360° Mutual Quality & Ratings */}
          <PanelCard
            title="360° Mutual Quality & Ratings Audit"
            description="Customer, Partner Store & Delivery Captain ratings exchanged on this order"
            icon={<Star className="size-4" />}
          >
            {!(reviewsQuery.data?.hasCustomerReview || reviewsQuery.data?.hasPartnerReview || reviewsQuery.data?.hasRiderReview) ? (
              <p className="text-xs text-muted-foreground">No mutual ratings submitted yet for this order.</p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                <div className="rounded-xl border border-border bg-card p-3 space-y-1">
                  <p className="font-black text-foreground">Customer Rated</p>
                  <p className="flex justify-between text-muted-foreground">
                    <span>Store:</span>
                    <strong className="text-foreground">{reviewsQuery.data?.mutualRatings?.customerGaveStore ?? "—"} ★</strong>
                  </p>
                  <p className="flex justify-between text-muted-foreground">
                    <span>Captain:</span>
                    <strong className="text-foreground">{reviewsQuery.data?.mutualRatings?.customerGaveRider ?? "—"} ★</strong>
                  </p>
                </div>
                <div className="rounded-xl border border-border bg-card p-3 space-y-1">
                  <p className="font-black text-foreground">Store Rated</p>
                  <p className="flex justify-between text-muted-foreground">
                    <span>Captain:</span>
                    <strong className="text-foreground">{reviewsQuery.data?.mutualRatings?.partnerGaveRider ?? "—"} ★</strong>
                  </p>
                  <p className="flex justify-between text-muted-foreground">
                    <span>Customer:</span>
                    <strong className="text-foreground">{reviewsQuery.data?.mutualRatings?.partnerGaveCustomer ?? "—"} ★</strong>
                  </p>
                </div>
                <div className="rounded-xl border border-border bg-card p-3 space-y-1">
                  <p className="font-black text-foreground">Captain Rated</p>
                  <p className="flex justify-between text-muted-foreground">
                    <span>Customer:</span>
                    <strong className="text-foreground">{reviewsQuery.data?.mutualRatings?.riderGaveCustomer ?? "—"} ★</strong>
                  </p>
                  <p className="flex justify-between text-muted-foreground">
                    <span>Store:</span>
                    <strong className="text-foreground">{reviewsQuery.data?.mutualRatings?.riderGaveStore ?? "—"} ★</strong>
                  </p>
                </div>
              </div>
            )}
          </PanelCard>

          {/* Audit Trail + Admin Escalation Note */}
          <PanelCard
            title="Immutable Lifecycle & Security Audit Trail"
            description="Verified system transitions, payment events & admin escalation notes"
            icon={<FileCheck2 className="size-4" />}
          >
            <div className="space-y-3">
              <div className="flex gap-2">
                <Input
                  value={noteInput}
                  onChange={(e) => setNoteInput(e.target.value)}
                  placeholder="Log internal ops escalation note for this order..."
                  className="text-xs h-9"
                />
                <Button
                  size="sm"
                  disabled={!noteInput.trim() || noteMutation.isPending}
                  onClick={() => noteMutation.mutate(noteInput.trim())}
                  className="h-9 px-3 text-xs font-bold shrink-0"
                >
                  <Send className="size-3.5 mr-1" /> Save Note
                </Button>
              </div>

              <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                {auditEntries.length === 0 ? (
                  <p className="text-xs text-muted-foreground">No audit events recorded yet.</p>
                ) : (
                  auditEntries.map((evt: any, idx: number) => (
                    <div
                      key={idx}
                      className="rounded-xl border border-border bg-card px-3 py-2 text-xs flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <span className="font-black text-foreground">{evt["actor"] || "System"}: </span>
                        <span className="text-foreground/85">{evt["details"] || evt["action"]}</span>
                      </div>
                      <span className="text-[10px] font-mono text-muted-foreground shrink-0">
                        {evt["at"] || "—"}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>
          </PanelCard>
        </div>

        {/* RIGHT COLUMN (5 COLS): STORE, FLEET, CUSTOMER + CRM 360 LINKS */}
        <div className="lg:col-span-5 space-y-5">
          {/* Partner Store Card */}
          <PanelCard
            title="Assigned Partner Store"
            description={partnerInfo.partnerType === "franchise_collab" ? "Collab Store" : "Independent Laundromat"}
            icon={<Store className="size-4" />}
            actions={
              <div className="flex items-center gap-1.5">
                {partnerInfo.id && (
                  <button
                    type="button"
                    onClick={() =>
                      void navigate({
                        to: "/crm/$entityType/$entityId" as any,
                        params: { entityType: "partner", entityId: String(partnerInfo.id) } as any,
                      })
                    }
                    className="inline-flex items-center gap-1 rounded-lg border border-border bg-background px-2 py-1 text-[11px] font-bold text-primary hover:bg-accent cursor-pointer"
                  >
                    <span>CRM 360°</span>
                    <ExternalLink className="size-3" />
                  </button>
                )}
                <Button variant="outline" size="sm" onClick={() => setPartnerOpen(true)} className="h-7 text-[11px] font-bold">
                  Change
                </Button>
              </div>
            }
          >
            <div className="space-y-2.5 text-xs">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="font-black text-sm text-foreground">{partnerInfo.name}</p>
                  <p className="font-mono text-[11px] text-muted-foreground">ID: {partnerInfo.id || "—"}</p>
                </div>
                <span className="rounded-full border border-primary/30 bg-accent px-2 py-0.5 text-[10px] font-bold text-primary">
                  {isOwnFleetOrder ? "Own Fleet" : "QuickPress Fleet"}
                </span>
              </div>
              <p className="text-muted-foreground flex items-center gap-1.5">
                <MapPin className="size-3.5 shrink-0" />
                <span>{[partnerInfo.address, partnerInfo.city].filter(Boolean).join(", ") || "—"}</span>
              </p>
              <div className="flex items-center gap-2 pt-1">
                <a
                  href={partnerInfo.phone ? `tel:${partnerInfo.phone}` : undefined}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 h-8 rounded-xl border border-border bg-card font-bold text-foreground hover:bg-accent"
                >
                  <Phone className="size-3.5 text-primary" />
                  <span>Call Store</span>
                </a>
                <button
                  type="button"
                  onClick={() => copyToClipboard(partnerInfo.phone || "", "Store phone")}
                  className="px-2.5 h-8 rounded-xl border border-border bg-card text-muted-foreground hover:text-foreground cursor-pointer"
                >
                  <Copy className="size-3.5" />
                </button>
              </div>
            </div>
          </PanelCard>

          {/* Delivery Fleet & Security OTPs Card */}
          <PanelCard
            title="Assigned Delivery Fleet & OTPs"
            description={data?.continuousRideStatus || (isOwnFleetOrder ? "Partner Own Fleet" : "QuickPress Captain")}
            icon={<Truck className="size-4" />}
            actions={
              <div className="flex items-center gap-1.5">
                {rider1.id && (
                  <button
                    type="button"
                    onClick={() =>
                      void navigate({
                        to: "/crm/$entityType/$entityId" as any,
                        params: { entityType: "rider", entityId: String(rider1.id) } as any,
                      })
                    }
                    className="inline-flex items-center gap-1 rounded-lg border border-border bg-background px-2 py-1 text-[11px] font-bold text-primary hover:bg-accent cursor-pointer"
                  >
                    <span>CRM 360°</span>
                    <ExternalLink className="size-3" />
                  </button>
                )}
                {!isOwnFleetOrder && (
                  <Button variant="outline" size="sm" onClick={() => setRiderOpen(true)} className="h-7 text-[11px] font-bold">
                    Assign
                  </Button>
                )}
              </div>
            }
          >
            <div className="space-y-3 text-xs">
              <div className="flex items-start justify-between">
                <div>
                  <p className="font-black text-sm text-foreground">{rider1.name}</p>
                  <p className="text-[11px] font-mono text-muted-foreground">
                    {rider1.vehicle} {rider1.plate ? `· ${rider1.plate}` : ""}
                  </p>
                </div>
                <span className="rounded-full border border-border bg-card px-2 py-0.5 text-[10px] font-bold text-primary">
                  {is2Way ? "Pickup Leg" : isOwnFleetOrder ? "Store Staff" : "Active Pilot"}
                </span>
              </div>

              <div className="flex items-center gap-2">
                <a
                  href={rider1.phone ? `tel:${rider1.phone}` : undefined}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 h-8 rounded-xl border border-border bg-card font-bold text-foreground hover:bg-accent"
                >
                  <Phone className="size-3.5 text-primary" />
                  <span>{isOwnFleetOrder ? "Call Store Rider" : "Call Pilot"}</span>
                </a>
                <button
                  type="button"
                  onClick={() => copyToClipboard(rider1.phone || "", "Rider phone")}
                  className="px-2.5 h-8 rounded-xl border border-border bg-card text-muted-foreground hover:text-foreground cursor-pointer"
                >
                  <Copy className="size-3.5" />
                </button>
              </div>

              {rider2 && (
                <div className="pt-2.5 border-t border-border space-y-2">
                  <div className="flex items-start justify-between">
                    <div>
                      <p className="font-bold text-foreground">{rider2.name}</p>
                      <p className="text-[11px] font-mono text-muted-foreground">
                        {rider2.vehicle} {rider2.plate ? `· ${rider2.plate}` : ""}
                      </p>
                    </div>
                    <span className="rounded-full border border-border bg-card px-2 py-0.5 text-[10px] font-bold text-primary">
                      Delivery Leg (+20%)
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <a
                      href={rider2.phone ? `tel:${rider2.phone}` : undefined}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 h-8 rounded-xl border border-border bg-card font-bold text-foreground hover:bg-accent"
                    >
                      <Phone className="size-3.5 text-primary" /> Call Delivery Pilot
                    </a>
                    {rider2.id && (
                      <button
                        type="button"
                        onClick={() =>
                          void navigate({
                            to: "/crm/$entityType/$entityId" as any,
                            params: { entityType: "rider", entityId: String(rider2.id) } as any,
                          })
                        }
                        className="px-2.5 h-8 rounded-xl border border-border bg-card text-primary font-bold cursor-pointer"
                      >
                        360°
                      </button>
                    )}
                  </div>
                </div>
              )}

              <div className="rounded-xl border border-border bg-card p-3 space-y-1.5">
                <p className="text-[10px] font-black uppercase tracking-wider text-muted-foreground">
                  Handover Security OTPs (Admin Override)
                </p>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Pickup OTP</span>
                  <span className="font-mono font-black text-foreground">{data?.pickupOtp || "—"}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Dispatch / Delivery OTP</span>
                  <span className="font-mono font-black text-primary">
                    {data?.dispatchOtp || data?.deliveryOtp || "—"}
                  </span>
                </div>
              </div>
            </div>
          </PanelCard>

          {/* Customer Profile & Destination Card */}
          <PanelCard
            title="Customer & Delivery Destination"
            description="Verified address, pickup slot & GPS link"
            icon={<User className="size-4" />}
            actions={
              data?.userId ? (
                <button
                  type="button"
                  onClick={() =>
                    void navigate({
                      to: "/crm/$entityType/$entityId" as any,
                      params: { entityType: "customer", entityId: String(data.userId) } as any,
                    })
                  }
                  className="inline-flex items-center gap-1 rounded-lg border border-border bg-background px-2 py-1 text-[11px] font-bold text-primary hover:bg-accent cursor-pointer"
                >
                  <span>CRM 360°</span>
                  <ExternalLink className="size-3" />
                </button>
              ) : undefined
            }
          >
            <div className="space-y-2.5 text-xs">
              <p className="font-black text-sm text-foreground">{order.customer}</p>
              <p className="text-muted-foreground flex items-start gap-1.5">
                <MapPin className="size-3.5 shrink-0 mt-0.5" />
                <span>{data?.address || order.city || "—"}</span>
              </p>
              <p className="text-muted-foreground flex items-center gap-1.5">
                <Clock className="size-3.5 shrink-0" />
                <span>Slot: {data?.slot || "—"}</span>
              </p>
              <div className="flex items-center gap-2 pt-1">
                <a
                  href={data?.phone || order.phone ? `tel:${data?.phone || order.phone}` : undefined}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 h-8 rounded-xl border border-border bg-card font-bold text-foreground hover:bg-accent"
                >
                  <Phone className="size-3.5 text-primary" /> Call Customer
                </a>
                {customerMapLink && (
                  <a
                    href={customerMapLink}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center justify-center gap-1 h-8 px-3 rounded-xl border border-border bg-card font-bold text-primary hover:bg-accent"
                  >
                    <MapPin className="size-3.5" /> Maps
                  </a>
                )}
                <button
                  type="button"
                  onClick={() => copyToClipboard(data?.phone || order.phone || "", "Customer phone")}
                  className="px-2.5 h-8 rounded-xl border border-border bg-card text-muted-foreground hover:text-foreground cursor-pointer"
                >
                  <Copy className="size-3.5" />
                </button>
              </div>
            </div>
          </PanelCard>

          {(isCancelled || isRefunded) && (
            <PanelCard
              title="Cancellation & Refund Audit"
              icon={<ShieldAlert className="size-4 text-destructive" />}
            >
              <div className="space-y-1.5 text-xs">
                <p>
                  <strong className="text-muted-foreground">Reason: </strong>
                  <span className="font-semibold text-foreground">
                    {data?.cancellationReason || order.cancellationReason || "Cancelled"}
                  </span>
                </p>
                <p>
                  <strong className="text-muted-foreground">Cancelled By: </strong>
                  <span className="font-semibold text-foreground">
                    {data?.cancelledBy || order.cancelledBy || "system"}
                  </span>
                </p>
                <p>
                  <strong className="text-muted-foreground">Refund Status: </strong>
                  <span className="font-bold text-primary">
                    {data?.refundStatus || order.refundStatus || "Verified / Reversed"}
                  </span>
                </p>
              </div>
            </PanelCard>
          )}
        </div>
      </div>

      {/* Action Modals */}
      <AssignPartnerDialog
        orderId={order.id}
        city={order.city}
        partners={availablePartners}
        open={partnerOpen}
        onClose={() => setPartnerOpen(false)}
        onSuccess={refreshOrder}
      />
      <AssignRiderDialog
        orderId={order.id}
        city={order.city}
        riders={availableRiders}
        open={riderOpen}
        onClose={() => setRiderOpen(false)}
        onSuccess={refreshOrder}
      />
      <ChangeOrderStatusDialog
        order={statusModalOpen ? order : null}
        onClose={() => setStatusModalOpen(false)}
        onSuccess={refreshOrder}
      />
      <MarkOrderPaymentDialog
        order={
          markPaidOpen
            ? {
                id: order.id,
                total: order.total,
                rider: rider1?.name || order.rider,
                ...(fin ? { financials: fin } : {}),
              }
            : null
        }
        onClose={() => setMarkPaidOpen(false)}
        onSuccess={refreshOrder}
      />
      <IssueRefundDialog
        orderId={order.id}
        maxAmount={grandTotalVal}
        open={refundOpen}
        onClose={() => setRefundOpen(false)}
        onSuccess={refreshOrder}
      />
      <NotifyOrderPartyDialog
        orderId={order.id}
        open={notifyOpen}
        onClose={() => setNotifyOpen(false)}
        onSent={(trail) => {
          setLocalAuditOverride(trail);
          refreshOrder();
        }}
      />
      <CancelOrderDialog
        orderId={order.id}
        open={cancelOpen}
        onClose={() => setCancelOpen(false)}
        onSuccess={refreshOrder}
      />
      <InvoicePreviewDialog
        orderId={order.id}
        open={invoiceOpen}
        onClose={() => setInvoiceOpen(false)}
      />
    </div>
  );
}

