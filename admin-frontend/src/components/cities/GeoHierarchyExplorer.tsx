import { Link } from "@tanstack/react-router";
import {
  ArrowRight,
  Building2,
  Edit3,
  Globe,
  MapPin,
  Plus,
  Settings2,
  Store,
  Trash2,
  Truck,
} from "lucide-react";

import { PanelCard } from "../layout/PagePrimitives";
import type {
  CityCommandEntry,
  PincodeHierarchyRow,
  StateHierarchySummary,
} from "../../api/cities";
import { formatInr } from "../../lib/cities-kpis";

export function GeoHierarchyExplorer({
  states,
  cities,
  pincodeHierarchy,
  selectedState,
  onSelectState,
  onOpenAddState,
  onDeleteState,
  onOpenAddCity,
  onEditCity,
  onToggleCityStatus,
  onDeleteCity,
  onOpenAddPincode,
  onEditPincode,
  onDeletePincode,
  onAddSector,
}: {
  states: StateHierarchySummary[];
  cities: CityCommandEntry[];
  pincodeHierarchy: PincodeHierarchyRow[];
  selectedState: string;
  onSelectState: (stateName: string) => void;
  onOpenAddState: () => void;
  onDeleteState: (stateName: string) => void;
  onOpenAddCity: (defaultState?: string) => void;
  onEditCity: (city: CityCommandEntry) => void;
  onToggleCityStatus: (city: CityCommandEntry, nextStatus: "Live" | "Pilot" | "Paused") => void;
  onDeleteCity: (city: CityCommandEntry) => void;
  onOpenAddPincode: (city: CityCommandEntry) => void;
  onEditPincode: (row: PincodeHierarchyRow) => void;
  onDeletePincode: (row: PincodeHierarchyRow) => void;
  onAddSector: (row: PincodeHierarchyRow) => void;
}) {
  return (
    <div className="space-y-5">
      {/* Level 1: State Territory Directory */}
      <PanelCard
        title="Level 1 — State Territory Registry"
        description="Select a State to filter child City Hubs & Pincodes, or register a new Indian State"
        icon={<Globe className="size-4" />}
        actions={
          <button
            type="button"
            onClick={onOpenAddState}
            className="inline-flex items-center gap-1.5 h-8 rounded-xl border border-border bg-background px-3 text-xs font-bold text-foreground hover:bg-accent cursor-pointer"
          >
            <Plus className="size-3.5" />
            <span>Add State</span>
          </button>
        }
      >
        {states.length === 0 ? (
          <div className="py-6 text-center text-xs font-medium text-muted-foreground">
            No Indian States registered yet. Click Add State to start building territory hierarchy.
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {states.map((st) => {
              const active = selectedState.toLowerCase() === st.state.toLowerCase();
              return (
                <div
                  key={st.state}
                  className={`rounded-xl border p-3.5 transition-all flex flex-col justify-between gap-2.5 ${
                    active
                      ? "border-primary bg-accent/40 shadow-2xs"
                      : "border-border bg-card hover:border-primary/40"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => onSelectState(active ? "all" : st.state)}
                    className="text-left w-full cursor-pointer"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-black text-foreground truncate">
                        {st.state}
                      </span>
                      <span className="rounded-md border border-border bg-background px-1.5 py-0.5 text-[10px] font-bold text-muted-foreground shrink-0">
                        {st.code || st.region || "IN"}
                      </span>
                    </div>
                    <p className="mt-1 text-[11px] font-semibold text-muted-foreground">
                      {st.citiesCount} Cities • {st.pincodesCount} PINs • {st.partners} Stores
                    </p>
                  </button>

                  <div className="pt-2 border-t border-border/60 flex items-center justify-between gap-2">
                    <div>
                      <p className="text-xs font-black tabular-nums text-foreground">
                        {formatInr(st.gmv)}
                      </p>
                      <p className="text-[10px] font-semibold text-muted-foreground">
                        {st.orders} orders
                      </p>
                    </div>

                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => onOpenAddCity(st.state)}
                        title={`Launch city inside ${st.state}`}
                        className="inline-flex items-center gap-1 rounded-lg border border-border bg-background px-2 py-1 text-[10px] font-bold text-foreground hover:bg-accent cursor-pointer"
                      >
                        <Plus className="size-3" />
                        <span>City</span>
                      </button>
                      {st.citiesCount === 0 ? (
                        <button
                          type="button"
                          onClick={() => onDeleteState(st.state)}
                          title="Delete empty state"
                          className="inline-flex items-center justify-center rounded-lg border border-border bg-background p-1 text-destructive hover:bg-destructive/10 cursor-pointer"
                        >
                          <Trash2 className="size-3" />
                        </button>
                      ) : null}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </PanelCard>

      {/* Level 2: Operating City Hubs & Inline City-Wise KPIs */}
      <PanelCard
        title="Level 2 — Operating City Hubs"
        description="Tap Open City 360° on any city card for City-Wise KPIs, Pincode breakdown & Leaderboards"
        icon={<Building2 className="size-4" />}
        actions={
          <button
            type="button"
            onClick={() => onOpenAddCity(selectedState !== "all" ? selectedState : undefined)}
            className="inline-flex items-center gap-1.5 h-8 rounded-xl bg-primary px-3 text-xs font-bold text-primary-foreground hover:opacity-95 cursor-pointer"
          >
            <Plus className="size-3.5" />
            <span>Launch New City</span>
          </button>
        }
      >
        {cities.length === 0 ? (
          <div className="py-10 text-center text-xs font-medium text-muted-foreground">
            No operating cities match the current State/Tier/Status filter.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {cities.map((c) => {
              const fin = c.financials;
              const topPartner = c.topPartners?.[0];
              const topCustomer = c.topCustomers?.[0];
              const nextStatus: "Live" | "Pilot" | "Paused" =
                c.status === "Live" ? "Paused" : "Live";

              return (
                <div
                  key={c.id}
                  className="rounded-2xl border border-border bg-card p-4 flex flex-col justify-between gap-3.5 hover:border-primary/40 transition-all"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <Link
                            to="/cities/$cityId"
                            params={{ cityId: c.id }}
                            className="text-base font-black text-foreground hover:text-primary truncate"
                          >
                            {c.city}
                          </Link>
                          <span className="rounded-md border border-border bg-background px-1.5 py-0.5 text-[10px] font-bold text-muted-foreground">
                            {c.tier || "Tier-2"}
                          </span>
                        </div>
                        <p className="text-[11px] font-semibold text-muted-foreground mt-0.5">
                          {c.state}
                          {c.district && c.district !== c.city ? ` • ${c.district} Dist.` : ""} •{" "}
                          {c.deliveryRadiusKm}km radius
                        </p>
                      </div>

                      <button
                        type="button"
                        onClick={() => onToggleCityStatus(c, nextStatus)}
                        className={`rounded-lg border px-2 py-0.5 text-[10px] font-black cursor-pointer shrink-0 ${
                          c.status === "Live"
                            ? "border-primary/35 bg-background text-primary"
                            : c.status === "Pilot"
                            ? "border-amber-500/35 bg-background text-amber-700"
                            : "border-destructive/35 bg-background text-destructive"
                        }`}
                      >
                        {c.status}
                      </button>
                    </div>

                    {/* City-Wise KPI Micro Grid */}
                    <div className="mt-3 grid grid-cols-3 gap-2">
                      <div className="rounded-xl border border-border bg-background px-2.5 py-2">
                        <p className="text-[10px] font-bold uppercase text-muted-foreground">GMV</p>
                        <p className="text-xs font-black tabular-nums text-foreground">
                          {formatInr(fin?.grossRevenue || 0)}
                        </p>
                      </div>
                      <div className="rounded-xl border border-border bg-background px-2.5 py-2">
                        <p className="text-[10px] font-bold uppercase text-muted-foreground">Comm.</p>
                        <p className="text-xs font-black tabular-nums text-primary">
                          {formatInr(fin?.platformCommission || 0)}
                        </p>
                      </div>
                      <div className="rounded-xl border border-border bg-background px-2.5 py-2">
                        <p className="text-[10px] font-bold uppercase text-muted-foreground">Orders</p>
                        <p className="text-xs font-black tabular-nums text-foreground">
                          {fin?.totalOrders || 0}
                        </p>
                      </div>
                    </div>

                    {/* Mapped Pincodes & Supply Row */}
                    <div className="mt-3 flex flex-wrap items-center gap-1.5">
                      <span className="inline-flex items-center gap-1 rounded-md border border-border bg-background px-2 py-0.5 text-[10px] font-bold text-foreground">
                        <MapPin className="size-3 text-primary" />
                        {(c.pincodes || []).length} PINs
                      </span>
                      <span className="inline-flex items-center gap-1 rounded-md border border-border bg-background px-2 py-0.5 text-[10px] font-bold text-foreground">
                        <Store className="size-3 text-muted-foreground" />
                        {c.totalPartners} Stores
                      </span>
                      <span className="inline-flex items-center gap-1 rounded-md border border-border bg-background px-2 py-0.5 text-[10px] font-bold text-foreground">
                        <Truck className="size-3 text-muted-foreground" />
                        {c.onlineRiders}/{c.totalRiders} Fleet
                      </span>
                      <span className="text-[10px] font-semibold text-muted-foreground ml-auto">
                        Base ₹{c.baseDeliveryFee} • MOV ₹{c.minOrderValue}
                      </span>
                    </div>

                    {/* Top Performers Preview */}
                    {(topPartner || topCustomer) && (
                      <div className="mt-2.5 pt-2.5 border-t border-border/60 space-y-1 text-[11px]">
                        {topPartner ? (
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-muted-foreground font-semibold truncate">
                              #1 Store: <strong className="text-foreground">{topPartner.name}</strong>
                            </span>
                            <span className="font-bold tabular-nums text-foreground shrink-0">
                              {formatInr(topPartner.gmv)}
                            </span>
                          </div>
                        ) : null}
                        {topCustomer ? (
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-muted-foreground font-semibold truncate">
                              #1 Customer:{" "}
                              <strong className="text-foreground">{topCustomer.name}</strong>
                            </span>
                            <span className="font-bold tabular-nums text-foreground shrink-0">
                              {formatInr(topCustomer.spend)}
                            </span>
                          </div>
                        ) : null}
                      </div>
                    )}
                  </div>

                  {/* Action Footer */}
                  <div className="pt-2.5 border-t border-border/70 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => onOpenAddPincode(c)}
                        className="inline-flex items-center gap-1 rounded-xl border border-border bg-background px-2.5 py-1.5 text-[11px] font-bold text-foreground hover:bg-accent cursor-pointer"
                      >
                        <Plus className="size-3" />
                        <span>Add PIN</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onEditCity(c)}
                        title="Edit City Settings"
                        className="inline-flex items-center justify-center rounded-xl border border-border bg-background p-1.5 text-muted-foreground hover:text-foreground hover:bg-accent cursor-pointer"
                      >
                        <Settings2 className="size-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteCity(c)}
                        title="Delete City"
                        className="inline-flex items-center justify-center rounded-xl border border-border bg-background p-1.5 text-destructive hover:bg-destructive/10 cursor-pointer"
                      >
                        <Trash2 className="size-3.5" />
                      </button>
                    </div>

                    <Link
                      to="/cities/$cityId"
                      params={{ cityId: c.id }}
                      className="inline-flex items-center gap-1 rounded-xl bg-primary px-3 py-1.5 text-[11px] font-bold text-primary-foreground hover:opacity-95"
                    >
                      <span>City 360°</span>
                      <ArrowRight className="size-3" />
                    </Link>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </PanelCard>

      {/* Level 3 & 4: Master State -> City -> Pincode -> Sectors Directory */}
      <PanelCard
        title="Level 3 & 4 — Master State → City → Pincode → Sectors Matrix"
        description="Complete hierarchy mapping every 6-digit pincode to its local sectors, city hub, state, supply & GMV"
        icon={<MapPin className="size-4" />}
      >
        {pincodeHierarchy.length === 0 ? (
          <div className="py-10 text-center text-xs font-medium text-muted-foreground">
            No pincodes mapped in current filter scope. Add PINs inside any City Hub above.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-border bg-card text-[11px] font-black uppercase tracking-wider text-muted-foreground">
                  <th className="py-2.5 px-3">Pincode</th>
                  <th className="py-2.5 px-3">Sectors / Localities</th>
                  <th className="py-2.5 px-3">City Hub</th>
                  <th className="py-2.5 px-3">State</th>
                  <th className="py-2.5 px-3 text-right">Stores</th>
                  <th className="py-2.5 px-3 text-right">Fleet</th>
                  <th className="py-2.5 px-3 text-right">Orders</th>
                  <th className="py-2.5 px-3 text-right">GMV</th>
                  <th className="py-2.5 px-3">Fee / Status</th>
                  <th className="py-2.5 px-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/70 text-xs">
                {pincodeHierarchy.map((row) => (
                  <tr key={`${row.cityId}-${row.pincode}`} className="hover:bg-accent/25">
                    <td className="py-2.5 px-3 font-black tabular-nums text-primary">
                      {row.pincode}
                    </td>
                    <td className="py-2.5 px-3 max-w-[230px]">
                      <p className="font-bold text-foreground truncate">
                        {row.areaName || `${row.city} Sector`}
                      </p>
                      {row.topPartner ? (
                        <p className="text-[10px] font-semibold text-muted-foreground truncate">
                          Top Store: {row.topPartner.name}
                        </p>
                      ) : null}
                    </td>
                    <td className="py-2.5 px-3 font-bold">
                      <Link
                        to="/cities/$cityId"
                        params={{ cityId: row.cityId }}
                        className="text-foreground hover:text-primary underline-offset-2 hover:underline"
                      >
                        {row.city}
                      </Link>
                    </td>
                    <td className="py-2.5 px-3 font-semibold text-muted-foreground">{row.state}</td>
                    <td className="py-2.5 px-3 text-right font-bold tabular-nums">
                      {row.partnersCount}
                    </td>
                    <td className="py-2.5 px-3 text-right font-bold tabular-nums">
                      <span className="text-primary">{row.onlineRidersCount}</span>/{row.ridersCount}
                    </td>
                    <td className="py-2.5 px-3 text-right font-bold tabular-nums">{row.orders}</td>
                    <td className="py-2.5 px-3 text-right font-black tabular-nums text-foreground">
                      {formatInr(row.gmv)}
                    </td>
                    <td className="py-2.5 px-3">
                      <span className="rounded-md border border-border bg-card px-1.5 py-0.5 text-[10px] font-bold">
                        ₹{row.baseFee} • {row.status}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-right">
                      <div className="inline-flex items-center justify-end gap-1">
                        <button
                          type="button"
                          onClick={() => onAddSector(row)}
                          title="Add locality/sector"
                          className="rounded-lg border border-border bg-background px-2 py-1 text-[10px] font-bold text-foreground hover:bg-accent cursor-pointer"
                        >
                          + Sector
                        </button>
                        <button
                          type="button"
                          onClick={() => onEditPincode(row)}
                          title="Edit PIN"
                          className="rounded-lg border border-border bg-background p-1 text-muted-foreground hover:text-foreground hover:bg-accent cursor-pointer"
                        >
                          <Edit3 className="size-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeletePincode(row)}
                          title="Remove PIN from city"
                          className="rounded-lg border border-border bg-background p-1 text-destructive hover:bg-destructive/10 cursor-pointer"
                        >
                          <Trash2 className="size-3" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </PanelCard>
    </div>
  );
}

