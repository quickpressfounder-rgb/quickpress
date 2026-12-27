import { useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import {
  ArrowRight,
  Award,
  Bike,
  Building2,
  MapPin,
  Phone,
  Star,
} from "lucide-react";

import { PanelCard } from "../layout/PagePrimitives";
import {
  EYRIS_CHART_PALETTE,
  EyrisCategoryDonutChart,
  EyrisRevenueOrdersChart,
} from "../AdminCharts";
import type { ServicesCommandDataset } from "../../api/services";
import { formatServiceInr } from "../../lib/services-kpis";

export function ServicesLeaderboardsAndCharts({
  data,
  loading,
  onSelectPincode,
}: {
  data: ServicesCommandDataset | undefined;
  loading: boolean;
  onSelectPincode?: (city: string, pincode: string) => void;
}) {
  const navigate = useNavigate();
  const [partnerOrRider, setPartnerOrRider] = useState<"partners" | "riders">("partners");

  const dailySeries = (data?.charts.dailySeries || []).map((d) => ({
    date: d.date,
    orders: d.orders,
    revenue: d.revenue,
    partnerPayout: 0,
    riderPayout: 0,
    profit: 0,
  }));

  const categoryDonut = (data?.charts.categoryDonut || []).slice(0, 4);
  const donutTotal = categoryDonut.reduce((acc, x) => acc + Number(x.value || 0), 0);

  const bestServices = data?.leaderboards.bestServices || [];
  const topAreas = data?.leaderboards.topAreasPincodes || [];
  const topPartners = data?.leaderboards.topPartners || [];
  const topRiders = data?.leaderboards.topRiders || [];

  return (
    <div className="space-y-5">
      {/* Row 1: Eyris 8 + 4 Main Telemetry Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-8">
          <PanelCard
            title="Service Revenue & Orders Trajectory"
            description="Daily reconciled GMV (#286cf0) vs booking count (#8C62FF) across selected scope"
            actions={
              <div className="flex items-center gap-3 text-xs font-medium text-[#717680] tabular-nums">
                <span className="inline-flex items-center gap-1.5">
                  <span className="size-2 rounded-full bg-[#286cf0]" />
                  GMV {formatServiceInr(data?.summary.serviceGmv || 0)}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="size-2 rounded-full bg-[#8C62FF]" />
                  {Number(data?.summary.unitsSold || 0).toLocaleString("en-IN")} Units
                </span>
              </div>
            }
          >
            <EyrisRevenueOrdersChart data={dailySeries} loading={loading} />
          </PanelCard>
        </div>

        <div className="lg:col-span-4">
          <PanelCard
            title="Top Categories Breakdown"
            description="Category share across realized orders"
          >
            <div className="space-y-4">
              <EyrisCategoryDonutChart data={categoryDonut} loading={loading} />
              <div className="space-y-2 border-t border-[#e5e5e5] pt-3">
                {categoryDonut.length > 0 ? (
                  categoryDonut.map((cat, idx) => {
                    const pct = donutTotal > 0 ? Math.round((cat.value / donutTotal) * 100) : 0;
                    return (
                      <div key={cat.label} className="flex items-center justify-between text-xs tabular-nums">
                        <span className="flex items-center gap-2 min-w-0 font-medium text-[#171717]">
                          <span
                            className="size-2.5 rounded-full shrink-0"
                            style={{ background: EYRIS_CHART_PALETTE[idx % EYRIS_CHART_PALETTE.length] }}
                          />
                          <span className="truncate">{cat.label}</span>
                        </span>
                        <span className="flex items-center gap-2 shrink-0 text-[#717680]">
                          <span>{pct}%</span>
                          <span className="font-semibold text-[#171717]">{formatServiceInr(cat.value)}</span>
                        </span>
                      </div>
                    );
                  })
                ) : (
                  <p className="text-xs text-[#717680] text-center py-2">No category sales recorded in scope.</p>
                )}
              </div>
            </div>
          </PanelCard>
        </div>
      </div>

      {/* Row 2: 3 Equal Leaderboards — Best Services | Top Selling Area & Pincode | Top Partners / Riders */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* 1. Best & Top Selling Services */}
        <PanelCard
          title="Best & Top Selling Services"
          description="Tap any service to inspect Service 360°"
          actions={
            <button
              type="button"
              onClick={() =>
                void navigate({
                  to: "/services/kpi/$kpiKey" as any,
                  params: { kpiKey: "best_service" } as any,
                })
              }
              className="text-xs font-medium text-[#286cf0] hover:underline flex items-center gap-1 cursor-pointer"
            >
              <span>All KPI</span>
              <ArrowRight className="size-3" />
            </button>
          }
        >
          <div className="divide-y divide-[#e5e5e5]">
            {bestServices.slice(0, 6).map((srv, idx) => (
              <button
                key={srv.id}
                type="button"
                onClick={() =>
                  void navigate({
                    to: "/services/$serviceId",
                    params: { serviceId: srv.id },
                  })
                }
                className="w-full py-2.5 flex items-center justify-between gap-2.5 text-left hover:bg-[#fafafa] px-1.5 -mx-1.5 rounded-lg transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span
                    className={`flex size-6 shrink-0 items-center justify-center rounded-md text-[11px] font-semibold ${
                      idx === 0
                        ? "bg-[#286cf0]/10 text-[#286cf0]"
                        : "bg-[#f5f5f5] text-[#717680]"
                    }`}
                  >
                    #{idx + 1}
                  </span>
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-[#171717] truncate">{srv.name}</p>
                    <p className="text-[11px] text-[#717680] truncate">
                      {Number(srv.unitsSold || 0).toLocaleString("en-IN")} units · {srv.uniqueCustomersCount || 0} buyers · ★ {srv.avgRating || 5}
                    </p>
                  </div>
                </div>
                <div className="text-right shrink-0 tabular-nums">
                  <p className="text-xs font-semibold text-[#171717]">{formatServiceInr(srv.financials.grossRevenue)}</p>
                  <p className="text-[11px] text-[#717680]">{srv.financials.totalOrders} orders</p>
                </div>
              </button>
            ))}
            {bestServices.length === 0 ? (
              <div className="py-8 text-center text-xs text-[#717680]">
                <Award className="size-5 mx-auto mb-1.5 text-[#717680]/60" />
                No services sold in selected filter window.
              </div>
            ) : null}
          </div>
        </PanelCard>

        {/* 2. Top Selling Area & Pincode */}
        <PanelCard
          title="Top Selling Area & Pincode"
          description="Tap any PIN row to isolate zone demand"
          actions={
            <button
              type="button"
              onClick={() =>
                void navigate({
                  to: "/services/kpi/$kpiKey" as any,
                  params: { kpiKey: "top_area_pin" } as any,
                })
              }
              className="text-xs font-medium text-[#286cf0] hover:underline flex items-center gap-1 cursor-pointer"
            >
              <span>Breakdown</span>
              <ArrowRight className="size-3" />
            </button>
          }
        >
          <div className="divide-y divide-[#e5e5e5]">
            {topAreas.slice(0, 6).map((area, idx) => (
              <button
                key={`${area.pincode}-${area.city}`}
                type="button"
                onClick={() => {
                  if (onSelectPincode && area.pincode !== "Unmapped PIN") {
                    onSelectPincode(area.city, area.pincode);
                  } else {
                    void navigate({
                      to: "/services/kpi/$kpiKey" as any,
                      params: { kpiKey: "top_area_pin" } as any,
                    });
                  }
                }}
                className="w-full py-2.5 flex items-center justify-between gap-2.5 text-left hover:bg-[#fafafa] px-1.5 -mx-1.5 rounded-lg transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="flex size-7 shrink-0 items-center justify-center rounded-lg border border-[#e5e5e5] bg-[#fafafa] text-[#286cf0]">
                    <MapPin className="size-3.5" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-[#171717] truncate">
                      {area.pincode} · {area.city}
                    </p>
                    <p className="text-[11px] text-[#717680] truncate">
                      {area.areaLabel} · Top: {area.topServiceName}
                    </p>
                  </div>
                </div>
                <div className="text-right shrink-0 tabular-nums">
                  <p className="text-xs font-semibold text-[#171717]">{formatServiceInr(area.gmv)}</p>
                  <p className="text-[11px] text-[#717680]">
                    {area.unitsSold} units · {area.ordersCount} ord
                  </p>
                </div>
              </button>
            ))}
            {topAreas.length === 0 ? (
              <div className="py-8 text-center text-xs text-[#717680]">
                <MapPin className="size-5 mx-auto mb-1.5 text-[#717680]/60" />
                No area/pincode orders in scope.
              </div>
            ) : null}
          </div>
        </PanelCard>

        {/* 3. Top Partners & Top Riders in Services */}
        <PanelCard
          title={partnerOrRider === "partners" ? "Top Partners in Services" : "Top Riders in Services"}
          description={
            partnerOrRider === "partners"
              ? "Stores ranked by service GMV & fulfillment"
              : "Captains & Own-Fleet ranked by service orders"
          }
          actions={
            <div className="flex items-center rounded-lg border border-[#e5e5e5] bg-[#f5f5f5] p-0.5 text-[11px] font-medium">
              <button
                type="button"
                onClick={() => setPartnerOrRider("partners")}
                className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 cursor-pointer ${
                  partnerOrRider === "partners"
                    ? "bg-white text-[#171717] shadow-2xs"
                    : "text-[#717680] hover:text-[#171717]"
                }`}
              >
                <Building2 className="size-3" />
                Partners
              </button>
              <button
                type="button"
                onClick={() => setPartnerOrRider("riders")}
                className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 cursor-pointer ${
                  partnerOrRider === "riders"
                    ? "bg-white text-[#171717] shadow-2xs"
                    : "text-[#717680] hover:text-[#171717]"
                }`}
              >
                <Bike className="size-3" />
                Riders
              </button>
            </div>
          }
        >
          {partnerOrRider === "partners" ? (
            <div className="divide-y divide-[#e5e5e5]">
              {topPartners.slice(0, 6).map((prt, idx) => (
                <button
                  key={prt.partnerId}
                  type="button"
                  onClick={() =>
                    void navigate({
                      to: "/partners/$partnerId" as any,
                      params: { partnerId: prt.partnerId } as any,
                    })
                  }
                  className="w-full py-2.5 flex items-center justify-between gap-2.5 text-left hover:bg-[#fafafa] px-1.5 -mx-1.5 rounded-lg transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="flex size-6 shrink-0 items-center justify-center rounded-md bg-[#f5f5f5] text-[11px] font-semibold text-[#171717]">
                      #{idx + 1}
                    </span>
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-[#171717] truncate">{prt.businessName}</p>
                      <p className="text-[11px] text-[#717680] truncate">
                        {prt.city} · Top: {prt.topServiceName} · <Star className="inline size-3 text-amber-500" /> {prt.rating}
                      </p>
                    </div>
                  </div>
                  <div className="text-right shrink-0 tabular-nums">
                    <p className="text-xs font-semibold text-[#171717]">{formatServiceInr(prt.gmv)}</p>
                    <p className="text-[11px] text-[#717680]">
                      {prt.ordersCount} ord · {prt.unitsSold} units
                    </p>
                  </div>
                </button>
              ))}
              {topPartners.length === 0 ? (
                <div className="py-8 text-center text-xs text-[#717680]">No partner service records in scope.</div>
              ) : null}
            </div>
          ) : (
            <div className="divide-y divide-[#e5e5e5]">
              {topRiders.slice(0, 6).map((rdr, idx) => (
                <div
                  key={`${rdr.riderId}-${idx}`}
                  className="py-2.5 flex items-center justify-between gap-2.5 text-left hover:bg-[#fafafa] px-1.5 -mx-1.5 rounded-lg transition-colors"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="flex size-6 shrink-0 items-center justify-center rounded-md bg-[#286cf0]/10 text-[11px] font-semibold text-[#286cf0]">
                      #{idx + 1}
                    </span>
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-[#171717] truncate">
                        {rdr.name}{" "}
                        <span className="text-[10px] font-normal text-[#717680]">· {rdr.fleetType}</span>
                      </p>
                      <p className="text-[11px] text-[#717680] truncate">
                        Top: {rdr.topServiceName} · {rdr.pickupLegs} PK / {rdr.deliveryLegs} DL
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0 tabular-nums">
                    <div className="text-right">
                      <p className="text-xs font-semibold text-[#171717]">{rdr.ordersHandled} orders</p>
                      <p className="text-[11px] text-[#00a85b]">{rdr.unitsCarried} units</p>
                    </div>
                    {rdr.phone ? (
                      <a
                        href={`tel:${rdr.phone}`}
                        className="flex size-7 items-center justify-center rounded-lg border border-[#d5d7da] bg-white text-[#171717] hover:bg-[#fafafa]"
                        title={`Call ${rdr.name}`}
                      >
                        <Phone className="size-3" />
                      </a>
                    ) : null}
                  </div>
                </div>
              ))}
              {topRiders.length === 0 ? (
                <div className="py-8 text-center text-xs text-[#717680]">No dispatched riders in scope.</div>
              ) : null}
            </div>
          )}
        </PanelCard>
      </div>
    </div>
  );
}
