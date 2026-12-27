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
import type { PartnerCommandRow } from "../../api/partners";
import {
  formatGstModeLabel,
  formatInr,
  formatPartnerTrack,
} from "../../lib/partners-kpis";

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
      description="Filterable across Track, GST Registration, Fleet Mode, KYC & Live Online readiness"
      icon={<Store className="size-4" />}
      actions={
        <div className="flex rounded-lg border border-input bg-background p-0.5 text-[11px] font-bold">
          <button
            type="button"
            onClick={() => setViewMode("table")}
            className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 cursor-pointer ${
              viewMode === "table"
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:text-foreground"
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
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <LayoutGrid className="size-3.5" />
            <span>Cards</span>
          </button>
        </div>
      }
    >
      {loading ? (
        <div className="py-12 text-center text-xs font-bold text-muted-foreground">
          Loading verified partner stores &amp; ledgers...
        </div>
      ) : partners.length === 0 ? (
        <div className="py-12 text-center text-xs font-medium text-muted-foreground">
          No partner stores match active Track / GST / Fleet / City / Status filters.
        </div>
      ) : viewMode === "table" ? (
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-border bg-card text-[10px] font-black uppercase tracking-wider text-muted-foreground">
                <th className="py-2.5 px-3">Partner Store</th>
                <th className="py-2.5 px-3">Owner / Contact</th>
                <th className="py-2.5 px-3">Track · GST · Fleet</th>
                <th className="py-2.5 px-3">Rate · MOV</th>
                <th className="py-2.5 px-3">City / PIN</th>
                <th className="py-2.5 px-3 text-right">Orders</th>
                <th className="py-2.5 px-3 text-right">Today Net</th>
                <th className="py-2.5 px-3 text-right">Lifetime Net</th>
                <th className="py-2.5 px-3 text-right">Wallet / Due</th>
                <th className="py-2.5 px-3">Rating · Issues</th>
                <th className="py-2.5 px-3">KYC · Status</th>
                <th className="py-2.5 px-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/70 text-xs">
              {partners.map((p) => {
                const trackLabel = formatPartnerTrack(p.partnerType);
                const gstLabel = formatGstModeLabel(p.gstRegistrationType);
                const fleetLabel = p.usesOwnRiders ? "Own Fleet" : "QP Fleet";
                const showAlert =
                  p.gstThresholdAlertLevel && p.gstThresholdAlertLevel !== "none";

                return (
                  <tr key={p.id} className="hover:bg-accent/25 transition-colors">
                    <td className="py-2.5 px-3">
                      <Link
                        to="/partners/$partnerId"
                        params={{ partnerId: p.id }}
                        className="flex items-center gap-2.5 group"
                      >
                        <div className="relative size-9 rounded-xl border border-border bg-card flex items-center justify-center font-black text-xs text-primary overflow-hidden shrink-0">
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
                            className={`absolute -bottom-0.5 -right-0.5 size-2.5 rounded-full border-2 border-background ${
                              p.isOnline ? "bg-primary" : "bg-muted-foreground/50"
                            }`}
                          />
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="font-black text-foreground group-hover:text-primary truncate max-w-[170px]">
                              {p.businessName}
                            </span>
                            {p.resubmitted ? (
                              <span className="inline-flex items-center gap-0.5 rounded px-1 py-0.5 text-[9px] font-black border border-primary/35 bg-card text-primary">
                                <RefreshCw className="size-2.5" />
                                Resub
                              </span>
                            ) : null}
                          </div>
                          <p className="text-[10px] font-mono font-bold text-muted-foreground">
                            #{p.id}
                          </p>
                        </div>
                      </Link>
                    </td>

                    <td className="py-2.5 px-3">
                      <p className="font-bold text-foreground truncate max-w-[130px]">
                        {p.ownerName}
                      </p>
                      <p className="text-[11px] font-mono text-muted-foreground">
                        {p.phone || "—"}
                      </p>
                    </td>

                    <td className="py-2.5 px-3">
                      <div className="flex flex-wrap gap-1 max-w-[190px]">
                        <span
                          className={`rounded-md border px-1.5 py-0.5 text-[10px] font-bold ${
                            p.partnerType === "franchise_collab"
                              ? "border-primary/40 bg-accent/40 text-primary"
                              : "border-border bg-card text-foreground"
                          }`}
                        >
                          {trackLabel}
                          {p.parentBrandName ? ` · ${p.parentBrandName}` : ""}
                        </span>
                        <span
                          className={`rounded-md border px-1.5 py-0.5 text-[10px] font-bold ${
                            p.isGstRegistered
                              ? "border-primary/35 bg-background text-primary"
                              : "border-amber-500/35 bg-background text-amber-700"
                          }`}
                        >
                          {gstLabel}
                        </span>
                        <span className="rounded-md border border-border bg-background px-1.5 py-0.5 text-[10px] font-semibold text-muted-foreground">
                          {fleetLabel}
                        </span>
                      </div>
                    </td>

                    <td className="py-2.5 px-3">
                      <p className="font-black tabular-nums text-foreground">
                        {p.commissionRatePct}% Comm
                      </p>
                      <p className="text-[10px] font-semibold text-muted-foreground tabular-nums">
                        MOV ₹{p.minimumOrderValue}+
                      </p>
                    </td>

                    <td className="py-2.5 px-3">
                      <p className="font-bold text-foreground">{p.city}</p>
                      <p className="text-[10px] font-mono font-semibold text-primary">
                        PIN {(p.servicePincodes || []).slice(0, 2).join(", ") || p.pincode || "—"}
                      </p>
                    </td>

                    <td className="py-2.5 px-3 text-right">
                      <p className="font-black tabular-nums text-foreground">
                        {p.lifetimeOrders}
                      </p>
                      <p className="text-[10px] font-semibold text-muted-foreground tabular-nums">
                        Today {p.todayOrders}
                      </p>
                    </td>

                    <td className="py-2.5 px-3 text-right">
                      <p className="font-black tabular-nums text-primary">
                        {formatInr(p.todayEarnings)}
                      </p>
                      <p className="text-[10px] font-semibold text-muted-foreground tabular-nums">
                        GMV {formatInr(p.todayGmv)}
                      </p>
                    </td>

                    <td className="py-2.5 px-3 text-right">
                      <p className="font-black tabular-nums text-foreground">
                        {formatInr(p.lifetimeEarnings)}
                      </p>
                      <p className="text-[10px] font-semibold text-muted-foreground tabular-nums">
                        GMV {formatInr(p.lifetimeGmv)}
                      </p>
                    </td>

                    <td className="py-2.5 px-3 text-right">
                      <p className="font-black tabular-nums text-foreground">
                        {formatInr(p.walletBalance)}
                      </p>
                      <p className="text-[10px] font-semibold text-muted-foreground tabular-nums">
                        Due {formatInr(p.pendingSettlement)}
                      </p>
                    </td>

                    <td className="py-2.5 px-3">
                      <div className="flex items-center gap-1">
                        <Star className="size-3.5 text-amber-500 fill-amber-500" />
                        <span className="font-black tabular-nums">{p.rating.toFixed(1)}</span>
                      </div>
                      <p className="text-[10px] font-semibold text-muted-foreground">
                        {p.openComplaintsCount > 0 ? (
                          <span className="text-destructive font-bold">
                            {p.openComplaintsCount} open tkt
                          </span>
                        ) : (
                          `${p.complaintsCount} tkt`
                        )}
                      </p>
                    </td>

                    <td className="py-2.5 px-3">
                      <div className="flex flex-col gap-1">
                        <span
                          className={`rounded-md border px-1.5 py-0.5 text-[10px] font-bold text-center ${
                            p.kycStatus === "Verified"
                              ? "border-primary/35 bg-card text-primary"
                              : p.kycStatus === "Rejected"
                              ? "border-destructive/35 bg-destructive/10 text-destructive"
                              : "border-amber-500/35 bg-card text-amber-700"
                          }`}
                        >
                          {p.kycStatus}
                        </span>
                        <span className="text-[10px] font-bold text-muted-foreground text-center">
                          {p.status === "ACTIVE"
                            ? p.isOnline
                              ? "Live Online"
                              : "Offline"
                            : p.status.replace(/_/g, " ")}
                        </span>
                        {showAlert ? (
                          <span className="inline-flex items-center gap-0.5 text-[9px] font-black text-destructive">
                            <AlertTriangle className="size-2.5" />
                            GST {p.fyGmvUtilizationPct}%
                          </span>
                        ) : null}
                      </div>
                    </td>

                    <td className="py-2.5 px-3 text-right">
                      <div className="inline-flex items-center justify-end gap-1">
                        {p.status !== "ACTIVE" && onQuickApprove ? (
                          <button
                            type="button"
                            onClick={() => onQuickApprove(p)}
                            title="Approve Store Now"
                            className="rounded-lg border border-primary/40 bg-card p-1.5 text-primary hover:bg-accent cursor-pointer"
                          >
                            <Check className="size-3.5" />
                          </button>
                        ) : null}
                        {onQuickWallet ? (
                          <button
                            type="button"
                            onClick={() => onQuickWallet(p)}
                            title="Wallet Top-Up / Adjust"
                            className="rounded-lg border border-border bg-background p-1.5 text-foreground hover:bg-accent cursor-pointer"
                          >
                            <Wallet className="size-3.5" />
                          </button>
                        ) : null}
                        {onOpenStore ? (
                          <button
                            type="button"
                            onClick={() => onOpenStore(p.id)}
                            className="inline-flex items-center gap-1 rounded-lg bg-primary px-2.5 py-1.5 text-[11px] font-bold text-primary-foreground hover:opacity-95 cursor-pointer"
                          >
                            <span>360°</span>
                            <ArrowRight className="size-3" />
                          </button>
                        ) : (
                          <Link
                            to="/partners/$partnerId"
                            params={{ partnerId: p.id }}
                            className="inline-flex items-center gap-1 rounded-lg bg-primary px-2.5 py-1.5 text-[11px] font-bold text-primary-foreground hover:opacity-95"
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
              className="rounded-2xl border border-border bg-card p-4 flex flex-col justify-between gap-3 hover:border-primary/45 transition-all"
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <Link
                      to="/partners/$partnerId"
                      params={{ partnerId: p.id }}
                      className="text-sm font-black text-foreground hover:text-primary truncate block"
                    >
                      {p.businessName}
                    </Link>
                    <p className="text-[11px] font-semibold text-muted-foreground mt-0.5">
                      {p.ownerName} · {p.phone || "—"}
                    </p>
                  </div>
                  <span
                    className={`rounded-md border px-2 py-0.5 text-[10px] font-black shrink-0 ${
                      p.status === "ACTIVE"
                        ? "border-primary/35 bg-background text-primary"
                        : "border-amber-500/35 bg-background text-amber-700"
                    }`}
                  >
                    {p.status === "ACTIVE" ? (p.isOnline ? "Live" : "Offline") : p.status.replace(/_/g, " ")}
                  </span>
                </div>

                <div className="mt-2.5 flex flex-wrap gap-1">
                  <span className="rounded-md border border-border bg-background px-1.5 py-0.5 text-[10px] font-bold">
                    {formatPartnerTrack(p.partnerType)}
                  </span>
                  <span className="rounded-md border border-border bg-background px-1.5 py-0.5 text-[10px] font-bold text-primary">
                    {formatGstModeLabel(p.gstRegistrationType)}
                  </span>
                  <span className="rounded-md border border-border bg-background px-1.5 py-0.5 text-[10px] font-semibold text-muted-foreground">
                    {p.usesOwnRiders ? "Own Fleet" : "QP Fleet"} · {p.commissionRatePct}% Comm
                  </span>
                </div>

                <div className="mt-3 grid grid-cols-3 gap-2">
                  <div className="rounded-xl border border-border bg-background p-2.5">
                    <p className="text-[10px] font-bold uppercase text-muted-foreground">Today Net</p>
                    <p className="text-xs font-black tabular-nums text-primary">
                      {formatInr(p.todayEarnings)}
                    </p>
                  </div>
                  <div className="rounded-xl border border-border bg-background p-2.5">
                    <p className="text-[10px] font-bold uppercase text-muted-foreground">Lifetime</p>
                    <p className="text-xs font-black tabular-nums text-foreground">
                      {formatInr(p.lifetimeEarnings)}
                    </p>
                  </div>
                  <div className="rounded-xl border border-border bg-background p-2.5">
                    <p className="text-[10px] font-bold uppercase text-muted-foreground">Wallet</p>
                    <p className="text-xs font-black tabular-nums text-foreground">
                      {formatInr(p.walletBalance)}
                    </p>
                  </div>
                </div>

                <div className="mt-2.5 flex items-center justify-between text-[11px] font-semibold text-muted-foreground">
                  <span className="inline-flex items-center gap-1">
                    <MapPin className="size-3 text-primary" />
                    {p.city} ({p.pincode || "All"})
                  </span>
                  <span>
                    ★ {p.rating.toFixed(1)} · {p.lifetimeOrders} Orders
                  </span>
                </div>
              </div>

              <div className="pt-2.5 border-t border-border/70 flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold text-muted-foreground">
                  KYC: <strong className="text-foreground">{p.kycStatus}</strong>
                </span>
                <Link
                  to="/partners/$partnerId"
                  params={{ partnerId: p.id }}
                  className="inline-flex items-center gap-1 rounded-xl bg-primary px-3 py-1.5 text-[11px] font-bold text-primary-foreground hover:opacity-95"
                >
                  <span>Open Store 360°</span>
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

