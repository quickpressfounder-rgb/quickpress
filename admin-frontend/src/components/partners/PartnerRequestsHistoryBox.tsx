import { useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  ArrowRight,
  Building2,
  Check,
  CheckCircle2,
  ChevronDown,
  Clock,
  ExternalLink,
  Eye,
  FileCheck2,
  History,
  RefreshCw,
  Search,
  X,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";

import { PanelCard } from "../layout/PagePrimitives";
import {
  fetchPartnerRequestsHistory,
  type PartnerApprovalHistoryItem,
} from "../../api/partners";
import { approvePartnerRequest, rejectPartnerRequest } from "../../api/services";
import { PhotoLightboxDialog } from "./PartnerManagementDialogs";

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

const QUICK_REJECT_REASONS = [
  "IFSC code does not match beneficiary bank branch.",
  "Uploaded Cancelled Cheque or PAN photo is blurry or cropped.",
  "Account Holder Name does not match registered Business/Owner name.",
  "GSTIN inactive or invalid on portal.",
];

export function PartnerRequestsHistoryBox({
  partnerIdFilter,
  onSelectPartner,
}: {
  partnerIdFilter?: string | undefined;
  onSelectPartner?: ((partnerId: string) => void) | undefined;
}) {
  const queryClient = useQueryClient();
  const [statusFilter, setStatusFilter] = useState<"all" | "pending" | "approved" | "rejected">(
    "all"
  );
  const [sourceFilter, setSourceFilter] = useState<"all" | "change_request" | "admin_audit">(
    "all"
  );
  const [searchQuery, setSearchQuery] = useState("");
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [rejectingItem, setRejectingItem] = useState<PartnerApprovalHistoryItem | null>(null);
  const [rejectReason, setRejectReason] = useState("");
  const [lightbox, setLightbox] = useState<{ src: string; title: string } | null>(null);

  const historyQuery = useQuery({
    queryKey: ["admin", "partners", "requests-history", partnerIdFilter || "all"],
    queryFn: () =>
      fetchPartnerRequestsHistory({
        status: "all",
        ...(partnerIdFilter ? { partnerId: partnerIdFilter } : {}),
      }),
    refetchInterval: 20000,
    staleTime: 10000,
  });

  const invalidateAll = () => {
    void queryClient.invalidateQueries({ queryKey: ["admin", "partners"] });
    void queryClient.invalidateQueries({ queryKey: ["admin", "partner-approvals"] });
  };

  const approveMutation = useMutation({
    mutationFn: (requestId: string) => approvePartnerRequest(requestId),
    onSuccess: () => {
      toast.success("Partner change request approved & synced live!");
      invalidateAll();
    },
    onError: (err: any) => {
      toast.error(err?.message || "Failed to approve request.");
    },
  });

  const rejectMutation = useMutation({
    mutationFn: ({ id, reason }: { id: string; reason: string }) =>
      rejectPartnerRequest(id, reason),
    onSuccess: () => {
      toast.success("Partner change request rejected.");
      setRejectingItem(null);
      setRejectReason("");
      invalidateAll();
    },
    onError: (err: any) => {
      toast.error(err?.message || "Failed to reject request.");
    },
  });

  const rawItems = historyQuery.data?.items || [];
  const counts = historyQuery.data?.counts || {
    total: rawItems.length,
    pending: rawItems.filter((i) => i.status === "pending").length,
    approved: rawItems.filter((i) => i.status === "approved").length,
    rejected: rawItems.filter((i) => i.status === "rejected").length,
  };

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return rawItems.filter((it) => {
      if (statusFilter !== "all" && it.status !== statusFilter) return false;
      if (sourceFilter !== "all" && it.source !== sourceFilter) return false;
      if (q) {
        const hay = `${it.id} ${it.partnerId} ${it.businessName} ${it.label} ${it.summary} ${it.reviewedBy}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [rawItems, statusFilter, sourceFilter, searchQuery]);

  return (
    <div className="space-y-4">
      <PanelCard
        title="Partner Requests & Complete Approval History"
        description="Review pending Bank/KYC/PAN/Profile/Service requests AND audit every Store Approval, Reject, Suspend, Block & field diff approved over time"
        icon={<History className="size-4" />}
        actions={
          <button
            type="button"
            onClick={() => void historyQuery.refetch()}
            className="inline-flex items-center gap-1.5 h-8 rounded-xl border border-border bg-background px-3 text-xs font-bold text-foreground hover:bg-accent cursor-pointer"
          >
            <RefreshCw className={`size-3.5 ${historyQuery.isFetching ? "animate-spin" : ""}`} />
            <span>Refresh</span>
          </button>
        }
      >
        <div className="space-y-4">
          {/* Status Summary Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {[
              { key: "pending", label: "Pending Review", count: counts.pending, icon: Clock },
              { key: "approved", label: "Approved History", count: counts.approved, icon: CheckCircle2 },
              { key: "rejected", label: "Rejected / Action", count: counts.rejected, icon: XCircle },
              { key: "all", label: "All Logged Events", count: counts.total, icon: FileCheck2 },
            ].map((tile) => {
              const Icon = tile.icon;
              const active = statusFilter === tile.key;
              return (
                <button
                  key={tile.key}
                  type="button"
                  onClick={() => setStatusFilter(tile.key as any)}
                  className={`text-left rounded-xl border p-3.5 transition-all cursor-pointer ${
                    active
                      ? "border-primary bg-accent/40 shadow-2xs"
                      : "border-border bg-card hover:border-primary/40"
                  }`}
                >
                  <div className="flex items-center justify-between text-[11px] font-bold uppercase text-muted-foreground">
                    <span>{tile.label}</span>
                    <Icon className={`size-3.5 ${active ? "text-primary" : ""}`} />
                  </div>
                  <p className="mt-1 text-2xl font-black tabular-nums text-foreground">
                    {tile.count}
                  </p>
                </button>
              );
            })}
          </div>

          {/* Search & Source Filters */}
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="relative flex-1 min-w-[220px]">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 size-3.5 text-muted-foreground" />
              <input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search request ID, store, reviewer, IFSC, PAN, field changed..."
                className="h-9 w-full rounded-xl border border-input bg-card pl-8 pr-7 text-xs font-semibold text-foreground placeholder:text-muted-foreground focus:outline-none"
              />
              {searchQuery ? (
                <button
                  type="button"
                  onClick={() => setSearchQuery("")}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground cursor-pointer"
                >
                  <X className="size-3.5" />
                </button>
              ) : null}
            </div>

            <div className="flex items-center gap-1.5 rounded-xl border border-input bg-card p-1">
              {[
                { key: "all", label: "All Events" },
                { key: "change_request", label: "Partner Requests" },
                { key: "admin_audit", label: "Onboarding & Store Audits" },
              ].map((src) => (
                <button
                  key={src.key}
                  type="button"
                  onClick={() => setSourceFilter(src.key as any)}
                  className={`rounded-lg px-2.5 py-1 text-xs font-bold transition-colors cursor-pointer ${
                    sourceFilter === src.key
                      ? "bg-primary text-primary-foreground"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {src.label}
                </button>
              ))}
            </div>
          </div>

          {/* Items Feed */}
          {historyQuery.isLoading ? (
            <div className="py-12 text-center text-xs font-bold text-muted-foreground">
              Loading partner request &amp; approval audit log...
            </div>
          ) : filteredItems.length === 0 ? (
            <div className="py-12 text-center rounded-xl border border-dashed border-border bg-card text-xs font-medium text-muted-foreground">
              No partner requests or approval events match your active filters.
            </div>
          ) : (
            <div className="space-y-3">
              {filteredItems.map((item) => {
                const isPending = item.source === "change_request" && item.status === "pending";
                const isExpanded = expandedId === item.id || isPending;
                const changes = item.requestedChanges || {};
                const prev = item.previousValues || {};
                const docPhotos = (
                  [
                    { key: "chequePhoto", label: "Cancelled Cheque" },
                    { key: "panCard", label: "PAN Card" },
                    { key: "aadhaarFront", label: "Aadhaar Front" },
                    { key: "aadhaarBack", label: "Aadhaar Back" },
                  ] as const
                ).filter((d) => Boolean(changes[d.key]));

                const fieldEntries = Object.entries(changes).filter(
                  ([k]) =>
                    !["chequePhoto", "panCard", "aadhaarFront", "aadhaarBack"].includes(k)
                );

                return (
                  <div
                    key={`${item.source}-${item.id}`}
                    className={`rounded-2xl border overflow-hidden transition-all ${
                      isPending
                        ? "border-amber-500/45 bg-card"
                        : "border-border bg-card"
                    }`}
                  >
                    <div className="p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-black text-foreground">
                            {item.businessName}
                          </span>
                          <span className="rounded-md border border-border bg-background px-2 py-0.5 text-[10px] font-bold text-foreground">
                            {item.label}
                          </span>
                          <span
                            className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10px] font-black uppercase ${
                              item.status === "approved"
                                ? "border-primary/40 bg-background text-primary"
                                : item.status === "rejected"
                                ? "border-destructive/40 bg-destructive/10 text-destructive"
                                : "border-amber-500/40 bg-background text-amber-700"
                            }`}
                          >
                            {item.status === "approved" ? (
                              <Check className="size-3" />
                            ) : item.status === "rejected" ? (
                              <X className="size-3" />
                            ) : (
                              <Clock className="size-3" />
                            )}
                            <span>{item.status}</span>
                          </span>
                        </div>

                        <p className="text-xs font-semibold text-foreground/90">{item.summary}</p>

                        <div className="flex flex-wrap items-center gap-2.5 text-[11px] font-medium text-muted-foreground">
                          <span className="font-mono font-bold">{item.id}</span>
                          <span>•</span>
                          <span className="font-mono">{item.partnerId}</span>
                          <span>•</span>
                          <span>{formatTimestamp(item.timestamp)}</span>
                          {item.reviewedBy ? (
                            <>
                              <span>•</span>
                              <span>
                                By <strong className="text-foreground">{item.reviewedBy}</strong>
                              </span>
                            </>
                          ) : null}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        {!partnerIdFilter && item.partnerId ? (
                          onSelectPartner ? (
                            <button
                              type="button"
                              onClick={() => onSelectPartner(item.partnerId)}
                              className="inline-flex items-center gap-1 h-8 rounded-xl border border-border bg-background px-2.5 text-xs font-bold text-foreground hover:bg-accent cursor-pointer"
                            >
                              <Building2 className="size-3.5 text-primary" />
                              <span>Store 360°</span>
                            </button>
                          ) : (
                            <Link
                              to="/partners/$partnerId"
                              params={{ partnerId: item.partnerId }}
                              className="inline-flex items-center gap-1 h-8 rounded-xl border border-border bg-background px-2.5 text-xs font-bold text-foreground hover:bg-accent"
                            >
                              <Building2 className="size-3.5 text-primary" />
                              <span>Store 360°</span>
                              <ExternalLink className="size-3" />
                            </Link>
                          )
                        ) : null}

                        {isPending ? (
                          <>
                            <button
                              type="button"
                              disabled={rejectMutation.isPending || approveMutation.isPending}
                              onClick={() => {
                                setRejectingItem(item);
                                setRejectReason("");
                              }}
                              className="inline-flex items-center gap-1 h-8 rounded-xl border border-destructive/40 bg-background px-3 text-xs font-bold text-destructive hover:bg-destructive/10 cursor-pointer"
                            >
                              <XCircle className="size-3.5" />
                              <span>Reject</span>
                            </button>
                            <button
                              type="button"
                              disabled={approveMutation.isPending || rejectMutation.isPending}
                              onClick={() => approveMutation.mutate(item.id)}
                              className="inline-flex items-center gap-1 h-8 rounded-xl bg-primary px-3 text-xs font-bold text-primary-foreground hover:opacity-95 cursor-pointer"
                            >
                              <CheckCircle2 className="size-3.5" />
                              <span>Approve &amp; Update Live</span>
                            </button>
                          </>
                        ) : (fieldEntries.length > 0 || docPhotos.length > 0 || item.rejectionReason) ? (
                          <button
                            type="button"
                            onClick={() => setExpandedId(expandedId === item.id ? null : item.id)}
                            className="inline-flex items-center gap-1 h-8 rounded-xl border border-border bg-background px-2.5 text-xs font-bold text-muted-foreground hover:text-foreground cursor-pointer"
                          >
                            <span>{isExpanded ? "Hide Diff" : "View Diff"}</span>
                            <ChevronDown
                              className={`size-3.5 transition-transform ${
                                isExpanded ? "rotate-180" : ""
                              }`}
                            />
                          </button>
                        ) : null}
                      </div>
                    </div>

                    {isExpanded && (fieldEntries.length > 0 || docPhotos.length > 0 || item.rejectionReason || item.reason) ? (
                      <div className="border-t border-border bg-background px-4 py-3.5 space-y-3">
                        {item.rejectionReason ? (
                          <div className="flex items-start gap-2 rounded-xl border border-destructive/35 bg-destructive/10 px-3 py-2 text-xs text-destructive font-semibold">
                            <AlertCircle className="size-4 shrink-0 mt-0.5" />
                            <span>Rejection Reason: {item.rejectionReason}</span>
                          </div>
                        ) : null}

                        {item.reason && item.source === "change_request" ? (
                          <p className="text-xs font-medium text-muted-foreground">
                            Partner Note: <strong className="text-foreground">"{item.reason}"</strong>
                          </p>
                        ) : null}

                        {fieldEntries.length > 0 ? (
                          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                            {fieldEntries.map(([k, val]) => {
                              const prevVal = prev[k];
                              return (
                                <div
                                  key={k}
                                  className="rounded-xl border border-border bg-card p-3 space-y-1"
                                >
                                  <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                                    {k.replace(/([A-Z])/g, " $1")}
                                  </p>
                                  <div className="flex items-center gap-1.5 text-xs font-bold text-foreground flex-wrap">
                                    {prevVal !== undefined && prevVal !== null && String(prevVal) !== String(val) ? (
                                      <>
                                        <span className="text-muted-foreground line-through">
                                          {String(prevVal)}
                                        </span>
                                        <ArrowRight className="size-3 text-primary" />
                                      </>
                                    ) : null}
                                    <span className="text-primary break-all">
                                      {typeof val === "object" ? JSON.stringify(val) : String(val ?? "—")}
                                    </span>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        ) : null}

                        {docPhotos.length > 0 ? (
                          <div className="flex flex-wrap gap-2.5 pt-1">
                            {docPhotos.map((dp) => (
                              <button
                                key={dp.key}
                                type="button"
                                onClick={() =>
                                  setLightbox({ src: String(changes[dp.key]), title: dp.label })
                                }
                                className="flex items-center gap-2 rounded-xl border border-border bg-card p-2 hover:border-primary/45 cursor-pointer"
                              >
                                <img
                                  src={String(changes[dp.key])}
                                  alt={dp.label}
                                  className="size-10 rounded-lg object-cover border border-border"
                                />
                                <div className="text-left">
                                  <p className="text-xs font-bold text-foreground">{dp.label}</p>
                                  <p className="text-[10px] font-semibold text-primary inline-flex items-center gap-1">
                                    <Eye className="size-3" />
                                    Inspect Photo
                                  </p>
                                </div>
                              </button>
                            ))}
                          </div>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </PanelCard>

      {/* Reject Dialog */}
      {rejectingItem ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4">
          <div className="w-full max-w-md rounded-2xl border border-border bg-background p-5 space-y-4 shadow-xl">
            <div className="flex items-start justify-between">
              <div>
                <h3 className="text-sm font-black text-destructive flex items-center gap-1.5">
                  <XCircle className="size-4" />
                  <span>Reject Partner Change Request</span>
                </h3>
                <p className="text-[11px] font-medium text-muted-foreground mt-0.5">
                  {rejectingItem.businessName} · {rejectingItem.label}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setRejectingItem(null)}
                className="rounded-lg border border-border p-1 text-muted-foreground hover:text-foreground cursor-pointer"
              >
                <X className="size-4" />
              </button>
            </div>

            <div className="space-y-1.5">
              {QUICK_REJECT_REASONS.map((qr) => (
                <button
                  key={qr}
                  type="button"
                  onClick={() => setRejectReason(qr)}
                  className={`w-full text-left rounded-xl border px-3 py-2 text-xs font-semibold cursor-pointer ${
                    rejectReason === qr
                      ? "border-destructive bg-destructive/10 text-destructive"
                      : "border-border bg-card text-foreground hover:bg-accent"
                  }`}
                >
                  {qr}
                </button>
              ))}
            </div>

            <textarea
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              rows={3}
              placeholder="Enter detailed rejection feedback..."
              className="w-full rounded-xl border border-input bg-card p-3 text-xs font-semibold text-foreground focus:outline-none"
            />

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRejectingItem(null)}
                className="h-9 rounded-xl border border-border bg-card px-4 text-xs font-bold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!rejectReason.trim() || rejectMutation.isPending}
                onClick={() =>
                  rejectMutation.mutate({ id: rejectingItem.id, reason: rejectReason.trim() })
                }
                className="h-9 rounded-xl bg-destructive px-4 text-xs font-bold text-destructive-foreground hover:opacity-95 disabled:opacity-50 cursor-pointer"
              >
                Confirm Rejection
              </button>
            </div>
          </div>
        </div>
      ) : null}

      <PhotoLightboxDialog image={lightbox} onClose={() => setLightbox(null)} />
    </div>
  );
}

