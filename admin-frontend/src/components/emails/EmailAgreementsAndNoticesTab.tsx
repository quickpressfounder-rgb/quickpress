import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Building2,
  Check,
  Copy,
  Download,
  ExternalLink,
  Eye,
  FileText,
  Mail,
  RefreshCw,
  RotateCcw,
  Scale,
  Send,
  Truck,
} from "lucide-react";
import { toast } from "sonner";

import { PanelCard } from "../layout/PagePrimitives";
import { Button } from "@/shared/ui/button";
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/shared/ui/select";
import { Textarea } from "@/shared/ui/textarea";
import {
  dispatchMerchantAgreement,
  fetchMerchantAgreements,
  getAgreementPdfUrl,
  resendMerchantAgreement,
  type DispatchAgreementPayload,
} from "@/api/emails";
import { fetchPartners } from "@/api/partners";

export function EmailAgreementsAndNoticesTab({
  onSendNoticeEmail,
}: {
  onSendNoticeEmail?: (prefill: {
    email: string;
    name: string;
    role: "partner" | "rider";
  }) => void;
}) {
  const queryClient = useQueryClient();
  const [searchQuery, setSearchQuery] = useState("");
  const [roleFilter, setRoleFilter] = useState<"all" | "partner" | "rider">("all");
  const [statusFilter, setStatusFilter] = useState<"all" | "signed" | "pending">("all");
  const [isDispatchModalOpen, setIsDispatchModalOpen] = useState(false);
  const [previewPdfUrl, setPreviewPdfUrl] = useState<string | null>(null);
  const [previewDocTitle, setPreviewDocTitle] = useState("");
  const [copiedEmail, setCopiedEmail] = useState<string | null>(null);

  const agreementsQuery = useQuery({
    queryKey: ["admin", "merchant-agreements", searchQuery, roleFilter, statusFilter],
    queryFn: () =>
      fetchMerchantAgreements({
        ...(searchQuery.trim() ? { search: searchQuery.trim() } : {}),
        ...(roleFilter !== "all" ? { role: roleFilter } : {}),
        ...(statusFilter !== "all" ? { status: statusFilter } : {}),
      }),
  });

  const data = agreementsQuery.data?.items || [];
  const stats = agreementsQuery.data?.stats || {
    totalAgreements: 0,
    acceptedCount: 0,
    pendingCount: 0,
    acceptanceRate: 0,
    gateway: "Hostinger Business API",
    cc: "official.quickpress@gmail.com",
    signatory: "Himanshu Pal",
  };

  const resendMutation = useMutation({
    mutationFn: (agreementId: string) => resendMerchantAgreement(agreementId),
    onSuccess: (res) => {
      toast.success(res.message || "Agreement letter re-dispatched via email.");
      queryClient.invalidateQueries({ queryKey: ["admin", "merchant-agreements"] });
    },
    onError: (err: any) => toast.error(err?.message || "Failed to re-dispatch agreement."),
  });

  const copyToClipboard = (text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedEmail(text);
    toast.success("Email copied");
    setTimeout(() => setCopiedEmail(null), 1800);
  };

  return (
    <div className="space-y-5">
      <PanelCard
        title="Partner SLA & Captain Fleet Agreements"
        icon={<Scale className="size-4 text-[#286cf0]" />}
        actions={
          <div className="flex items-center gap-2">
            <Button
              type="button"
              size="sm"
              onClick={() => setIsDispatchModalOpen(true)}
              className="h-8 bg-[#286cf0] hover:bg-[#1f5ad1] text-white text-xs font-medium"
            >
              <FileText className="size-3.5 mr-1.5" />
              Dispatch Agreement PDF
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() =>
                queryClient.invalidateQueries({ queryKey: ["admin", "merchant-agreements"] })
              }
              className="h-8 border-[#d5d7da] bg-white text-xs text-[#171717]"
            >
              <RefreshCw
                className={`size-3.5 ${agreementsQuery.isFetching ? "animate-spin" : ""}`}
              />
            </Button>
          </div>
        }
      >
        <div className="space-y-4">
          {/* Compact Legal Summary Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
            <div className="rounded-lg border border-[#e5e5e5] bg-[#fafafa] p-3">
              <p className="text-[#717680] font-medium">Total Executed / Issued</p>
              <p className="mt-1 text-xl font-bold text-[#171717] tabular-nums">
                {stats.totalAgreements}
              </p>
            </div>
            <div className="rounded-lg border border-[#05ac5f]/25 bg-[#05ac5f]/5 p-3">
              <p className="text-[#048a4c] font-medium">Digitally Signed</p>
              <p className="mt-1 text-xl font-bold text-[#048a4c] tabular-nums">
                {stats.acceptedCount}{" "}
                <span className="text-xs font-medium">({stats.acceptanceRate}%)</span>
              </p>
            </div>
            <div className="rounded-lg border border-[#e5e5e5] bg-[#fafafa] p-3">
              <p className="text-[#717680] font-medium">Awaiting Signature</p>
              <p className="mt-1 text-xl font-bold text-[#171717] tabular-nums">
                {stats.pendingCount}
              </p>
            </div>
            <div className="rounded-lg border border-[#e5e5e5] bg-[#fafafa] p-3">
              <p className="text-[#717680] font-medium">Signatory &amp; CC</p>
              <p className="mt-1 font-semibold text-[#171717] truncate">{stats.signatory}</p>
              <p className="text-[11px] text-[#717680] truncate">{stats.cc}</p>
            </div>
          </div>

          {/* Search, Role Filter & Status Filter */}
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <Input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search partner store, rider name, email, phone..."
              className="h-8 max-w-sm border-[#d5d7da] bg-white text-xs"
            />

            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex rounded-lg border border-[#e5e5e5] bg-[#fafafa] p-0.5 text-xs">
                {[
                  { id: "all", label: "All Roles" },
                  { id: "partner", label: "Partner SLA" },
                  { id: "rider", label: "Rider Fleet" },
                ].map((pill) => (
                  <button
                    key={pill.id}
                    type="button"
                    onClick={() => setRoleFilter(pill.id as any)}
                    className={`rounded-md px-2.5 py-1 font-medium cursor-pointer transition-colors ${
                      roleFilter === pill.id
                        ? "bg-[#286cf0] text-white"
                        : "text-[#717680] hover:text-[#171717]"
                    }`}
                  >
                    {pill.label}
                  </button>
                ))}
              </div>

              <div className="inline-flex rounded-lg border border-[#e5e5e5] bg-[#fafafa] p-0.5 text-xs">
                {[
                  { id: "all", label: "All Status" },
                  { id: "signed", label: "Signed" },
                  { id: "pending", label: "Pending" },
                ].map((pill) => (
                  <button
                    key={pill.id}
                    type="button"
                    onClick={() => setStatusFilter(pill.id as any)}
                    className={`rounded-md px-2.5 py-1 font-medium cursor-pointer transition-colors ${
                      statusFilter === pill.id
                        ? "bg-[#171717] text-white"
                        : "text-[#717680] hover:text-[#171717]"
                    }`}
                  >
                    {pill.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Agreements Table */}
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#e5e5e5] text-[11px] font-medium text-[#717680]">
                <tr>
                  <th className="py-2.5 pr-4">Entity &amp; Owner</th>
                  <th className="py-2.5 pr-4">Role</th>
                  <th className="py-2.5 pr-4">Email</th>
                  <th className="py-2.5 pr-4">Execution Status</th>
                  <th className="py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#e5e5e5]">
                {data.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-[#717680]">
                      No matching Partner SLA or Rider Fleet agreements found.
                    </td>
                  </tr>
                ) : (
                  data.map((item) => {
                    const isRider = item.role === "rider";
                    const pdfUrl = getAgreementPdfUrl(item.id);
                    return (
                      <tr key={item.id} className="hover:bg-[#fafafa]">
                        <td className="py-2.5 pr-4">
                          <p className="font-semibold text-[#171717]">{item.businessName}</p>
                          <p className="text-[11px] text-[#717680]">
                            {item.ownerName}
                            {item.city ? ` · ${item.city}` : ""}
                            {item.phone ? ` · ${item.phone}` : ""}
                          </p>
                          <span className="font-mono text-[10px] text-[#717680]">
                            {item.agreementId}
                          </span>
                        </td>
                        <td className="py-2.5 pr-4">
                          <span
                            className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[10px] font-semibold ${
                              isRider
                                ? "border-[#286cf0]/25 bg-[#286cf0]/10 text-[#286cf0]"
                                : "border-[#05ac5f]/30 bg-[#05ac5f]/10 text-[#048a4c]"
                            }`}
                          >
                            {isRider ? (
                              <Truck className="size-3" />
                            ) : (
                              <Building2 className="size-3" />
                            )}
                            {isRider ? "Rider Fleet" : "Partner SLA"}
                          </span>
                        </td>
                        <td className="py-2.5 pr-4">
                          <div className="flex items-center gap-1.5">
                            <span className="text-[#171717] truncate max-w-[180px]">
                              {item.email || "No email"}
                            </span>
                            {item.email ? (
                              <button
                                type="button"
                                onClick={() => copyToClipboard(item.email)}
                                className="text-[#717680] hover:text-[#171717] cursor-pointer"
                                title="Copy email"
                              >
                                {copiedEmail === item.email ? (
                                  <Check className="size-3 text-[#05ac5f]" />
                                ) : (
                                  <Copy className="size-3" />
                                )}
                              </button>
                            ) : null}
                          </div>
                        </td>
                        <td className="py-2.5 pr-4">
                          <span
                            className={`inline-flex items-center rounded border px-2 py-0.5 text-[10px] font-semibold ${
                              item.isAccepted
                                ? "border-[#05ac5f]/30 bg-[#05ac5f]/10 text-[#048a4c]"
                                : "border-[#e5e5e5] bg-[#fafafa] text-[#717680]"
                            }`}
                          >
                            {item.isAccepted ? "Signed & Executed" : "Pending Signature"}
                          </span>
                        </td>
                        <td className="py-2.5 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            {onSendNoticeEmail && item.email ? (
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                onClick={() =>
                                  onSendNoticeEmail({
                                    email: item.email,
                                    name: item.businessName || item.ownerName,
                                    role: isRider ? "rider" : "partner",
                                  })
                                }
                                className="h-7 border-[#d5d7da] bg-white px-2 text-[11px] text-[#171717]"
                              >
                                <Mail className="size-3 mr-1" />
                                Notice
                              </Button>
                            ) : null}
                            {!isRider ? (
                              <>
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  onClick={() => {
                                    setPreviewDocTitle(item.businessName);
                                    setPreviewPdfUrl(pdfUrl);
                                  }}
                                  className="h-7 border-[#d5d7da] bg-white px-2 text-[11px] text-[#171717]"
                                >
                                  <Eye className="size-3 mr-1" />
                                  PDF
                                </Button>
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  disabled={resendMutation.isPending || !item.email}
                                  onClick={() => resendMutation.mutate(item.id)}
                                  className="h-7 border-[#d5d7da] bg-white px-2 text-[11px] text-[#171717]"
                                >
                                  <RotateCcw className="size-3 mr-1" />
                                  Re-send
                                </Button>
                                <a
                                  href={pdfUrl}
                                  download={`QuickPress-Agreement-${item.businessName}.pdf`}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="inline-flex items-center justify-center size-7 rounded-md border border-[#d5d7da] bg-white hover:bg-[#fafafa] text-[#717680]"
                                >
                                  <Download className="size-3.5" />
                                </a>
                              </>
                            ) : null}
                          </div>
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

      {previewPdfUrl ? (
        <Dialog open={Boolean(previewPdfUrl)} onOpenChange={() => setPreviewPdfUrl(null)}>
          <DialogContent className="max-w-4xl h-[86vh] flex flex-col p-0 overflow-hidden bg-white border-[#e5e5e5]">
            <DialogHeader className="p-4 border-b border-[#e5e5e5] bg-[#fafafa]">
              <div className="flex items-center justify-between pr-8">
                <div>
                  <DialogTitle className="text-sm font-bold text-[#171717]">
                    Agreement Document — {previewDocTitle}
                  </DialogTitle>
                  <DialogDescription className="text-xs text-[#717680]">
                    Bilateral executed contract PDF.
                  </DialogDescription>
                </div>
                <a
                  href={previewPdfUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 rounded-md bg-[#286cf0] px-3 py-1.5 text-xs font-medium text-white"
                >
                  <ExternalLink className="size-3.5" /> Open Tab
                </a>
              </div>
            </DialogHeader>
            <div className="flex-1 bg-[#f5f5f5]">
              <iframe src={previewPdfUrl} title="Agreement PDF" className="w-full h-full border-0" />
            </div>
          </DialogContent>
        </Dialog>
      ) : null}

      <DispatchAgreementModal
        isOpen={isDispatchModalOpen}
        onClose={() => setIsDispatchModalOpen(false)}
        onSuccess={() => {
          setIsDispatchModalOpen(false);
          queryClient.invalidateQueries({ queryKey: ["admin", "merchant-agreements"] });
        }}
      />
    </div>
  );
}

function DispatchAgreementModal({
  isOpen,
  onClose,
  onSuccess,
}: {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
}) {
  const [selectedPartnerId, setSelectedPartnerId] = useState("custom");
  const [businessName, setBusinessName] = useState("");
  const [ownerName, setOwnerName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [city, setCity] = useState("");
  const [pan, setPan] = useState("");
  const [customNote, setCustomNote] = useState("");

  const partnersQuery = useQuery({
    queryKey: ["admin", "partners-quick-list"],
    queryFn: () => fetchPartners(1, 100),
    enabled: isOpen,
  });

  const partnersList = partnersQuery.data || [];

  const handlePartnerSelect = (partnerId: string) => {
    setSelectedPartnerId(partnerId);
    if (partnerId === "custom") {
      setBusinessName("");
      setOwnerName("");
      setEmail("");
      setPhone("");
      setCity("");
      return;
    }
    const p = partnersList.find((it) => it.id === partnerId);
    if (p) {
      setBusinessName(p.businessName || "");
      setOwnerName(p.ownerName || "");
      setEmail(p.email || "");
      setPhone(p.phone || "");
      setCity(p.city || "");
    }
  };

  const dispatchMutation = useMutation({
    mutationFn: (payload: DispatchAgreementPayload) => dispatchMerchantAgreement(payload),
    onSuccess: (res) => {
      toast.success(res.message || "Agreement letter dispatched via Hostinger.");
      onSuccess();
    },
    onError: (err: any) => toast.error(err?.message || "Failed to dispatch agreement."),
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      toast.error("Enter a valid recipient email.");
      return;
    }
    if (!businessName.trim() || !ownerName.trim()) {
      toast.error("Enter both Store Name and Owner Name.");
      return;
    }
    dispatchMutation.mutate({
      ...(selectedPartnerId !== "custom" ? { partnerId: selectedPartnerId } : {}),
      email: email.trim().toLowerCase(),
      businessName: businessName.trim(),
      ownerName: ownerName.trim(),
      ...(phone.trim() ? { phone: phone.trim() } : {}),
      city: city.trim() || "Kasganj",
      state: "Uttar Pradesh",
      ...(pan.trim() ? { pan: pan.trim().toUpperCase() } : {}),
      ...(customNote.trim() ? { customMessage: customNote.trim() } : {}),
    });
  };

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent className="max-w-lg bg-white border-[#e5e5e5]">
        <DialogHeader>
          <DialogTitle className="text-sm font-bold text-[#171717]">
            Dispatch Partner Agreement PDF
          </DialogTitle>
          <DialogDescription className="text-xs text-[#717680]">
            Generates and emails the signed 3-page bilateral QuickPress SLA PDF.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-3 text-xs">
          <div>
            <Label className="text-xs font-medium">Registered Store (Optional)</Label>
            <Select value={selectedPartnerId} onValueChange={handlePartnerSelect}>
              <SelectTrigger className="mt-1 h-9 border-[#d5d7da] bg-white text-xs">
                <SelectValue placeholder="Choose registered partner..." />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="custom">-- Custom Entry --</SelectItem>
                {partnersList.map((p) => (
                  <SelectItem key={p.id} value={p.id}>
                    {p.businessName} ({p.ownerName})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <Label className="text-xs font-medium">Business / Store Name *</Label>
              <Input
                value={businessName}
                onChange={(e) => setBusinessName(e.target.value)}
                required
                className="mt-1 h-8 border-[#d5d7da] text-xs"
              />
            </div>
            <div>
              <Label className="text-xs font-medium">Authorized Owner *</Label>
              <Input
                value={ownerName}
                onChange={(e) => setOwnerName(e.target.value)}
                required
                className="mt-1 h-8 border-[#d5d7da] text-xs"
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <Label className="text-xs font-medium">Email *</Label>
              <Input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                className="mt-1 h-8 border-[#d5d7da] text-xs"
              />
            </div>
            <div>
              <Label className="text-xs font-medium">Phone</Label>
              <Input
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className="mt-1 h-8 border-[#d5d7da] text-xs"
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <Label className="text-xs font-medium">City</Label>
              <Input
                value={city}
                onChange={(e) => setCity(e.target.value)}
                className="mt-1 h-8 border-[#d5d7da] text-xs"
              />
            </div>
            <div>
              <Label className="text-xs font-medium">PAN (Optional)</Label>
              <Input
                value={pan}
                onChange={(e) => setPan(e.target.value)}
                className="mt-1 h-8 border-[#d5d7da] text-xs uppercase"
              />
            </div>
          </div>
          <div>
            <Label className="text-xs font-medium">Cover Note (Optional)</Label>
            <Textarea
              rows={2}
              value={customNote}
              onChange={(e) => setCustomNote(e.target.value)}
              className="mt-1 border-[#d5d7da] text-xs"
            />
          </div>
          <DialogFooter className="pt-2">
            <Button type="button" variant="outline" onClick={onClose} className="h-8 text-xs">
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={dispatchMutation.isPending}
              className="h-8 bg-[#286cf0] hover:bg-[#1f5ad1] text-white text-xs"
            >
              <Send className="size-3.5 mr-1.5" />
              {dispatchMutation.isPending ? "Dispatching..." : "Dispatch Agreement PDF"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

