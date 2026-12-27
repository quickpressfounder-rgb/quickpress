import { useState } from "react";
import { Link } from "@tanstack/react-router";
import {
  AlertTriangle,
  Bike,
  Building2,
  CheckCircle2,
  ExternalLink,
  LayoutGrid,
  List,
  Phone,
  ShieldAlert,
  Star,
  Wallet,
} from "lucide-react";

import { PanelCard } from "../layout/PagePrimitives";
import { StatusPill } from "../AdminUI";
import type { RiderCommandRow } from "../../api/riders";
import { formatRiderInr } from "../../lib/riders-kpis";

export function RiderDirectoryTable({
  riders,
  loading,
  onOpen360,
  onQuickApprove,
  onQuickWallet,
}: {
  riders: RiderCommandRow[];
  loading: boolean;
  onOpen360: (riderId: string) => void;
  onQuickApprove: (rider: RiderCommandRow) => void;
  onQuickWallet: (rider: RiderCommandRow) => void;
}) {
  const [viewMode, setViewMode] = useState<"table" | "cards">("table");

  return (
    <PanelCard
      title={`Fleet Roster Directory (${riders.length})`}
      description="QuickPress Captains & Partner Own-Fleet Store Staff — tap any row for Rider 360°"
      actions={
        <div className="flex items-center rounded-lg border border-[#e5e5e5] bg-[#f5f5f5] p-0.5">
          <button
            type="button"
            onClick={() => setViewMode("table")}
            className={`flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium cursor-pointer ${
              viewMode === "table" ? "bg-white text-[#171717] shadow-2xs" : "text-[#717680]"
            }`}
          >
            <List className="size-3.5" /> Table
          </button>
          <button
            type="button"
            onClick={() => setViewMode("cards")}
            className={`flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium cursor-pointer ${
              viewMode === "cards" ? "bg-white text-[#171717] shadow-2xs" : "text-[#717680]"
            }`}
          >
            <LayoutGrid className="size-3.5" /> Cards
          </button>
        </div>
      }
    >
      {loading && riders.length === 0 ? (
        <div className="h-48 rounded-lg bg-[#f5f5f5] animate-pulse" />
      ) : viewMode === "cards" ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 tabular-nums">
          {riders.map((r) => (
            <div
              key={r.id}
              onClick={() => onOpen360(r.rawId || r.id)}
              className="rounded-lg border border-[#e5e5e5] bg-white p-4 hover:border-[#286cf0] cursor-pointer flex flex-col justify-between gap-3 transition-colors"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  {r.profilePhoto ? (
                    <img
                      src={r.profilePhoto}
                      alt={r.name}
                      className="size-10 shrink-0 rounded-lg object-cover border border-[#e5e5e5]"
                    />
                  ) : (
                    <div className="flex size-10 shrink-0 items-center justify-center rounded-lg border border-[#e5e5e5] bg-[#fafafa] text-xs font-semibold text-[#286cf0]">
                      {r.name.slice(0, 2).toUpperCase()}
                    </div>
                  )}
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-[#171717] truncate">{r.name}</p>
                    <p className="text-[11px] font-mono text-[#717680] truncate">{r.id}</p>
                  </div>
                </div>
                <StatusPill value={r.liveState} />
              </div>

              <div className="flex items-center justify-between text-[11px] text-[#717680]">
                <span className="inline-flex items-center gap-1 font-medium text-[#171717]">
                  {r.riderType === "partner_own_fleet" ? (
                    <>
                      <Building2 className="size-3 text-[#286cf0]" />
                      Own Fleet · {r.employerPartnerName || "Store"}
                    </>
                  ) : (
                    <>
                      <Bike className="size-3 text-[#286cf0]" />
                      Captain · {r.vehicle} ({r.plate})
                    </>
                  )}
                </span>
                <span>{r.city}</span>
              </div>

              <div className="grid grid-cols-3 gap-2 rounded-lg border border-[#e5e5e5] bg-[#fafafa] p-2.5 text-center">
                <div>
                  <p className="text-[10px] text-[#717680]">Trips</p>
                  <p className="text-xs font-semibold text-[#171717]">{r.trips}</p>
                </div>
                <div>
                  <p className="text-[10px] text-[#717680]">Earnings</p>
                  <p className="text-xs font-semibold text-[#00a85b]">
                    {r.riderType === "partner_own_fleet" ? "₹0" : formatRiderInr(r.lifetimeEarnings)}
                  </p>
                </div>
                <div>
                  <p className="text-[10px] text-[#717680]">COD Float</p>
                  <p className={`text-xs font-semibold ${r.codOverLimit ? "text-[#eb4137]" : "text-[#171717]"}`}>
                    {formatRiderInr(r.codCashInHand)}
                  </p>
                </div>
              </div>

              <div className="flex items-center justify-between gap-2 pt-1 border-t border-[#e5e5e5]" onClick={(e) => e.stopPropagation()}>
                <StatusPill value={r.status} />
                <button
                  type="button"
                  onClick={() => onOpen360(r.rawId || r.id)}
                  className="inline-flex items-center gap-1 rounded-md border border-[#d5d7da] bg-white px-2.5 py-1 text-xs font-medium text-[#171717] hover:bg-[#fafafa] cursor-pointer"
                >
                  Open 360° <ExternalLink className="size-3" />
                </button>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-[#e5e5e5] bg-white">
          <table className="table-default">
            <thead>
              <tr>
                <th>Rider / ID</th>
                <th>City &amp; Vehicle</th>
                <th className="text-right">Today</th>
                <th className="text-right">Lifetime Payout</th>
                <th className="text-right">COD Float</th>
                <th>Rating &amp; Alerts</th>
                <th>Status</th>
                <th className="text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {riders.map((r) => (
                <tr
                  key={r.id}
                  onClick={() => onOpen360(r.rawId || r.id)}
                  className="cursor-pointer"
                >
                  <td>
                    <div className="flex items-center gap-3">
                      {r.profilePhoto ? (
                        <img
                          src={r.profilePhoto}
                          alt={r.name}
                          className="size-9 shrink-0 rounded-lg object-cover border border-[#e5e5e5]"
                        />
                      ) : (
                        <div className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-[#e5e5e5] bg-[#fafafa] text-xs font-semibold text-[#286cf0]">
                          {r.name.slice(0, 2).toUpperCase()}
                        </div>
                      )}
                      <div className="min-w-0">
                        <p className="font-semibold text-[#171717] flex items-center gap-1.5 whitespace-nowrap">
                          <span>{r.name}</span>
                          {r.riderType === "partner_own_fleet" ? (
                            <span className="rounded bg-[#286cf0]/10 px-1.5 py-0.5 text-[10px] font-medium text-[#286cf0]">
                              Own Fleet
                            </span>
                          ) : null}
                        </p>
                        <p className="text-[11px] text-[#717680] whitespace-nowrap">
                          <span className="font-mono">{r.id}</span>
                          {r.phone && r.phone !== "—" ? ` · ${r.phone}` : ""}
                        </p>
                        {r.riderType === "partner_own_fleet" && r.employerPartnerId ? (
                          <Link
                            to={"/partners/$partnerId" as any}
                            params={{ partnerId: r.employerPartnerId } as any}
                            onClick={(e) => e.stopPropagation()}
                            className="text-[11px] text-[#286cf0] hover:underline whitespace-nowrap"
                          >
                            Store: {r.employerPartnerName || r.employerPartnerId}
                          </Link>
                        ) : null}
                      </div>
                    </div>
                  </td>
                  <td className="whitespace-nowrap">
                    <p className="font-medium text-[#171717]">
                      {r.city}{r.pincode && r.pincode !== "—" ? ` (${r.pincode})` : ""}
                    </p>
                    <p className="text-[11px] text-[#717680]">
                      {r.vehicle}{r.plate && r.plate !== "—" ? ` · ${r.plate}` : ""}
                    </p>
                  </td>
                  <td className="text-right tabular-nums whitespace-nowrap">
                    <p className="font-semibold text-[#171717]">
                      {r.riderType === "partner_own_fleet" ? "₹0" : formatRiderInr(r.todayEarnings)}
                    </p>
                    {r.todayTrips > 0 ? (
                      <p className="text-[11px] text-[#717680]">{r.todayTrips} trips</p>
                    ) : null}
                  </td>
                  <td className="text-right tabular-nums whitespace-nowrap">
                    <p className="font-semibold text-[#00a85b]">
                      {r.riderType === "partner_own_fleet" ? "Salaried (₹0)" : formatRiderInr(r.lifetimeEarnings)}
                    </p>
                    {(r.trips > 0 || r.pendingPayout > 0) ? (
                      <p className="text-[11px] text-[#717680]">
                        {r.trips} trips{r.pendingPayout > 0 ? ` · Pend ${formatRiderInr(r.pendingPayout)}` : ""}
                      </p>
                    ) : null}
                  </td>
                  <td className="text-right tabular-nums whitespace-nowrap">
                    <p className={`font-semibold ${r.codOverLimit ? "text-[#eb4137]" : "text-[#171717]"}`}>
                      {formatRiderInr(r.codCashInHand)}
                    </p>
                    {r.codOverLimit ? (
                      <p className="text-[11px] text-[#eb4137] font-medium">Over Limit</p>
                    ) : r.walletBalance > 0 ? (
                      <p className="text-[11px] text-[#717680]">Wallet {formatRiderInr(r.walletBalance)}</p>
                    ) : null}
                  </td>
                  <td className="whitespace-nowrap">
                    <p className="font-medium text-[#171717] inline-flex items-center gap-1">
                      <Star className="size-3.5 text-amber-500 fill-amber-500" /> {r.rating}
                    </p>
                    {r.riskFlags.length > 0 ? (
                      <p className="text-[11px] text-[#eb4137] flex items-center gap-1 mt-0.5">
                        <AlertTriangle className="size-3 shrink-0" /> {r.riskFlags[0]}
                      </p>
                    ) : r.openTicketsCount > 0 ? (
                      <p className="text-[11px] text-amber-700 mt-0.5">{r.openTicketsCount} open ticket</p>
                    ) : null}
                  </td>
                  <td className="whitespace-nowrap">
                    <div className="flex flex-col gap-1 items-start">
                      <StatusPill value={r.status} />
                      <span className="text-[11px] text-[#717680]">
                        KYC {r.kycStatus} · {r.liveState}
                      </span>
                    </div>
                  </td>
                  <td className="text-right whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                    <div className="inline-flex items-center gap-1">
                      {(r.status === "PENDING_APPROVAL" || r.status === "RESUBMITTED") ? (
                        <button
                          type="button"
                          onClick={() => onQuickApprove(r)}
                          className="inline-flex items-center gap-1 rounded-md bg-[#00a85b] px-2 py-1 text-[11px] font-medium text-white hover:bg-[#008f4d] cursor-pointer"
                          title="Approve KYC"
                        >
                          <CheckCircle2 className="size-3" />
                        </button>
                      ) : null}
                      <button
                        type="button"
                        onClick={() => onQuickWallet(r)}
                        className="inline-flex items-center gap-1 rounded-md border border-[#d5d7da] bg-white px-2 py-1 text-[11px] font-medium text-[#171717] hover:bg-[#fafafa] cursor-pointer"
                        title="Wallet & COD Adjustment"
                      >
                        <Wallet className="size-3" />
                      </button>
                      {r.phone && r.phone !== "—" ? (
                        <a
                          href={`tel:${r.phone}`}
                          className="inline-flex items-center justify-center rounded-md border border-[#d5d7da] bg-white px-2 py-1 text-[11px] text-[#171717] hover:bg-[#fafafa]"
                          title="Call Rider"
                        >
                          <Phone className="size-3" />
                        </a>
                      ) : null}
                      <button
                        type="button"
                        onClick={() => onOpen360(r.rawId || r.id)}
                        className="inline-flex items-center gap-1 rounded-md border border-[#d5d7da] bg-white px-2.5 py-1 text-[11px] font-medium text-[#171717] hover:bg-[#fafafa] cursor-pointer"
                      >
                        360° →
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
              {riders.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-10 text-center text-xs text-[#717680]">
                    <ShieldAlert className="size-5 mx-auto mb-1 text-[#717680]/60" />
                    No riders match the active filter.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
      )}
    </PanelCard>
  );
}

