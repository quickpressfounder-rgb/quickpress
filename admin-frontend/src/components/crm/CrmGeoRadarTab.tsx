import { useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { Building2, ExternalLink, MapPin, ShoppingBag, Truck } from "lucide-react";

import { AdminLiveMap } from "../AdminLiveMap";
import {
  AdaptiveDistributionChart,
  OrdersBarChart,
  RevenueAreaChart,
} from "../AdminCharts";
import { PanelCard } from "../layout/PagePrimitives";
import { adminRoutes } from "../../navigation/admin-routes";
import type { CrmCommandDataset, CrmEntityType } from "../../api/crm";

export function CrmGeoRadarTab({
  pulse,
  onOpenDossier,
}: {
  pulse: CrmCommandDataset | undefined;
  onOpenDossier: (entityType: CrmEntityType, id: string) => void;
}) {
  const navigate = useNavigate();
  const [distShape, setDistShape] = useState<"ring" | "bar">("ring");

  const timelinePoints = (pulse?.analytics.timeline || []).map((d) => ({
    label: d.date,
    value: Number(d.sales || 0),
    secondary: Number(d.profit || 0),
  }));

  const ordersTimelinePoints = (pulse?.analytics.timeline || []).map((d) => ({
    label: d.date,
    value: Number(d.orders || 0),
    secondary: Number(d.delivered || 0),
  }));

  const cityDistribution = (pulse?.finDataset?.cityWise || []).map((c) => ({
    label: c.city,
    value: Number(c.revenue || 0),
  }));

  return (
    <div className="space-y-4">
      {/* Live Interactive Spatial Map + Fleet Telemetry */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <PanelCard
          className="lg:col-span-9"
          title="Live Territory Map & GPS Telemetry"
          description="Real geocoded Store Hubs, Live Delivery Captains & In-Transit Order destinations"
        >
          <div className="-mx-5 -mb-5 overflow-hidden rounded-b-2xl">
            <AdminLiveMap
              className="h-[420px]"
              onSelectRider={(rid) => onOpenDossier("rider", rid)}
              onSelectOrder={(oid) =>
                void navigate({
                  to: adminRoutes.orders,
                  search: { inspect: oid } as any,
                })
              }
            />
          </div>
        </PanelCard>

        <PanelCard className="lg:col-span-3" title="Territory Readiness" description="Real-time supply counts">
          <div className="space-y-2.5 text-xs">
            {[
              { label: "Online Free Captains", val: pulse?.fleet.idleRiders || 0, tone: "text-emerald-700" },
              { label: "On Delivery Runs", val: pulse?.fleet.onDeliveryRiders || 0, tone: "text-primary" },
              { label: "Offline Captains", val: pulse?.fleet.offlineRiders || 0, tone: "text-muted-foreground" },
              { label: "Active Open Stores", val: `${pulse?.fleet.activePartners || 0} / ${pulse?.fleet.totalPartners || 0}`, tone: "text-foreground" },
              { label: "Delivered Orders", val: pulse?.summary.deliveredOrders || 0, tone: "text-emerald-700" },
              { label: "In-Flight Live", val: pulse?.summary.activeOrders || 0, tone: "text-primary" },
            ].map((row) => (
              <div
                key={row.label}
                className="flex items-center justify-between rounded-xl border border-border bg-card px-3 py-2.5"
              >
                <span className="font-semibold text-muted-foreground">{row.label}</span>
                <span className={`font-black tabular-nums ${row.tone}`}>{row.val}</span>
              </div>
            ))}
          </div>
        </PanelCard>
      </div>

      {/* Recharts Visual Analytics Row */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <PanelCard
          className="lg:col-span-5"
          title="Territory GMV Trajectory (IST)"
          description="Reconciled realized sales timeline"
        >
          <RevenueAreaChart data={timelinePoints} loading={!pulse} />
        </PanelCard>

        <PanelCard
          className="lg:col-span-4"
          title="Daily Order Volume"
          description="Total vs delivered throughput"
        >
          <OrdersBarChart data={ordersTimelinePoints} loading={!pulse} />
        </PanelCard>

        <PanelCard
          className="lg:col-span-3"
          title="City Share"
          actions={
            <div className="flex rounded-lg border border-border bg-card p-0.5 text-[10px] font-bold">
              <button
                type="button"
                onClick={() => setDistShape("ring")}
                className={`rounded px-2 py-0.5 cursor-pointer ${
                  distShape === "ring" ? "bg-primary text-primary-foreground" : "text-muted-foreground"
                }`}
              >
                Ring
              </button>
              <button
                type="button"
                onClick={() => setDistShape("bar")}
                className={`rounded px-2 py-0.5 cursor-pointer ${
                  distShape === "bar" ? "bg-primary text-primary-foreground" : "text-muted-foreground"
                }`}
              >
                Bar
              </button>
            </div>
          }
        >
          <AdaptiveDistributionChart
            data={cityDistribution}
            loading={!pulse}
            mode={distShape}
            centerLabel="GMV"
            valueFormat="inr"
          />
        </PanelCard>
      </div>

      {/* Pincode-Wise Operations Matrix */}
      <PanelCard
        title="Pincode-Wise Territory Performance"
        description="City + Pincode breakdown of booked orders, delivered fulfillment, realized GMV & refunds"
      >
        {!pulse?.pincodeWise || pulse.pincodeWise.length === 0 ? (
          <div className="py-8 text-center text-xs text-muted-foreground">No orders in current territory filter.</div>
        ) : (
          <div className="-mx-5 -my-5 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-border bg-card text-muted-foreground font-bold uppercase text-[10px]">
                <tr>
                  <th className="py-2.5 px-4">City</th>
                  <th className="py-2.5 px-4">Pincode</th>
                  <th className="py-2.5 px-4 text-right">Booked</th>
                  <th className="py-2.5 px-4 text-right">Delivered</th>
                  <th className="py-2.5 px-4 text-right">Realized GMV</th>
                  <th className="py-2.5 px-4 text-right">Refunds</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                {pulse.pincodeWise.map((p) => (
                  <tr key={`${p.city}-${p.pincode}`} className="hover:bg-card">
                    <td className="py-2.5 px-4 font-bold text-foreground flex items-center gap-1.5">
                      <MapPin className="size-3.5 text-primary" />
                      {p.city}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-muted-foreground">{p.pincode}</td>
                    <td className="py-2.5 px-4 text-right tabular-nums">{p.orders}</td>
                    <td className="py-2.5 px-4 text-right tabular-nums text-emerald-700 font-bold">{p.delivered}</td>
                    <td className="py-2.5 px-4 text-right tabular-nums font-black text-foreground">
                      ₹{Math.round(p.gmv).toLocaleString("en-IN")}
                    </td>
                    <td className="py-2.5 px-4 text-right tabular-nums text-destructive font-bold">
                      ₹{Math.round(p.refunds).toLocaleString("en-IN")}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </PanelCard>

      {/* Live Orders Stream */}
      <PanelCard
        title="Territory Recent Orders Feed"
        description="Tap any row to open Order 360° Lifecycle"
      >
        {!pulse?.recentOrders || pulse.recentOrders.length === 0 ? (
          <div className="py-8 text-center text-xs text-muted-foreground">No orders found.</div>
        ) : (
          <div className="-mx-5 -my-5 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-border bg-card text-muted-foreground font-bold uppercase text-[10px]">
                <tr>
                  <th className="py-2.5 px-4">Order</th>
                  <th className="py-2.5 px-3">Customer</th>
                  <th className="py-2.5 px-3">Store Hub</th>
                  <th className="py-2.5 px-3">Captain</th>
                  <th className="py-2.5 px-3 text-right">Amount</th>
                  <th className="py-2.5 px-3">Status</th>
                  <th className="py-2.5 px-4 text-right">Order 360°</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                {pulse.recentOrders.slice(0, 12).map((o) => (
                  <tr key={o.id} className="hover:bg-card">
                    <td className="py-2.5 px-4 font-mono font-bold text-foreground flex items-center gap-1.5">
                      <ShoppingBag className="size-3.5 text-primary" />#{o.code}
                    </td>
                    <td className="py-2.5 px-3">
                      <p className="font-bold text-foreground">{o.customer}</p>
                      <p className="text-[10px] text-muted-foreground">{o.city}</p>
                    </td>
                    <td className="py-2.5 px-3 font-medium text-foreground">
                      <span className="inline-flex items-center gap-1">
                        <Building2 className="size-3 text-muted-foreground" />
                        {o.partner}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-muted-foreground">
                      <span className="inline-flex items-center gap-1">
                        <Truck className="size-3" />
                        {o.rider}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-right font-black tabular-nums text-foreground">
                      ₹{Math.round(o.amount).toLocaleString("en-IN")}
                    </td>
                    <td className="py-2.5 px-3 uppercase text-[10px] font-bold">{o.status}</td>
                    <td className="py-2.5 px-4 text-right">
                      <button
                        type="button"
                        onClick={() =>
                          void navigate({
                            to: adminRoutes.orders,
                            search: { inspect: o.code || o.id } as any,
                          })
                        }
                        className="inline-flex items-center gap-1 rounded-lg border border-border bg-card px-2.5 py-1 text-[11px] font-bold text-primary hover:bg-accent cursor-pointer"
                      >
                        Inspect <ExternalLink className="size-3" />
                      </button>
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

