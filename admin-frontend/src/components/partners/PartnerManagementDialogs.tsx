import { useEffect, useState } from "react";
import {
  Ban,
  CheckCircle2,
  ExternalLink,
  Loader2,
  MapPin,
  PauseCircle,
  Percent,
  PlusCircle,
  Send,
  ShieldCheck,
  Wallet,
  X,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";

import {
  adjustPartnerWallet,
  approvePartner,
  blockPartner,
  createPartner,
  geocodeStoreAddress,
  rejectPartner,
  sendPartnerNotification,
  suspendPartner,
  updatePartner,
  updatePartnerCommission,
  updatePartnerKyc,
} from "../../api/partners";
import { PARTNER_REJECTION_PRESETS } from "../../lib/partners-kpis";

function DialogShell({
  title,
  subtitle,
  onClose,
  children,
}: {
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
      <div className="w-full max-w-lg rounded-2xl border border-border bg-background shadow-xl overflow-hidden">
        <div className="flex items-start justify-between gap-3 border-b border-border bg-card px-5 py-3.5">
          <div>
            <h3 className="text-sm font-black text-foreground">{title}</h3>
            {subtitle ? (
              <p className="text-[11px] font-medium text-muted-foreground mt-0.5">{subtitle}</p>
            ) : null}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-border bg-background p-1 text-muted-foreground hover:text-foreground cursor-pointer"
          >
            <X className="size-4" />
          </button>
        </div>
        <div className="p-5 max-h-[82vh] overflow-y-auto">{children}</div>
      </div>
    </div>
  );
}

export function PhotoLightboxDialog({
  image,
  onClose,
}: {
  image: { src: string; title: string } | null;
  onClose: () => void;
}) {
  if (!image) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4" onClick={onClose}>
      <div
        className="w-full max-w-3xl rounded-2xl border border-border bg-background overflow-hidden shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-border bg-card px-5 py-3">
          <span className="text-sm font-black text-foreground">{image.title}</span>
          <div className="flex items-center gap-3">
            <a
              href={image.src}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-xs font-bold text-primary hover:underline"
            >
              <span>Open Full Tab</span>
              <ExternalLink className="size-3.5" />
            </a>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-border p-1 text-muted-foreground hover:text-foreground cursor-pointer"
            >
              <X className="size-4" />
            </button>
          </div>
        </div>
        <div className="p-4 flex items-center justify-center bg-muted/40 max-h-[76vh]">
          <img
            src={image.src}
            alt={image.title}
            className="max-h-[70vh] max-w-full rounded-xl object-contain"
          />
        </div>
      </div>
    </div>
  );
}

export function ApprovePartnerDialog({
  target,
  onClose,
  onApproved,
}: {
  target: { id: string; name: string; pan?: string } | null;
  onClose: () => void;
  onApproved: () => void;
}) {
  const [pan, setPan] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setPan(target?.pan || "");
  }, [target]);

  if (!target) return null;

  const handleConfirm = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await approvePartner(target.id, pan.trim() || undefined);
      toast.success(`${target.name} approved & activated live!`);
      onApproved();
      onClose();
    } catch (err: any) {
      toast.error(err?.message || "Approval requires a valid 10-character PAN (Sec 194-O).");
    } finally {
      setSaving(false);
    }
  };

  return (
    <DialogShell
      title={`Approve Store — ${target.name}`}
      subtitle="Sets store Active, Verified, SLA Approved & syncs Partner App immediately"
      onClose={onClose}
    >
      <form onSubmit={handleConfirm} className="space-y-4">
        <div>
          <label className="text-[11px] font-bold uppercase text-muted-foreground">
            Business / Owner PAN (10-char Sec 194-O Compliance) *
          </label>
          <input
            value={pan}
            onChange={(e) => setPan(e.target.value.toUpperCase().slice(0, 10))}
            placeholder="e.g. ABCDE1234F"
            maxLength={10}
            className="mt-1 h-9 w-full rounded-xl border border-input bg-card px-3 text-xs font-mono font-bold uppercase text-foreground"
            required
          />
          <p className="mt-1 text-[10px] font-medium text-muted-foreground">
            Valid PAN ensures 0.1% Sec 194-O TDS instead of 5% Sec 206AA deduction.
          </p>
        </div>

        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="h-9 rounded-xl border border-border bg-card px-4 text-xs font-bold cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving || pan.trim().length < 10}
            className="inline-flex items-center gap-1.5 h-9 rounded-xl bg-primary px-4 text-xs font-bold text-primary-foreground hover:opacity-95 disabled:opacity-50 cursor-pointer"
          >
            {saving ? <Loader2 className="size-3.5 animate-spin" /> : <CheckCircle2 className="size-3.5" />}
            <span>Approve &amp; Activate Store</span>
          </button>
        </div>
      </form>
    </DialogShell>
  );
}

