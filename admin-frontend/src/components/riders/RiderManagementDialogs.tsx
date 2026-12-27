import { useEffect, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  CheckCircle2,
  Lock,
  PauseCircle,
  RotateCw,
  Send,
  ShieldAlert,
  Wallet,
  XCircle,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/shared/ui/button";
import { Checkbox } from "@/shared/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/shared/ui/dialog";
import { Input } from "@/shared/ui/input";
import { Label } from "@/shared/ui/label";
import { Textarea } from "@/shared/ui/textarea";
import {
  adjustRiderWallet,
  blockRider,
  sendRiderNotification,
  setRiderStatus,
  updateRider,
  type Rider360Data,
} from "../../api/riders";
import {
  REJECTABLE_RIDER_DOCS,
  RIDER_REJECTION_PRESETS,
} from "../../lib/riders-kpis";

export function ApproveRiderDialog({
  riderId,
  riderName,
  open,
  onClose,
}: {
  riderId: string;
  riderName: string;
  open: boolean;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const mut = useMutation({
    mutationFn: () => setRiderStatus(riderId, "approve"),
    onSuccess: () => {
      toast.success(`${riderName} approved & activated!`);
      void qc.invalidateQueries({ queryKey: ["admin", "riders"] });
      onClose();
    },
    onError: () => toast.error("Approval failed."),
  });

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-md bg-white text-[#171717] border-[#e5e5e5]">
        <DialogHeader>
          <DialogTitle className="text-sm font-semibold text-[#00a85b] flex items-center gap-1.5">
            <CheckCircle2 className="size-4" /> Approve Rider &amp; Verify KYC
          </DialogTitle>
          <DialogDescription className="text-xs text-[#717680]">
            Activate <strong>{riderName}</strong> ({riderId}) to go online and accept deliveries immediately.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button size="sm" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            size="sm"
            disabled={mut.isPending}
            onClick={() => mut.mutate()}
            className="bg-[#00a85b] hover:bg-[#008f4d] text-white"
          >
            {mut.isPending ? "Approving..." : "Confirm Approve"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function RejectRiderDialog({
  riderId,
  riderName,
  open,
  onClose,
}: {
  riderId: string;
  riderName: string;
  open: boolean;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const [preset, setPreset] = useState("dl_invalid");
  const [reason, setReason] = useState(RIDER_REJECTION_PRESETS[0]!.label);
  const [docs, setDocs] = useState<string[]>(["dl"]);

  const mut = useMutation({
    mutationFn: () => setRiderStatus(riderId, "reject", reason, docs),
    onSuccess: () => {
      toast.success(`KYC rejected for ${riderName}.`);
      void qc.invalidateQueries({ queryKey: ["admin", "riders"] });
      onClose();
    },
    onError: () => toast.error("Rejection failed."),
  });

  const toggleDoc = (id: string) => {
    setDocs((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-lg bg-white text-[#171717] border-[#e5e5e5]">
        <DialogHeader>
          <DialogTitle className="text-sm font-semibold text-[#eb4137] flex items-center gap-1.5">
            <XCircle className="size-4" /> Reject KYC &amp; Send Feedback
          </DialogTitle>
          <DialogDescription className="text-xs text-[#717680]">
            Select failed documents and exact rejection note for <strong>{riderName}</strong>.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3 text-xs">
          <div>
            <Label className="text-xs font-medium">Quick Reason Preset</Label>
            <select
              value={preset}
              onChange={(e) => {
                const val = e.target.value;
                setPreset(val);
                const found = RIDER_REJECTION_PRESETS.find((x) => x.id === val);
                if (found && found.id !== "custom") {
                  setReason(found.label);
                  if (found.docId && !docs.includes(found.docId)) setDocs((p) => [...p, found.docId]);
                }
              }}
              className="mt-1 h-9 w-full rounded-lg border border-[#d5d7da] bg-white px-2.5 text-xs"
            >
              {RIDER_REJECTION_PRESETS.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <Label className="text-xs font-medium">Documents Requiring Re-Upload</Label>
            <div className="grid grid-cols-2 gap-2 mt-1.5 rounded-lg border border-[#e5e5e5] bg-[#fafafa] p-2.5">
              {REJECTABLE_RIDER_DOCS.map((d) => (
                <label key={d.id} className="flex items-center gap-2 text-xs cursor-pointer">
                  <Checkbox checked={docs.includes(d.id)} onCheckedChange={() => toggleDoc(d.id)} />
                  <span>{d.label}</span>
                </label>
              ))}
            </div>
          </div>
          <div>
            <Label className="text-xs font-medium">Detailed Feedback to Captain</Label>
            <Textarea
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              rows={3}
              className="mt-1 text-xs"
            />
          </div>
        </div>
        <DialogFooter>
          <Button size="sm" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            size="sm"
            disabled={!reason.trim() || mut.isPending}
            onClick={() => mut.mutate()}
            className="bg-[#eb4137] hover:bg-[#d33329] text-white"
          >
            {mut.isPending ? "Rejecting..." : "Confirm Rejection"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function SuspendBlockRiderDialog({
  riderId,
  riderName,
  mode,
  open,
  onClose,
}: {
  riderId: string;
  riderName: string;
  mode: "suspend" | "block";
  open: boolean;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const [reason, setReason] = useState(
    mode === "block" ? "Permanent safety or compliance block" : "Temporary KYC / SLA hold"
  );

  useEffect(() => {
    setReason(mode === "block" ? "Permanent safety or compliance block" : "Temporary KYC / SLA hold");
  }, [mode, open]);

  const mut = useMutation({
    mutationFn: () => (mode === "block" ? blockRider(riderId, reason) : setRiderStatus(riderId, "suspend", reason)),
    onSuccess: () => {
      toast.success(mode === "block" ? `${riderName} permanently blocked & sessions revoked.` : `${riderName} suspended.`);
      void qc.invalidateQueries({ queryKey: ["admin", "riders"] });
      onClose();
    },
    onError: () => toast.error("Action failed."),
  });

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-md bg-white text-[#171717] border-[#e5e5e5]">
        <DialogHeader>
          <DialogTitle className="text-sm font-semibold text-[#eb4137] flex items-center gap-1.5">
            {mode === "block" ? <Lock className="size-4" /> : <PauseCircle className="size-4" />}
            {mode === "block" ? "Permanently Block Rider" : "Temporarily Suspend Rider"}
          </DialogTitle>
          <DialogDescription className="text-xs text-[#717680]">
            Forces <strong>{riderName}</strong> offline and logs an audit entry. Blocking immediately revokes active app sessions.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-2">
          <Label className="text-xs font-medium">Reason</Label>
          <Textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={3} className="text-xs" />
        </div>
        <DialogFooter>
          <Button size="sm" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            size="sm"
            disabled={!reason.trim() || mut.isPending}
            onClick={() => mut.mutate()}
            className="bg-[#eb4137] hover:bg-[#d33329] text-white"
          >
            {mut.isPending ? "Saving..." : mode === "block" ? "Block Permanently" : "Suspend Rider"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function WalletAndCodDialog({
  riderId,
  riderName,
  currentBalance,
  currentCodCash,
  open,
  onClose,
}: {
  riderId: string;
  riderName: string;
  currentBalance: number;
  currentCodCash: number;
  open: boolean;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const [mode, setMode] = useState<"credit" | "debit" | "cod_settle">("credit");
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");

  useEffect(() => {
    setAmount("");
    setReason("");
  }, [open]);

  const mut = useMutation({
    mutationFn: () => {
      const val = Math.abs(parseFloat(amount) || 0);
      if (val <= 0) throw new Error("Enter valid positive amount");
      return adjustRiderWallet(
        riderId,
        val,
        reason || (mode === "cod_settle" ? "COD Cash Remitted to Operations" : `Admin ${mode}`),
        mode === "cod_settle",
        mode === "debit" ? "debit" : "credit"
      );
    },
    onSuccess: (res) => {
      toast.success(`Updated! Wallet ₹${res.newBalance.toLocaleString("en-IN")} · COD ₹${res.newCodCash.toLocaleString("en-IN")}`);
      void qc.invalidateQueries({ queryKey: ["admin", "riders"] });
      void qc.invalidateQueries({ queryKey: ["finance-v2"] });
      onClose();
    },
    onError: (err: any) => toast.error(err?.message || "Failed to adjust rider wallet."),
  });

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-md bg-white text-[#171717] border-[#e5e5e5]">
        <DialogHeader>
          <DialogTitle className="text-sm font-semibold flex items-center gap-1.5">
            <Wallet className="size-4 text-[#286cf0]" /> Wallet &amp; COD Settlement — {riderName}
          </DialogTitle>
          <DialogDescription className="text-xs text-[#717680]">
            Wallet: <strong>₹{currentBalance.toLocaleString("en-IN")}</strong> · COD Float:{" "}
            <strong>₹{currentCodCash.toLocaleString("en-IN")}</strong>
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3 text-xs">
          <div className="grid grid-cols-3 gap-1.5 rounded-lg border border-[#e5e5e5] bg-[#f5f5f5] p-1">
            {(
              [
                { k: "credit", lbl: "+ Credit Wallet" },
                { k: "debit", lbl: "- Debit Wallet" },
                { k: "cod_settle", lbl: "Settle COD Cash" },
              ] as const
            ).map((m) => (
              <button
                key={m.k}
                type="button"
                onClick={() => setMode(m.k)}
                className={`rounded-md py-1.5 text-[11px] font-medium cursor-pointer ${
                  mode === m.k ? "bg-white text-[#171717] shadow-2xs" : "text-[#717680]"
                }`}
              >
                {m.lbl}
              </button>
            ))}
          </div>
          <div>
            <Label className="text-xs font-medium">Amount (₹)</Label>
            <Input
              type="number"
              min="1"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="e.g. 500"
              className="mt-1 h-9 text-xs"
            />
          </div>
          <div>
            <Label className="text-xs font-medium">Reason / Settlement Ref</Label>
            <Input
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder={mode === "cod_settle" ? "UTR / Cash receipt #..." : "Incentive / adjustment note..."}
              className="mt-1 h-9 text-xs"
            />
          </div>
        </div>
        <DialogFooter>
          <Button size="sm" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            size="sm"
            disabled={!amount || mut.isPending}
            onClick={() => mut.mutate()}
            className="bg-[#286cf0] hover:bg-[#1e5cd6] text-white"
          >
            {mut.isPending ? "Posting..." : "Confirm Transaction"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function EditRiderKycPersonalBankDialog({
  riderId,
  data,
  open,
  onClose,
}: {
  riderId: string;
  data: Rider360Data;
  open: boolean;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const [form, setForm] = useState({
    fullName: "",
    phone: "",
    email: "",
    fatherName: "",
    dob: "",
    gender: "Male",
    address: "",
    city: "",
    state: "",
    pincode: "",
    vehicleType: "",
    vehicleNumber: "",
    dlNumber: "",
    dlExpiry: "",
    rcNumber: "",
    insuranceValidTill: "",
    aadhaar: "",
    pan: "",
    bankName: "",
    accountHolder: "",
    accountNumber: "",
    ifsc: "",
    upiId: "",
    codLimit: "3000",
    assignedPincodes: "",
  });

  useEffect(() => {
    if (!open || !data) return;
    setForm({
      fullName: data.profile.fullName || data.profile.name || "",
      phone: data.profile.phone || "",
      email: data.profile.email || "",
      fatherName: data.personal?.fatherName || data.profile.fatherName || "",
      dob: data.personal?.dob || data.profile.dob || "",
      gender: data.personal?.gender || data.profile.gender || "Male",
      address: data.personal?.address || data.profile.address || "",
      city: data.profile.city || "",
      state: data.profile.state || "Uttar Pradesh",
      pincode: data.personal?.pincode || data.profile.pincode || "",
      vehicleType: data.vehicle?.vehicleType || data.profile.vehicle || "Motorcycle",
      vehicleNumber: data.vehicle?.vehicleNumber || data.profile.plate || "",
      dlNumber: data.vehicle?.drivingLicenseNumber || "",
      dlExpiry: data.vehicle?.dlExpiry || "",
      rcNumber: data.vehicle?.rcNumber || "",
      insuranceValidTill: data.vehicle?.insuranceExpiry || "",
      aadhaar: data.personal?.aadhaarNumber || data.profile.aadhaarNumber || "",
      pan: data.personal?.panNumber || data.profile.panNumber || "",
      bankName: data.payouts?.bankName || "",
      accountHolder: data.payouts?.beneficiaryName || "",
      accountNumber: data.payouts?.accountNumber || "",
      ifsc: data.payouts?.ifsc || "",
      upiId: data.payouts?.upiId || "",
      codLimit: String(data.profile.codLimit ?? 3000),
      assignedPincodes: (data.profile.assignedPincodes || []).join(", "),
    });
  }, [open, data]);

  const mut = useMutation({
    mutationFn: () =>
      updateRider(riderId, {
        ...form,
        name: form.fullName,
        vehicle: form.vehicleType,
        plate: form.vehicleNumber,
        codLimit: parseFloat(form.codLimit) || 3000,
        assignedPincodes: form.assignedPincodes
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean),
      }),
    onSuccess: () => {
      toast.success("Rider profile, KYC & bank details synced globally!");
      void qc.invalidateQueries({ queryKey: ["admin", "riders"] });
      onClose();
    },
    onError: () => toast.error("Failed to save updates."),
  });

  const field = (label: string, key: keyof typeof form, type = "text") => (
    <div>
      <Label className="text-[11px] font-medium text-[#717680]">{label}</Label>
      <Input
        type={type}
        value={form[key]}
        onChange={(e) => setForm((p) => ({ ...p, [key]: e.target.value }))}
        className="mt-1 h-8 text-xs bg-white border-[#d5d7da]"
      />
    </div>
  );

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto bg-white text-[#171717] border-[#e5e5e5]">
        <DialogHeader>
          <DialogTitle className="text-sm font-semibold flex items-center gap-1.5">
            <ShieldAlert className="size-4 text-[#286cf0]" /> Global Edit: Personal, Vehicle, KYC &amp; Bank Vault
          </DialogTitle>
          <DialogDescription className="text-xs text-[#717680]">
            Changes propagate across Captain App, Finance, CRM &amp; Dispatch immediately.
          </DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 py-2">
          {field("Full Name", "fullName")}
          {field("Phone", "phone")}
          {field("Email", "email")}
          {field("Father Name", "fatherName")}
          {field("Date of Birth", "dob")}
          {field("City", "city")}
          {field("Pincode", "pincode")}
          {field("State", "state")}
          {field("Address", "address")}
          {field("Vehicle Type", "vehicleType")}
          {field("Plate Number", "vehicleNumber")}
          {field("DL Number", "dlNumber")}
          {field("DL Expiry", "dlExpiry")}
          {field("RC Number", "rcNumber")}
          {field("Insurance Valid Till", "insuranceValidTill")}
          {field("Aadhaar Number", "aadhaar")}
          {field("PAN Number", "pan")}
          {field("COD Float Limit (₹)", "codLimit", "number")}
          {field("Bank Name", "bankName")}
          {field("Account Holder", "accountHolder")}
          {field("Account Number", "accountNumber")}
          {field("IFSC Code", "ifsc")}
          {field("UPI ID", "upiId")}
          {field("Assigned Pincodes (comma)", "assignedPincodes")}
        </div>
        <DialogFooter>
          <Button size="sm" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            size="sm"
            disabled={mut.isPending}
            onClick={() => mut.mutate()}
            className="bg-[#286cf0] hover:bg-[#1e5cd6] text-white"
          >
            {mut.isPending ? "Syncing..." : "Save & Sync Everywhere"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function NotifyRiderDialog({
  riderId,
  riderName,
  open,
  onClose,
}: {
  riderId: string;
  riderName: string;
  open: boolean;
  onClose: () => void;
}) {
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const mut = useMutation({
    mutationFn: () => sendRiderNotification(riderId, title, body),
    onSuccess: () => {
      toast.success(`Push notification dispatched to ${riderName}!`);
      setTitle("");
      setBody("");
      onClose();
    },
    onError: () => toast.error("Failed to send push notification."),
  });

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-md bg-white text-[#171717] border-[#e5e5e5]">
        <DialogHeader>
          <DialogTitle className="text-sm font-semibold flex items-center gap-1.5">
            <Send className="size-4 text-[#286cf0]" /> Send Notification — {riderName}
          </DialogTitle>
        </DialogHeader>
        <div className="space-y-3 text-xs">
          <div>
            <Label className="text-xs font-medium">Title</Label>
            <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Important update..." className="mt-1 h-9 text-xs" />
          </div>
          <div>
            <Label className="text-xs font-medium">Message</Label>
            <Textarea value={body} onChange={(e) => setBody(e.target.value)} rows={3} placeholder="Notice details..." className="mt-1 text-xs" />
          </div>
        </div>
        <DialogFooter>
          <Button size="sm" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            size="sm"
            disabled={!title.trim() || !body.trim() || mut.isPending}
            onClick={() => mut.mutate()}
            className="bg-[#286cf0] hover:bg-[#1e5cd6] text-white"
          >
            {mut.isPending ? "Sending..." : "Send Push"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function PhotoLightboxDialog({
  image,
  onClose,
}: {
  image: { src: string; title: string; subtitle?: string } | null;
  onClose: () => void;
}) {
  const [zoom, setZoom] = useState(1);
  const [rot, setRot] = useState(0);

  useEffect(() => {
    setZoom(1);
    setRot(0);
  }, [image?.src]);

  return (
    <Dialog open={Boolean(image)} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-3xl bg-white text-[#171717] border-[#e5e5e5]">
        <DialogHeader>
          <div className="flex items-center justify-between gap-2 pr-6">
            <div>
              <DialogTitle className="text-sm font-semibold">{image?.title}</DialogTitle>
              {image?.subtitle ? (
                <DialogDescription className="text-xs text-[#717680]">{image.subtitle}</DialogDescription>
              ) : null}
            </div>
            <div className="flex items-center gap-1.5">
              <Button size="sm" variant="outline" onClick={() => setZoom((z) => Math.max(0.5, z - 0.25))}>
                <ZoomOut className="size-3.5" />
              </Button>
              <Button size="sm" variant="outline" onClick={() => setZoom((z) => Math.min(2.5, z + 0.25))}>
                <ZoomIn className="size-3.5" />
              </Button>
              <Button size="sm" variant="outline" onClick={() => setRot((r) => (r + 90) % 360)}>
                <RotateCw className="size-3.5" />
              </Button>
            </div>
          </div>
        </DialogHeader>
        <div className="flex items-center justify-center overflow-auto max-h-[65vh] rounded-lg border border-[#e5e5e5] bg-[#fafafa] p-4">
          {image ? (
            <img
              src={image.src}
              alt={image.title}
              style={{ transform: `scale(${zoom}) rotate(${rot}deg)`, transition: "transform 0.2s ease" }}
              className="max-h-[58vh] object-contain rounded"
            />
          ) : null}
        </div>
      </DialogContent>
    </Dialog>
  );
}

