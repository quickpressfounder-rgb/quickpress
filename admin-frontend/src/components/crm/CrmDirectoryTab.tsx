import { useState } from "react";
import {
  AlertCircle,
  Award,
  Building2,
  CheckSquare,
  Clock,
  Copy,
  FileSpreadsheet,
  Layers,
  LayoutGrid,
  Mail,
  MapPin,
  Phone,
  RefreshCw,
  Search,
  Send,
  ShieldCheck,
  Square,
  Star,
  Table as TableIcon,
  Tag,
  Truck,
  Users,
  X,
} from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/shared/ui/button";
import { Input } from "@/shared/ui/input";
import { Textarea } from "@/shared/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/shared/ui/dialog";
import {
  performCrmBulkAction,
  type CrmEntityType,
  type CrmFilters,
  type CrmSearchResult,
} from "../../api/crm";
import { exportCsvData } from "../../lib/crm-pdf-export";

const COHORT_OPTIONS = [
  { id: "all", label: "All Records", icon: Users },
  { id: "champions", label: "VIP & Champions", icon: Star },
  { id: "loyal", label: "Frequent (3+ Orders)", icon: Award },
  { id: "churn_risk", label: "At-Risk / Churn", icon: AlertCircle },
  { id: "zero_orders", label: "Zero Orders", icon: Clock },
  { id: "pending_kyc", label: "Pending KYC", icon: ShieldCheck },
  { id: "own_fleet", label: "Own-Fleet Stores", icon: Truck },
  { id: "collab", label: "Collab & Chains", icon: Building2 },
  { id: "suspended", label: "Suspended / Blocked", icon: ShieldCheck },
];

