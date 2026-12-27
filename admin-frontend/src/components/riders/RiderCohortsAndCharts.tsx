import { Bike, Building2, Radio, Truck } from "lucide-react";

import { PanelCard } from "../layout/PagePrimitives";
import {
  AdaptiveDistributionChart,
  EyrisRevenueOrdersChart,
} from "../AdminCharts";
import type { RidersCohortBucket, RidersCommandDataset } from "../../api/riders";
import { formatRiderInr } from "../../lib/riders-kpis";

function CohortStatRow({
  bucket,
  active,
  onClick,
}: {
  bucket: RidersCohortBucket;
  active: boolean;
  onClick: () => void;
}) {
  const isOwn = bucket.key === "partner_own_fleet";
  return (
    <button
      type="button"
      onClick={onClick}
      className={`w-full text-left rounded-lg border p-3.5 transition-all cursor-pointer ${
        active
          ? "border-[#286cf0] bg-[#286cf0]/5"
          : "border-[#e5e5e5] bg-white hover:border-[#286cf0]/50"
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-semibold text-[#171717]">{bucket.label}</p>
        <span className="rounded-md border border-[#e5e5e5] bg-[#fafafa] px-2 py-0.5 text-[11px] font-medium text-[#286cf0]">
          {bucket.count} Riders · {bucket.onlineCount} Online
        </span>
      </div>
      <div className="grid grid-cols-3 gap-2 mt-3 pt-2.5 border-t border-[#e5e5e5] tabular-nums">
        <div>
          <p className="text-[10px] text-[#717680]">Trips</p>
          <p className="text-xs font-semibold text-[#171717]">{bucket.trips.toLocaleString("en-IN")}</p>
        </div>
        <div>
          <p className="text-[10px] text-[#717680]">{isOwn ? "Platform Payout" : "Lifetime Earnings"}</p>
          <p className="text-xs font-semibold text-[#00a85b]">
            {isOwn ? "₹0 (Salaried)" : formatRiderInr(bucket.lifetimeEarnings)}
          </p>
        </div>
        <div>
          <p className="text-[10px] text-[#717680]">COD Cash</p>
          <p className="text-xs font-semibold text-[#171717]">{formatRiderInr(bucket.codCashInHand)}</p>
        </div>
      </div>
    </button>
  );
}

export function RiderCohortsAndCharts({
  data,
  loading,
  selectedFleet,
  onSelectFleet,
  onSelectVehicle,
}: {
  data: RidersCommandDataset | undefined;
  loading: boolean;
  selectedFleet: string;
  onSelectFleet: (fleet: string) => void;
  onSelectVehicle?: (vehicle: string) => void;
}) {
  const fleetList = data?.cohorts.fleetComparison || [];
  const vehicleList = data?.cohorts.vehicleComparison || [];
  const liveList = data?.cohorts.liveComparison || [];

  const dailySeries = (data?.charts.dailyTrend || []).map((d) => ({
    date: d.date,
    orders: d.orders,
    revenue: d.revenue,
    partnerPayout: 0,
    riderPayout: d.revenue,
    profit: 0,
  }));

  const cityChartPoints = (data?.charts.cityBreakdown || []).map((c) => ({
    label: c.city,
    value: Math.max(0, Number(c.earnings || c.trips || c.riders || 0)),
  }));

  return (
    <div className="space-y-5">
      {/* Row 1: Separated Fleet Cohorts + Vehicle Breakdown + Readiness Snapshot */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <PanelCard
          title="QuickPress Captains vs Own-Fleet"
          description="Tap either track to filter roster below"
          icon={<Building2 className="size-4 text-[#286cf0]" />}
        >
          <div className="space-y-2.5">
            {fleetList.map((fc) => (
              <CohortStatRow
                key={fc.key}
                bucket={fc}
                active={selectedFleet === fc.key}
                onClick={() => onSelectFleet(selectedFleet === fc.key ? "all" : fc.key)}
              />
            ))}
          </div>
        </PanelCard>

        <PanelCard
          title="Vehicle & Fleet Mix"
          description="Click vehicle cohort to filter directory"
          icon={<Truck className="size-4 text-[#286cf0]" />}
        >
          <div className="space-y-2">
            {vehicleList.map((vc) => (
              <button
                key={vc.key}
                type="button"
                onClick={() => onSelectVehicle?.(vc.label.toLowerCase().includes("ev") ? "ev" : vc.label.toLowerCase())}
                className="w-full flex items-center justify-between rounded-lg border border-[#e5e5e5] bg-white px-3.5 py-2.5 text-left hover:border-[#286cf0] transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-2">
                  <Bike className="size-4 text-[#286cf0]" />
                  <div>
                    <p className="text-xs font-semibold text-[#171717]">{vc.label}</p>
                    <p className="text-[11px] text-[#717680]">{vc.onlineCount} online now</p>
                  </div>
                </div>
                <div className="text-right tabular-nums">
                  <p className="text-xs font-semibold text-[#171717]">{vc.count} riders</p>
                  <p className="text-[11px] text-[#717680]">{vc.trips} trips</p>
                </div>
              </button>
            ))}
            {vehicleList.length === 0 ? (
              <p className="py-6 text-center text-xs text-[#717680]">No vehicle records in current filter.</p>
            ) : null}
          </div>
        </PanelCard>

        <PanelCard
          title="Live Duty & Dispatch Readiness"
          description="Current online, busy & restricted fleet state"
          icon={<Radio className="size-4 text-[#00a85b]" />}
        >
          <div className="grid grid-cols-2 gap-2.5 tabular-nums">
            {liveList.map((lc) => (
              <div
                key={lc.key}
                className="rounded-lg border border-[#e5e5e5] bg-[#fafafa] p-3"
              >
                <p className="text-[11px] font-medium text-[#717680]">{lc.label}</p>
                <p className="text-[20px] font-semibold text-[#171717] mt-1">{lc.count}</p>
                <p className="text-[11px] text-[#717680] mt-0.5">{lc.trips} scoped trips</p>
              </div>
            ))}
          </div>
        </PanelCard>
      </div>

      {/* Row 2: Large Full-Width Eyris Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-7">
          <PanelCard
            title="Daily Fleet Payouts & Trips Trajectory"
            description="Captain realized payouts (#286cf0) vs dispatched trips (#8C62FF)"
          >
            <EyrisRevenueOrdersChart data={dailySeries} loading={loading} />
          </PanelCard>
        </div>
        <div className="lg:col-span-5">
          <PanelCard
            title="City-Wise Captain Earnings Distribution"
            description="Earnings share across active cities"
          >
            <AdaptiveDistributionChart
              data={cityChartPoints}
              loading={loading}
              mode="ring"
              centerLabel="Captain Payout"
              valueFormat="inr"
              heightClass="h-80"
            />
          </PanelCard>
        </div>
      </div>
    </div>
  );
}

