import { useEffect, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, ImagePlus, Plus, Wallet, X } from "lucide-react";
import { toast } from "sonner";

import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/shared/ui/dialog";
import {
  compensateTicket,
  createSupportTicket,
  updateTicketStatus,
  uploadAdminSupportPhoto,
} from "../../api/support";
import {
  LEGAL_CASE_TYPES,
  RESOLUTION_REASONS,
  SUPPORT_DESKS,
  type SupportDeskKey,
} from "../../lib/support-desks";

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error("Could not read image file"));
    reader.readAsDataURL(file);
  });
}

export function CreateSupportCaseDialog({
  open,
  desk,
  onClose,
  onCreated,
}: {
  open: boolean;
  desk: SupportDeskKey;
  onClose: () => void;
  onCreated?: (ticketId: string) => void;
}) {
  const qc = useQueryClient();
  const deskMeta = SUPPORT_DESKS.find((d) => d.key === desk) ?? SUPPORT_DESKS[0]!;
  const isLegal = desk === "legal";

  const [subject, setSubject] = useState("");
  const [description, setDescription] = useState("");
  const [raisedBy, setRaisedBy] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [priority, setPriority] = useState<"Urgent" | "High" | "Medium" | "Low">(
    isLegal ? "High" : "Medium"
  );
  const [category, setCategory] = useState(deskMeta.categories[0] || "General Issue");
  const [legalType, setLegalType] = useState(LEGAL_CASE_TYPES[0]!);
  const [statutoryDeadline, setStatutoryDeadline] = useState("");
  const [refOrder, setRefOrder] = useState("");
  const [city, setCity] = useState("Kasganj");
  const [photos, setPhotos] = useState<string[]>([]);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);

  useEffect(() => {
    if (open) {
      setSubject("");
      setDescription("");
      setRaisedBy("");
      setPhone("");
      setEmail("");
      setPriority(isLegal ? "High" : "Medium");
      setCategory(deskMeta.categories[0] || "General Issue");
      setLegalType(LEGAL_CASE_TYPES[0]!);
      setStatutoryDeadline("");
      setRefOrder("");
      setCity("Kasganj");
      setPhotos([]);
    }
  }, [open, desk, isLegal, deskMeta]);

  const handlePhotoUpload = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setUploadingPhoto(true);
    try {
      const next: string[] = [];
      for (const f of Array.from(files).slice(0, 3)) {
        const dataUrl = await readFileAsDataUrl(f);
        const uploaded = await uploadAdminSupportPhoto(dataUrl);
        if (uploaded) next.push(uploaded);
      }
      setPhotos((prev) => [...prev, ...next].slice(0, 3));
    } catch (e: any) {
      toast.error(e?.message || "Failed to upload photo");
    } finally {
      setUploadingPhoto(false);
    }
  };

  const createMut = useMutation({
    mutationFn: () =>
      createSupportTicket({
        subject: subject.trim(),
        description: description.trim() || subject.trim(),
        role: deskMeta.rolePayload,
        raisedBy: raisedBy.trim() || (isLegal ? "Complainant" : "Walk-in User"),
        phone: phone.trim(),
        email: email.trim(),
        priority,
        category: isLegal ? legalType : category,
        ...(isLegal ? { legalType } : {}),
        ...(statutoryDeadline ? { statutoryDeadline } : {}),
        ...(refOrder.trim() ? { refOrder: refOrder.trim() } : {}),
        city: city.trim(),
        ...(photos[0] ? { evidenceUrl: photos[0] } : {}),
        ...(photos.length > 0 ? { photos } : {}),
      }),
    onSuccess: (tkt) => {
      toast.success(`${deskMeta.label} docket #${tkt.ticketNumber} created`);
      void qc.invalidateQueries({ queryKey: ["admin", "support"] });
      onCreated?.(tkt.id);
      onClose();
    },
    onError: (e: any) => toast.error(e?.message || "Failed to create docket"),
  });

  return (
    <Dialog open={open} onOpenChange={(v) => (!v ? onClose() : undefined)}>
      <DialogContent className="max-w-lg rounded-xl border border-[#e5e5e5] bg-white p-6">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base font-semibold text-[#171717]">
            <Plus className="size-4 text-[#286cf0]" />
            New {deskMeta.label} Docket
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-3 pt-2 text-xs">
          <div>
            <label className="block font-medium text-[#717680] mb-1">Subject *</label>
            <input
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              placeholder={
                isLegal
                  ? "e.g. Consumer forum notice / DPDP Section 12 request"
                  : "Brief summary of query or issue..."
              }
              className="h-9 w-full rounded-lg border border-[#d5d7da] px-3 text-xs text-[#171717] focus:border-[#286cf0] focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-medium text-[#717680] mb-1">
                {isLegal ? "Complainant / Entity Name" : "Name"}
              </label>
              <input
                value={raisedBy}
                onChange={(e) => setRaisedBy(e.target.value)}
                placeholder="Name"
                className="h-9 w-full rounded-lg border border-[#d5d7da] px-3 text-xs text-[#171717] focus:border-[#286cf0] focus:outline-none"
              />
            </div>

            <div>
              <label className="block font-medium text-[#717680] mb-1">Phone</label>
              <input
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+91..."
                className="h-9 w-full rounded-lg border border-[#d5d7da] px-3 text-xs text-[#171717] focus:border-[#286cf0] focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="block font-medium text-[#717680] mb-1">
                {isLegal ? "Case Classification" : "Category"}
              </label>
              <select
                value={isLegal ? legalType : category}
                onChange={(e) =>
                  isLegal ? setLegalType(e.target.value) : setCategory(e.target.value)
                }
                className="h-9 w-full rounded-lg border border-[#d5d7da] bg-white px-2.5 text-xs text-[#171717] focus:border-[#286cf0] focus:outline-none"
              >
                {(isLegal ? LEGAL_CASE_TYPES : deskMeta.categories).map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block font-medium text-[#717680] mb-1">Priority</label>
              <select
                value={priority}
                onChange={(e) => setPriority(e.target.value as any)}
                className="h-9 w-full rounded-lg border border-[#d5d7da] bg-white px-2.5 text-xs text-[#171717] focus:border-[#286cf0] focus:outline-none"
              >
                <option value="Urgent">Urgent</option>
                <option value="High">High</option>
                <option value="Medium">Medium</option>
                <option value="Low">Low</option>
              </select>
            </div>

            <div>
              <label className="block font-medium text-[#717680] mb-1">
                {isLegal ? "SLA / Due Date" : "Linked Order #"}
              </label>
              {isLegal ? (
                <input
                  type="date"
                  value={statutoryDeadline}
                  onChange={(e) => setStatutoryDeadline(e.target.value)}
                  className="h-9 w-full rounded-lg border border-[#d5d7da] px-2.5 text-xs text-[#171717] focus:border-[#286cf0] focus:outline-none"
                />
              ) : (
                <input
                  value={refOrder}
                  onChange={(e) => setRefOrder(e.target.value)}
                  placeholder="QP..."
                  className="h-9 w-full rounded-lg border border-[#d5d7da] px-3 text-xs text-[#171717] focus:border-[#286cf0] focus:outline-none"
                />
              )}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-medium text-[#717680] mb-1">City</label>
              <input
                value={city}
                onChange={(e) => setCity(e.target.value)}
                placeholder="City"
                className="h-9 w-full rounded-lg border border-[#d5d7da] px-3 text-xs text-[#171717] focus:border-[#286cf0] focus:outline-none"
              />
            </div>
            <div>
              <label className="block font-medium text-[#717680] mb-1">Email (Optional)</label>
              <input
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@domain.com"
                className="h-9 w-full rounded-lg border border-[#d5d7da] px-3 text-xs text-[#171717] focus:border-[#286cf0] focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="block font-medium text-[#717680] mb-1">
              Details &amp; Context
            </label>
            <textarea
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Write complete query details..."
              className="w-full rounded-lg border border-[#d5d7da] p-2.5 text-xs text-[#171717] focus:border-[#286cf0] focus:outline-none"
            />
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <span className="font-medium text-[#717680]">
                Attach Evidence / Photos ({photos.length}/3)
              </span>
              <label className="inline-flex items-center gap-1 rounded-md border border-[#d5d7da] bg-[#fafafa] px-2.5 py-1 text-[11px] font-medium text-[#171717] hover:bg-[#f0f0f0] cursor-pointer">
                <ImagePlus className="size-3.5 text-[#286cf0]" />
                <span>{uploadingPhoto ? "Uploading..." : "Add Photo"}</span>
                <input
                  type="file"
                  accept="image/*"
                  multiple
                  disabled={uploadingPhoto || photos.length >= 3}
                  onChange={(e) => void handlePhotoUpload(e.target.files)}
                  className="hidden"
                />
              </label>
            </div>
            {photos.length > 0 ? (
              <div className="flex flex-wrap gap-2">
                {photos.map((url, idx) => (
                  <div
                    key={idx}
                    className="relative size-16 rounded-lg overflow-hidden border border-[#e5e5e5]"
                  >
                    <img src={url} alt="Attachment" className="size-full object-cover" />
                    <button
                      type="button"
                      onClick={() => setPhotos((prev) => prev.filter((_, i) => i !== idx))}
                      className="absolute top-0.5 right-0.5 flex size-4 items-center justify-center rounded-full bg-black/70 text-white cursor-pointer"
                    >
                      <X className="size-2.5" />
                    </button>
                  </div>
                ))}
              </div>
            ) : null}
          </div>
        </div>

        <div className="flex justify-end gap-2 pt-4">
          <button
            type="button"
            onClick={onClose}
            className="h-8 rounded-lg border border-[#d5d7da] bg-white px-3 text-xs font-medium text-[#171717] hover:bg-[#fafafa] cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={!subject.trim() || uploadingPhoto || createMut.isPending}
            onClick={() => createMut.mutate()}
            className="inline-flex items-center gap-1.5 h-8 rounded-lg bg-[#286cf0] px-3.5 text-xs font-medium text-white hover:bg-[#1e5bd8] disabled:opacity-50 cursor-pointer"
          >
            <Plus className="size-3.5" />
            <span>{createMut.isPending ? "Creating..." : "Create Docket"}</span>
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function ResolveTicketDialog({
  open,
  ticketId,
  ticketNumber,
  targetStatus,
  onClose,
}: {
  open: boolean;
  ticketId: string;
  ticketNumber: string;
  targetStatus: "Resolved" | "Closed";
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const [reason, setReason] = useState(RESOLUTION_REASONS[0]!);
  const [notes, setNotes] = useState("");

  useEffect(() => {
    if (open) {
      setReason(RESOLUTION_REASONS[0]!);
      setNotes("");
    }
  }, [open]);

  const mut = useMutation({
    mutationFn: () => updateTicketStatus(ticketId, targetStatus, reason, notes.trim()),
    onSuccess: () => {
      toast.success(`#${ticketNumber} marked ${targetStatus}`);
      void qc.invalidateQueries({ queryKey: ["admin", "support"] });
      void qc.invalidateQueries({ queryKey: ["admin", "support-ticket", ticketId] });
      onClose();
    },
    onError: (e: any) => toast.error(e?.message || "Failed to update status"),
  });

  return (
    <Dialog open={open} onOpenChange={(v) => (!v ? onClose() : undefined)}>
      <DialogContent className="max-w-md rounded-xl border border-[#e5e5e5] bg-white p-6">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base font-semibold text-[#171717]">
            <CheckCircle2 className="size-4 text-[#248b53]" />
            Mark #{ticketNumber} as {targetStatus}
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-3 pt-2 text-xs">
          <div>
            <label className="block font-medium text-[#717680] mb-1">
              Resolution Reason *
            </label>
            <select
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              className="h-9 w-full rounded-lg border border-[#d5d7da] bg-white px-3 text-xs text-[#171717] focus:border-[#286cf0] focus:outline-none"
            >
              {RESOLUTION_REASONS.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block font-medium text-[#717680] mb-1">
              Closure Remarks (Optional)
            </label>
            <textarea
              rows={3}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Write closure notes recorded in audit log..."
              className="w-full rounded-lg border border-[#d5d7da] p-2.5 text-xs text-[#171717] focus:border-[#286cf0] focus:outline-none"
            />
          </div>
        </div>

        <div className="flex justify-end gap-2 pt-4">
          <button
            type="button"
            onClick={onClose}
            className="h-8 rounded-lg border border-[#d5d7da] bg-white px-3 text-xs font-medium text-[#171717] hover:bg-[#fafafa] cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={mut.isPending}
            onClick={() => mut.mutate()}
            className="inline-flex items-center gap-1.5 h-8 rounded-lg bg-[#248b53] px-3.5 text-xs font-medium text-white hover:bg-[#1e7445] disabled:opacity-50 cursor-pointer"
          >
            <CheckCircle2 className="size-3.5" />
            <span>{mut.isPending ? "Saving..." : `Confirm ${targetStatus}`}</span>
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function SupportCompensateDialog({
  open,
  ticketId,
  ticketNumber,
  recipientName,
  onClose,
}: {
  open: boolean;
  ticketId: string;
  ticketNumber: string;
  recipientName: string;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const [amount, setAmount] = useState("50");
  const [reason, setReason] = useState("Service turnaround goodwill compensation");

  useEffect(() => {
    if (open) {
      setAmount("50");
      setReason("Service turnaround goodwill compensation");
    }
  }, [open]);

  const mut = useMutation({
    mutationFn: () => compensateTicket(ticketId, Number(amount), reason.trim()),
    onSuccess: (res) => {
      toast.success(`₹${res.amount} credited to ${recipientName}'s wallet`);
      void qc.invalidateQueries({ queryKey: ["admin", "support"] });
      void qc.invalidateQueries({ queryKey: ["admin", "support-ticket", ticketId] });
      onClose();
    },
    onError: (e: any) => toast.error(e?.message || "Failed to disburse wallet compensation"),
  });

  return (
    <Dialog open={open} onOpenChange={(v) => (!v ? onClose() : undefined)}>
      <DialogContent className="max-w-md rounded-xl border border-[#e5e5e5] bg-white p-6">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base font-semibold text-[#171717]">
            <Wallet className="size-4 text-[#286cf0]" />
            Wallet Credit — #{ticketNumber}
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-3 pt-2 text-xs">
          <div className="flex flex-wrap gap-1.5">
            {[50, 100, 150, 250].map((v) => (
              <button
                key={v}
                type="button"
                onClick={() => setAmount(String(v))}
                className="rounded-md border border-[#d5d7da] bg-[#fafafa] px-2.5 py-1 font-medium text-[#171717] hover:border-[#286cf0] cursor-pointer"
              >
                +₹{v}
              </button>
            ))}
          </div>

          <div>
            <label className="block font-medium text-[#717680] mb-1">
              Amount (₹) *
            </label>
            <input
              type="number"
              min="1"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              className="h-9 w-full rounded-lg border border-[#d5d7da] px-3 text-xs text-[#171717] focus:border-[#286cf0] focus:outline-none"
            />
          </div>

          <div>
            <label className="block font-medium text-[#717680] mb-1">
              Credit Reason *
            </label>
            <input
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              className="h-9 w-full rounded-lg border border-[#d5d7da] px-3 text-xs text-[#171717] focus:border-[#286cf0] focus:outline-none"
            />
          </div>
        </div>

        <div className="flex justify-end gap-2 pt-4">
          <button
            type="button"
            onClick={onClose}
            className="h-8 rounded-lg border border-[#d5d7da] bg-white px-3 text-xs font-medium text-[#171717] hover:bg-[#fafafa] cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={!(Number(amount) > 0) || !reason.trim() || mut.isPending}
            onClick={() => mut.mutate()}
            className="inline-flex items-center gap-1.5 h-8 rounded-lg bg-[#286cf0] px-3.5 text-xs font-medium text-white hover:bg-[#1e5bd8] disabled:opacity-50 cursor-pointer"
          >
            <Wallet className="size-3.5" />
            <span>{mut.isPending ? "Crediting..." : "Credit Wallet"}</span>
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

