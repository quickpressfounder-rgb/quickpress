import { useEffect, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useQuery, keepPreviousData } from "@tanstack/react-query";
import { Download, ExternalLink, Search, X } from "lucide-react";
import {
  fetchFinanceV2KpiDetail,
  type FinanceKpiKey,
  type FinanceV2Filters,
} from "@/api/finance-v2";

function formatInr(n: number) {
  const num = Number(n || 0);
  const abs = Math.abs(num).toLocaleString("en-IN", { maximumFractionDigits: 2 });
  return num < 0 ? `-₹${abs}` : `₹${abs}`;
}

export function KpiDrilldownDrawer({
  kpiKey,
  filters,
  onClose,
}: {
  kpiKey: FinanceKpiKey | null;
  filters: FinanceV2Filters;
  onClose: () => void;
}) {
  const navigate = useNavigate();
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");

  useEffect(() => {
    setSearch("");
    setDebouncedSearch("");
  }, [kpiKey]);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(search), 250);
    return () => clearTimeout(t);
  }, [search]);

  const query = useQuery({
    queryKey: ["finance-v2", "kpi-detail", kpiKey, filters, debouncedSearch],
    queryFn: () => fetchFinanceV2KpiDetail(kpiKey!, filters, debouncedSearch, 300),
    enabled: Boolean(kpiKey),
    placeholderData: keepPreviousData,
  });

  if (!kpiKey) return null;

  const data = query.data;

  const handleExportCsv = () => {
    if (!data || data.rows.length === 0) return;
    const headers = data.columns.map((c) => c.label);
    const lines = [headers.join(",")];
    for (const r of data.rows) {
      lines.push(
        data.columns
          .map((c) => `"${String(r[c.key] ?? "").replace(/"/g, '""')}"`)
          .join(",")
      );
    }
    const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `QuickPress_${kpiKey}_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/40"
      onClick={onClose}
    >
      <div
        className="h-full w-full max-w-4xl bg-white border-l border-[#DDE5ED] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Drawer Header */}
        <div className="shrink-0 flex items-start justify-between gap-4 border-b border-[#DDE5ED] bg-[#F9FAFC] px-6 py-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2.5 flex-wrap">
              <span className="rounded-md bg-[#05AC5F]/10 border border-[#05AC5F]/30 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[#048A4C]">
                End-to-End Audit
              </span>
              <h2 className="text-lg font-black text-[#0C0C0C]">
                {data?.title || "Loading KPI Detail..."}
              </h2>
            </div>
            {data && (
              <p className="mt-1 text-xs text-zinc-600">{data.formulaText}</p>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleExportCsv}
              disabled={!data || data.rows.length === 0}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#DDE5ED] bg-white px-3 py-1.5 text-xs font-bold text-zinc-800 hover:bg-zinc-50 disabled:opacity-40 cursor-pointer"
            >
              <Download className="size-3.5" />
              <span>Export CSV</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close drilldown"
              className="flex size-8 items-center justify-center rounded-xl border border-[#DDE5ED] bg-white text-zinc-700 hover:bg-zinc-100 cursor-pointer"
            >
              <X className="size-4" />
            </button>
          </div>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          {/* Headline & Formula Component Cards */}
          {data && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-baseline justify-between gap-2 rounded-2xl border border-[#DDE5ED] bg-[#F9FAFC] px-5 py-4">
                <div>
                  <p className="text-[11px] font-bold uppercase tracking-wider text-zinc-500">
                    Reconciled Total
                  </p>
                  <p className="text-3xl font-black text-[#0C0C0C] tabular-nums mt-0.5">
                    {data.isCountHeadline
                      ? Number(data.headlineValue || 0).toLocaleString("en-IN")
                      : formatInr(data.headlineValue)}
                  </p>
                </div>
                <p className="text-xs font-semibold text-zinc-600">{data.subtext}</p>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2.5">
                {data.components.map((comp) => (
                  <div
                    key={comp.label}
                    className="rounded-xl border border-[#DDE5ED] bg-white p-3"
                  >
                    <p className="text-[10px] font-bold uppercase tracking-wider text-zinc-500 truncate">
                      {comp.label}
                    </p>
                    <p
                      className={`mt-1 text-base font-black tabular-nums ${
                        comp.tone === "positive"
                          ? "text-[#048A4C]"
                          : comp.tone === "negative"
                          ? "text-rose-700"
                          : "text-[#0C0C0C]"
                      }`}
                    >
                      {comp.isCount
                        ? Number(comp.amount || 0).toLocaleString("en-IN")
                        : formatInr(comp.amount)}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Optional Entity Group Summary (Partner-wise, Rider-wise, Coupon-wise, Plan-wise) */}
          {data && data.summaryGroups && data.summaryGroups.length > 0 && (() => {
            const firstGroup = data.summaryGroups[0]!;
            return (
            <div className="rounded-2xl border border-[#DDE5ED] bg-white overflow-hidden">
              <div className="border-b border-[#DDE5ED] bg-[#F9FAFC] px-4 py-2.5">
                <h3 className="text-xs font-bold uppercase tracking-wider text-zinc-700">
                  Grouped Breakdown ({data.summaryGroups.length})
                </h3>
              </div>
              <div className="overflow-x-auto max-h-56 overflow-y-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-zinc-50 text-zinc-600 font-bold border-b border-zinc-200 sticky top-0">
                    <tr>
                      <th className="py-2 px-3">Entity / Code</th>
                      <th className="py-2 px-3 text-right">Count</th>
                      {"settled" in firstGroup && (
                        <>
                          <th className="py-2 px-3 text-right">Settled</th>
                          <th className="py-2 px-3 text-right">Pending</th>
                        </>
                      )}
                      {"gmv" in firstGroup && (
                        <th className="py-2 px-3 text-right">Orders GMV</th>
                      )}
                      <th className="py-2 px-3 text-right">Total Amount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100">
                    {data.summaryGroups.map((g, i) => (
                      <tr key={i} className="hover:bg-[#F9FAFC]">
                        <td className="py-2 px-3 font-bold text-[#0C0C0C]">
                          {g.name}
                          {g.city ? (
                            <span className="ml-1.5 text-[10px] font-medium text-zinc-500">
                              ({g.city})
                            </span>
                          ) : null}
                        </td>
                        <td className="py-2 px-3 text-right tabular-nums text-zinc-700">
                          {g.orders}
                        </td>
                        {g.settled !== undefined && (
                          <>
                            <td className="py-2 px-3 text-right tabular-nums text-[#048A4C] font-semibold">
                              {formatInr(g.settled)}
                            </td>
                            <td className="py-2 px-3 text-right tabular-nums text-amber-700 font-semibold">
                              {formatInr(g.pending ?? 0)}
                            </td>
                          </>
                        )}
                        {g.gmv !== undefined && (
                          <td className="py-2 px-3 text-right tabular-nums text-zinc-700">
                            {formatInr(g.gmv)}
                          </td>
                        )}
                        <td className="py-2 px-3 text-right tabular-nums font-black text-[#0C0C0C]">
                          {formatInr(g.total)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
            );
          })()}

          {/* Search Bar & Full Transaction Audit Table */}
          <div className="rounded-2xl border border-[#DDE5ED] bg-white overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#DDE5ED] bg-[#F9FAFC] px-4 py-3">
              <h3 className="text-xs font-bold uppercase tracking-wider text-zinc-700">
                Complete Transaction Trail ({data?.totalRows ?? 0} records)
              </h3>
              <div className="relative w-full sm:w-64">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 size-3.5 text-zinc-400" />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search order, customer, store, UTR..."
                  className="h-8 w-full rounded-xl border border-[#DDE5ED] bg-white pl-8 pr-3 text-xs text-zinc-900 placeholder:text-zinc-400 focus:border-[#05AC5F] focus:outline-none"
                />
              </div>
            </div>

            {query.isLoading && !data ? (
              <div className="p-8 text-center text-xs font-semibold text-zinc-500">
                Loading end-to-end audit rows...
              </div>
            ) : !data || data.rows.length === 0 ? (
              <div className="p-8 text-center text-xs font-semibold text-zinc-500">
                No matching records found for the current filters.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-zinc-50 text-zinc-600 font-bold border-b border-zinc-200">
                    <tr>
                      {data.columns.map((col) => (
                        <th
                          key={col.key}
                          className={`py-2.5 px-3 whitespace-nowrap ${
                            col.key === "amount" ||
                            col.key === "gst" ||
                            col.key === "statutory" ||
                            col.key === "commission" ||
                            col.key === "inflow" ||
                            col.key === "cost" ||
                            col.key === "orderValue"
                              ? "text-right"
                              : ""
                          }`}
                        >
                          {col.label}
                        </th>
                      ))}
                      <th className="py-2.5 px-3 text-right">Track</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100">
                    {data.rows.map((row, idx) => (
                      <tr key={row.id || idx} className="hover:bg-[#F9FAFC]">
                        {data.columns.map((col) => {
                          const val = row[col.key];
                          const isMoneyCol = [
                            "amount",
                            "gst",
                            "statutory",
                            "commission",
                            "inflow",
                            "cost",
                            "orderValue",
                          ].includes(col.key);
                          return (
                            <td
                              key={col.key}
                              className={`py-2.5 px-3 whitespace-nowrap ${
                                isMoneyCol ? "text-right tabular-nums font-bold" : "text-zinc-800"
                              } ${col.key === "ref" ? "font-mono font-bold text-[#0C0C0C]" : ""}`}
                            >
                              {isMoneyCol
                                ? formatInr(Number(val || 0))
                                : String(val ?? "—")}
                            </td>
                          );
                        })}
                        <td className="py-2.5 px-3 text-right">
                          {row.orderId || row.orderCode ? (
                            <button
                              type="button"
                              onClick={() => {
                                const code = String(row.orderCode || row.orderId);
                                onClose();
                                navigate({
                                  to: `/orders?inspect=${encodeURIComponent(code)}` as any,
                                });
                              }}
                              className="inline-flex items-center gap-1 rounded-lg border border-[#DDE5ED] bg-white px-2 py-1 text-[11px] font-bold text-[#048A4C] hover:bg-[#05AC5F]/10 cursor-pointer"
                            >
                              <span>Inspect</span>
                              <ExternalLink className="size-3" />
                            </button>
                          ) : (
                            <span className="text-[11px] text-zinc-400">—</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