export function RejectPartnerDialog({
  target,
  onClose,
  onDone,
}: {
  target: { id: string; name: string } | null;
  onClose: () => void;
  onDone: () => void;
}) {
  const [reason, setReason] = useState(PARTNER_REJECTION_PRESETS[0] || "");
  const [saving, setSaving] = useState(false);

  if (!target) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reason.trim()) return;
    setSaving(true);
    try {
      await rejectPartner(target.id, { reason: reason.trim() });
      toast.success(`${target.name} marked rejected with feedback sent to partner.`);
      onDone();
      onClose();
    } catch (err: any) {
      toast.error(err?.message || "Failed to reject store.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <DialogShell
      title={`Reject Store — ${target.name}`}
      subtitle="Partner receives reason immediately and can re-submit corrected KYC"
      onClose={onClose}
    >
      <form onSubmit={handleSubmit} className="space-y-3">
        <div className="space-y-1.5">
          {PARTNER_REJECTION_PRESETS.slice(0, 5).map((preset) => (
            <button
              key={preset}
              type="button"
              onClick={() => setReason(preset)}
              className={`w-full text-left rounded-xl border px-3 py-2 text-xs font-semibold cursor-pointer ${
                reason === preset
                  ? "border-destructive bg-destructive/10 text-destructive"
                  : "border-border bg-card text-foreground hover:bg-accent"
              }`}
            >
              {preset}
            </button>
          ))}
        </div>
        <textarea
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          rows={3}
          placeholder="Rejection feedback for merchant..."
          className="w-full rounded-xl border border-input bg-card p-3 text-xs font-semibold text-foreground"
          required
        />
        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="h-9 rounded-xl border border-border bg-card px-4 text-xs font-bold cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving || !reason.trim()}
            className="inline-flex items-center gap-1.5 h-9 rounded-xl bg-destructive px-4 text-xs font-bold text-destructive-foreground hover:opacity-95 disabled:opacity-50 cursor-pointer"
          >
            {saving ? <Loader2 className="size-3.5 animate-spin" /> : <XCircle className="size-3.5" />}
            <span>Confirm Reject</span>
          </button>
        </div>
      </form>
    </DialogShell>
  );
}

export function SuspendBlockPartnerDialog({
  mode,
  target,
  onClose,
  onDone,
}: {
  mode: "suspend" | "block" | null;
  target: { id: string; name: string } | null;
  onClose: () => void;
  onDone: () => void;
}) {
  const [reason, setReason] = useState("");
  const [internalNote, setInternalNote] = useState("");
  const [saving, setSaving] = useState(false);

  if (!target || !mode) return null;

  const isBlock = mode === "block";

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reason.trim()) {
      toast.error("Provide a reason.");
      return;
    }
    setSaving(true);
    try {
      if (isBlock) {
        await blockPartner(target.id, { reason: reason.trim(), internalNote: internalNote.trim() });
        toast.success(`${target.name} permanently blocked & taken offline.`);
      } else {
        await suspendPartner(target.id, { reason: reason.trim(), internalNote: internalNote.trim() });
        toast.success(`${target.name} temporarily suspended & taken offline.`);
      }
      onDone();
      onClose();
    } catch (err: any) {
      toast.error(err?.message || "Action failed.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <DialogShell
      title={`${isBlock ? "Permanently Block" : "Temporarily Suspend"} — ${target.name}`}
      subtitle="Takes store offline on Customer app immediately while preserving historical ledger"
      onClose={onClose}
    >
      <form onSubmit={handleSubmit} className="space-y-3.5">
        <div>
          <label className="text-[11px] font-bold uppercase text-muted-foreground">
            Reason *
          </label>
          <input
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder={isBlock ? "Compliance violation / fraud" : "Machinery audit / temporary pause"}
            className="mt-1 h-9 w-full rounded-xl border border-input bg-card px-3 text-xs font-bold"
            required
          />
        </div>
        <div>
          <label className="text-[11px] font-bold uppercase text-muted-foreground">
            Internal Admin Note
          </label>
          <input
            value={internalNote}
            onChange={(e) => setInternalNote(e.target.value)}
            placeholder="Optional audit note"
            className="mt-1 h-9 w-full rounded-xl border border-input bg-card px-3 text-xs font-semibold"
          />
        </div>
        <div className="flex justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="h-9 rounded-xl border border-border bg-card px-4 text-xs font-bold cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-1.5 h-9 rounded-xl bg-destructive px-4 text-xs font-bold text-destructive-foreground hover:opacity-95 cursor-pointer"
          >
            {saving ? (
              <Loader2 className="size-3.5 animate-spin" />
            ) : isBlock ? (
              <Ban className="size-3.5" />
            ) : (
              <PauseCircle className="size-3.5" />
            )}
            <span>{isBlock ? "Confirm Block" : "Confirm Suspend"}</span>
          </button>
        </div>
      </form>
    </DialogShell>
  );
}

