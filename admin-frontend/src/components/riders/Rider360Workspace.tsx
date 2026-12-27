import { useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Activity,
  AlertTriangle,
  Bike,
  Building2,
  CheckCircle2,
  Clock,
  Edit3,
  ExternalLink,
  FileCheck2,
  IndianRupee,
  Lock,
  MessageSquare,
  Package,
  PauseCircle,
  Phone,
  PlayCircle,
  Printer,
  Send,
  ShieldAlert,
  Star,
  Trash2,
  Unlock,
  Wallet,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/shared/ui/button";
import { Input } from "@/shared/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/shared/ui/tabs";
import { DetailRow, StatusPill } from "../AdminUI";
import { AdminRiderLiveLocation } from "../AdminLiveMap";
import { PanelCard, TappableKpiTile } from "../layout/PagePrimitives";
import {
  addRiderNote,
  deleteRider,
  logoutRiderSessions,
  resendRiderAgreement,
  setRiderStatus,
  unblockRider,
  type Rider360Data,
} from "../../api/riders";
import { exportCrmProfilePdf } from "../../lib/crm-pdf-export";
import { formatRiderFleetType, formatRiderInr } from "../../lib/riders-kpis";
import {
  ApproveRiderDialog,
  EditRiderKycPersonalBankDialog,
  NotifyRiderDialog,
  PhotoLightboxDialog,
  RejectRiderDialog,
  SuspendBlockRiderDialog,
  WalletAndCodDialog,
} from "./RiderManagementDialogs";
import { RiderRequestsHistoryBox } from "./RiderRequestsHistoryBox";

export function Rider360Workspace({
  riderId,
  data,
  onDeleted,
}: {
  riderId: string;
  data: Rider360Data;
  onDeleted?: () => void;
}) {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const p = data.profile;
  const ov = data.overview;
  const isOwnFleet = String(p.riderType || "").toLowerCase() === "partner_own_fleet";

  const [tab, setTab] = useState("overview");
  const [tripStatusFilter, setTripStatusFilter] = useState("all");
  const [tripSearch, setTripSearch] = useState("");
  const [noteInput, setNoteInput] = useState("");

  const [approveOpen, setApproveOpen] = useState(false);
  const [rejectOpen, setRejectOpen] = useState(false);
  const [restrictMode, setRestrictMode] = useState<"suspend" | "block" | null>(null);
  const [walletOpen, setWalletOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [notifyOpen, setNotifyOpen] = useState(false);
  const [lightbox, setLightbox] = useState<{ src: string; title: string; subtitle?: string } | null>(null);

  const invalidateAll = () => {
    void qc.invalidateQueries({ queryKey: ["admin", "riders"] });
  };

  const activateMut = useMutation({
    mutationFn: () =>
      String(p.status).toLowerCase() === "blocked" ? unblockRider(riderId) : setRiderStatus(riderId, "activate"),
    onSuccess: () => {
      toast.success("Rider restored & activated!");
      invalidateAll();
    },
    onError: () => toast.error("Failed to restore rider."),
  });

  const revokeMut = useMutation({
    mutationFn: () => logoutRiderSessions(riderId),
    onSuccess: () => {
      toast.success("Active app sessions revoked immediately.");
      invalidateAll();
    },
    onError: () => toast.error("Failed to revoke sessions."),
  });

  const resendAgreementMut = useMutation({
    mutationFn: () => resendRiderAgreement(riderId),
    onSuccess: (res) => toast.success(res.message || "Agreement link sent."),
    onError: () => toast.error("Could not resend agreement email."),
  });

  const noteMut = useMutation({
    mutationFn: (txt: string) => addRiderNote(riderId, txt),
    onSuccess: () => {
      toast.success("Internal note saved.");
      setNoteInput("");
      invalidateAll();
    },
  });

  const deleteMut = useMutation({
    mutationFn: () => deleteRider(riderId),
    onSuccess: () => {
      toast.success("Rider permanently deleted.");
      invalidateAll();
      onDeleted?.();
    },
    onError: () => toast.error("Delete failed."),
  });

  const filteredTrips = (data.trips || []).filter((t) => {
    if (tripStatusFilter !== "all" && String(t.status || "").toLowerCase() !== tripStatusFilter) return false;
    if (tripSearch.trim()) {
      const q = tripSearch.toLowerCase();
      return `${t.orderCode} ${t.service} ${t.partner} ${t.customer}`.toLowerCase().includes(q);
    }
    return true;
  });

  const isRestricted = ["suspended", "blocked", "temporarily_suspended", "permanently_blocked"].includes(
    String(p.status || "").toLowerCase()
  );

  return (
    <div className="space-y-5 text-[#171717]">
      {/* Header Control Bar */}
      <div className="rounded-lg border border-[#e5e5e5] bg-white p-5 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-center gap-3.5">
            {p.profilePhoto ? (
              <img
                src={p.profilePhoto}
                alt={p.name}
                onClick={() => setLightbox({ src: p.profilePhoto!, title: p.fullName || p.name })}
                className="size-16 rounded-lg object-cover border border-[#e5e5e5] cursor-pointer"
              />
            ) : (
              <div className="flex size-16 items-center justify-center rounded-lg border border-[#e5e5e5] bg-[#fafafa] text-lg font-semibold text-[#286cf0]">
                {(p.fullName || p.name || "RD").slice(0, 2).toUpperCase()}
              </div>
            )}
            <div className="space-y-1">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-[20px] font-semibold text-[#171717]">{p.fullName || p.name}</h2>
                <StatusPill value={p.status} />
                <StatusPill value={p.live} />
                <span className="rounded-md border border-[#e5e5e5] bg-[#fafafa] px-2 py-0.5 text-[11px] font-medium text-[#286cf0]">
                  {formatRiderFleetType(p.riderType)}
                </span>
                <span className="rounded-md border border-[#e5e5e5] bg-white px-2 py-0.5 text-[11px] font-mono text-[#717680]">
                  {p.id}
                </span>
              </div>
              <p className="text-xs text-[#717680]">
                {p.phone} · {p.city} ({p.pincode || "—"}) · {data.vehicle?.vehicleType} ({data.vehicle?.vehicleNumber})
                {isOwnFleet && p.employerPartnerId ? (
                  <>
                    {" · "}
                    <Link
                      to={"/partners/$partnerId" as any}
                      params={{ partnerId: p.employerPartnerId } as any}
                      className="text-[#286cf0] font-medium hover:underline"
                    >
                      Employer Store: {p.employerPartnerName || p.employerPartnerId}
                    </Link>
                  </>
                ) : null}
              </p>
            </div>
          </div>

          {/* Instant Action Buttons */}
          <div className="flex flex-wrap items-center gap-2">
            {(p.status === "Pending" || p.kyc === "Pending") && (
              <Button size="sm" onClick={() => setApproveOpen(true)} className="h-8 rounded-lg bg-[#00a85b] text-white text-xs">
                <CheckCircle2 className="size-3.5 mr-1" /> Approve KYC
              </Button>
            )}
            <Button size="sm" variant="outline" onClick={() => setRejectOpen(true)} className="h-8 rounded-lg border-[#eb4137]/30 text-[#eb4137] text-xs">
              <XCircle className="size-3.5 mr-1" /> Reject KYC
            </Button>
            {isRestricted ? (
              <Button size="sm" onClick={() => activateMut.mutate()} className="h-8 rounded-lg bg-[#00a85b] text-white text-xs">
                <Unlock className="size-3.5 mr-1" /> Reactivate
              </Button>
            ) : (
              <>
                <Button size="sm" variant="outline" onClick={() => setRestrictMode("suspend")} className="h-8 rounded-lg text-xs">
                  <PauseCircle className="size-3.5 mr-1 text-amber-600" /> Suspend
                </Button>
                <Button size="sm" variant="outline" onClick={() => setRestrictMode("block")} className="h-8 rounded-lg border-[#eb4137]/30 text-[#eb4137] text-xs">
                  <Lock className="size-3.5 mr-1" /> Block
                </Button>
              </>
            )}
            <Button size="sm" variant="outline" onClick={() => setWalletOpen(true)} className="h-8 rounded-lg text-xs">
              <Wallet className="size-3.5 mr-1 text-[#286cf0]" /> Wallet / COD
            </Button>
            <Button size="sm" variant="outline" onClick={() => setEditOpen(true)} className="h-8 rounded-lg text-xs">
              <Edit3 className="size-3.5 mr-1" /> Edit Profile
            </Button>
            <Button size="sm" variant="outline" onClick={() => setNotifyOpen(true)} className="h-8 rounded-lg text-xs">
              <Send className="size-3.5 mr-1" /> Notify
            </Button>
            <Button size="sm" variant="outline" onClick={() => revokeMut.mutate()} className="h-8 rounded-lg text-xs">
              <ShieldAlert className="size-3.5 mr-1" /> Force Logout
            </Button>
            <Button size="sm" variant="outline" onClick={() => exportCrmProfilePdf("rider", { ...data, ...p })} className="h-8 rounded-lg text-xs">
              <Printer className="size-3.5 mr-1" /> Print Dossier
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                if (window.confirm(`Permanently delete rider ${p.name}?`)) deleteMut.mutate();
              }}
              className="h-8 rounded-lg border-[#eb4137]/30 text-[#eb4137] text-xs"
            >
              <Trash2 className="size-3.5" />
            </Button>
          </div>
        </div>

        {/* 6 Eyris Double-Layered KPI Tiles */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 pt-2 border-t border-[#e5e5e5]">
          <TappableKpiTile
            label="Today's Performance"
            value={isOwnFleet ? "Salaried (₹0)" : formatRiderInr(ov.todayEarnings || 0)}
            subtext={`${ov.todayTrips || 0} trips today`}
            icon={<Bike className="size-4" />}
            onClick={() => setTab("trips")}
          />
          <TappableKpiTile
            label="Lifetime Earnings"
            value={isOwnFleet ? "₹0 Platform" : formatRiderInr(ov.lifetimeEarnings ?? data.wallet.totalEarnings)}
            subtext={`${ov.lifetimeTrips ?? ov.totalTrips} total trips`}
            icon={<IndianRupee className="size-4" />}
            onClick={() => setTab("payouts_wallet")}
          />
          <TappableKpiTile
            label="Settled vs Pending"
            value={isOwnFleet ? "Store Payroll" : formatRiderInr(ov.pendingPayout || 0)}
            subtext={isOwnFleet ? "Paid directly by store" : `Settled ${formatRiderInr(ov.settledPayout || 0)}`}
            icon={<Wallet className="size-4" />}
            onClick={() => setTab("payouts_wallet")}
          />
          <TappableKpiTile
            label="COD Cash-in-Hand"
            value={formatRiderInr(data.wallet.codCashInHand)}
            subtext={`Limit ₹${Number(data.wallet.codLimit || 3000).toLocaleString("en-IN")}`}
            tone={data.wallet.codCashInHand >= Number(data.wallet.codLimit || 3000) * 0.85 ? "danger" : "default"}
            icon={<AlertTriangle className="size-4" />}
            onClick={() => setWalletOpen(true)}
          />
          <TappableKpiTile
            label="Rating & Reviews"
            value={`★ ${ov.averageRating.toFixed(1)}`}
            subtext={`${(data.reviews || []).length} verified reviews`}
            icon={<Star className="size-4" />}
            onClick={() => setTab("reviews_complaints")}
          />
          <TappableKpiTile
            label="Tickets & SLA Watch"
            value={(data.complaints || []).length}
            subtext={`SLA Ded. ${formatRiderInr(ov.slaDeductionTotal || 0)}`}
            icon={<MessageSquare className="size-4" />}
            onClick={() => setTab("reviews_complaints")}
          />
        </div>
      </div>

      {/* Sub-Tabs */}
      <Tabs value={tab} onValueChange={setTab} className="space-y-4">
        <TabsList className="flex flex-wrap h-auto gap-1 bg-[#f5f5f5] border border-[#e5e5e5] p-1 rounded-lg">
          <TabsTrigger value="overview" className="text-xs font-medium rounded-md data-[state=active]:bg-white data-[state=active]:text-[#171717]">
            <Activity className="size-3.5 mr-1.5" /> Overview &amp; Live GPS
          </TabsTrigger>
          <TabsTrigger value="personal_kyc" className="text-xs font-medium rounded-md data-[state=active]:bg-white data-[state=active]:text-[#171717]">
            <FileCheck2 className="size-3.5 mr-1.5" /> Personal, Vehicle &amp; KYC ({data.kyc.documents.length})
          </TabsTrigger>
          <TabsTrigger value="trips" className="text-xs font-medium rounded-md data-[state=active]:bg-white data-[state=active]:text-[#171717]">
            <Package className="size-3.5 mr-1.5" /> Trip Ledger ({data.trips.length})
          </TabsTrigger>
          <TabsTrigger value="payouts_wallet" className="text-xs font-medium rounded-md data-[state=active]:bg-white data-[state=active]:text-[#171717]">
            <Wallet className="size-3.5 mr-1.5" /> Payouts, Wallet &amp; Kits
          </TabsTrigger>
          <TabsTrigger value="reviews_complaints" className="text-xs font-medium rounded-md data-[state=active]:bg-white data-[state=active]:text-[#171717]">
            <Star className="size-3.5 mr-1.5" /> Reviews, Tickets &amp; Notes
          </TabsTrigger>
          <TabsTrigger value="requests_history" className="text-xs font-medium rounded-md data-[state=active]:bg-white data-[state=active]:text-[#171717]">
            <Clock className="size-3.5 mr-1.5" /> Approval &amp; Security Log ({(data.approvalRequests || []).length})
          </TabsTrigger>
        </TabsList>

        {/* 1. OVERVIEW */}
        <TabsContent value="overview" className="space-y-4">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <div className="lg:col-span-7">
              <PanelCard title="Live Telemetry & Duty Map" description={`Hub: ${ov.assignedHub} · ${ov.serviceZone}`}>
                <div className="rounded-lg overflow-hidden border border-[#e5e5e5]">
                  <AdminRiderLiveLocation riderId={p.id} />
                </div>
              </PanelCard>
            </div>
            <div className="lg:col-span-5 space-y-4">
              <PanelCard title="Operational Performance" description="Verified real order metrics">
                <div className="space-y-1">
                  <DetailRow label="Fleet Classification" value={formatRiderFleetType(p.riderType)} />
                  <DetailRow label="Completed Deliveries" value={`${ov.completedDeliveries} (${ov.onTimeDeliveryRate}%)`} />
                  <DetailRow label="Acceptance Rate" value={`${ov.acceptanceRate}%`} />
                  <DetailRow label="Total Distance" value={`${ov.totalKmCovered} km`} />
                  <DetailRow label="Today Distance" value={`${ov.todayDistanceKm || 0} km`} />
                  <DetailRow label="Hub & Zone" value={`${ov.assignedHub} · ${ov.serviceZone}`} />
                </div>
              </PanelCard>
              <PanelCard title={`Recent Shifts (${data.shifts.length})`}>
                <div className="divide-y divide-[#e5e5e5] text-xs">
                  {data.shifts.slice(0, 5).map((s, idx) => (
                    <div key={`${s.date}-${idx}`} className="py-2 flex items-center justify-between">
                      <div>
                        <p className="font-semibold text-[#171717]">{s.date}</p>
                        <p className="text-[11px] text-[#717680]">{s.loginAt} → {s.logoutAt}</p>
                      </div>
                      <span className="font-medium text-[#171717] tabular-nums">{s.onlineHours}h · {s.ordersCompleted} ord</span>
                    </div>
                  ))}
                  {data.shifts.length === 0 ? <p className="py-4 text-center text-xs text-[#717680]">No shift records yet.</p> : null}
                </div>
              </PanelCard>
            </div>
          </div>
        </TabsContent>

        {/* 2. PERSONAL, VEHICLE, BANK & KYC */}
        <TabsContent value="personal_kyc" className="space-y-4">
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <PanelCard title="Personal Details">
              <div className="space-y-1">
                <DetailRow label="Full Name" value={data.personal?.fullName || p.name} />
                <DetailRow label="Phone" value={<a href={`tel:${p.phone}`} className="text-[#286cf0]">{p.phone}</a>} />
                <DetailRow label="Father Name" value={data.personal?.fatherName || "—"} />
                <DetailRow label="DOB / Gender" value={`${data.personal?.dob || "—"} · ${data.personal?.gender || "—"}`} />
                <DetailRow label="Address" value={`${data.personal?.address || "—"}, ${p.city} ${data.personal?.pincode || ""}`} />
                <DetailRow label="Emergency Contact" value={`${data.personal?.emergencyContactName || "—"} (${data.personal?.emergencyContactPhone || "—"})`} />
                <DetailRow label="Aadhaar / PAN" value={`${(data.personal as any)?.aadhaarNumber || "—"} / ${(data.personal as any)?.panNumber || "—"}`} />
              </div>
            </PanelCard>

            <PanelCard title="Vehicle & Compliance">
              <div className="space-y-1">
                <DetailRow label="Vehicle Type" value={data.vehicle.vehicleType} />
                <DetailRow label="Plate Number" value={data.vehicle.vehicleNumber} />
                <DetailRow label="Brand / Model" value={`${data.vehicle.vehicleBrand || "—"} ${data.vehicle.vehicleModel || ""}`} />
                <DetailRow label="DL Number" value={data.vehicle.drivingLicenseNumber} />
                <DetailRow label="RC Number" value={data.vehicle.rcNumber} />
                <DetailRow label="Insurance Expiry" value={data.vehicle.insuranceExpiry || "—"} />
                <DetailRow label="Pollution Expiry" value={data.vehicle.pollutionExpiry || "—"} />
              </div>
            </PanelCard>

            <PanelCard title="Bank & Agreement">
              <div className="space-y-1">
                <DetailRow label="Bank Name" value={data.payouts.bankName} />
                <DetailRow label="Account Holder" value={data.payouts.beneficiaryName} />
                <DetailRow label="Account No" value={data.payouts.accountNumber} />
                <DetailRow label="IFSC Code" value={data.payouts.ifsc} />
                <DetailRow label="UPI ID" value={data.payouts.upiId} />
                <DetailRow label="Agreement Signed" value={data.agreement?.isSigned ? `Signed (${data.agreement.signedAt.slice(0, 10)})` : "Pending"} />
              </div>
              {!data.agreement?.isSigned && !isOwnFleet ? (
                <Button size="sm" variant="outline" onClick={() => resendAgreementMut.mutate()} className="mt-3 w-full text-xs">
                  Resend Signing Link
                </Button>
              ) : null}
            </PanelCard>
          </div>

          <PanelCard title={`KYC Document Vault (${data.kyc.documents.length})`} description="Click any image to inspect full screen with zoom & rotation">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {data.kyc.documents.map((doc) => (
                <div key={doc.id} className="rounded-lg border border-[#e5e5e5] bg-[#fafafa] p-3 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-semibold text-[#171717] truncate">{doc.type}</p>
                    <StatusPill value={doc.status} />
                  </div>
                  {doc.documentUrl ? (
                    <img
                      src={doc.documentUrl}
                      alt={doc.name}
                      onClick={() => setLightbox({ src: doc.documentUrl!, title: doc.type, subtitle: (doc as any).documentNumber })}
                      className="h-36 w-full rounded-md object-cover border border-[#e5e5e5] cursor-pointer hover:opacity-90"
                    />
                  ) : (
                    <div className="h-36 rounded-md border border-dashed border-[#d5d7da] flex items-center justify-center text-xs text-[#717680]">
                      No image URL
                    </div>
                  )}
                  <p className="text-[11px] font-mono text-[#717680] truncate">
                    {(doc as any).documentNumber || doc.name}
                  </p>
                </div>
              ))}
              {data.kyc.documents.length === 0 ? (
                <p className="col-span-full py-8 text-center text-xs text-[#717680]">No KYC documents uploaded yet.</p>
              ) : null}
            </div>
          </PanelCard>
        </TabsContent>

        {/* 3. TRIP LEDGER */}
        <TabsContent value="trips">
          <PanelCard
            title={`Trip History & Order Ledger (${filteredTrips.length})`}
            actions={
              <div className="flex items-center gap-2">
                <Input
                  value={tripSearch}
                  onChange={(e) => setTripSearch(e.target.value)}
                  placeholder="Search order, customer, store..."
                  className="h-8 w-52 text-xs"
                />
                <select
                  value={tripStatusFilter}
                  onChange={(e) => setTripStatusFilter(e.target.value)}
                  className="h-8 rounded-lg border border-[#d5d7da] bg-white px-2 text-xs"
                >
                  <option value="all">All Status</option>
                  <option value="delivered">Delivered</option>
                  <option value="picked_up">Picked Up</option>
                  <option value="out_for_delivery">Out for Delivery</option>
                  <option value="cancelled">Cancelled</option>
                </select>
              </div>
            }
          >
            <div className="overflow-x-auto rounded-xl border border-[#e5e5e5] bg-white">
              <table className="table-default">
                <thead>
                  <tr>
                    <th>Order</th>
                    <th>Service</th>
                    <th>Store → Customer</th>
                    <th className="text-right">Distance</th>
                    <th className="text-right">Earning / Tip</th>
                    <th>Status</th>
                    <th className="text-right">Order 360°</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredTrips.map((t) => (
                    <tr key={t.id}>
                      <td className="font-semibold text-[#286cf0] whitespace-nowrap">{t.orderCode}</td>
                      <td className="whitespace-nowrap">{t.service}</td>
                      <td>
                        <p className="font-medium text-[#171717]">{t.partner} → {t.customer}</p>
                        <p className="text-[11px] text-[#717680] truncate max-w-xs">{t.dropAddress}</p>
                      </td>
                      <td className="text-right tabular-nums whitespace-nowrap">{t.distanceKm} km</td>
                      <td className="text-right tabular-nums font-semibold text-[#00a85b] whitespace-nowrap">
                        {isOwnFleet ? "₹0 (Own Fleet)" : formatRiderInr(t.earning)}
                        {t.tip > 0 ? <span className="text-[11px] text-[#717680] ml-1">(+₹{t.tip} tip)</span> : null}
                      </td>
                      <td className="whitespace-nowrap"><StatusPill value={t.status} /></td>
                      <td className="text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => void navigate({ to: "/orders/$orderId" as any, params: { orderId: t.orderCode } as any })}
                          className="inline-flex items-center gap-1 rounded-md border border-[#d5d7da] bg-white px-2.5 py-1 text-xs font-medium hover:bg-[#fafafa] cursor-pointer"
                        >
                          Inspect <ExternalLink className="size-3" />
                        </button>
                      </td>
                    </tr>
                  ))}
                  {filteredTrips.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-8 text-center text-xs text-[#717680]">No trips match filter.</td>
                    </tr>
                  ) : null}
                </tbody>
              </table>
            </div>
          </PanelCard>
        </TabsContent>

        {/* 4. PAYOUTS, WALLET & KITS */}
        <TabsContent value="payouts_wallet" className="space-y-4">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <div className="lg:col-span-7">
              <PanelCard
                title={`Wallet Ledger (${data.wallet.ledger.length})`}
                actions={
                  <Button size="sm" onClick={() => setWalletOpen(true)} className="h-8 rounded-lg bg-[#286cf0] text-white text-xs">
                    Adjust / Settle COD
                  </Button>
                }
              >
                <div className="overflow-x-auto rounded-xl border border-[#e5e5e5] bg-white">
                  <table className="table-default">
                    <thead>
                      <tr>
                        <th>Date</th>
                        <th>Type</th>
                        <th>Reason</th>
                        <th className="text-right">Amount</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.wallet.ledger.slice(0, 40).map((tx) => (
                        <tr key={tx.id}>
                          <td className="text-[#717680] tabular-nums whitespace-nowrap">{String(tx.createdAt || "").slice(0, 10)}</td>
                          <td className="uppercase font-medium whitespace-nowrap">{tx.type}</td>
                          <td>{tx.reason}</td>
                          <td className={`text-right tabular-nums font-semibold whitespace-nowrap ${tx.amount >= 0 ? "text-[#00a85b]" : "text-[#eb4137]"}`}>
                            {tx.amount >= 0 ? "+" : ""}{formatRiderInr(tx.amount)}
                          </td>
                        </tr>
                      ))}
                      {data.wallet.ledger.length === 0 ? (
                        <tr><td colSpan={4} className="py-8 text-center text-xs text-[#717680]">No wallet transactions yet.</td></tr>
                      ) : null}
                    </tbody>
                  </table>
                </div>
              </PanelCard>
            </div>
            <div className="lg:col-span-5 space-y-4">
              <PanelCard title={`Settled Bank Payouts (${data.payouts.payoutHistory.length})`}>
                <div className="divide-y divide-[#e5e5e5] text-xs">
                  {data.payouts.payoutHistory.map((po) => (
                    <div key={po.id} className="py-2.5 flex items-center justify-between">
                      <div>
                        <p className="font-semibold text-[#171717]">{formatRiderInr(po.amount)}</p>
                        <p className="text-[11px] font-mono text-[#717680]">UTR: {po.utrNumber}</p>
                      </div>
                      <StatusPill value={po.status} />
                    </div>
                  ))}
                  {data.payouts.payoutHistory.length === 0 ? (
                    <p className="py-6 text-center text-xs text-[#717680]">No bank payout transfers recorded yet.</p>
                  ) : null}
                </div>
              </PanelCard>
              <PanelCard title={`Delivery Kits (${(data.deliveryKits || []).length})`}>
                <div className="divide-y divide-[#e5e5e5] text-xs">
                  {(data.deliveryKits || []).map((dk) => (
                    <div key={dk.id} className="py-2.5 flex items-center justify-between">
                      <div>
                        <p className="font-semibold text-[#171717]">{dk.kitName}</p>
                        <p className="text-[11px] text-[#717680]">{dk.city} · {dk.paidAt.slice(0, 10)}</p>
                      </div>
                      <StatusPill value={dk.status} />
                    </div>
                  ))}
                  {(data.deliveryKits || []).length === 0 ? (
                    <p className="py-6 text-center text-xs text-[#717680]">No starter kit issued yet.</p>
                  ) : null}
                </div>
              </PanelCard>
            </div>
          </div>
        </TabsContent>

        {/* 5. REVIEWS, TICKETS & NOTES */}
        <TabsContent value="reviews_complaints" className="space-y-4">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <PanelCard title={`Reviews (${(data.reviews || []).length})`}>
              <div className="flex flex-wrap gap-3 pb-3 mb-3 border-b border-[#e5e5e5] text-xs">
                {[5, 4, 3, 2, 1].map((s) => (
                  <span key={s} className="rounded-md bg-[#fafafa] border border-[#e5e5e5] px-2.5 py-1 font-medium">
                    {s}★: {data.ratingDistribution?.[s] ?? 0}
                  </span>
                ))}
              </div>
              <div className="divide-y divide-[#e5e5e5] text-xs">
                {(data.reviews || []).map((rv) => (
                  <div key={rv.id} className="py-2.5">
                    <p className="font-semibold text-[#171717]">★ {rv.rating} · {rv.orderCode} ({rv.author})</p>
                    <p className="text-[#717680] mt-0.5">{rv.comment || "Rated via verified trip"}</p>
                  </div>
                ))}
                {(data.reviews || []).length === 0 ? <p className="py-6 text-center text-xs text-[#717680]">No rider reviews yet.</p> : null}
              </div>
            </PanelCard>

            <div className="space-y-4">
              <PanelCard title={`Support Tickets & Complaints (${(data.complaints || []).length})`}>
                <div className="divide-y divide-[#e5e5e5] text-xs">
                  {(data.complaints || []).map((t) => (
                    <div key={t.id} className="py-2.5 flex items-start justify-between gap-3">
                      <div>
                        <p className="font-semibold text-[#171717]">{t.subject}</p>
                        <p className="text-[11px] text-[#717680]">{t.category} · {t.orderCode} · {t.description}</p>
                      </div>
                      <StatusPill value={t.status} />
                    </div>
                  ))}
                  {(data.complaints || []).length === 0 ? <p className="py-6 text-center text-xs text-[#717680]">Zero complaints on record.</p> : null}
                </div>
              </PanelCard>

              <PanelCard title="Internal Ops Notes">
                <div className="flex gap-2 mb-3">
                  <Input
                    value={noteInput}
                    onChange={(e) => setNoteInput(e.target.value)}
                    placeholder="Add internal verification or fleet note..."
                    className="h-8 text-xs"
                  />
                  <Button
                    size="sm"
                    disabled={!noteInput.trim() || noteMut.isPending}
                    onClick={() => noteMut.mutate(noteInput.trim())}
                    className="h-8 bg-[#286cf0] text-white text-xs"
                  >
                    Save
                  </Button>
                </div>
                <div className="divide-y divide-[#e5e5e5] text-xs">
                  {(p.internalNotes || []).map((n) => (
                    <div key={n.id} className="py-2">
                      <p className="text-[#171717]">{n.note}</p>
                      <p className="text-[11px] text-[#717680]">{n.author} · {String(n.at || "").slice(0, 16)}</p>
                    </div>
                  ))}
                </div>
              </PanelCard>
            </div>
          </div>
        </TabsContent>

        {/* 6. REQUESTS HISTORY & SESSION SECURITY */}
        <TabsContent value="requests_history" className="space-y-4">
          <RiderRequestsHistoryBox scopedRiderId={p.raw || p.id} />
          <PanelCard title="Single-Device Lock & Security Sessions" icon={<Lock className="size-4 text-[#286cf0]" />}>
            <div className="space-y-1 mb-3">
              <DetailRow label="Device / App Version" value={`${data.security.deviceInfo} (${data.security.appVersion})`} />
              <DetailRow label="Single-Device Enforcement" value={data.security.singleDeviceLocked ? "Active Lock" : "Standard"} />
              <DetailRow label="Last IP / Active Sessions" value={`${data.security.ipAddress} · ${data.security.activeSessions} session(s)`} />
            </div>
          </PanelCard>
        </TabsContent>
      </Tabs>

      <ApproveRiderDialog riderId={riderId} riderName={p.name} open={approveOpen} onClose={() => setApproveOpen(false)} />
      <RejectRiderDialog riderId={riderId} riderName={p.name} open={rejectOpen} onClose={() => setRejectOpen(false)} />
      {restrictMode ? (
        <SuspendBlockRiderDialog
          riderId={riderId}
          riderName={p.name}
          mode={restrictMode}
          open
          onClose={() => setRestrictMode(null)}
        />
      ) : null}
      <WalletAndCodDialog
        riderId={riderId}
        riderName={p.name}
        currentBalance={data.wallet.balance}
        currentCodCash={data.wallet.codCashInHand}
        open={walletOpen}
        onClose={() => setWalletOpen(false)}
      />
      <EditRiderKycPersonalBankDialog riderId={riderId} data={data} open={editOpen} onClose={() => setEditOpen(false)} />
      <NotifyRiderDialog riderId={riderId} riderName={p.name} open={notifyOpen} onClose={() => setNotifyOpen(false)} />
      <PhotoLightboxDialog image={lightbox} onClose={() => setLightbox(null)} />
    </div>
  );
}