export function CrmDirectoryTab({
  filters,
  items,
  total,
  isLoading,
  onChangeFilters,
  onRefresh,
  onOpenDossier,
}: {
  filters: CrmFilters;
  items: CrmSearchResult[];
  total: number;
  isLoading: boolean;
  onChangeFilters: (next: CrmFilters) => void;
  onRefresh: () => void;
  onOpenDossier: (entityType: CrmEntityType, id: string) => void;
}) {
  const [viewMode, setViewMode] = useState<"table" | "cards">("table");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  const [bulkMode, setBulkMode] = useState<null | "notify" | "whatsapp" | "tag" | "status">(null);
  const [bulkTitle, setBulkTitle] = useState("Important Update from QuickPress");
  const [bulkMessage, setBulkMessage] = useState("");
  const [bulkCoupon, setBulkCoupon] = useState("");
  const [bulkTag, setBulkTag] = useState("");
  const [bulkStatus, setBulkStatus] = useState("active");
  const [bulkReason, setBulkReason] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const toggleSelect = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const toggleSelectAll = () => {
    if (selectedIds.length === items.length && items.length > 0) {
      setSelectedIds([]);
    } else {
      setSelectedIds(items.map((i) => i.id));
    }
  };

  const resolveBulkEntityType = () => {
    if (filters.entityType !== "all") return filters.entityType;
    const selectedSet = new Set(items.filter((i) => selectedIds.includes(i.id)).map((i) => i.entityType));
    return selectedSet.size === 1 ? Array.from(selectedSet)[0]! : "customer";
  };

  const handleBulkSubmit = async () => {
    if (!bulkMode) return;
    setSubmitting(true);
    try {
      const targetEntity = resolveBulkEntityType();
      if (bulkMode === "notify" || bulkMode === "whatsapp") {
        if (!bulkMessage.trim()) {
          toast.error("Message body is required.");
          setSubmitting(false);
          return;
        }
        await performCrmBulkAction({
          action: "notify",
          entityType: targetEntity,
          ids: selectedIds,
          payload: {
            channel: bulkMode === "whatsapp" ? "whatsapp" : "push",
            title: bulkTitle.trim() || "QuickPress Update",
            message: bulkMessage.trim(),
            ...(bulkCoupon.trim() ? { couponCode: bulkCoupon.trim().toUpperCase() } : {}),
          },
        });
        toast.success(`${bulkMode === "whatsapp" ? "WhatsApp" : "Push"} broadcast queued for ${selectedIds.length} profiles.`);
      } else if (bulkMode === "tag") {
        if (!bulkTag.trim()) {
          toast.error("Tag name is required.");
          setSubmitting(false);
          return;
        }
        await performCrmBulkAction({
          action: "tag",
          entityType: targetEntity,
          ids: selectedIds,
          payload: { tag: bulkTag.trim() },
        });
        toast.success(`Tag '${bulkTag.trim()}' added to ${selectedIds.length} profiles.`);
        onRefresh();
      } else if (bulkMode === "status") {
        await performCrmBulkAction({
          action: "status",
          entityType: targetEntity,
          ids: selectedIds,
          payload: { status: bulkStatus, reason: bulkReason.trim() || "Bulk governance action via CRM" },
        });
        toast.success(`Updated status to '${bulkStatus}' across ${selectedIds.length} profiles.`);
        onRefresh();
      }
      setBulkMode(null);
      setBulkMessage("");
      setBulkTag("");
      setBulkReason("");
      setSelectedIds([]);
    } catch (err: any) {
      toast.error(err?.message || "Bulk action failed.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Entity Switcher + Cohort Pills + View Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          {[
            { id: "all", label: "All Entities", icon: Layers },
            { id: "customer", label: "Customers", icon: Users },
            { id: "partner", label: "Partner Stores", icon: Building2 },
            { id: "rider", label: "Captains", icon: Truck },
          ].map((e) => {
            const Icon = e.icon;
            const active = filters.entityType === e.id;
            return (
              <button
                key={e.id}
                type="button"
                onClick={() => onChangeFilters({ ...filters, entityType: e.id as any })}
                className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold whitespace-nowrap cursor-pointer ${
                  active
                    ? "bg-primary text-primary-foreground border-primary"
                    : "bg-card text-foreground border-border hover:bg-accent"
                }`}
              >
                <Icon className="size-3.5" />
                <span>{e.label}</span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-1 rounded-xl border border-border bg-card p-0.5">
          <button
            type="button"
            onClick={() => setViewMode("table")}
            className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-bold cursor-pointer ${
              viewMode === "table"
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <TableIcon className="size-3.5" />
            Table
          </button>
          <button
            type="button"
            onClick={() => setViewMode("cards")}
            className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-bold cursor-pointer ${
              viewMode === "cards"
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <LayoutGrid className="size-3.5" />
            Cards
          </button>
        </div>
      </div>

      {/* Cohorts Strip */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
        {COHORT_OPTIONS.map((c) => {
          const Icon = c.icon;
          const active = filters.cohort === c.id;
          return (
            <button
              key={c.id}
              type="button"
              onClick={() => onChangeFilters({ ...filters, cohort: c.id })}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1 text-xs font-bold whitespace-nowrap cursor-pointer ${
                active
                  ? "bg-accent text-accent-foreground border-primary"
                  : "bg-background text-muted-foreground border-border hover:text-foreground"
              }`}
            >
              <Icon className="size-3.5" />
              <span>{c.label}</span>
            </button>
          );
        })}
      </div>

      {/* Toolbar Count + Select All + Refresh */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
        <div className="flex items-center gap-3">
          <span>
            Showing <strong className="text-foreground">{items.length}</strong> of{" "}
            <strong className="text-foreground">{total}</strong> verified profiles
          </span>
          {items.length > 0 && (
            <button
              type="button"
              onClick={toggleSelectAll}
              className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-card px-2.5 py-1 text-[11px] font-bold text-foreground hover:bg-accent cursor-pointer"
            >
              {selectedIds.length === items.length ? (
                <>
                  <CheckSquare className="size-3.5 text-primary" /> Deselect All
                </>
              ) : (
                <>
                  <Square className="size-3.5" /> Select All ({items.length})
                </>
              )}
            </button>
          )}
        </div>
        <Button variant="outline" size="sm" onClick={onRefresh} className="h-7 text-xs font-bold">
          <RefreshCw className="size-3 mr-1" /> Refresh Directory
        </Button>
      </div>

      {/* Content */}
      {isLoading ? (
        <div className="rounded-2xl border border-border bg-card p-12 text-center text-xs font-semibold text-muted-foreground">
          Querying live CRM records from database...
        </div>
      ) : items.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border bg-card p-12 text-center space-y-2">
          <Search className="size-7 mx-auto text-muted-foreground" />
          <p className="text-sm font-black text-foreground">No profiles match active filters</p>
          <p className="text-xs text-muted-foreground">Try clearing the cohort, track, or territory filter.</p>
        </div>
      ) : viewMode === "table" ? (
        <div className="rounded-2xl border border-border bg-background overflow-hidden shadow-2xs">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-border bg-card text-muted-foreground font-bold uppercase text-[10px]">
                <tr>
                  <th className="py-3 px-3.5 w-10 text-center">
                    <Square className="size-3.5 mx-auto" />
                  </th>
                  <th className="py-3 px-4">Entity Profile</th>
                  <th className="py-3 px-3">Role</th>
                  <th className="py-3 px-3">Contact</th>
                  <th className="py-3 px-3">Territory</th>
                  <th className="py-3 px-3">Volume</th>
                  <th className="py-3 px-3">Financial Metric</th>
                  <th className="py-3 px-3">Status</th>
                  <th className="py-3 px-4 text-right">360° Dossier</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                {items.map((item) => {
                  const selected = selectedIds.includes(item.id);
                  const Icon =
                    item.entityType === "customer"
                      ? Users
                      : item.entityType === "rider"
                      ? Truck
                      : Building2;
                  return (
                    <tr
                      key={`${item.entityType}-${item.id}`}
                      onClick={() => onOpenDossier(item.entityType, item.id)}
                      className={`hover:bg-card transition-colors cursor-pointer ${
                        selected ? "bg-accent/50" : ""
                      }`}
                    >
                      <td className="py-3 px-3.5 text-center" onClick={(e) => toggleSelect(item.id, e)}>
                        {selected ? (
                          <CheckSquare className="size-4 text-primary mx-auto" />
                        ) : (
                          <Square className="size-4 text-muted-foreground mx-auto" />
                        )}
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-3">
                          <div className="flex size-8 items-center justify-center rounded-xl bg-primary text-primary-foreground font-black text-xs shrink-0">
                            {item.avatar}
                          </div>
                          <div className="min-w-0">
                            <p className="font-bold text-foreground truncate">{item.name}</p>
                            <div className="flex items-center gap-1.5 text-[10px] font-mono text-muted-foreground">
                              <span>#{item.id}</span>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  navigator.clipboard.writeText(item.id);
                                  toast.success("ID copied");
                                }}
                                className="hover:text-foreground cursor-pointer"
                              >
                                <Copy className="size-2.5" />
                              </button>
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="py-3 px-3">
                        <span className="inline-flex items-center gap-1 rounded-lg border border-border bg-card px-2 py-0.5 text-[10px] font-bold uppercase text-foreground">
                          <Icon className="size-3 text-primary" />
                          {item.entityType}
                        </span>
                      </td>
                      <td className="py-3 px-3">
                        <p className="font-semibold text-foreground flex items-center gap-1">
                          <Phone className="size-3 text-muted-foreground" /> {item.phone}
                        </p>
                        {item.email && item.email !== "—" && (
                          <p className="text-[10px] text-muted-foreground truncate max-w-[160px]">{item.email}</p>
                        )}
                      </td>
                      <td className="py-3 px-3">
                        <p className="font-semibold text-foreground">{item.city}</p>
                        <p className="text-[10px] font-mono text-muted-foreground">PIN: {item.pincode || "—"}</p>
                      </td>
                      <td className="py-3 px-3 font-bold text-foreground">{item.primaryMetric.value}</td>
                      <td className="py-3 px-3 font-bold text-foreground">{item.secondaryMetric.value}</td>
                      <td className="py-3 px-3">
                        <span
                          className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[10px] font-bold ${
                            item.statusColor === "rose"
                              ? "border-destructive/30 bg-destructive/10 text-destructive"
                              : item.statusColor === "emerald"
                              ? "border-primary/30 bg-accent text-accent-foreground"
                              : "border-border bg-card text-muted-foreground"
                          }`}
                        >
                          {item.status}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={(e) => {
                            e.stopPropagation();
                            onOpenDossier(item.entityType, item.id);
                          }}
                          className="h-7 text-xs font-bold"
                        >
                          360° →
                        </Button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
          {items.map((item) => {
            const Icon =
              item.entityType === "customer"
                ? Users
                : item.entityType === "rider"
                ? Truck
                : Building2;
            const selected = selectedIds.includes(item.id);
            return (
              <div
                key={`${item.entityType}-${item.id}`}
                onClick={() => onOpenDossier(item.entityType, item.id)}
                className={`rounded-2xl border bg-background p-4 shadow-2xs transition-colors hover:border-primary/50 cursor-pointer flex flex-col justify-between ${
                  selected ? "border-primary ring-2 ring-primary/15" : "border-border"
                }`}
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <button
                        type="button"
                        onClick={(e) => toggleSelect(item.id, e)}
                        className="p-1 text-muted-foreground hover:text-foreground cursor-pointer"
                      >
                        {selected ? <CheckSquare className="size-4 text-primary" /> : <Square className="size-4" />}
                      </button>
                      <div className="flex size-10 items-center justify-center rounded-xl bg-primary text-primary-foreground font-black text-xs shrink-0">
                        {item.avatar}
                      </div>
                      <div className="min-w-0">
                        <h3 className="text-sm font-black text-foreground truncate">{item.name}</h3>
                        <p className="text-[10px] font-mono text-muted-foreground truncate">#{item.id}</p>
                      </div>
                    </div>
                    <span className="inline-flex items-center gap-1 rounded-lg border border-border bg-card px-2 py-0.5 text-[10px] font-bold uppercase text-foreground">
                      <Icon className="size-3 text-primary" />
                      {item.entityType}
                    </span>
                  </div>

                  <div className="mt-3 space-y-1 border-t border-border/60 pt-2.5 text-[11px] text-muted-foreground">
                    <p className="font-semibold text-foreground flex items-center gap-1.5">
                      <Phone className="size-3" /> {item.phone}
                    </p>
                    <p className="flex items-center gap-1.5 truncate">
                      <Mail className="size-3" /> {item.email}
                    </p>
                    <p className="flex items-center gap-1.5">
                      <MapPin className="size-3" /> {item.city}, {item.state} ({item.pincode || "—"})
                    </p>
                  </div>
                </div>

                <div className="mt-3 grid grid-cols-2 gap-2 rounded-xl border border-border bg-card p-2.5 text-xs">
                  <div>
                    <span className="text-[10px] uppercase font-bold text-muted-foreground block">
                      {item.primaryMetric.label}
                    </span>
                    <span className="font-black text-foreground">{item.primaryMetric.value}</span>
                  </div>
                  <div>
                    <span className="text-[10px] uppercase font-bold text-muted-foreground block">
                      {item.secondaryMetric.label}
                    </span>
                    <span className="font-black text-foreground">{item.secondaryMetric.value}</span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Floating Bulk Action Bar */}
      {selectedIds.length > 0 && (
        <div className="fixed bottom-5 left-1/2 -translate-x-1/2 z-50 flex flex-wrap items-center gap-2 rounded-2xl border border-border bg-popover px-4 py-2.5 shadow-xl">
          <span className="text-xs font-black text-foreground pr-2 border-r border-border">
            {selectedIds.length} Selected
          </span>
          <Button size="sm" onClick={() => setBulkMode("notify")} className="h-8 text-xs font-bold">
            <Send className="size-3.5 mr-1" /> Push
          </Button>
          <Button size="sm" variant="outline" onClick={() => setBulkMode("whatsapp")} className="h-8 text-xs font-bold">
            <Phone className="size-3.5 mr-1" /> WhatsApp
          </Button>
          <Button size="sm" variant="outline" onClick={() => setBulkMode("tag")} className="h-8 text-xs font-bold">
            <Tag className="size-3.5 mr-1" /> Tag
          </Button>
          <Button size="sm" variant="outline" onClick={() => setBulkMode("status")} className="h-8 text-xs font-bold">
            <ShieldCheck className="size-3.5 mr-1" /> Status
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              const sel = items.filter((i) => selectedIds.includes(i.id));
              exportCsvData("crm_selected_profiles", sel);
              toast.success(`Exported ${sel.length} profiles`);
            }}
            className="h-8 text-xs font-bold"
          >
            <FileSpreadsheet className="size-3.5 mr-1" /> CSV
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setSelectedIds([])} className="h-8 text-xs font-bold">
            <X className="size-3.5" />
          </Button>
        </div>
      )}

      {/* Bulk Action Dialog */}
      <Dialog open={Boolean(bulkMode)} onOpenChange={(o) => !o && setBulkMode(null)}>
        <DialogContent className="max-w-md bg-background border border-border">
          <DialogHeader>
            <DialogTitle className="text-base font-black text-foreground">
              {bulkMode === "whatsapp"
                ? `Bulk WhatsApp (${selectedIds.length})`
                : bulkMode === "notify"
                ? `Bulk Push (${selectedIds.length})`
                : bulkMode === "tag"
                ? `Apply Bulk Tag (${selectedIds.length})`
                : `Bulk Governance Status (${selectedIds.length})`}
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              Action syncs immediately across platform databases & logs to Admin Audit Trail.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3 py-2 text-xs">
            {(bulkMode === "notify" || bulkMode === "whatsapp") && (
              <>
                <Input
                  placeholder="Campaign / Alert Title"
                  value={bulkTitle}
                  onChange={(e) => setBulkTitle(e.target.value)}
                />
                <Textarea
                  rows={3}
                  placeholder="Message content..."
                  value={bulkMessage}
                  onChange={(e) => setBulkMessage(e.target.value)}
                />
                <Input
                  placeholder="Optional Promo Coupon Code (e.g. VIP20)"
                  value={bulkCoupon}
                  onChange={(e) => setBulkCoupon(e.target.value)}
                />
              </>
            )}
            {bulkMode === "tag" && (
              <Input
                placeholder="Tag name (e.g. VIP, Own-Fleet, Priority)"
                value={bulkTag}
                onChange={(e) => setBulkTag(e.target.value)}
              />
            )}
            {bulkMode === "status" && (
              <>
                <select
                  value={bulkStatus}
                  onChange={(e) => setBulkStatus(e.target.value)}
                  className="h-9 w-full rounded-xl border border-input bg-background px-3 font-bold"
                >
                  <option value="active">Active</option>
                  <option value="suspended">Suspended</option>
                  <option value="blocked">Blocked</option>
                </select>
                <Textarea
                  rows={2}
                  placeholder="Mandatory audit reason..."
                  value={bulkReason}
                  onChange={(e) => setBulkReason(e.target.value)}
                />
              </>
            )}
          </div>

          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setBulkMode(null)} disabled={submitting}>
              Cancel
            </Button>
            <Button size="sm" onClick={handleBulkSubmit} disabled={submitting}>
              {submitting ? "Applying..." : "Confirm Bulk Action"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