export function WalletAdjustDialog({
  target,
  onClose,
  onDone,
}: {
  target: { id: string; name: string; currentBalance: number } | null;
  onClose: () => void;
  onDone: () => void;
}) {
  const [txType, setTxType] = useState<"credit" | "debit">("credit");
  const [amount, setAmount] = useState("500");
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);

  if (!target) return null;

  const numAmt = Math.max(0, Number(amount || 0));
  const projected =
    txType === "credit"
      ? target.currentBalance + numAmt
      : Math.max(0, target.currentBalance - numAmt);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (numAmt <= 0) {
      toast.error("Enter a valid positive amount.");
      return;
    }
    setSaving(true);
    try {
      const res = await adjustPartnerWallet(target.id, {
        amount: numAmt,
        type: txType,
        reason: reason.trim() || `Admin Wallet ${txType === "credit" ? "Top-Up" : "Debit"}`,
      });
      toast.success(
        `Wallet ${txType === "credit" ? "credited" : "debited"}! New Balance: ₹${Number(
          res.newBalance ?? projected
        ).toLocaleString("en-IN")}`
      );
      onDone();
      onClose();
    } catch (err: any) {
      toast.error(err?.message || "Wallet adjustment failed.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <DialogShell
      title={`Wallet Top-Up / Adjustment — ${target.name}`}
      subtitle="Updates partner_wallets, user_wallets & Partner App ledger immediately"
      onClose={onClose}
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="grid grid-cols-2 gap-3">
          <div className="rounded-xl border border-border bg-card p-3">
            <p className="text-[10px] font-bold uppercase text-muted-foreground">Current Balance</p>
            <p className="text-lg font-black tabular-nums text-foreground">
              ₹{target.currentBalance.toLocaleString("en-IN")}
            </p>
          </div>
          <div className="rounded-xl border border-primary/35 bg-card p-3">
            <p className="text-[10px] font-bold uppercase text-muted-foreground">After Update</p>
            <p className="text-lg font-black tabular-nums text-primary">
              ₹{projected.toLocaleString("en-IN")}
            </p>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2">
          {(["credit", "debit"] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setTxType(t)}
              className={`h-9 rounded-xl border text-xs font-black capitalize cursor-pointer ${
                txType === t
                  ? "border-primary bg-primary text-primary-foreground"
                  : "border-border bg-card text-foreground hover:bg-accent"
              }`}
            >
              {t === "credit" ? "+ Credit / Top-Up" : "- Debit / Deduction"}
            </button>
          ))}
        </div>

        <div>
          <label className="text-[11px] font-bold uppercase text-muted-foreground">Amount (₹)</label>
          <div className="mt-1 flex items-center gap-2">
            <input
              type="number"
              min="1"
              step="1"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              className="h-9 flex-1 rounded-xl border border-input bg-card px-3 text-xs font-black tabular-nums"
              required
            />
            {[500, 1000, 2500, 5000].map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => setAmount(String(preset))}
                className="h-9 rounded-xl border border-border bg-card px-2.5 text-xs font-bold hover:bg-accent cursor-pointer"
              >
                ₹{preset}
              </button>
            ))}
          </div>
        </div>

        <div>
          <label className="text-[11px] font-bold uppercase text-muted-foreground">Reason / Reference</label>
          <input
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="e.g. Promotional top-up / Payout bonus / Damage adjustment"
            className="mt-1 h-9 w-full rounded-xl border border-input bg-card px-3 text-xs font-semibold"
            required
          />
        </div>

        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="h-9 rounded-xl border border-border bg-card px-4 text-xs font-bold cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving || numAmt <= 0}
            className="inline-flex items-center gap-1.5 h-9 rounded-xl bg-primary px-4 text-xs font-bold text-primary-foreground hover:opacity-95 cursor-pointer"
          >
            {saving ? <Loader2 className="size-3.5 animate-spin" /> : <Wallet className="size-3.5" />}
            <span>Apply Wallet Update</span>
          </button>
        </div>
      </form>
    </DialogShell>
  );
}

