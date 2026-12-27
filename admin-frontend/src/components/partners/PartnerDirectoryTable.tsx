import { useState } from "react";
import { Link } from "@tanstack/react-router";
import {
  AlertTriangle,
  ArrowRight,
  Check,
  LayoutGrid,
  MapPin,
  RefreshCw,
  Star,
  Store,
  Table,
  Wallet,
} from "lucide-react";

import { PanelCard } from "../layout/PagePrimitives";
import { StatusPill } from "../AdminUI";
import type { PartnerCommandRow } from "../../api/partners";
import { formatInr } from "../../lib/partners-kpis";

export function PartnerDirectoryTable({
  partners,
  loading,
  onOpenStore,
  onQuickApprove,
  onQuickWallet,
}: {
  partners: PartnerCommandRow[];
  loading: boolean;
  onOpenStore?: ((partnerId: string) => void) | undefined;
  onQuickApprove?: ((partner: PartnerCommandRow) => void) | undefined;
  onQuickWallet?: ((partner: PartnerCommandRow) => void) | undefined;
}) {
  const [viewMode, setViewMode] = useState<"table" | "cards">("table");

  return (
    <PanelCard
      title={`Partner Stores Directory (${partners.length})`}
      icon={<Store className="size-4" />}
      actions={
        <div className="flex rounded-lg border border-[#d5d7da] bg-white p-0.5 text-xs font-medium">
          <button
            type="button"
            onClick={() => setViewMode("table")}
            className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 cursor-pointer ${
              viewMode === "table"
                ? "bg-[#171717] text-white"
                : "text-[#717680] hover:text-[#171717]"
            }`}
          >
            <Table className="size-3.5" />
            <span>Table</span>
          </button>
          <button
            type="button"
            onClick={() => setViewMode("cards")}
            className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 cursor-pointer ${
              viewMode === "cards"
                ? "bg-[#171717] text-white"
                : "text-[#717680] hover:text-[#171717]"
            }`}
          >
            <LayoutGrid className="size-3.5" />
            <span>Cards</span>
          </button>
        </div>
      }
    >
      {loading ? (
        <div className="py-12 text-center text-xs font-medium text-[#717680]">
          Loading partner stores...
        </div>
      ) : partners.length === 0 ? (
        <div className="py-12 text-center text-xs font-medium text-[#717680]">
          No partner stores match active filters.
        </div>
      ) : viewMode === "table" ? (
        <div className="overflow-x-auto rounded-xl border border-[#e5e5e5] bg-white">
          <table className="table-default">
            <thead>
              <tr>
                <th>Partner Store</th>
                <th>Owner &amp; City</th>
                <th className="text-right">Orders</th>
                <th className="text-right">Lifetime Net</th>
                <th className="text-right">Wallet Balance</th>
                <th>Rating</th>
                <th>Status</th>
                <th className="text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {partners.map((p) => {
                const showAlert =
                  p.gstThresholdAlertLevel && p.gstThresholdAlertLevel !== "none";
                const statusLabel =
                  p.status === "ACTIVE"
                    ? p.isOnline
                      ? "Online"
                      : "Offline"
                    : p.status;

                return (
                  <tr
                    key={p.id}
                    onClick={() => onOpenStore?.(p.id)}
                    className={onOpenStore ? "cursor-pointer" : ""}
                  >
                    <td>
                      <Link
                        to="/partners/$partnerId"
                        params={{ partnerId: p.id }}
                        onClick={(e) => e.stopPropagation()}
                        className="flex items-center gap-3 group"
                      >
                        <div className="relative size-10 rounded-lg border border-[#e5e5e5] bg-[#fafafa] flex items-center justify-center font-semibold text-xs text-[#286cf0] overflow-hidden shrink-0">
                          {p.logo || p.ownerPhoto ? (
                            <img
                              src={p.logo || p.ownerPhoto}
                              alt={p.businessName}
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <span>{p.businessName.slice(0, 2).toUpperCase()}</span>
                          )}
                          <span
                            className={`absolute -bottom-0.5 -right-0.5 size-2.5 rounded-full border-2 border-white ${
                              p.isOnline ? "bg-[#00a85b]" : "bg-[#a4a7ae]"
                            }`}
                          />
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="font-semibold text-[#171717] group-hover:text-[#286cf0] truncate max-w-[200px]">
                              {p.businessName}
                            </span>
                            {p.resubmitted ? (
                              <span className="inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[10px] font-medium border border-[#286cf0]/30 bg-[#286cf0]/10 text-[#286cf0]">
                                <RefreshCw className="size-2.5" />
                                Resub
                              </span>
                            ) : null}
                          </div>
                          <p className="text-[11px] font-mono text-[#717680]">
                            #{p.id}
                          </p>
                        </div>
                      </Link>
                    </td>

                    <td>
                      <p className="font-medium text-[#171717] truncate max-w-[160px]">
                        {p.ownerName}
                      </p>
                      <p className="text-[11px] text-[#717680]">
                        {p.phone || "—"} · {p.city}
                        {(p.servicePincodes?.[0] || p.pincode) ? ` (${p.servicePincodes?.[0] || p.pincode})` : ""}
                      </p>
                    </td>

                    <td className="text-right tabular-nums">
                      <p className="font-semibold text-[#171717]">
                        {p.lifetimeOrders}
                      </p>
                      {p.todayOrders > 0 ? (
                        <p className="text-[11px] text-[#286cf0]">Today {p.todayOrders}</p>
                      ) : null}
                    </td>

                    <td className="text-right tabular-nums">
                      <p className="font-semibold text-[#00a85b]">
                        {formatInr(p.lifetimeEarnings)}
                      </p>
                      {p.todayEarnings > 0 ? (
                        <p className="text-[11px] text-[#717680]">Today {formatInr(p.todayEarnings)}</p>
                      ) : null}
                    </td>

                    <td className="text-right tabular-nums">
                      <p className="font-semibold text-[#171717]">
                        {formatInr(p.walletBalance)}
                      </p>
                      {p.pendingSettlement > 0 ? (
                        <p className="text-[11px] text-amber-700">
                          Due {formatInr(p.pendingSettlement)}
                        </p>
                      ) : null}
                    </td>

                    <td>
                      <div className="flex items-center gap-1 whitespace-nowrap">
                        <Star className="size-3.5 text-amber-500 fill-amber-500" />
                        <span className="font-semibold tabular-nums">{p.rating.toFixed(1)}</span>
                      </div>
                      {p.openComplaintsCount > 0 ? (
                        <p className="text-[11px] text-[#eb4137] font-medium mt-0.5 whitespace-nowrap">
                          {p.openComplaintsCount} open ticket{p.openComplaintsCount > 1 ? "s" : ""}
                        </p>
                      ) : null}
                    </td>

                    <td>
                      <div className="flex flex-col items-start gap-1">
                        <StatusPill value={statusLabel} />
                        <span className="text-[11px] text-[#717680] whitespace-nowrap">
                          KYC {p.kycStatus}
                        </span>
                        {showAlert ? (
                          <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-[#eb4137]">
                            <AlertTriangle className="size-3" />
                            GST {p.fyGmvUtilizationPct}%
                          </span>
                        ) : null}
                      </div>
                    </td>

                    <td className="text-right whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                      <div className="inline-flex items-center justify-end gap-1.5">
                        {p.status !== "ACTIVE" && onQuickApprove ? (
                          <button
                            type="button"
                            onClick={() => onQuickApprove(p)}
                            title="Approve Store Now"
                            className="inline-flex items-center justify-center rounded-md border border-[#00a85b]/40 bg-[#00a85b]/10 p-1.5 text-[#00a85b] hover:bg-[#00a85b]/20 cursor-pointer"
                          >
                            <Check className="size-3.5" />
                          </button>
                        ) : null}
                        {onQuickWallet ? (
                          <button
                            type="button"
                            onClick={() => onQuickWallet(p)}
                            title="Wallet Top-Up / Adjust"
                            className="inline-flex items-center justify-center rounded-md border border-[#d5d7da] bg-white p-1.5 text-[#171717] hover:bg-[#fafafa] cursor-pointer"
                          >
                            <Wallet className="size-3.5" />
                          </button>
                        ) : null}
                        {onOpenStore ? (
                          <button
                            type="button"
                            onClick={() => onOpenStore(p.id)}
                            className="inline-flex items-center gap-1 rounded-md border border-[#d5d7da] bg-white px-2.5 py-1 text-xs font-medium text-[#171717] hover:bg-[#fafafa] cursor-pointer"
                          >
                            <span>360°</span>
                            <ArrowRight className="size-3" />
                          </button>
                        ) : (
                          <Link
                            to="/partners/$partnerId"
                            params={{ partnerId: p.id }}
                            className="inline-flex items-center gap-1 rounded-md border border-[#d5d7da] bg-white px-2.5 py-1 text-xs font-medium text-[#171717] hover:bg-[#fafafa]"
                          >
                            <span>360°</span>
                            <ArrowRight className="size-3" />
                          </Link>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {partners.map((p) => (
            <div
              key={p.id}
              className="rounded-lg border border-[#e5e5e5] bg-white p-4 flex flex-col justify-between gap-3 hover:border-[#286cf0]/45 transition-all"
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <Link
                      to="/partners/$partnerId"
                      params={{ partnerId: p.id }}
                      className="text-sm font-semibold text-[#171717] hover:text-[#286cf0] truncate block"
                    >
                      {p.businessName}
                    </Link>
                    <p className="text-[11px] text-[#717680] mt-0.5">
                      {p.ownerName} · {p.phone || "—"}
                    </p>
                  </div>
                  <StatusPill
                    value={p.status === "ACTIVE" ? (p.isOnline ? "Online" : "Offline") : p.status}
                  />
                </div>

                <div className="mt-3 grid grid-cols-3 gap-2">
                  <div className="rounded-lg border border-[#e5e5e5] bg-[#fafafa] p-2.5">
                    <p className="text-[10px] uppercase text-[#717680]">Today Net</p>
                    <p className="text-xs font-semibold tabular-nums text-[#286cf0]">
                      {formatInr(p.todayEarnings)}
                    </p>
                  </div>
                  <div className="rounded-lg border border-[#e5e5e5] bg-[#fafafa] p-2.5">
                    <p className="text-[10px] uppercase text-[#717680]">Lifetime</p>
                    <p className="text-xs font-semibold tabular-nums text-[#00a85b]">
                      {formatInr(p.lifetimeEarnings)}
                    </p>
                  </div>
                  <div className="rounded-lg border border-[#e5e5e5] bg-[#fafafa] p-2.5">
                    <p className="text-[10px] uppercase text-[#717680]">Wallet</p>
                    <p className="text-xs font-semibold tabular-nums text-[#171717]">
                      {formatInr(p.walletBalance)}
                    </p>
                  </div>
                </div>

                <div className="mt-2.5 flex items-center justify-between text-[11px] text-[#717680]">
                  <span className="inline-flex items-center gap-1">
                    <MapPin className="size-3 text-[#286cf0]" />
                    {p.city} ({p.pincode || "All"})
                  </span>
                  <span>
                    ★ {p.rating.toFixed(1)} · {p.lifetimeOrders} Orders
                  </span>
                </div>
              </div>

              <div className="pt-2.5 border-t border-[#e5e5e5] flex items-center justify-between gap-2">
                <span className="text-[11px] text-[#717680]">
                  KYC: <strong className="text-[#171717]">{p.kycStatus}</strong>
                </span>
                <Link
                  to="/partners/$partnerId"
                  params={{ partnerId: p.id }}
                  className="inline-flex items-center gap-1 rounded-md border border-[#d5d7da] bg-white px-3 py-1.5 text-xs font-medium text-[#171717] hover:bg-[#fafafa]"
                >
                  <span>Store 360°</span>
                  <ArrowRight className="size-3" />
                </Link>
              </div>
            </div>
          ))}
        </div>
      )}
    </PanelCard>
  );
}
