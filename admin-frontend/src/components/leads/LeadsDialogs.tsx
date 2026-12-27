import { useEffect, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ExternalLink, MessageSquare, Plus, Send } from "lucide-react";
import { toast } from "sonner";

import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/shared/ui/dialog";
import {
  createManualLead,
  sendLeadWhatsapp,
  updateAdminLead,
  type UnifiedLeadRecord,
} from "../../api/leads";
import {
  LEAD_CATEGORY_META,
  LEAD_PRIORITY_OPTIONS,
  LEAD_STATUS_OPTIONS,
  toWhatsAppUrl,
} from "../../lib/leads-kpis";

export function CreateManualLeadDialog({
  open,
  onClose,
  staffOptions = [],
}: {
  open: boolean;
  onClose: () => void;
  staffOptions?: string[];
}) {
  const qc = useQueryClient();
  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [city, setCity] = useState("Kasganj");
  const [category, setCategory] = useState("partner_onboarding");
  const [priority, setPriority] = useState("high");
  const [status, setStatus] = useState("new");
  const [subject, setSubject] = useState("");
  const [message, setMessage] = useState("");
  const [assignedToName, setAssignedToName] = useState("");
  const [nextFollowUpAt, setNextFollowUpAt] = useState("");
  const [isConsultation, setIsConsultation] = useState(true);

  const mut = useMutation({
    mutationFn: () =>
      createManualLead({
        fullName,
        phone,
        email,
        city,
        category,
        priority,
        status,
        subject: subject || "Inbound Phone / WhatsApp Lead",
        message,
        assignedToName,
        nextFollowUpAt,
        isConsultation,
      }),
    onSuccess: () => {
      toast.success("Inbound lead added to pipeline");
      void qc.invalidateQueries({ queryKey: ["admin", "leads"] });
      void qc.invalidateQueries({ queryKey: ["admin", "unified-leads"] });
      setFullName("");
      setPhone("");
      setEmail("");
      setSubject("");
      setMessage("");
      onClose();
    },
    onError: (err: any) => toast.error(err?.message || "Failed to add lead"),
  });

  return (
    <Dialog open={open} onOpenChange={(v) => (!v ? onClose() : undefined)}>
      <DialogContent className="max-w-lg rounded-xl border border-[#e5e5e5] bg-white p-6">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base font-semibold text-[#171717]">
            <Plus className="size-4 text-[#286cf0]" />
            Log New Inbound Lead
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-3 pt-2 text-xs">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-medium text-[#717680] mb-1">
                Name / Business
              </label>
              <input
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="e.g. Royal Wash Cleaners"
                className="h-9 w-full rounded-lg border border-[#d5d7da] px-3 text-xs text-[#171717]"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-[#717680] mb-1">
                Phone Number
              </label>
              <input
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="10-digit mobile"
                className="h-9 w-full rounded-lg border border-[#d5d7da] px-3 text-xs text-[#171717]"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-medium text-[#717680] mb-1">
                Email
              </label>
              <input
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="contact@store.in"
                className="h-9 w-full rounded-lg border border-[#d5d7da] px-3 text-xs text-[#171717]"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-[#717680] mb-1">
                City / PIN
              </label>
              <input
                value={city}
                onChange={(e) => setCity(e.target.value)}
                placeholder="Kasganj 207123"
                className="h-9 w-full rounded-lg border border-[#d5d7da] px-3 text-xs text-[#171717]"
              />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="block text-[11px] font-medium text-[#717680] mb-1">
                Category
              </label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="h-9 w-full rounded-lg border border-[#d5d7da] bg-white px-2 text-xs text-[#171717]"
              >
                {LEAD_CATEGORY_META.filter((c) => c.id !== "all").map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-medium text-[#717680] mb-1">
                Priority
              </label>
              <select
                value={priority}
                onChange={(e) => setPriority(e.target.value)}
                className="h-9 w-full rounded-lg border border-[#d5d7da] bg-white px-2 text-xs text-[#171717]"
              >
                {LEAD_PRIORITY_OPTIONS.map((p) => (
                  <option key={p.value} value={p.value}>
                    {p.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-medium text-[#717680] mb-1">
                Initial Status
              </label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value)}
                className="h-9 w-full rounded-lg border border-[#d5d7da] bg-white px-2 text-xs text-[#171717]"
              >
                {LEAD_STATUS_OPTIONS.map((s) => (
                  <option key={s.value} value={s.value}>
                    {s.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-medium text-[#717680] mb-1">
                Assign Owner
              </label>
              <input
                list="lead-staff-options"
                value={assignedToName}
                onChange={(e) => setAssignedToName(e.target.value)}
                placeholder="Ops owner name"
                className="h-9 w-full rounded-lg border border-[#d5d7da] px-3 text-xs text-[#171717]"
              />
              {staffOptions.length > 0 ? (
                <datalist id="lead-staff-options">
                  {staffOptions.map((s) => (
                    <option key={s} value={s} />
                  ))}
                </datalist>
              ) : null}
            </div>
            <div>
              <label className="block text-[11px] font-medium text-[#717680] mb-1">
                Next Follow-Up Date
              </label>
              <input
                type="datetime-local"
                value={nextFollowUpAt}
                onChange={(e) => setNextFollowUpAt(e.target.value)}
                className="h-9 w-full rounded-lg border border-[#d5d7da] px-3 text-xs text-[#171717]"
              />
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-medium text-[#717680] mb-1">
              Subject / Summary
            </label>
            <input
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              placeholder="e.g. Wants Partner Store partnership in Soron Gate"
              className="h-9 w-full rounded-lg border border-[#d5d7da] px-3 text-xs text-[#171717]"
            />
          </div>

          <div>
            <label className="block text-[11px] font-medium text-[#717680] mb-1">
              Call Details &amp; Notes
            </label>
            <textarea
              rows={3}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="Notes captured from caller or WhatsApp inquiry..."
              className="w-full rounded-lg border border-[#d5d7da] p-2.5 text-xs text-[#171717]"
            />
          </div>

          <label className="flex items-center gap-2 text-xs font-medium text-[#171717] cursor-pointer">
            <input
              type="checkbox"
              checked={isConsultation}
              onChange={(e) => setIsConsultation(e.target.checked)}
              className="rounded border-[#d5d7da]"
            />
            <span>Callback / Priority Follow-Up Requested</span>
          </label>

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#e5e5e5]">
            <button
              type="button"
              onClick={onClose}
              className="h-9 rounded-lg border border-[#d5d7da] bg-white px-4 text-xs font-medium text-[#171717] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={mut.isPending || fullName.trim().length < 2}
              onClick={() => mut.mutate()}
              className="h-9 rounded-lg bg-[#286cf0] px-4 text-xs font-medium text-white hover:bg-[#1e5bd8] disabled:opacity-50 cursor-pointer"
            >
              {mut.isPending ? "Saving..." : "Save Lead"}
            </button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function LeadStatusUpdateDialog({
  lead,
  staffOptions = [],
  onClose,
}: {
  lead: UnifiedLeadRecord | null;
  staffOptions?: string[];
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const [status, setStatus] = useState("new");
  const [priority, setPriority] = useState("normal");
  const [assignedToName, setAssignedToName] = useState("");
  const [nextFollowUpAt, setNextFollowUpAt] = useState("");
  const [followUpNote, setFollowUpNote] = useState("");

  useEffect(() => {
    if (!lead) return;
    setStatus(lead.status || "new");
    setPriority(lead.priority || "normal");
    setAssignedToName(lead.assignedToName || "");
    setNextFollowUpAt(lead.nextFollowUpAt || "");
    setFollowUpNote("");
  }, [lead]);

  const mut = useMutation({
    mutationFn: () =>
      updateAdminLead(lead!.sourceCollection, lead!.id, {
        status,
        priority,
        assignedToName,
        nextFollowUpAt,
        ...(followUpNote.trim() ? { followUpNote: followUpNote.trim() } : {}),
      }),
    onSuccess: () => {
      toast.success(`Lead ${lead?.id} updated`);
      void qc.invalidateQueries({ queryKey: ["admin", "leads"] });
      void qc.invalidateQueries({ queryKey: ["admin", "unified-leads"] });
      onClose();
    },
    onError: (err: any) => toast.error(err?.message || "Failed to update lead"),
  });

  if (!lead) return null;

  return (
    <Dialog open={Boolean(lead)} onOpenChange={(v) => (!v ? onClose() : undefined)}>
      <DialogContent className="max-w-md rounded-xl border border-[#e5e5e5] bg-white p-6">
        <DialogHeader>
          <DialogTitle className="text-base font-semibold text-[#171717]">
            Update Lead Status — {lead.fullName}
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-3 pt-2 text-xs">
          <div className="rounded-lg border border-[#e5e5e5] bg-[#fafafa] p-3">
            <p className="font-mono font-semibold text-[#171717]">{lead.id}</p>
            <p className="text-[#717680] mt-0.5">{lead.categoryLabel}</p>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-medium text-[#717680] mb-1">
                Status
              </label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value)}
                className="h-9 w-full rounded-lg border border-[#d5d7da] bg-white px-2.5 text-xs font-medium text-[#171717]"
              >
                {LEAD_STATUS_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-medium text-[#717680] mb-1">
                Priority
              </label>
              <select
                value={priority}
                onChange={(e) => setPriority(e.target.value)}
                className="h-9 w-full rounded-lg border border-[#d5d7da] bg-white px-2.5 text-xs font-medium text-[#171717]"
              >
                {LEAD_PRIORITY_OPTIONS.map((p) => (
                  <option key={p.value} value={p.value}>
                    {p.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-medium text-[#717680] mb-1">
                Assigned To
              </label>
              <input
                list="lead-update-staff"
                value={assignedToName}
                onChange={(e) => setAssignedToName(e.target.value)}
                placeholder="Assign owner"
                className="h-9 w-full rounded-lg border border-[#d5d7da] px-3 text-xs text-[#171717]"
              />
              {staffOptions.length > 0 ? (
                <datalist id="lead-update-staff">
                  {staffOptions.map((s) => (
                    <option key={s} value={s} />
                  ))}
                </datalist>
              ) : null}
            </div>
            <div>
              <label className="block text-[11px] font-medium text-[#717680] mb-1">
                Next Callback / Follow-Up
              </label>
              <input
                type="datetime-local"
                value={nextFollowUpAt}
                onChange={(e) => setNextFollowUpAt(e.target.value)}
                className="h-9 w-full rounded-lg border border-[#d5d7da] px-3 text-xs text-[#171717]"
              />
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-medium text-[#717680] mb-1">
              Follow-Up Log Note
            </label>
            <textarea
              rows={3}
              value={followUpNote}
              onChange={(e) => setFollowUpNote(e.target.value)}
              placeholder="Call outcome, next step, or conversion summary..."
              className="w-full rounded-lg border border-[#d5d7da] p-2.5 text-xs text-[#171717]"
            />
          </div>

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#e5e5e5]">
            <button
              type="button"
              onClick={onClose}
              className="h-9 rounded-lg border border-[#d5d7da] bg-white px-4 text-xs font-medium text-[#171717] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={mut.isPending}
              onClick={() => mut.mutate()}
              className="h-9 rounded-lg bg-[#286cf0] px-4 text-xs font-medium text-white hover:bg-[#1e5bd8] disabled:opacity-50 cursor-pointer"
            >
              {mut.isPending ? "Saving..." : "Update Status"}
            </button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function LeadWhatsappDialog({
  lead,
  onClose,
}: {
  lead: UnifiedLeadRecord | null;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const [message, setMessage] = useState("");
  const [markContacted, setMarkContacted] = useState(true);

  useEffect(() => {
    if (!lead) return;
    setMessage(
      lead.defaultWhatsappText ||
        `Namaste ${lead.fullName}, QuickPress team se aapki ${lead.categoryLabel} inquiry (${lead.id}) ke liye sampark kar rahe hain.`
    );
    setMarkContacted(true);
  }, [lead]);

  const mut = useMutation({
    mutationFn: () =>
      sendLeadWhatsapp(lead!.sourceCollection, lead!.id, {
        message,
        phone: lead!.phone,
        title: `QuickPress — ${lead!.categoryLabel}`,
        markContacted,
      }),
    onSuccess: () => {
      toast.success("WhatsApp message sent and logged in Lead 360°");
      void qc.invalidateQueries({ queryKey: ["admin", "leads"] });
      void qc.invalidateQueries({ queryKey: ["admin", "unified-leads"] });
      onClose();
    },
    onError: (err: any) => toast.error(err?.message || "Could not send WhatsApp via API"),
  });

  if (!lead) return null;
  const waHref = toWhatsAppUrl(lead.phone, message);

  return (
    <Dialog open={Boolean(lead)} onOpenChange={(v) => (!v ? onClose() : undefined)}>
      <DialogContent className="max-w-lg rounded-xl border border-[#e5e5e5] bg-white p-6">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base font-semibold text-[#171717]">
            <MessageSquare className="size-4 text-[#00a85b]" />
            WhatsApp Outreach — {lead.fullName}
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-3 pt-2 text-xs">
          <div className="flex items-center justify-between rounded-lg border border-[#e5e5e5] bg-[#fafafa] px-3 py-2">
            <span className="font-semibold text-[#171717]">{lead.phone || "No phone"}</span>
            <span className="font-mono text-[#717680]">{lead.id}</span>
          </div>

          <textarea
            rows={4}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            className="w-full rounded-lg border border-[#d5d7da] p-3 text-xs text-[#171717]"
          />

          <label className="flex items-center gap-2 text-xs font-medium text-[#171717] cursor-pointer">
            <input
              type="checkbox"
              checked={markContacted}
              onChange={(e) => setMarkContacted(e.target.checked)}
              className="rounded border-[#d5d7da]"
            />
            <span>Automatically mark Pending lead as Contacted</span>
          </label>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#e5e5e5]">
            {waHref ? (
              <a
                href={waHref}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 h-9 rounded-lg border border-[#d5d7da] bg-white px-3 text-xs font-medium text-[#171717] hover:bg-[#fafafa]"
              >
                <ExternalLink className="size-3.5" />
                <span>Open WhatsApp Web</span>
              </a>
            ) : (
              <span />
            )}

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="h-9 rounded-lg border border-[#d5d7da] bg-white px-3.5 text-xs font-medium text-[#171717] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={mut.isPending || !lead.phone || !message.trim()}
                onClick={() => mut.mutate()}
                className="inline-flex items-center gap-1.5 h-9 rounded-lg bg-[#00a85b] px-4 text-xs font-medium text-white hover:bg-[#008f4c] disabled:opacity-50 cursor-pointer"
              >
                <Send className="size-3.5" />
                <span>{mut.isPending ? "Sending..." : "Send Official WhatsApp"}</span>
              </button>
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