export function KycTrackGstDialog({
  target,
  onClose,
  onDone,
}: {
  target: {
    id: string;
    name: string;
    kycStatus: string;
    entityType: string;
    gstRegistrationType: string;
    gstin: string;
    pan: string;
    partnerType: string;
    parentBrandName: string;
    franchiseNocVerified: boolean;
    tumbleDryerVerified: boolean;
    minimumOrderValue: number;
    deliveryFleetMode: string;
    deliverySubsidyOwner: string;
  } | null;
  onClose: () => void;
  onDone: () => void;
}) {
  const [form, setForm] = useState({
    kycStatus: "Verified",
    entityType: "individual_huf",
    gstRegistrationType: "unregistered",
    gstin: "",
    pan: "",
    partnerType: "independent",
    parentBrandName: "",
    franchiseNocVerified: false,
    tumbleDryerVerified: false,
    minimumOrderValue: 249,
    deliveryFleetMode: "quickpress_fleet",
    deliverySubsidyOwner: "partner",
    reason: "",
  });
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (target) {
      setForm({
        kycStatus: target.kycStatus || "Verified",
        entityType: target.entityType || "individual_huf",
        gstRegistrationType:
          target.gstRegistrationType === "composition"
            ? "unregistered"
            : target.gstRegistrationType || "unregistered",
        gstin: target.gstin || "",
        pan: target.pan || "",
        partnerType: target.partnerType || "independent",
        parentBrandName: target.parentBrandName || "",
        franchiseNocVerified: Boolean(target.franchiseNocVerified),
        tumbleDryerVerified: Boolean(target.tumbleDryerVerified),
        minimumOrderValue: target.minimumOrderValue || 249,
        deliveryFleetMode: target.deliveryFleetMode || "quickpress_fleet",
        deliverySubsidyOwner: target.deliverySubsidyOwner || "partner",
        reason: "",
      });
    }
  }, [target]);

  if (!target) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await updatePartner(target.id, {
        entityType: form.entityType,
        gstRegistrationType: form.gstRegistrationType,
        gstin: form.gstin.trim().toUpperCase(),
        pan: form.pan.trim().toUpperCase(),
        partnerType: form.partnerType,
        parentBrandName: form.parentBrandName.trim(),
        franchiseNocVerified: form.franchiseNocVerified,
        tumbleDryerVerified: form.tumbleDryerVerified,
        minimumOrderValue: Number(form.minimumOrderValue || 249),
        deliveryFleetMode: form.deliveryFleetMode,
        usesOwnRiders: form.deliveryFleetMode === "partner_own_fleet",
        deliverySubsidyOwner: form.deliverySubsidyOwner,
      });
      await updatePartnerKyc(target.id, {
        status: form.kycStatus,
        ...(form.reason.trim() ? { reason: form.reason.trim() } : {}),
      });
      toast.success("KYC, Track, GST & Fleet settings updated globally!");
      onDone();
      onClose();
    } catch (err: any) {
      toast.error(err?.message || "Failed to update KYC & compliance fields.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <DialogShell
      title={`Update KYC · Track · GST · Fleet — ${target.name}`}
      subtitle="Composition Scheme (Sec 10(2A)) blocked · Global sync across Checkout, Settlement & Partner App"
      onClose={onClose}
    >
      <form onSubmit={handleSubmit} className="space-y-3 text-xs">
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="text-[10px] font-bold uppercase text-muted-foreground">KYC Status</label>
            <select
              value={form.kycStatus}
              onChange={(e) => setForm({ ...form, kycStatus: e.target.value })}
              className="mt-1 h-9 w-full rounded-xl border border-input bg-card px-2.5 font-bold"
            >
              <option value="Verified">Verified</option>
              <option value="Pending">Pending Review</option>
              <option value="Rejected">Rejected</option>
            </select>
          </div>
          <div>
            <label className="text-[10px] font-bold uppercase text-muted-foreground">Entity Type (Sec 194-O)</label>
            <select
              value={form.entityType}
              onChange={(e) => setForm({ ...form, entityType: e.target.value })}
              className="mt-1 h-9 w-full rounded-xl border border-input bg-card px-2.5 font-bold"
            >
              <option value="individual_huf">Individual / HUF</option>
              <option value="company_llp_firm">Company / LLP / Firm</option>
            </select>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-2.5">
          <div>
            <label className="text-[10px] font-bold uppercase text-muted-foreground">GST Mode</label>
            <select
              value={form.gstRegistrationType}
              onChange={(e) => setForm({ ...form, gstRegistrationType: e.target.value })}
              className="mt-1 h-9 w-full rounded-xl border border-input bg-card px-2 font-bold"
            >
              <option value="unregistered">Unregistered (0%)</option>
              <option value="regular">Regular GSTIN (18%)</option>
            </select>
          </div>
          <div>
            <label className="text-[10px] font-bold uppercase text-muted-foreground">GSTIN (15-char)</label>
            <input
              value={form.gstin}
              maxLength={15}
              onChange={(e) => setForm({ ...form, gstin: e.target.value.toUpperCase() })}
              placeholder="09ABCDE1234F1Z5"
              className="mt-1 h-9 w-full rounded-xl border border-input bg-card px-2.5 font-mono font-bold uppercase"
            />
          </div>
          <div>
            <label className="text-[10px] font-bold uppercase text-muted-foreground">PAN (10-char)</label>
            <input
              value={form.pan}
              maxLength={10}
              onChange={(e) => setForm({ ...form, pan: e.target.value.toUpperCase() })}
              placeholder="ABCDE1234F"
              className="mt-1 h-9 w-full rounded-xl border border-input bg-card px-2.5 font-mono font-bold uppercase"
            />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="text-[10px] font-bold uppercase text-muted-foreground">Partner Track</label>
            <select
              value={form.partnerType}
              onChange={(e) => setForm({ ...form, partnerType: e.target.value })}
              className="mt-1 h-9 w-full rounded-xl border border-input bg-card px-2.5 font-bold"
            >
              <option value="independent">Independent Laundromat (25%)</option>
              <option value="regional_chain">Regional Chain (15-18%)</option>
              <option value="franchise_collab">National Collab (12-15%)</option>
            </select>
          </div>
          <div>
            <label className="text-[10px] font-bold uppercase text-muted-foreground">Min Order Value (₹)</label>
            <input
              type="number"
              min="0"
              value={form.minimumOrderValue}
              onChange={(e) => setForm({ ...form, minimumOrderValue: Number(e.target.value) })}
              className="mt-1 h-9 w-full rounded-xl border border-input bg-card px-3 font-mono font-bold"
            />
          </div>
        </div>

        {form.partnerType !== "independent" ? (
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-[10px] font-bold uppercase text-muted-foreground">Parent Brand Name</label>
              <input
                value={form.parentBrandName}
                onChange={(e) => setForm({ ...form, parentBrandName: e.target.value })}
                placeholder="e.g. Tumbledry / UClean"
                className="mt-1 h-9 w-full rounded-xl border border-input bg-card px-3 font-bold"
              />
            </div>
            <label className="flex items-center gap-2 pt-5 font-bold text-foreground cursor-pointer">
              <input
                type="checkbox"
                checked={form.franchiseNocVerified}
                onChange={(e) => setForm({ ...form, franchiseNocVerified: e.target.checked })}
              />
              <span>Franchise NOC Verified</span>
            </label>
          </div>
        ) : null}

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="text-[10px] font-bold uppercase text-muted-foreground">Delivery Fleet</label>
            <select
              value={form.deliveryFleetMode}
              onChange={(e) => setForm({ ...form, deliveryFleetMode: e.target.value })}
              className="mt-1 h-9 w-full rounded-xl border border-input bg-card px-2.5 font-bold"
            >
              <option value="quickpress_fleet">QuickPress Captain Fleet</option>
              <option value="partner_own_fleet">Own Store Riders</option>
            </select>
          </div>
          {form.deliveryFleetMode === "partner_own_fleet" ? (
            <div>
              <label className="text-[10px] font-bold uppercase text-muted-foreground">Free Delivery Subsidy</label>
              <select
                value={form.deliverySubsidyOwner}
                onChange={(e) => setForm({ ...form, deliverySubsidyOwner: e.target.value })}
                className="mt-1 h-9 w-full rounded-xl border border-input bg-card px-2.5 font-bold"
              >
                <option value="partner">Partner Absorbs (Safe)</option>
                <option value="platform">Platform Bonus</option>
              </select>
            </div>
          ) : (
            <label className="flex items-center gap-2 pt-5 font-bold text-foreground cursor-pointer">
              <input
                type="checkbox"
                checked={form.tumbleDryerVerified}
                onChange={(e) => setForm({ ...form, tumbleDryerVerified: e.target.checked })}
              />
              <span>4h Tumble Dryer Verified</span>
            </label>
          )}
        </div>

        {form.deliveryFleetMode === "partner_own_fleet" ? (
          <label className="flex items-center gap-2 font-bold text-foreground cursor-pointer">
            <input
              type="checkbox"
              checked={form.tumbleDryerVerified}
              onChange={(e) => setForm({ ...form, tumbleDryerVerified: e.target.checked })}
            />
            <span>4-Hour Express Commercial Tumble Dryer Verified</span>
          </label>
        ) : null}

        <div>
          <label className="text-[10px] font-bold uppercase text-muted-foreground">Audit Remark</label>
          <input
            value={form.reason}
            onChange={(e) => setForm({ ...form, reason: e.target.value })}
            placeholder="Verification details..."
            className="mt-1 h-9 w-full rounded-xl border border-input bg-card px-3 font-semibold"
          />
        </div>

        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="h-9 rounded-xl border border-border bg-card px-4 font-bold cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-1.5 h-9 rounded-xl bg-primary px-4 font-bold text-primary-foreground hover:opacity-95 cursor-pointer"
          >
            {saving ? <Loader2 className="size-3.5 animate-spin" /> : <ShieldCheck className="size-3.5" />}
            <span>Save Compliance &amp; KYC</span>
          </button>
        </div>
      </form>
    </DialogShell>
  );
}

