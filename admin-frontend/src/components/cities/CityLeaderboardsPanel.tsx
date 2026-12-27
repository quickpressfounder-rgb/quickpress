import { Link } from "@tanstack/react-router";
import { Award, ExternalLink, MapPin, Star, Store, Truck, User } from "lucide-react";

import { PanelCard } from "../layout/PagePrimitives";
import type {
  CityLeaderboardCaptain,
  CityLeaderboardCustomer,
  CityLeaderboardPartner,
} from "../../api/cities";
import { formatInr, formatTrackLabel } from "../../lib/cities-kpis";

export function CityLeaderboardsPanel({
  partners,
  riders,
  customers,
  scopeTitle = "Territory Leaderboards",
  onAssignPartnerPincodes,
  onAssignRiderPincodes,
}: {
  partners: CityLeaderboardPartner[];
  riders: CityLeaderboardCaptain[];
  customers: CityLeaderboardCustomer[];
  scopeTitle?: string;
  onAssignPartnerPincodes?: ((partner: CityLeaderboardPartner) => void) | undefined;
  onAssignRiderPincodes?: ((rider: CityLeaderboardCaptain) => void) | undefined;
}) {
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Award className="size-4 text-primary" />
          <h3 className="text-sm font-black text-foreground">{scopeTitle}</h3>
        </div>
        <span className="text-[11px] font-bold text-muted-foreground">
          Ranked strictly by reconciled non-cancelled GMV, completed deliveries &amp; customer spend
        </span>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        {/* Top Partner Stores */}
        <PanelCard
          title="Top Partner Laundromats"
          description="Ranked by reconciled order GMV"
          icon={<Store className="size-4" />}
        >
          {partners.length === 0 ? (
            <div className="py-8 text-center text-xs font-medium text-muted-foreground">
              No verified partner hubs in current territory scope.
            </div>
          ) : (
            <div className="space-y-2.5">
              {partners.slice(0, 6).map((p) => (
                <div
                  key={p.id}
                  className={`rounded-xl border p-3 transition-colors ${
                    p.rank === 1
                      ? "border-primary/40 bg-accent/35"
                      : "border-border bg-card hover:border-border/80"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-start gap-2.5 min-w-0">
                      <span
                        className={`flex size-6 shrink-0 items-center justify-center rounded-lg text-[11px] font-black tabular-nums ${
                          p.rank <= 3
                            ? "bg-primary text-primary-foreground"
                            : "border border-border bg-background text-muted-foreground"
                        }`}
                      >
                        #{p.rank}
                      </span>
                      <div className="min-w-0">
                        <p className="text-xs font-black text-foreground truncate">{p.name}</p>
                        <p className="text-[11px] font-semibold text-muted-foreground truncate">
                          {p.city || "—"}
                          {p.pincode ? ` • PIN ${p.pincode}` : ""}
                        </p>
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <p className="text-xs font-black tabular-nums text-foreground">
                        {formatInr(p.gmv)}
                      </p>
                      <p className="text-[10px] font-bold text-muted-foreground tabular-nums">
                        {p.orders} orders
                      </p>
                    </div>
                  </div>

                  <div className="mt-2.5 pt-2 border-t border-border/60 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="rounded-md border border-border bg-background px-1.5 py-0.5 text-[10px] font-bold text-foreground">
                        {formatTrackLabel(p.partnerTrack, p.usesOwnRiders)}
                      </span>
                      <span className="inline-flex items-center gap-0.5 text-[10px] font-bold text-muted-foreground">
                        <Star className="size-3 text-amber-500 fill-amber-500" />
                        {Number(p.rating || 5).toFixed(1)}
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5">
                      {onAssignPartnerPincodes ? (
                        <button
                          type="button"
                          onClick={() => onAssignPartnerPincodes(p)}
                          className="inline-flex items-center gap-1 rounded-lg border border-border bg-background px-2 py-1 text-[10px] font-bold text-foreground hover:bg-accent cursor-pointer"
                        >
                          <MapPin className="size-3" />
                          <span>PINs</span>
                        </button>
                      ) : null}
                      <Link
                        to="/crm/$entityType/$entityId"
                        params={{ entityType: "partner", entityId: p.id }}
                        className="inline-flex items-center gap-1 rounded-lg border border-border bg-background px-2 py-1 text-[10px] font-bold text-primary hover:bg-accent"
                      >
                        <span>360°</span>
                        <ExternalLink className="size-2.5" />
                      </Link>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </PanelCard>

        {/* Top Delivery Captains */}
        <PanelCard
          title="Top Delivery Captains"
          description="Ranked by verified deliveries & earnings"
          icon={<Truck className="size-4" />}
        >
          {riders.length === 0 ? (
            <div className="py-8 text-center text-xs font-medium text-muted-foreground">
              No stationed captains in current territory scope.
            </div>
          ) : (
            <div className="space-y-2.5">
              {riders.slice(0, 6).map((r) => (
                <div
                  key={r.id}
                  className={`rounded-xl border p-3 transition-colors ${
                    r.rank === 1
                      ? "border-primary/40 bg-accent/35"
                      : "border-border bg-card hover:border-border/80"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-start gap-2.5 min-w-0">
                      <span
                        className={`flex size-6 shrink-0 items-center justify-center rounded-lg text-[11px] font-black tabular-nums ${
                          r.rank <= 3
                            ? "bg-primary text-primary-foreground"
                            : "border border-border bg-background text-muted-foreground"
                        }`}
                      >
                        #{r.rank}
                      </span>
                      <div className="min-w-0">
                        <p className="text-xs font-black text-foreground truncate">{r.name}</p>
                        <p className="text-[11px] font-semibold text-muted-foreground truncate">
                          {r.city || "—"}
                          {r.pincode ? ` • PIN ${r.pincode}` : ""}
                        </p>
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <p className="text-xs font-black tabular-nums text-foreground">
                        {r.deliveries} Trips
                      </p>
                      <p className="text-[10px] font-bold text-primary tabular-nums">
                        {formatInr(r.earnings)}
                      </p>
                    </div>
                  </div>

                  <div className="mt-2.5 pt-2 border-t border-border/60 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <span
                        className={`rounded-md border px-1.5 py-0.5 text-[10px] font-bold ${
                          r.liveState === "Online"
                            ? "border-primary/35 bg-background text-primary"
                            : "border-border bg-background text-muted-foreground"
                        }`}
                      >
                        {r.liveState || "Offline"}
                      </span>
                      <span className="text-[10px] font-bold text-muted-foreground truncate max-w-[100px]">
                        {r.plate && r.plate !== "—" ? r.plate : r.vehicle}
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5">
                      {onAssignRiderPincodes ? (
                        <button
                          type="button"
                          onClick={() => onAssignRiderPincodes(r)}
                          className="inline-flex items-center gap-1 rounded-lg border border-border bg-background px-2 py-1 text-[10px] font-bold text-foreground hover:bg-accent cursor-pointer"
                        >
                          <MapPin className="size-3" />
                          <span>PINs</span>
                        </button>
                      ) : null}
                      <Link
                        to="/crm/$entityType/$entityId"
                        params={{ entityType: "rider", entityId: r.id }}
                        className="inline-flex items-center gap-1 rounded-lg border border-border bg-background px-2 py-1 text-[10px] font-bold text-primary hover:bg-accent"
                      >
                        <span>360°</span>
                        <ExternalLink className="size-2.5" />
                      </Link>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </PanelCard>

        {/* Top Territory Customers */}
        <PanelCard
          title="Top Territory Customers"
          description="Ranked by verified spend & order repeat rate"
          icon={<User className="size-4" />}
        >
          {customers.length === 0 ? (
            <div className="py-8 text-center text-xs font-medium text-muted-foreground">
              No verified customer orders in current territory scope.
            </div>
          ) : (
            <div className="space-y-2.5">
              {customers.slice(0, 6).map((cu) => (
                <div
                  key={cu.id}
                  className={`rounded-xl border p-3 transition-colors ${
                    cu.rank === 1
                      ? "border-primary/40 bg-accent/35"
                      : "border-border bg-card hover:border-border/80"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-start gap-2.5 min-w-0">
                      <span
                        className={`flex size-6 shrink-0 items-center justify-center rounded-lg text-[11px] font-black tabular-nums ${
                          cu.rank <= 3
                            ? "bg-primary text-primary-foreground"
                            : "border border-border bg-background text-muted-foreground"
                        }`}
                      >
                        #{cu.rank}
                      </span>
                      <div className="min-w-0">
                        <p className="text-xs font-black text-foreground truncate">{cu.name}</p>
                        <p className="text-[11px] font-semibold text-muted-foreground truncate">
                          {cu.city || "—"}
                          {cu.pincode ? ` • PIN ${cu.pincode}` : ""}
                        </p>
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <p className="text-xs font-black tabular-nums text-foreground">
                        {formatInr(cu.spend)}
                      </p>
                      <p className="text-[10px] font-bold text-muted-foreground tabular-nums">
                        {cu.orders} orders
                      </p>
                    </div>
                  </div>

                  <div className="mt-2.5 pt-2 border-t border-border/60 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      {cu.isVip ? (
                        <span className="rounded-md border border-primary/35 bg-background px-1.5 py-0.5 text-[10px] font-black text-primary">
                          VIP Member
                        </span>
                      ) : (
                        <span className="text-[10px] font-semibold text-muted-foreground">
                          {cu.phone || "Registered Customer"}
                        </span>
                      )}
                    </div>

                    <Link
                      to="/crm/$entityType/$entityId"
                      params={{ entityType: "customer", entityId: cu.id }}
                      className="inline-flex items-center gap-1 rounded-lg border border-border bg-background px-2 py-1 text-[10px] font-bold text-primary hover:bg-accent"
                    >
                      <span>360°</span>
                      <ExternalLink className="size-2.5" />
                    </Link>
                  </div>
                </div>
              ))}
            </div>
          )}
        </PanelCard>
      </div>
    </div>
  );
}

