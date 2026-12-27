import {
  AlertCircle,
  Building2,
  CheckSquare,
  Download,
  Eye,
  FileSpreadsheet,
  IndianRupee,
  LayoutGrid,
  Loader2,
  MapPin,
  RefreshCw,
  ShoppingBag,
  Square,
  Store,
  Table as TableIcon,
  Truck,
  User,
} from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/shared/ui/button";
import { PanelCard } from "../layout/PagePrimitives";
import { StatusPill } from "../AdminUI";
import {
  downloadOrderInvoicePdfBlob,
  viewOrderInvoicePdf,
  type AdminOrder,
} from "../../api/orders";
import { computeClientSlaFlags, parseOrderAmount } from "../../lib/orders-kpis";

export function OrderDirectoryList({
  rows,
  scopedTotal,
  allTotal,
  isLoading,
  isError,
  errorText,
  onRetry,
  viewMode,
  onViewModeChange,
  selectedIds,
  onToggleSelect,
  onToggleSelectAll,
  onClearSelection,
  onBulkExportCsv,
  onBulkAutoDispatch,
  bulkDispatching,
  onOpenOrder,
  onQuickStatus,
  onQuickMarkPaid,
  onQuickAssignRider,
}: {
  rows: AdminOrder[];
  scopedTotal: number;
  allTotal: number;
  isLoading: boolean;
  isError: boolean;
  errorText: string;
  onRetry: () => void;
  viewMode: "table" | "cards";
  onViewModeChange: (m: "table" | "cards") => void;
  selectedIds: string[];
  onToggleSelect: (id: string) => void;
  onToggleSelectAll: () => void;
  onClearSelection: () => void;
  onBulkExportCsv: (targetRows: AdminOrder[]) => void;
  onBulkAutoDispatch: (ids: string[]) => void;
  bulkDispatching: boolean;
  onOpenOrder: (order: AdminOrder) => void;
  onQuickStatus: (order: AdminOrder) => void;
  onQuickMarkPaid: (order: AdminOrder) => void;
  onQuickAssignRider: (order: AdminOrder) => void;
}) {
  const allVisibleSelected =
    rows.length > 0 && rows.every((r) => selectedIds.includes(r.id));
  const selectedRows = rows.filter((r) => selectedIds.includes(r.id));

  return (
    <div className="space-y-3">
      {/* Multi-Select Bulk Action Bar */}
      {selectedIds.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-primary/35 bg-accent px-4 py-2.5 shadow-2xs">
          <div className="flex items-center gap-2 text-xs font-black text-accent-foreground">
            <CheckSquare className="size-4 text-primary" />
            <span>{selectedIds.length} orders selected</span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              variant="outline"
              onClick={() => onBulkAutoDispatch(selectedIds)}
              disabled={bulkDispatching}
              className="h-8 text-xs font-bold bg-background"
            >
              <Truck className="size-3.5 mr-1 text-primary" />
              {bulkDispatching ? "Dispatching..." : "Bulk Auto-Dispatch Pilot"}
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => onBulkExportCsv(selectedRows)}
              className="h-8 text-xs font-bold bg-background"
            >
              <FileSpreadsheet className="size-3.5 mr-1 text-primary" />
              Export Selected CSV
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={onClearSelection}
              className="h-8 text-xs font-bold"
            >
              Clear
            </Button>
          </div>
        </div>
      )}

      <PanelCard
        title="Platform Orders Directory"
        description={`Showing ${rows.length} of ${scopedTotal} filtered records${
          allTotal !== scopedTotal ? ` (${allTotal} total across network)` : ""
        }. Click any row to open Order 360° Profile.`}
        icon={<ShoppingBag className="size-4" />}
        actions={
          <div className="flex items-center gap-2">
            <div className="flex items-center rounded-xl border border-border bg-background p-0.5">
              <button
                type="button"
                onClick={() => onViewModeChange("table")}
                className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-bold cursor-pointer transition-colors ${
                  viewMode === "table"
                    ? "bg-primary text-primary-foreground shadow-2xs"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                <TableIcon className="size-3.5" />
                <span className="hidden sm:inline">Table</span>
              </button>
              <button
                type="button"
                onClick={() => onViewModeChange("cards")}
                className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-bold cursor-pointer transition-colors ${
                  viewMode === "cards"
                    ? "bg-primary text-primary-foreground shadow-2xs"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                <LayoutGrid className="size-3.5" />
                <span className="hidden sm:inline">Cards</span>
              </button>
            </div>
          </div>
        }
      >
        {isError && (
          <div className="mb-4 flex items-center justify-between rounded-xl border border-destructive/35 bg-destructive/10 p-3.5 text-xs text-destructive">
            <div className="flex items-center gap-2 font-bold">
              <AlertCircle className="size-4 shrink-0" />
              <span>{errorText}</span>
            </div>
            <Button size="sm" variant="outline" onClick={onRetry} className="h-7 text-xs font-bold">
              Retry
            </Button>
          </div>
        )}

        {isLoading && rows.length === 0 ? (
          <div className="flex h-52 flex-col items-center justify-center gap-2 text-xs font-bold text-muted-foreground">
            <Loader2 className="size-6 animate-spin text-primary" />
            <span>Loading real orders from database...</span>
          </div>
        ) : rows.length === 0 ? (
          <div className="flex h-48 flex-col items-center justify-center text-center">
            <ShoppingBag className="size-9 text-muted-foreground/50 mb-2" />
            <p className="text-sm font-black text-foreground">No orders match current filters</p>
            <p className="text-xs text-muted-foreground mt-0.5">
              Adjust timeframe, city, track, or clear search criteria.
            </p>
          </div>
        ) : viewMode === "table" ? (
          <div className="-mx-5 -my-5 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-border bg-card text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                <tr>
                  <th className="py-3 pl-4 pr-2 w-8">
                    <button
                      type="button"
                      onClick={onToggleSelectAll}
                      title="Select all visible rows"
                      className="text-muted-foreground hover:text-foreground cursor-pointer"
                    >
                      {allVisibleSelected ? (
                        <CheckSquare className="size-4 text-primary" />
                      ) : (
                        <Square className="size-4" />
                      )}
                    </button>
                  </th>
                  <th className="py-3 px-3">Order &amp; Flags</th>
                  <th className="py-3 px-3">Customer</th>
                  <th className="py-3 px-3">Store Partner</th>
                  <th className="py-3 px-3">Captain / Fleet</th>
                  <th className="py-3 px-3">Service</th>
                  <th className="py-3 px-3">Stage</th>
                  <th className="py-3 px-3 text-right">Amount</th>
                  <th className="py-3 px-3">Payment Custody</th>
                  <th className="py-3 pr-4 pl-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/70">
                {rows.map((r) => {
                  const selected = selectedIds.includes(r.id);
                  const sla = computeClientSlaFlags(r);
                  const fin = r.financials;
                  const isOwnFleet = Boolean(fin?.usesOwnRiders);
                  const isPaid = Boolean(r.paymentReceived || fin?.paymentReceived);
                  const canCollectCod =
                    !isPaid && r.status !== "Cancelled" && r.status !== "Refunded";

                  return (
                    <tr
                      key={r.id}
                      onClick={() => onOpenOrder(r)}
                      className="hover:bg-accent/35 cursor-pointer transition-colors"
                    >
                      <td
                        className="py-3 pl-4 pr-2"
                        onClick={(e) => {
                          e.stopPropagation();
                          onToggleSelect(r.id);
                        }}
                      >
                        {selected ? (
                          <CheckSquare className="size-4 text-primary" />
                        ) : (
                          <Square className="size-4 text-muted-foreground" />
                        )}
                      </td>

                      <td className="py-3 px-3">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="font-mono font-black text-foreground">
                            #{r.id}
                          </span>
                          {r.isReassigned && (
                            <span className="rounded border border-amber-300 bg-amber-50 px-1.5 py-0.5 text-[9px] font-black text-amber-800">
                              2-Way
                            </span>
                          )}
                          {isOwnFleet && (
                            <span className="rounded border border-border bg-card px-1.5 py-0.5 text-[9px] font-bold text-foreground">
                              Own Fleet
                            </span>
                          )}
                          {r.hasDefectsReported && (
                            <span className="rounded border border-destructive/30 bg-destructive/10 px-1.5 py-0.5 text-[9px] font-black text-destructive">
                              Defect
                            </span>
                          )}
                          {sla.isSlaAtRisk && (
                            <span
                              className="rounded border border-amber-300 bg-amber-50 px-1.5 py-0.5 text-[9px] font-bold text-amber-800"
                              title={sla.reason}
                            >
                              {sla.reason}
                            </span>
                          )}
                        </div>
                        <p className="text-[10px] font-medium text-muted-foreground mt-0.5">
                          {r.placedAt}
                          {r.bagTag ? ` · Tag ${r.bagTag}` : ""}
                        </p>
                      </td>

                      <td className="py-3 px-3">
                        <p className="font-bold text-foreground truncate max-w-[150px]">{r.customer}</p>
                        <p className="text-[10px] text-muted-foreground">{r.city}</p>
                      </td>

                      <td className="py-3 px-3">
                        <div className="flex items-center gap-1.5">
                          <Building2 className="size-3.5 text-muted-foreground shrink-0" />
                          <span className="font-semibold text-foreground truncate max-w-[150px]">
                            {r.partner}
                          </span>
                        </div>
                        {r.partnerTrack === "franchise_collab" && (
                          <span className="text-[9px] font-bold text-primary uppercase">Collab Store</span>
                        )}
                      </td>

                      <td className="py-3 px-3">
                        <div className="flex items-center gap-1.5">
                          <Truck className="size-3.5 text-muted-foreground shrink-0" />
                          <span
                            className={`truncate max-w-[140px] ${
                              r.rider === "Unassigned" && !isOwnFleet
                                ? "text-amber-700 font-bold"
                                : "text-foreground font-semibold"
                            }`}
                          >
                            {isOwnFleet && (!r.rider || r.rider === "Unassigned")
                              ? "Own Store Rider"
                              : r.rider}
                          </span>
                        </div>
                      </td>

                      <td className="py-3 px-3 font-medium text-foreground max-w-[130px] truncate">
                        {r.service}
                      </td>

                      <td className="py-3 px-3">
                        <StatusPill
                          status={
                            r.status === "Delivered"
                              ? "COMPLETED"
                              : r.status === "Cancelled" || r.status === "Refunded"
                              ? "FAILED"
                              : ["Picked up", "Processing", "Ready for delivery", "Out for delivery"].includes(
                                  r.status
                                )
                              ? "ACTIVE"
                              : "PENDING"
                          }
                          value={r.status}
                        />
                      </td>

                      <td className="py-3 px-3 text-right font-black tabular-nums text-foreground">
                        {r.total}
                      </td>

                      <td className="py-3 px-3">
                        <span
                          className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[10px] font-bold ${
                            r.payment === "Refunded"
                              ? "border-destructive/30 bg-destructive/10 text-destructive"
                              : isPaid
                              ? "border-primary/30 bg-accent text-primary"
                              : "border-amber-300 bg-amber-50 text-amber-800"
                          }`}
                        >
                          {r.payment === "Refunded"
                            ? "Refunded"
                            : r.payment === "COD"
                            ? isPaid
                              ? "COD · Paid"
                              : "COD · Unpaid"
                            : isPaid
                            ? "Online Paid"
                            : "Payment Pending"}
                        </span>
                      </td>

                      <td
                        className="py-3 pr-4 pl-3 text-right whitespace-nowrap"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="inline-flex items-center gap-1">
                          {sla.needsRider && !isOwnFleet && (
                            <button
                              type="button"
                              title="Assign / Dispatch Captain"
                              onClick={() => onQuickAssignRider(r)}
                              className="p-1.5 rounded-lg border border-border bg-card text-primary hover:bg-accent cursor-pointer"
                            >
                              <Truck className="size-3.5" />
                            </button>
                          )}
                          {canCollectCod && (
                            <button
                              type="button"
                              title="Mark COD Paid"
                              onClick={() => onQuickMarkPaid(r)}
                              className="p-1.5 rounded-lg border border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100 cursor-pointer"
                            >
                              <IndianRupee className="size-3.5" />
                            </button>
                          )}
                          <button
                            type="button"
                            title="Change / Recover Status"
                            onClick={() => onQuickStatus(r)}
                            className="p-1.5 rounded-lg border border-border bg-card text-foreground hover:bg-accent cursor-pointer"
                          >
                            <RefreshCw className="size-3.5" />
                          </button>
                          <button
                            type="button"
                            title="Preview Invoice"
                            onClick={() => {
                              void viewOrderInvoicePdf(r.id);
                              toast.success(`Opening Tax Invoice for #${r.id}`);
                            }}
                            className="p-1.5 rounded-lg border border-border bg-background text-muted-foreground hover:text-foreground cursor-pointer"
                          >
                            <Eye className="size-3.5" />
                          </button>
                          <button
                            type="button"
                            title="Download Tax Invoice PDF"
                            onClick={async () => {
                              try {
                                await downloadOrderInvoicePdfBlob(r.id, `QuickPress_Invoice_${r.id}.pdf`);
                                toast.success(`Downloaded Tax Invoice for #${r.id}`);
                              } catch (err: any) {
                                toast.error(err?.message || "Invoice download failed");
                              }
                            }}
                            className="p-1.5 rounded-lg bg-primary text-primary-foreground hover:opacity-90 cursor-pointer"
                          >
                            <Download className="size-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {rows.map((r) => {
              const fin = r.financials;
              const sla = computeClientSlaFlags(r);
              const partnerPayout = fin ? Math.round(fin.partnerPayout) : 0;
              const riderPayout = fin ? Math.round(fin.riderPayout) : 0;
              const platformMargin = fin ? Math.round(fin.platformCommission + fin.platformFee) : 0;
              const totalNum = fin ? fin.grandTotal : parseOrderAmount(r.total);

              return (
                <div
                  key={r.id}
                  onClick={() => onOpenOrder(r)}
                  className="rounded-2xl border border-border bg-card p-4 shadow-2xs hover:border-primary/45 transition-all cursor-pointer flex flex-col justify-between gap-3"
                >
                  <div className="flex items-start justify-between gap-2 border-b border-border/70 pb-2.5">
                    <div>
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="font-mono text-sm font-black text-foreground">#{r.id}</span>
                        {r.isReassigned && (
                          <span className="rounded border border-amber-300 bg-amber-50 px-1.5 py-0.5 text-[9px] font-black text-amber-800">
                            2-Way
                          </span>
                        )}
                        {sla.isSlaAtRisk && (
                          <span className="rounded border border-amber-300 bg-amber-50 px-1.5 py-0.5 text-[9px] font-bold text-amber-800">
                            {sla.reason}
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] font-medium text-muted-foreground mt-0.5">{r.placedAt}</p>
                    </div>
                    <StatusPill value={r.status} />
                  </div>

                  <div className="space-y-1 text-xs">
                    <p className="font-bold text-foreground flex items-center gap-1.5">
                      <User className="size-3.5 text-muted-foreground" />
                      <span className="truncate">{r.customer}</span>
                    </p>
                    <p className="text-[11px] text-muted-foreground flex items-center gap-1.5">
                      <MapPin className="size-3.5 shrink-0" />
                      <span className="truncate">{r.city} · {r.service}</span>
                    </p>
                  </div>

                  <div className="grid grid-cols-2 gap-2 rounded-xl border border-border bg-background p-2.5 text-xs">
                    <div>
                      <p className="text-[10px] font-bold uppercase text-muted-foreground flex items-center gap-1">
                        <Store className="size-3" /> Store
                      </p>
                      <p className="font-bold text-foreground truncate mt-0.5">{r.partner}</p>
                    </div>
                    <div>
                      <p className="text-[10px] font-bold uppercase text-muted-foreground flex items-center gap-1">
                        <Truck className="size-3" /> Pilot
                      </p>
                      <p className="font-bold text-foreground truncate mt-0.5">{r.rider}</p>
                    </div>
                  </div>

                  <div className="rounded-xl border border-border bg-background p-2.5 space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-bold uppercase text-muted-foreground">Order Value</span>
                      <span className="text-sm font-black tabular-nums text-foreground">
                        ₹{Math.round(totalNum).toLocaleString("en-IN")} · {r.payment}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-[10px] font-semibold text-muted-foreground border-t border-border/70 pt-1">
                      <span>Store ₹{partnerPayout}</span>
                      <span>Pilot ₹{riderPayout}</span>
                      <span>Platform ₹{platformMargin}</span>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 pt-1" onClick={(e) => e.stopPropagation()}>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => onOpenOrder(r)}
                      className="flex-1 h-8 text-xs font-bold"
                    >
                      <Eye className="size-3.5 mr-1" /> Open Order 360°
                    </Button>
                    <button
                      type="button"
                      title="Change Status"
                      onClick={() => onQuickStatus(r)}
                      className="p-2 rounded-xl border border-border bg-background text-foreground hover:bg-accent cursor-pointer"
                    >
                      <RefreshCw className="size-3.5" />
                    </button>
                    <button
                      type="button"
                      title="Download PDF"
                      onClick={() => void downloadOrderInvoicePdfBlob(r.id, `QuickPress_Invoice_${r.id}.pdf`)}
                      className="p-2 rounded-xl bg-primary text-primary-foreground hover:opacity-90 cursor-pointer"
                    >
                      <Download className="size-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </PanelCard>
    </div>
  );
}