export function CommissionRateDialog({
  target,
  onClose,
  onDone,
}: {
  target: { id: string; name: string; currentPct: number } | null;
  onClose: () => void;
  onDone: () => void;
}) {
  const [rate, setRate] = useState("25");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (target) setRate(String(target.currentPct || 25));
  }, [target]);

  if (!target) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const num = Number(rate);
    if (!Number.isFinite(num) || num < 0 || num > 50) {
      toast.error("Commission must be between 0% and 50%.");
      return;
    }
    setSaving(true);
    try {
      await updatePartnerCommission(target.id, { commissionRate: num });
      toast.success(`Commission synced at ${num}% across Cart, Checkout & Settlement!`);
      onDone();
      onClose();
    } catch (err: any) {
      toast.error(err?.message || "Failed to update commission.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <DialogShell
      title={`Custom Commission Rate — ${target.name}`}
      subtitle="Syncs automatically to Finance Rules override, Cart Quote, Order Breakdown & Settlements"
      onClose={onClose}
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label className="text-[11px] font-bold uppercase text-muted-foreground">Commission (%)</label>
          <input
            type="number"
            step="0.5"
            min="0"
            max="50"
            value={rate}
            onChange={(e) => setRate(e.target.value)}
            className="mt-1 h-9 w-full rounded-xl border border-input bg-card px-3 text-sm font-black tabular-nums"
            required
          />
          <div className="mt-2 flex flex-wrap gap-1.5">
            {[12, 15, 18, 20, 22, 25].map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => setRate(String(p))}
                className="rounded-lg border border-border bg-card px-2.5 py-1 text-xs font-bold hover:bg-accent cursor-pointer"
              >
                {p}%
              </button>
            ))}
          </div>
        </div>
        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="h-9 rounded-xl border border-border bg-card px-4 text-xs font-bold cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-1.5 h-9 rounded-xl bg-primary px-4 text-xs font-bold text-primary-foreground cursor-pointer"
          >
            {saving ? <Loader2 className="size-3.5 animate-spin" /> : <Percent className="size-3.5" />}
            <span>Save {rate}% Rate</span>
          </button>
        </div>
      </form>
    </DialogShell>
  );
}

