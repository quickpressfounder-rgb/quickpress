import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CheckCircle2,
  Clock,
  ExternalLink,
  Search,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";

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
import { PanelCard } from "../layout/PagePrimitives";
import { StatusPill } from "../AdminUI";
import {
  decideRiderChangeRequest,
  fetchRiderRequestsHistory,
  setRiderStatus,
  type RiderApprovalHistoryItem,
} from "../../api/riders";

export function RiderRequestsHistoryBox({
  scopedRiderId,
  onOpenRider,
}: {
  scopedRiderId?: string;
  onOpenRider?: (riderId: string) => void;
}) {
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<"all" | "pending" | "change_requests" | "approved" | "rejected">("all");
  const [fleet, setFleet] = useState<"all" | "quickpress_fleet" | "partner_own_fleet">("all");
  const [q, setQ] = useState("");
  const [rejectTarget, setRejectTarget] = useState<RiderApprovalHistoryItem | null>(null);
  const [rejectReason, setRejectReason] = useState("");

  const query = useQuery({
    queryKey: ["admin", "riders", "requests-history", scopedRiderId || "all", tab, fleet, q],
    queryFn: () =>
      fetchRiderRequestsHistory({
        status: tab,
        fleet,
        ...(scopedRiderId ? { riderId: scopedRiderId } : {}),
        ...(q.trim() ? { q: q.trim() } : {}),
      }),
    staleTime: 15000,
  });

  const invalidateAll = () => {
    void queryClient.invalidateQueries({ queryKey: ["admin", "riders"] });
  };

  const approveMutation = useMutation({
    mutationFn: async (item: RiderApprovalHistoryItem) => {
      if (item.isPendingChangeRequest) {
        return decideRiderChangeRequest(item.rawRiderId || item.riderId, "approve");
      }
      return setRiderStatus(item.rawRiderId || item.riderId, "approve");
    },
    onSuccess: () => {
      toast.success("Rider request approved cleanly!");
      invalidateAll();
    },
    onError: () => toast.error("Failed to approve request."),
  });

  const rejectMutation = useMutation({
    mutationFn: async ({ item, reason }: { item: RiderApprovalHistoryItem; reason: string }) => {
      if (item.isPendingChangeRequest) {
        return decideRiderChangeRequest(item.rawRiderId || item.riderId, "reject", reason);
      }
      return setRiderStatus(item.rawRiderId || item.riderId, "reject", reason);
    },
    onSuccess: () => {
      toast.success("Request rejected with reason logged.");
      setRejectTarget(null);
      setRejectReason("");
      invalidateAll();
    },
    onError: () => toast.error("Failed to reject request."),
  });

  const counts = query.data?.counts || {
    total: 0,
    pending: 0,
    approved: 0,
    rejected: 0,
    ownFleetCount: 0,
    captainCount: 0,
  };
  const items = query.data?.items || [];

  return (
    <>
      <PanelCard
        title="Rider Approvals, Change Requests & Audit History"
        description="Persistent log of KYC onboarding, locked vehicle/bank changes, Own-Fleet additions & Admin decisions"
        icon={<Clock className="size-4 text-[#286cf0]" />}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={fleet}
              onChange={(e) => setFleet(e.target.value as typeof fleet)}
              className="h-8 rounded-lg border border-[#d5d7da] bg-white px-2.5 text-xs font-medium text-[#171717]"
            >
              <option value="all">All Fleets ({counts.total})</option>
              <option value="quickpress_fleet">QuickPress Captains ({counts.captainCount})</option>
              <option value="partner_own_fleet">Own-Fleet Riders ({counts.ownFleetCount})</option>
            </select>
            <div className="relative w-56">
              <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-[#717680]" />
              <input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Search request or rider..."
                className="h-8 w-full rounded-lg border border-[#d5d7da] bg-white pl-8 pr-3 text-xs text-[#171717]"
              />
            </div>
          </div>
        }
      >
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { k: "all", lbl: `All (${counts.total})` },
                { k: "pending", lbl: `Pending (${counts.pending})` },
                { k: "change_requests", lbl: "Change Requests" },
                { k: "approved", lbl: `Approved (${counts.approved})` },
                { k: "rejected", lbl: `Rejected (${counts.rejected})` },
              ] as const
            ).map((t) => (
              <button
                key={t.k}
                type="button"
                onClick={() => setTab(t.k)}
                className={`h-8 rounded-lg border px-3 text-xs font-medium transition-colors cursor-pointer ${
                  tab === t.k
                    ? "border-[#286cf0] bg-[#286cf0] text-white"
                    : "border-[#e5e5e5] bg-white text-[#717680] hover:text-[#171717]"
                }`}
              >
                {t.lbl}
              </button>
            ))}
          </div>

          <div className="overflow-x-auto rounded-lg border border-[#e5e5e5]">
            <table className="table-default">
              <thead>
                <tr>
                  <th>Rider &amp; Fleet</th>
                  <th>Request Type</th>
                  <th>Changes / Reason</th>
                  <th>Reviewed By</th>
                  <th>Date</th>
                  <th>Status</th>
                  <th className="text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {items.map((item) => {
                  const changesEntries = Object.entries(item.requestedChanges || {});
                  return (
                    <tr key={item.id}>
                      <td>
                        <p className="font-semibold text-[#171717] text-xs">{item.name}</p>
                        <p className="text-[11px] text-[#717680]">
                          <span className="font-mono">{item.riderId}</span> ·{" "}
                          {item.riderType === "partner_own_fleet"
                            ? `Own-Fleet (${item.employerPartnerName || "Store"})`
                            : "QuickPress Captain"}
                        </p>
                      </td>
                      <td className="text-xs font-medium text-[#171717]">{item.label}</td>
                      <td className="text-xs max-w-xs">
                        {changesEntries.length > 0 ? (
                          <div className="space-y-0.5">
                            {changesEntries.slice(0, 3).map(([k, v]) => (
                              <p key={k} className="text-[11px]">
                                <span className="text-[#717680]">{k}:</span>{" "}
                                {item.previousValues?.[k] ? (
                                  <span className="line-through text-[#717680] mr-1">
                                    {String(item.previousValues[k])}
                                  </span>
                                ) : null}
                                <strong className="text-[#171717]">{String(v)}</strong>
                              </p>
                            ))}
                          </div>
                        ) : (
                          <span className="text-[#717680]">{item.summary || item.reason || "—"}</span>
                        )}
                        {item.rejectionReason ? (
                          <p className="text-[11px] text-[#eb4137] mt-0.5">{item.rejectionReason}</p>
                        ) : null}
                      </td>
                      <td className="text-xs text-[#717680]">{item.reviewedBy || "—"}</td>
                      <td className="text-xs text-[#717680] tabular-nums">
                        {(item.timestamp || "").slice(0, 16).replace("T", " ")}
                      </td>
                      <td>
                        <StatusPill value={item.status} />
                      </td>
                      <td className="text-right">
                        <div className="inline-flex items-center gap-1">
                          {item.status === "pending" ? (
                            <>
                              <Button
                                size="sm"
                                disabled={approveMutation.isPending}
                                onClick={() => approveMutation.mutate(item)}
                                className="h-7 rounded-md bg-[#00a85b] hover:bg-[#008f4d] text-white text-[11px] font-medium"
                              >
                                <CheckCircle2 className="size-3 mr-1" /> Approve
                              </Button>
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => {
                                  setRejectTarget(item);
                                  setRejectReason("");
                                }}
                                className="h-7 rounded-md border-[#eb4137]/30 bg-white text-[#eb4137] text-[11px] font-medium"
                              >
                                <XCircle className="size-3 mr-1" /> Reject
                              </Button>
                            </>
                          ) : null}
                          {onOpenRider ? (
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => onOpenRider(item.rawRiderId || item.riderId)}
                              className="h-7 rounded-md border-[#d5d7da] bg-white text-[11px] font-medium text-[#171717]"
                            >
                              360° <ExternalLink className="size-3 ml-1" />
                            </Button>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {items.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-10 text-center text-xs text-[#717680]">
                      No rider requests or history logs match this filter.
                    </td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </div>
        </div>
      </PanelCard>

      <Dialog open={Boolean(rejectTarget)} onOpenChange={(o) => !o && setRejectTarget(null)}>
        <DialogContent className="max-w-md bg-white text-[#171717] border-[#e5e5e5]">
          <DialogHeader>
            <DialogTitle className="text-sm font-semibold text-[#eb4137]">
              Reject Rider Request
            </DialogTitle>
            <DialogDescription className="text-xs text-[#717680]">
              Enter clear feedback for {rejectTarget?.name}.
            </DialogDescription>
          </DialogHeader>
          <Input
            value={rejectReason}
            onChange={(e) => setRejectReason(e.target.value)}
            placeholder="Reason for rejection..."
            className="h-9 text-xs"
          />
          <DialogFooter>
            <Button size="sm" variant="outline" onClick={() => setRejectTarget(null)}>
              Cancel
            </Button>
            <Button
              size="sm"
              disabled={!rejectReason.trim() || rejectMutation.isPending}
              onClick={() => rejectTarget && rejectMutation.mutate({ item: rejectTarget, reason: rejectReason.trim() })}
              className="bg-[#eb4137] text-white"
            >
              Reject Request
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

