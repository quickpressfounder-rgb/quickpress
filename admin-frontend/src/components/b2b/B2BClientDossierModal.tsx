import {
  Building2,
  Calendar,
  Check,
  CheckCircle2,
  Copy,
  CreditCard,
  Layers,
  Mail,
  MapPin,
  MessageSquare,
  Phone,
  Printer,
  Receipt,
  Truck,
  User,
} from "lucide-react";
import { toast } from "sonner";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/shared/ui/dialog";
import { StatusPill } from "../AdminUI";
import type { B2BClient } from "../../api/b2b-admin-api";

function formatInr(val: number): string {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  }).format(val || 0);
}

export function B2BClientDossierModal({
  client,
  allowEdit,
  allowPay,
  onClose,
  onScheduleTrial,
  onConfigureRates,
  onGenerateInvoice,
  onConvertLead,
}: {
  client: B2BClient;
  allowEdit: boolean;
  allowPay: boolean;
  onClose: () => void;
  onScheduleTrial: (client: B2BClient) => void;
  onConfigureRates: (client: B2BClient) => void;
  onGenerateInvoice: (client: B2BClient) => void;
  onConvertLead: (b2bId: string) => void;
}) {
  const contract = client.contract || ({} as any);
  const isLead =
    client.status === "NEW_INQUIRY" ||
    client.status === "CONTACTED" ||
    client.status === "TRIAL_SCHEDULED";

  function copyText(val: string, label: string) {
    if (!val) return;
    navigator.clipboard.writeText(val);
    toast.success(`${label} copied.`);
  }

  const cleanPhone = (client.phone || "").replace(/[^0-9]/g, "");
  const whatsappNumber = (client.whatsapp || client.phone || "").replace(/[^0-9]/g, "");
  const cleanWa = whatsappNumber.startsWith("91") ? whatsappNumber : `91${whatsappNumber}`;

  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent className="max-w-4xl max-h-[90vh] flex flex-col p-0 overflow-hidden bg-white rounded-xl border border-[#e5e5e5] shadow-xl">
        <DialogHeader className="p-5 pb-4 border-b border-[#e5e5e5] bg-[#fafafa] shrink-0">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <span className="text-[11px] font-semibold uppercase px-2 py-0.5 rounded bg-white border border-[#e5e5e5] text-[#171717]">
                  {client.category || "Commercial Entity"}
                </span>
                <span className="text-[11px] font-mono font-semibold text-[#027a48] bg-[#ecfdf3] px-2 py-0.5 rounded border border-[#abefc6]">
                  {client.b2bId}
                </span>
                <StatusPill value={client.status} />
              </div>
              <DialogTitle className="text-lg font-semibold text-[#171717] mt-2 flex items-center gap-2">
                <Building2 className="size-4 text-[#286cf0] shrink-0" />
                <span>{client.businessName}</span>
              </DialogTitle>
              <DialogDescription className="text-xs text-[#717680] mt-0.5">
                {client.createdAt ? new Date(client.createdAt).toLocaleString("en-IN") : "Recent"} ·{" "}
                {client.accountManager || "Enterprise Operations Desk"}
              </DialogDescription>
            </div>

            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[#d5d7da] bg-white px-3 text-xs font-medium text-[#171717] hover:bg-[#fafafa] cursor-pointer"
            >
              <Printer className="size-3.5 text-[#717680]" />
              <span>Print Dossier</span>
            </button>
          </div>
        </DialogHeader>

        <div className="flex-1 overflow-y-auto p-5 space-y-4 bg-[#fafafa]">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="bg-white rounded-lg border border-[#e5e5e5] p-4 space-y-3">
              <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-[#717680] border-b border-[#f0f0f0] pb-2">
                <MapPin className="size-3.5 text-[#286cf0]" />
                <span>Facility & Receiving Dock</span>
              </div>
              <div className="space-y-2 text-xs">
                <div>
                  <span className="text-[#717680] block text-[11px]">Address</span>
                  <span className="font-medium text-[#171717]">{client.address || "Main Reception"}</span>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <span className="text-[#717680] block text-[11px]">City</span>
                    <span className="font-semibold text-[#171717]">{client.city}</span>
                  </div>
                  <div>
                    <span className="text-[#717680] block text-[11px]">Pincode</span>
                    <span className="font-mono font-semibold text-[#171717]">{client.pincode}</span>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2 pt-1 border-t border-[#f0f0f0]">
                  <div>
                    <span className="text-[#717680] block text-[11px]">Units</span>
                    <span className="font-medium text-[#171717]">{client.unitsCount || "Single Unit"}</span>
                  </div>
                  <div>
                    <span className="text-[#717680] block text-[11px]">Processing Hub</span>
                    <span className="font-medium text-[#171717]">{client.assignedHubName || "Central Commercial Hub"}</span>
                  </div>
                </div>
              </div>
            </div>

            <div className="bg-white rounded-lg border border-[#e5e5e5] p-4 space-y-3">
              <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-[#717680] border-b border-[#f0f0f0] pb-2">
                <User className="size-3.5 text-[#286cf0]" />
                <span>Authorized SPOC</span>
              </div>
              <div className="space-y-2 text-xs">
                <div>
                  <span className="text-[#717680] block text-[11px]">Contact Person</span>
                  <span className="font-semibold text-[#171717] text-sm">{client.contactName}</span>
                  <span className="text-[#717680] text-[11px] block">{client.designation || "Authorized Representative"}</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                  <div>
                    <span className="text-[#717680] block text-[11px]">Phone</span>
                    <a href={`tel:${cleanPhone}`} className="font-mono font-semibold text-[#286cf0] hover:underline flex items-center gap-1 mt-0.5">
                      <Phone className="size-3" />
                      <span>{client.phone}</span>
                    </a>
                  </div>
                  <div>
                    <span className="text-[#717680] block text-[11px]">WhatsApp</span>
                    <a
                      href={`https://wa.me/${cleanWa}?text=${encodeURIComponent(`Hello ${client.contactName}, regarding QuickPress B2B account (${client.b2bId})`)}`}
                      target="_blank"
                      rel="noreferrer"
                      className="font-mono font-semibold text-[#05ac5f] hover:underline flex items-center gap-1 mt-0.5"
                    >
                      <MessageSquare className="size-3" />
                      <span>{client.whatsapp || client.phone}</span>
                    </a>
                  </div>
                </div>
                <div className="pt-1 border-t border-[#f0f0f0]">
                  <span className="text-[#717680] block text-[11px]">Email</span>
                  <a
                    href={`mailto:${client.email}`}
                    className="font-medium text-[#286cf0] hover:underline flex items-center gap-1 mt-0.5 truncate"
                  >
                    <Mail className="size-3 shrink-0" />
                    <span className="truncate">{client.email}</span>
                  </a>
                </div>
              </div>
            </div>
          </div>

          <div className="bg-white rounded-lg border border-[#e5e5e5] p-4 space-y-3">
            <div className="flex items-center justify-between border-b border-[#f0f0f0] pb-2">
              <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-[#717680]">
                <Truck className="size-3.5 text-[#286cf0]" />
                <span>Scope & Logistics</span>
              </div>
              <span className="text-[11px] font-semibold text-[#027a48] bg-[#ecfdf3] border border-[#abefc6] px-2 py-0.5 rounded">
                SLA: {client.sla || contract.sla || "24h Express"}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <div className="bg-[#fafafa] rounded-md p-2.5 border border-[#e5e5e5]">
                <span className="text-[#717680] block text-[11px]">Daily Volume</span>
                <span className="text-sm font-semibold text-[#171717] mt-0.5 block">{client.dailyVolume || "150-300 kg/day"}</span>
              </div>
              <div className="bg-[#fafafa] rounded-md p-2.5 border border-[#e5e5e5]">
                <span className="text-[#717680] block text-[11px]">Frequency</span>
                <span className="text-sm font-semibold text-[#171717] mt-0.5 block">{client.frequency || "Daily 1x"}</span>
              </div>
              <div className="bg-[#fafafa] rounded-md p-2.5 border border-[#e5e5e5]">
                <span className="text-[#717680] block text-[11px]">Base Tariff</span>
                <span className="text-sm font-semibold text-[#05ac5f] mt-0.5 block">₹{contract.baseRatePerKg || 32}/kg</span>
              </div>
            </div>

            <div className="flex flex-wrap gap-1.5 pt-1">
              {(client.services && client.services.length > 0
                ? client.services
                : ["Wash & Fold Commercial Linen", "Steam Press", "Roller Flatwork"]
              ).map((srv) => (
                <span
                  key={srv}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#eff4ff] text-[#286cf0] text-xs font-medium border border-[#d5e3ff]"
                >
                  <CheckCircle2 className="size-3" />
                  <span>{srv}</span>
                </span>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="bg-white rounded-lg border border-[#e5e5e5] p-4 space-y-2.5 text-xs">
              <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-[#717680] border-b border-[#f0f0f0] pb-2">
                <Receipt className="size-3.5 text-[#286cf0]" />
                <span>Tax & Statutory</span>
              </div>
              <div>
                <span className="text-[#717680] block text-[11px]">GSTIN</span>
                <div className="flex items-center justify-between mt-0.5 p-2 bg-[#fafafa] rounded border border-[#e5e5e5]">
                  <span className="font-mono font-semibold text-[#171717]">{client.gstin || "EXEMPT / PENDING"}</span>
                  {client.gstin && (
                    <button type="button" onClick={() => copyText(client.gstin!, "GSTIN")} className="text-[#717680] hover:text-[#171717] cursor-pointer">
                      <Copy className="size-3.5" />
                    </button>
                  )}
                </div>
              </div>
              <div>
                <span className="text-[#717680] block text-[11px]">PAN</span>
                <div className="flex items-center justify-between mt-0.5 p-2 bg-[#fafafa] rounded border border-[#e5e5e5]">
                  <span className="font-mono font-semibold text-[#171717]">{client.pan || "NOT PROVIDED"}</span>
                  {client.pan && (
                    <button type="button" onClick={() => copyText(client.pan!, "PAN")} className="text-[#717680] hover:text-[#171717] cursor-pointer">
                      <Copy className="size-3.5" />
                    </button>
                  )}
                </div>
              </div>
              <div>
                <span className="text-[#717680] block text-[11px]">Invoicing Model</span>
                <span className="font-medium text-[#171717]">{client.billingModel || "Per-Kg Weighment"}</span>
              </div>
            </div>

            <div className="bg-white rounded-lg border border-[#e5e5e5] p-4 space-y-2.5 text-xs">
              <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-[#717680] border-b border-[#f0f0f0] pb-2">
                <CreditCard className="size-3.5 text-[#286cf0]" />
                <span>Credit & Balance</span>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div className="bg-[#fafafa] rounded p-2 border border-[#e5e5e5]">
                  <span className="text-[#717680] block text-[10px] uppercase font-semibold">Credit Terms</span>
                  <span className="font-semibold text-[#171717] text-sm block">{client.creditTerms || contract.creditTerms || "NET_15_DAYS"}</span>
                </div>
                <div className="bg-[#fafafa] rounded p-2 border border-[#e5e5e5]">
                  <span className="text-[#717680] block text-[10px] uppercase font-semibold">Cycle</span>
                  <span className="font-semibold text-[#171717] text-sm block">{contract.billingCycle || "MONTHLY"}</span>
                </div>
                <div className="bg-[#ecfdf3] rounded p-2 border border-[#abefc6]">
                  <span className="text-[#027a48] block text-[10px] uppercase font-semibold">Credit Limit</span>
                  <span className="font-semibold text-[#027a48] text-sm block tabular-nums">{formatInr(contract.creditLimit || 50000)}</span>
                </div>
                <div className="bg-[#fffaeb] rounded p-2 border border-[#fedf89]">
                  <span className="text-[#b54708] block text-[10px] uppercase font-semibold">Unpaid Float</span>
                  <span className="font-semibold text-[#b54708] text-sm block tabular-nums">{formatInr(client.currentBalance || 0)}</span>
                </div>
              </div>
              <div className="flex items-center justify-between text-[#717680] text-[11px] pt-1">
                <span>Delivered Cargo Orders</span>
                <span className="font-semibold text-[#171717] tabular-nums">{client.totalOrdersCount || 0} batches ({client.totalVolumeKg || 0} kg)</span>
              </div>
            </div>
          </div>

          <div className="bg-white rounded-lg border border-[#e5e5e5] p-4 space-y-2 text-xs">
            <div className="flex items-center justify-between border-b border-[#f0f0f0] pb-2">
              <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-[#717680]">
                <Layers className="size-3.5 text-[#286cf0]" />
                <span>Pilot Trial & Notes</span>
              </div>
              <span className="text-[11px] font-medium px-2 py-0.5 rounded bg-[#fafafa] border border-[#e5e5e5] text-[#171717]">
                {client.trialRequested ? "20kg Trial Requested" : "Direct Onboarding"}
              </span>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div className="flex items-center gap-2 text-[#171717]">
                <Calendar className="size-3.5 text-[#286cf0]" />
                <span>{client.trialDate || "Not scheduled yet"}</span>
              </div>
              <p className="text-[#717680] bg-[#fafafa] p-2 rounded border border-[#e5e5e5] text-[11px]">
                {client.specialNotes || "Standard barcode bag custody protocol."}
              </p>
            </div>
          </div>
        </div>

        <DialogFooter className="p-4 border-t border-[#e5e5e5] bg-white flex flex-col sm:flex-row sm:items-center justify-between gap-2 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-8 items-center rounded-md border border-[#d5d7da] bg-white px-3 text-xs font-medium text-[#171717] hover:bg-[#fafafa] cursor-pointer"
          >
            Close
          </button>

          <div className="flex items-center gap-2 flex-wrap">
            {isLead ? (
              <>
                <button
                  type="button"
                  disabled={!allowEdit}
                  onClick={() => onScheduleTrial(client)}
                  className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[#d5d7da] bg-white px-3 text-xs font-medium text-[#171717] hover:bg-[#fafafa] disabled:opacity-40 cursor-pointer"
                >
                  <Calendar className="size-3.5 text-[#286cf0]" />
                  <span>Schedule 20kg Trial</span>
                </button>
                <button
                  type="button"
                  disabled={!allowEdit}
                  onClick={() => onConvertLead(client.b2bId)}
                  className="inline-flex h-8 items-center gap-1.5 rounded-md bg-[#05ac5f] px-3 text-xs font-medium text-white hover:bg-[#048a4c] disabled:opacity-40 cursor-pointer"
                >
                  <Check className="size-3.5" />
                  <span>Activate Contract</span>
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  disabled={!allowEdit}
                  onClick={() => onConfigureRates(client)}
                  className="inline-flex h-8 items-center rounded-md border border-[#d5d7da] bg-white px-3 text-xs font-medium text-[#171717] hover:bg-[#fafafa] disabled:opacity-40 cursor-pointer"
                >
                  Edit Rate Card
                </button>
                <button
                  type="button"
                  disabled={!allowPay}
                  onClick={() => onGenerateInvoice(client)}
                  className="inline-flex h-8 items-center gap-1.5 rounded-md bg-[#286cf0] px-3 text-xs font-medium text-white hover:bg-[#1e5cd4] disabled:opacity-40 cursor-pointer"
                >
                  <Receipt className="size-3.5" />
                  <span>Generate GST Invoice</span>
                </button>
              </>
            )}
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