export function LocationGpsDialog({
  target,
  onClose,
  onDone,
}: {
  target: {
    id: string;
    name: string;
    address: string;
    area: string;
    city: string;
    pincode: string;
    latitude?: number | null;
    longitude?: number | null;
  } | null;
  onClose: () => void;
  onDone: () => void;
}) {
  const [form, setForm] = useState({
    address: "",
    area: "",
    city: "",
    pincode: "",
    lat: "",
    lng: "",
  });
  const [geocoding, setGeocoding] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (target) {
      setForm({
        address: target.address || "",
        area: target.area || "",
        city: target.city || "",
        pincode: target.pincode || "",
        lat: target.latitude != null ? String(target.latitude) : "",
        lng: target.longitude != null ? String(target.longitude) : "",
      });
    }
  }, [target]);

  if (!target) return null;

  const handleGeocode = async () => {
    const q = [form.address, form.area, form.city, form.pincode, "India"].filter(Boolean).join(", ");
    if (!q) return;
    setGeocoding(true);
    try {
      const res = await geocodeStoreAddress(q);
      if (res?.latitude && res?.longitude) {
        setForm((prev) => ({
          ...prev,
          lat: String(res.latitude),
          lng: String(res.longitude),
          pincode: prev.pincode || res.pincode || "",
          area: prev.area || res.area || "",
          city: prev.city || res.city || "",
        }));
        toast.success("Resolved live GPS coordinates!");
      }
    } catch {
      toast.error("Could not geocode address.");
    } finally {
      setGeocoding(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    const latNum = parseFloat(form.lat);
    const lngNum = parseFloat(form.lng);
    try {
      await updatePartner(target.id, {
        address: form.address.trim(),
        area: form.area.trim(),
        city: form.city.trim(),
        pincode: form.pincode.trim(),
        ...(Number.isFinite(latNum) && Number.isFinite(lngNum)
          ? { latitude: latNum, longitude: lngNum }
          : {}),
      });
      toast.success("Store location & GPS coordinates synced!");
      onDone();
      onClose();
    } catch (err: any) {
      toast.error(err?.message || "Failed to update location.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <DialogShell title={`Edit Store Location — ${target.name}`} onClose={onClose}>
      <form onSubmit={handleSubmit} className="space-y-3 text-xs">
        <div>
          <label className="text-[10px] font-bold uppercase text-muted-foreground">Street Address</label>
          <input
            value={form.address}
            onChange={(e) => setForm({ ...form, address: e.target.value })}
            className="mt-1 h-9 w-full rounded-xl border border-input bg-card px-3 font-semibold"
          />
        </div>
        <div className="grid grid-cols-3 gap-2">
          <div>
            <label className="text-[10px] font-bold uppercase text-muted-foreground">Area</label>
            <input
              value={form.area}
              onChange={(e) => setForm({ ...form, area: e.target.value })}
              className="mt-1 h-9 w-full rounded-xl border border-input bg-card px-2.5 font-semibold"
            />
          </div>
          <div>
            <label className="text-[10px] font-bold uppercase text-muted-foreground">City</label>
            <input
              value={form.city}
              onChange={(e) => setForm({ ...form, city: e.target.value })}
              className="mt-1 h-9 w-full rounded-xl border border-input bg-card px-2.5 font-semibold"
            />
          </div>
          <div>
            <label className="text-[10px] font-bold uppercase text-muted-foreground">Pincode</label>
            <input
              value={form.pincode}
              maxLength={6}
              onChange={(e) => setForm({ ...form, pincode: e.target.value })}
              className="mt-1 h-9 w-full rounded-xl border border-input bg-card px-2.5 font-mono font-bold"
            />
          </div>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="text-[10px] font-bold uppercase text-muted-foreground">Latitude</label>
            <input
              type="number"
              step="any"
              value={form.lat}
              onChange={(e) => setForm({ ...form, lat: e.target.value })}
              className="mt-1 h-9 w-full rounded-xl border border-input bg-card px-2.5 font-mono"
            />
          </div>
          <div>
            <label className="text-[10px] font-bold uppercase text-muted-foreground">Longitude</label>
            <input
              type="number"
              step="any"
              value={form.lng}
              onChange={(e) => setForm({ ...form, lng: e.target.value })}
              className="mt-1 h-9 w-full rounded-xl border border-input bg-card px-2.5 font-mono"
            />
          </div>
        </div>
        <div className="flex items-center justify-between pt-2">
          <button
            type="button"
            disabled={geocoding}
            onClick={() => void handleGeocode()}
            className="h-9 rounded-xl border border-border bg-card px-3 font-bold text-primary hover:bg-accent cursor-pointer"
          >
            {geocoding ? "Resolving..." : "Auto-Geocode GPS"}
          </button>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={onClose}
              className="h-9 rounded-xl border border-border bg-card px-4 font-bold cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1 h-9 rounded-xl bg-primary px-4 font-bold text-primary-foreground cursor-pointer"
            >
              <MapPin className="size-3.5" />
              <span>Save GPS</span>
            </button>
          </div>
        </div>
      </form>
    </DialogShell>
  );
}

export function NotifyPartnerDialog({
  target,
  onClose,
}: {
  target: { id: string; name: string } | null;
  onClose: () => void;
}) {
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [sending, setSending] = useState(false);

  if (!target) return null;

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !body.trim()) return;
    setSending(true);
    try {
      await sendPartnerNotification(target.id, { title: title.trim(), body: body.trim() });
      toast.success(`Push notification sent to ${target.name}!`);
      setTitle("");
      setBody("");
      onClose();
    } catch (err: any) {
      toast.error(err?.message || "Failed to send notification.");
    } finally {
      setSending(false);
    }
  };

  return (
    <DialogShell title={`Notify Store — ${target.name}`} onClose={onClose}>
      <form onSubmit={handleSend} className="space-y-3 text-xs">
        <div>
          <label className="text-[10px] font-bold uppercase text-muted-foreground">Title</label>
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Important Store Operations Notice"
            className="mt-1 h-9 w-full rounded-xl border border-input bg-card px-3 font-bold"
            required
          />
        </div>
        <div>
          <label className="text-[10px] font-bold uppercase text-muted-foreground">Message</label>
          <textarea
            value={body}
            onChange={(e) => setBody(e.target.value)}
            rows={3}
            placeholder="Enter notification message for partner dashboard & mobile app..."
            className="mt-1 w-full rounded-xl border border-input bg-card p-3 font-semibold"
            required
          />
        </div>
        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="h-9 rounded-xl border border-border bg-card px-4 font-bold cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={sending}
            className="inline-flex items-center gap-1.5 h-9 rounded-xl bg-primary px-4 font-bold text-primary-foreground cursor-pointer"
          >
            <Send className="size-3.5" />
            <span>{sending ? "Sending..." : "Dispatch Push"}</span>
          </button>
        </div>
      </form>
    </DialogShell>
  );
}

export function AddPartnerDialog({
  open,
  cities,
  onClose,
  onCreated,
}: {
  open: boolean;
  cities: string[];
  onClose: () => void;
  onCreated: () => void;
}) {
  const [form, setForm] = useState({
    businessName: "",
    ownerName: "",
    phone: "",
    email: "",
    city: cities[0] || "Kasganj",
    address: "",
    partnerType: "independent",
    parentBrandName: "",
    franchiseNocUrl: "",
    franchiseNocVerified: false,
    tumbleDryerVerified: false,
    deliveryFleetMode: "quickpress_fleet",
    deliverySubsidyOwner: "partner",
    commissionRate: "25",
    minimumOrderValue: "249",
    gstRegistrationType: "unregistered",
    gstin: "",
    pan: "",
  });
  const [saving, setSaving] = useState(false);

  if (!open) return null;

  const cityChoices = Array.from(new Set([...cities, "Kasganj", "Aligarh", "Noida", "Delhi NCR"]));

  const handleTrackChange = (track: string) => {
    setForm((prev) => ({
      ...prev,
      partnerType: track,
      commissionRate: track === "franchise_collab" ? "15" : track === "regional_chain" ? "18" : "25",
      minimumOrderValue: track === "franchise_collab" ? "349" : track === "regional_chain" ? "299" : "249",
    }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.businessName.trim() || !form.ownerName.trim() || !form.phone.trim()) {
      toast.error("Business name, Owner name & Phone are required.");
      return;
    }
    setSaving(true);
    try {
      await createPartner({
        businessName: form.businessName.trim(),
        ownerName: form.ownerName.trim(),
        phone: form.phone.trim(),
        ...(form.email.trim() ? { email: form.email.trim() } : {}),
        city: form.city.trim() || "Kasganj",
        ...(form.address.trim() ? { address: form.address.trim() } : {}),
        partnerType: form.partnerType,
        ...(form.parentBrandName.trim() ? { parentBrandName: form.parentBrandName.trim() } : {}),
        ...(form.franchiseNocUrl.trim() ? { franchiseNocUrl: form.franchiseNocUrl.trim() } : {}),
        franchiseNocVerified: form.franchiseNocVerified,
        tumbleDryerVerified: form.tumbleDryerVerified,
        deliveryFleetMode: form.deliveryFleetMode,
        usesOwnRiders: form.deliveryFleetMode === "partner_own_fleet",
        deliverySubsidyOwner: form.deliverySubsidyOwner,
        commissionRate: Number(form.commissionRate) || 25,
        minimumOrderValue: Number(form.minimumOrderValue) || 249,
        gstRegistrationType: form.gstRegistrationType,
        ...(form.gstin.trim() ? { gstin: form.gstin.trim().toUpperCase() } : {}),
        ...(form.pan.trim() ? { pan: form.pan.trim().toUpperCase() } : {}),
      });
      toast.success("Partner store created & linked for instant OTP login!");
      onCreated();
      onClose();
    } catch (err: any) {
      toast.error(err?.message || "Failed to create store.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <DialogShell
      title="Launch New Partner Store"
      subtitle="Pre-configures Track, GST mode, Fleet mode, MOV & links phone/email for instant Partner OTP login"
      onClose={onClose}
    >
      <form onSubmit={handleSubmit} className="space-y-3 text-xs">
        <div className="grid grid-cols-2 gap-3">
          <div className="col-span-2">
            <label className="text-[10px] font-bold uppercase text-muted-foreground">Store Name *</label>
            <input
              value={form.businessName}
              onChange={(e) => setForm({ ...form, businessName: e.target.value })}
              placeholder="e.g. Royal Laundromat Hub"
              className="mt-1 h-9 w-full rounded-xl border border-input bg-card px-3 font-bold"
              required
            />
          </div>
          <div>
            <label className="text-[10px] font-bold uppercase text-muted-foreground">Owner Name *</label>
            <input
              value={form.ownerName}
              onChange={(e) => setForm({ ...form, ownerName: e.target.value })}
              className="mt-1 h-9 w-full rounded-xl border border-input bg-card px-3 font-bold"
              required
            />
          </div>
          <div>
            <label className="text-[10px] font-bold uppercase text-muted-foreground">Phone (+91) *</label>
            <input
              value={form.phone}
              onChange={(e) => setForm({ ...form, phone: e.target.value })}
              placeholder="10-digit mobile"
              className="mt-1 h-9 w-full rounded-xl border border-input bg-card px-3 font-mono font-bold"
              required
            />
          </div>
          <div>
            <label className="text-[10px] font-bold uppercase text-muted-foreground">Email (Gmail Login)</label>
            <input
              type="email"
              value={form.email}
              onChange={(e) => setForm({ ...form, email: e.target.value })}
              className="mt-1 h-9 w-full rounded-xl border border-input bg-card px-3 font-semibold"
            />
          </div>
          <div>
            <label className="text-[10px] font-bold uppercase text-muted-foreground">City *</label>
            <select
              value={form.city}
              onChange={(e) => setForm({ ...form, city: e.target.value })}
              className="mt-1 h-9 w-full rounded-xl border border-input bg-card px-2.5 font-bold"
            >
              {cityChoices.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
          <div className="col-span-2">
            <label className="text-[10px] font-bold uppercase text-muted-foreground">Address</label>
            <input
              value={form.address}
              onChange={(e) => setForm({ ...form, address: e.target.value })}
              placeholder="Street address, landmark..."
              className="mt-1 h-9 w-full rounded-xl border border-input bg-card px-3 font-semibold"
            />
          </div>
          <div>
            <label className="text-[10px] font-bold uppercase text-muted-foreground">Partner Track</label>
            <select
              value={form.partnerType}
              onChange={(e) => handleTrackChange(e.target.value)}
              className="mt-1 h-9 w-full rounded-xl border border-input bg-card px-2.5 font-bold"
            >
              <option value="independent">Independent (25%)</option>
              <option value="regional_chain">Regional Chain (15-18%)</option>
              <option value="franchise_collab">Franchise Collab (12-15%)</option>
            </select>
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            <div>
              <label className="text-[10px] font-bold uppercase text-muted-foreground">Comm %</label>
              <input
                type="number"
                step="0.5"
                value={form.commissionRate}
                onChange={(e) => setForm({ ...form, commissionRate: e.target.value })}
                className="mt-1 h-9 w-full rounded-xl border border-input bg-card px-2 font-mono font-bold"
              />
            </div>
            <div>
              <label className="text-[10px] font-bold uppercase text-muted-foreground">MOV ₹</label>
              <input
                type="number"
                value={form.minimumOrderValue}
                onChange={(e) => setForm({ ...form, minimumOrderValue: e.target.value })}
                className="mt-1 h-9 w-full rounded-xl border border-input bg-card px-2 font-mono font-bold"
              />
            </div>
          </div>
          <div>
            <label className="text-[10px] font-bold uppercase text-muted-foreground">GST Mode</label>
            <select
              value={form.gstRegistrationType}
              onChange={(e) => setForm({ ...form, gstRegistrationType: e.target.value })}
              className="mt-1 h-9 w-full rounded-xl border border-input bg-card px-2 font-bold"
            >
              <option value="unregistered">Unregistered (0%)</option>
              <option value="regular">Regular GSTIN (18%)</option>
            </select>
          </div>
          <div>
            <label className="text-[10px] font-bold uppercase text-muted-foreground">Delivery Fleet</label>
            <select
              value={form.deliveryFleetMode}
              onChange={(e) => setForm({ ...form, deliveryFleetMode: e.target.value })}
              className="mt-1 h-9 w-full rounded-xl border border-input bg-card px-2 font-bold"
            >
              <option value="quickpress_fleet">QuickPress Fleet</option>
              <option value="partner_own_fleet">Own Store Riders</option>
            </select>
          </div>
          <div>
            <label className="text-[10px] font-bold uppercase text-muted-foreground">PAN</label>
            <input
              value={form.pan}
              maxLength={10}
              onChange={(e) => setForm({ ...form, pan: e.target.value.toUpperCase() })}
              placeholder="ABCDE1234F"
              className="mt-1 h-9 w-full rounded-xl border border-input bg-card px-2.5 font-mono uppercase"
            />
          </div>
          <div>
            <label className="text-[10px] font-bold uppercase text-muted-foreground">GSTIN</label>
            <input
              value={form.gstin}
              maxLength={15}
              onChange={(e) => setForm({ ...form, gstin: e.target.value.toUpperCase() })}
              placeholder="Optional"
              className="mt-1 h-9 w-full rounded-xl border border-input bg-card px-2.5 font-mono uppercase"
            />
          </div>
          {form.partnerType !== "independent" ? (
            <>
              <div>
                <label className="text-[10px] font-bold uppercase text-muted-foreground">Brand Name</label>
                <input
                  value={form.parentBrandName}
                  onChange={(e) => setForm({ ...form, parentBrandName: e.target.value })}
                  placeholder="Tumbledry / UClean"
                  className="mt-1 h-9 w-full rounded-xl border border-input bg-card px-2.5 font-bold"
                />
              </div>
              <div>
                <label className="text-[10px] font-bold uppercase text-muted-foreground">NOC URL</label>
                <input
                  value={form.franchiseNocUrl}
                  onChange={(e) => setForm({ ...form, franchiseNocUrl: e.target.value })}
                  className="mt-1 h-9 w-full rounded-xl border border-input bg-card px-2.5"
                />
              </div>
            </>
          ) : null}
        </div>

        <div className="flex flex-wrap gap-4 pt-1">
          <label className="flex items-center gap-2 font-bold text-foreground cursor-pointer">
            <input
              type="checkbox"
              checked={form.tumbleDryerVerified}
              onChange={(e) => setForm({ ...form, tumbleDryerVerified: e.target.checked })}
            />
            <span>4h Tumble Dryer Verified</span>
          </label>
          {form.partnerType === "franchise_collab" ? (
            <label className="flex items-center gap-2 font-bold text-foreground cursor-pointer">
              <input
                type="checkbox"
                checked={form.franchiseNocVerified}
                onChange={(e) => setForm({ ...form, franchiseNocVerified: e.target.checked })}
              />
              <span>Franchise NOC Verified</span>
            </label>
          ) : null}
        </div>

        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="h-9 rounded-xl border border-border bg-card px-4 font-bold cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-1.5 h-9 rounded-xl bg-primary px-4 font-bold text-primary-foreground cursor-pointer"
          >
            {saving ? <Loader2 className="size-3.5 animate-spin" /> : <PlusCircle className="size-3.5" />}
            <span>Create Store</span>
          </button>
        </div>
      </form>
    </DialogShell>
  );
}

