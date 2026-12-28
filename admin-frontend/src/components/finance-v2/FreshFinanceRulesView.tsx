import { useEffect, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Check,
  Plus,
  Receipt,
  RefreshCw,
  Save,
  Sliders,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import {
  fetchFinanceV2Rules,
  saveFinanceV2Rules,
  simulateFinanceV2Split,
} from "@/api/finance-v2";
import { PageHeaderBar, PanelCard } from "@/components/layout/PagePrimitives";
import { useStaffPermissions } from "@/lib/rbac";
import { formatExactInr } from "./kpiMeta";

function num(v: any, fallback = 0): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

const CANCELLATION_STAGE_ORDER: Array<{ key: string; label: string }> = [
  { key: "ORDER_PLACED", label: "Order Placed" },
  { key: "PARTNER_ACCEPTED", label: "Partner Accepted" },
  { key: "PICKUP_ASSIGNED", label: "Pickup Assigned" },
  { key: "PICKUP_ARRIVED", label: "Captain Arrived" },
  { key: "PICKED_UP", label: "Picked Up" },
  { key: "AT_STORE", label: "At Store" },
  { key: "PROCESSING", label: "Processing / Wash" },
  { key: "READY", label: "Ready / Packed" },
  { key: "OUT_FOR_DELIVERY", label: "Out for Delivery" },
];

export function FreshFinanceRulesView() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { canEdit, canPay } = useStaffPermissions();
  const allowEditRules = canEdit("finance-engine") || canPay("finance-engine");
  const [draft, setDraft] = useState<any>(null);
  const [reason, setReason] = useState("Updated commercial pricing, cycles, COD & incentive rules");

  // Live Simulator controls
  const [simForm, setSimForm] = useState<{
    itemsSubtotal: number;
    distanceKm: number;
    couponDiscount: number;
    isExpress: boolean;
    isMember: boolean;
    partnerType: "independent" | "regional_chain" | "franchise_collab";
    isGstRegistered: boolean;
    usesOwnRiders: boolean;
    customCommissionPct?: number | undefined;
  }>({
    itemsSubtotal: 499,
    distanceKm: 2.5,
    couponDiscount: 0,
    isExpress: false,
    isMember: false,
    partnerType: "independent",
    isGstRegistered: false,
    usesOwnRiders: false,
    customCommissionPct: undefined,
  });

  const rulesQuery = useQuery({
    queryKey: ["finance-v2", "rules"],
    queryFn: fetchFinanceV2Rules,
  });

  const simMutation = useMutation({
    mutationFn: simulateFinanceV2Split,
  });

  useEffect(() => {
    if (rulesQuery.data?.rules && !draft) {
      setDraft(JSON.parse(JSON.stringify(rulesQuery.data.rules)));
      void simMutation.mutateAsync(simForm);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rulesQuery.data]);

  const saveMutation = useMutation({
    mutationFn: () => {
      if (!allowEditRules) {
        return Promise.reject(new Error("Requires finance-engine edit or payment permission"));
      }
      return saveFinanceV2Rules(draft, reason);
    },
    onSuccess: (res: any) => {
      if (res?.rules) {
        setDraft(JSON.parse(JSON.stringify(res.rules)));
      }
      toast.success("Finance Rules saved & synced across Customer, Partner, and Captain apps.");
      void queryClient.invalidateQueries({ queryKey: ["finance-v2"] });
      void simMutation.mutate(simForm);
    },
    onError: (err: any) => toast.error(err?.message || "Failed to save rules"),
  });

  const setPath = (path: string[], value: any) => {
    setDraft((prev: any) => {
      const next = { ...(prev || {}) };
      let cursor: any = next;
      for (let i = 0; i < path.length - 1; i++) {
        const key = path[i]!;
        cursor[key] = Array.isArray(cursor[key]) ? [...cursor[key]] : { ...(cursor[key] || {}) };
        cursor = cursor[key];
      }
      cursor[path[path.length - 1]!] = value;
      return next;
    });
  };

  if (!draft) {
    return (
      <div className="rounded-lg border border-[#e5e5e5] bg-white p-8 text-center text-xs font-semibold text-[#717680]">
        Loading Commercial Finance Rules Engine...
      </div>
    );
  }

  const quote = simMutation.data?.quote;
  const auditLogs: any[] = rulesQuery.data?.auditLogs || [];
  const slabs: any[] = Array.isArray(draft.delivery?.slabs) ? draft.delivery.slabs : [];
  const areaOverrides: any[] = Array.isArray(draft.delivery?.cityAreaPricing)
    ? draft.delivery.cityAreaPricing
    : [];
  const riderDailyMilestones: any[] = Array.isArray(draft.incentives?.riderDaily)
    ? draft.incentives.riderDaily
    : [];
  const partnerVolumeMilestones: any[] = Array.isArray(draft.incentives?.partnerVolume)
    ? draft.incentives.partnerVolume
    : [];

  return (
    <div className="space-y-4">
      <PageHeaderBar
        eyebrow="Commercial Rules Engine · 7 Modules"
        title="Finance Rules — Pricing, Cycles, COD & Payout Policy"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void navigate({ to: "/finance-engine/tax-rules" as any })}
              className="inline-flex items-center gap-1.5 h-8 rounded-lg border border-[#d5d7da] bg-white px-3 text-xs font-medium text-[#171717] hover:bg-[#fafafa] cursor-pointer"
            >
              <Receipt className="size-3.5 text-[#286cf0]" />
              <span>Tax Rules (GST/TCS/TDS) →</span>
            </button>
            <input
              value={reason}
              disabled={!allowEditRules}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Audit reason..."
              className="h-8 w-52 rounded-lg border border-[#d5d7da] bg-white px-3 text-xs text-[#171717] disabled:opacity-50"
            />
            <button
              type="button"
              disabled={!allowEditRules || saveMutation.isPending}
              onClick={() => saveMutation.mutate()}
              className="inline-flex items-center gap-1.5 h-8 rounded-lg bg-[#286cf0] hover:bg-[#1f5ad1] px-3.5 text-xs font-semibold text-white disabled:opacity-50 cursor-pointer"
            >
              <Save className="size-3.5" />
              <span>{saveMutation.isPending ? "Saving..." : "Save & Sync All Apps"}</span>
            </button>
          </div>
        }
      />

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        <div className="lg:col-span-8 space-y-4">
          {/* MODULE 1: CUSTOMER PRICING, MOV, FEES, SURGE & MARGIN FLOOR */}
          <PanelCard title="1. Customer Pricing, Track MOVs, Express Priority, Surge & Margin Guard">
            <div className="space-y-4">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <RuleNumField
                  label="Platform Fee (₹)"
                  value={draft.fees?.platformFee ?? draft.pricing?.platformFee ?? 15}
                  onChange={(val) => {
                    setPath(["fees", "platformFee"], val);
                    setPath(["pricing", "platformFee"], val);
                  }}
                />
                <RuleNumField
                  label="Handling Fee (₹)"
                  value={draft.fees?.handlingFee ?? draft.pricing?.handlingFee ?? 0}
                  onChange={(val) => {
                    setPath(["fees", "handlingFee"], val);
                    setPath(["fees", "handlingFeeEnabled"], val > 0);
                    setPath(["pricing", "handlingFee"], val);
                  }}
                />
                <RuleNumField
                  label="Independent MOV (₹)"
                  value={draft.collab?.independent?.standardMov ?? 249}
                  onChange={(val) => setPath(["collab", "independent", "standardMov"], val)}
                />
                <RuleNumField
                  label="Steam Wave MOV (₹)"
                  value={draft.collab?.independent?.steamWaveMov ?? 149}
                  onChange={(val) => setPath(["collab", "independent", "steamWaveMov"], val)}
                />
                <RuleNumField
                  label="Express Multiplier (x)"
                  step="0.05"
                  value={draft.pricing?.expressMultiplier ?? 1.35}
                  onChange={(val) => setPath(["pricing", "expressMultiplier"], val)}
                />
                <RuleNumField
                  label="Express Priority Fee (₹)"
                  value={draft.expressPickup?.fee ?? 40}
                  onChange={(val) => setPath(["expressPickup", "fee"], val)}
                />
                <RuleNumField
                  label="Express Partner Split (%)"
                  value={draft.expressPickup?.partnerSharePercent ?? 20}
                  onChange={(val) => {
                    setPath(["expressPickup", "partnerSharePercent"], val);
                    setPath(["expressPickup", "riderSharePercent"], Math.max(0, 100 - val));
                  }}
                />
                <RuleNumField
                  label="Margin Profit Floor (₹)"
                  value={draft.delivery?.targetPlatformProfit ?? 50}
                  onChange={(val) => setPath(["delivery", "targetPlatformProfit"], val)}
                />
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 items-end pt-2 border-t border-[#e5e5e5]">
                <label className="h-8 flex items-center gap-2 rounded-lg border border-[#d5d7da] bg-[#fafafa] px-2.5 text-xs font-semibold text-[#171717] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(draft.delivery?.marginProtectionEnabled ?? true)}
                    onChange={(e) => setPath(["delivery", "marginProtectionEnabled"], e.target.checked)}
                  />
                  <span>Margin Floor Active</span>
                </label>
                <label className="h-8 flex items-center gap-2 rounded-lg border border-[#d5d7da] bg-[#fafafa] px-2.5 text-xs font-semibold text-[#171717] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(draft.surge?.enabled ?? false)}
                    onChange={(e) => setPath(["surge", "enabled"], e.target.checked)}
                  />
                  <span>Weather / Peak Surge</span>
                </label>
                <RuleNumField
                  label="Rain Surge Fee (₹)"
                  value={draft.surge?.rainSurgeFee ?? 20}
                  onChange={(val) => setPath(["surge", "rainSurgeFee"], val)}
                />
                <RuleNumField
                  label="Peak Demand Surge (₹)"
                  value={draft.surge?.peakSurgeFee ?? 15}
                  onChange={(val) => setPath(["surge", "peakSurgeFee"], val)}
                />
              </div>
            </div>
          </PanelCard>

          {/* MODULE 2: DISTANCE SLABS, QUICK+ MOV & CITY/AREA OVERRIDES */}
          <PanelCard title="2. Delivery Distance Slabs, Quick+ MOV & City/Area Overrides">
            <div className="space-y-4">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <RuleNumField
                  label="Base Delivery Fee (₹)"
                  value={draft.delivery?.baseFee ?? 25}
                  onChange={(val) => setPath(["delivery", "baseFee"], val)}
                />
                <RuleNumField
                  label="Extra / km Fee (₹)"
                  value={draft.delivery?.perKmRate ?? 8}
                  onChange={(val) => setPath(["delivery", "perKmRate"], val)}
                />
                <RuleNumField
                  label="Free Delivery Above (₹)"
                  value={draft.delivery?.freeDeliveryThreshold ?? 499}
                  onChange={(val) => setPath(["delivery", "freeDeliveryThreshold"], val)}
                />
                <RuleNumField
                  label="Quick+ Free Del. MOV (₹)"
                  value={draft.delivery?.plusFreeDeliveryMinOrder ?? 249}
                  onChange={(val) => setPath(["delivery", "plusFreeDeliveryMinOrder"], val)}
                />
                <RuleNumField
                  label="Quick+ ≤5km / 8km MOV (₹)"
                  value={draft.delivery?.plusFreeDelivery8KmMinOrder ?? 399}
                  onChange={(val) => setPath(["delivery", "plusFreeDelivery8KmMinOrder"], val)}
                />
                <RuleNumField
                  label="Quick+ Monthly Cap"
                  value={draft.delivery?.plusMonthlyFreeDeliveryCap ?? 5}
                  onChange={(val) => setPath(["delivery", "plusMonthlyFreeDeliveryCap"], val)}
                />
                <RuleNumField
                  label="Min Delivery Floor (₹)"
                  value={draft.delivery?.minimumDeliveryFee ?? 20}
                  onChange={(val) => setPath(["delivery", "minimumDeliveryFee"], val)}
                />
                <div>
                  <label className="block text-[10px] font-semibold uppercase tracking-wider text-[#717680] mb-1">
                    Subsidy Funding Owner
                  </label>
                  <select
                    value={draft.delivery?.subsidyFundingSource || "QUICKPRESS_FUNDED"}
                    onChange={(e) => setPath(["delivery", "subsidyFundingSource"], e.target.value)}
                    className="h-8 w-full rounded-lg border border-[#d5d7da] bg-white px-2 text-xs font-semibold text-[#171717]"
                  >
                    <option value="QUICKPRESS_FUNDED">QuickPress Funded</option>
                    <option value="PARTNER_FUNDED">Partner Funded</option>
                    <option value="SHARED_FUNDED">Shared Split</option>
                  </select>
                </div>
              </div>

              {/* Editable Distance Slabs */}
              <div className="pt-2 border-t border-[#e5e5e5]">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-[#717680]">
                    Distance Pricing Slabs (km)
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setPath(
                        ["delivery", "slabs"],
                        [...slabs, { minKm: 12, maxKm: 20, fee: 120 }]
                      )
                    }
                    className="inline-flex items-center gap-1 rounded border border-[#d5d7da] px-2 py-0.5 text-[11px] font-medium text-[#171717] hover:bg-[#fafafa] cursor-pointer"
                  >
                    <Plus className="size-3" /> Add Slab
                  </button>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                  {slabs.map((sl, idx) => (
                    <div
                      key={idx}
                      className="flex items-center gap-1.5 rounded-lg border border-[#e5e5e5] bg-[#fafafa] px-2.5 py-1.5 text-xs"
                    >
                      <input
                        type="number"
                        value={sl.minKm}
                        onChange={(e) => {
                          const next = slabs.map((s, i) =>
                            i === idx ? { ...s, minKm: Number(e.target.value || 0) } : s
                          );
                          setPath(["delivery", "slabs"], next);
                        }}
                        className="h-7 w-14 rounded border border-[#d5d7da] bg-white px-1.5 text-center font-semibold"
                      />
                      <span className="text-[#717680]">–</span>
                      <input
                        type="number"
                        value={sl.maxKm}
                        onChange={(e) => {
                          const next = slabs.map((s, i) =>
                            i === idx ? { ...s, maxKm: Number(e.target.value || 0) } : s
                          );
                          setPath(["delivery", "slabs"], next);
                        }}
                        className="h-7 w-16 rounded border border-[#d5d7da] bg-white px-1.5 text-center font-semibold"
                      />
                      <span className="text-[#717680]">km: ₹</span>
                      <input
                        type="number"
                        value={sl.fee}
                        onChange={(e) => {
                          const next = slabs.map((s, i) =>
                            i === idx ? { ...s, fee: Number(e.target.value || 0) } : s
                          );
                          setPath(["delivery", "slabs"], next);
                        }}
                        className="h-7 w-16 rounded border border-[#d5d7da] bg-white px-1.5 text-center font-semibold text-[#286cf0]"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setPath(
                            ["delivery", "slabs"],
                            slabs.filter((_, i) => i !== idx)
                          )
                        }
                        className="ml-auto text-[#717680] hover:text-[#eb4137] cursor-pointer"
                      >
                        <Trash2 className="size-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              {/* Editable City / Area Overrides */}
              <div className="pt-2 border-t border-[#e5e5e5]">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-[#717680]">
                    City &amp; Zone Pricing Overrides
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setPath(
                        ["delivery", "cityAreaPricing"],
                        [
                          ...areaOverrides,
                          {
                            id: `del-ov-${Date.now()}`,
                            city: "Kasganj",
                            area: "New Zone",
                            baseFee: 30,
                            perKmRate: 8,
                            minFee: 25,
                            active: true,
                          },
                        ]
                      )
                    }
                    className="inline-flex items-center gap-1 rounded border border-[#d5d7da] px-2 py-0.5 text-[11px] font-medium text-[#171717] hover:bg-[#fafafa] cursor-pointer"
                  >
                    <Plus className="size-3" /> Add Zone
                  </button>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-[#e5e5e5] bg-[#fafafa] text-[#717680] font-semibold">
                      <tr>
                        <th className="py-1.5 px-2">City</th>
                        <th className="py-1.5 px-2">Area / Zone</th>
                        <th className="py-1.5 px-2">Base ₹</th>
                        <th className="py-1.5 px-2">/km ₹</th>
                        <th className="py-1.5 px-2">Min ₹</th>
                        <th className="py-1.5 px-2">Active</th>
                        <th className="py-1.5 px-2 text-right">Del</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#e5e5e5]/70">
                      {areaOverrides.map((ov, idx) => (
                        <tr key={ov.id || idx}>
                          <td className="py-1.5 px-2">
                            <input
                              value={ov.city || ""}
                              onChange={(e) =>
                                setPath(
                                  ["delivery", "cityAreaPricing"],
                                  areaOverrides.map((r, i) =>
                                    i === idx ? { ...r, city: e.target.value } : r
                                  )
                                )
                              }
                              className="h-7 w-28 rounded border border-[#d5d7da] px-2"
                            />
                          </td>
                          <td className="py-1.5 px-2">
                            <input
                              value={ov.area || ""}
                              onChange={(e) =>
                                setPath(
                                  ["delivery", "cityAreaPricing"],
                                  areaOverrides.map((r, i) =>
                                    i === idx ? { ...r, area: e.target.value } : r
                                  )
                                )
                              }
                              className="h-7 w-32 rounded border border-[#d5d7da] px-2"
                            />
                          </td>
                          <td className="py-1.5 px-2 w-20">
                            <input
                              type="number"
                              value={ov.baseFee ?? 25}
                              onChange={(e) =>
                                setPath(
                                  ["delivery", "cityAreaPricing"],
                                  areaOverrides.map((r, i) =>
                                    i === idx ? { ...r, baseFee: Number(e.target.value || 0) } : r
                                  )
                                )
                              }
                              className="h-7 w-full rounded border border-[#d5d7da] px-2"
                            />
                          </td>
                          <td className="py-1.5 px-2 w-20">
                            <input
                              type="number"
                              value={ov.perKmRate ?? 8}
                              onChange={(e) =>
                                setPath(
                                  ["delivery", "cityAreaPricing"],
                                  areaOverrides.map((r, i) =>
                                    i === idx
                                      ? { ...r, perKmRate: Number(e.target.value || 0) }
                                      : r
                                  )
                                )
                              }
                              className="h-7 w-full rounded border border-[#d5d7da] px-2"
                            />
                          </td>
                          <td className="py-1.5 px-2 w-20">
                            <input
                              type="number"
                              value={ov.minFee ?? 20}
                              onChange={(e) =>
                                setPath(
                                  ["delivery", "cityAreaPricing"],
                                  areaOverrides.map((r, i) =>
                                    i === idx ? { ...r, minFee: Number(e.target.value || 0) } : r
                                  )
                                )
                              }
                              className="h-7 w-full rounded border border-[#d5d7da] px-2"
                            />
                          </td>
                          <td className="py-1.5 px-2">
                            <input
                              type="checkbox"
                              checked={Boolean(ov.active ?? true)}
                              onChange={(e) =>
                                setPath(
                                  ["delivery", "cityAreaPricing"],
                                  areaOverrides.map((r, i) =>
                                    i === idx ? { ...r, active: e.target.checked } : r
                                  )
                                )
                              }
                            />
                          </td>
                          <td className="py-1.5 px-2 text-right">
                            <button
                              type="button"
                              onClick={() =>
                                setPath(
                                  ["delivery", "cityAreaPricing"],
                                  areaOverrides.filter((_, i) => i !== idx)
                                )
                              }
                              className="text-[#717680] hover:text-[#eb4137] cursor-pointer"
                            >
                              <Trash2 className="size-3.5 inline" />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          </PanelCard>

          {/* MODULE 3: PARTNER COMMISSIONS, TRACKS, INTRO & SECURITY RESERVE */}
          <PanelCard title="3. Partner Commissions, Tracks, Intro Rebate, Reserve & Own Fleet">
            <div className="space-y-4">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <RuleNumField
                  label="Standard Comm. (%)"
                  step="0.5"
                  value={Math.round(num(draft.commission?.standardRate, 0.25) * 1000) / 10}
                  onChange={(val) => setPath(["commission", "standardRate"], Math.round(val * 10) / 1000)}
                />
                <RuleNumField
                  label="Silver Comm. (% · 100+)"
                  step="0.5"
                  value={Math.round(num(draft.commission?.silverRate, 0.22) * 1000) / 10}
                  onChange={(val) => setPath(["commission", "silverRate"], Math.round(val * 10) / 1000)}
                />
                <RuleNumField
                  label="Gold Comm. (% · 300+)"
                  step="0.5"
                  value={Math.round(num(draft.commission?.goldRate, 0.20) * 1000) / 10}
                  onChange={(val) => setPath(["commission", "goldRate"], Math.round(val * 10) / 1000)}
                />
                <RuleNumField
                  label="Intro Promo Rate (%)"
                  step="0.5"
                  value={Math.round(num(draft.commission?.introCommissionRate, 0.21) * 1000) / 10}
                  onChange={(val) =>
                    setPath(["commission", "introCommissionRate"], Math.round(val * 10) / 1000)
                  }
                />
                <RuleNumField
                  label="Regional Chain (%)"
                  value={draft.collab?.regionalChain?.defaultCommissionPercent ?? 18}
                  onChange={(val) =>
                    setPath(["collab", "regionalChain", "defaultCommissionPercent"], val)
                  }
                />
                <RuleNumField
                  label="Regional MOV (₹)"
                  value={draft.collab?.regionalChain?.mov ?? 299}
                  onChange={(val) => setPath(["collab", "regionalChain", "mov"], val)}
                />
                <RuleNumField
                  label="Franchise Collab (%)"
                  value={draft.collab?.franchiseCollab?.defaultCommissionPercent ?? 15}
                  onChange={(val) =>
                    setPath(["collab", "franchiseCollab", "defaultCommissionPercent"], val)
                  }
                />
                <RuleNumField
                  label="Franchise Wash / Dry MOV"
                  value={draft.collab?.franchiseCollab?.washMov ?? 349}
                  onChange={(val) => setPath(["collab", "franchiseCollab", "washMov"], val)}
                />
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 border-t border-[#e5e5e5]">
                <label className="h-8 flex items-center gap-2 rounded-lg border border-[#d5d7da] bg-[#fafafa] px-2.5 text-xs font-semibold text-[#171717] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(draft.partnerSettlement?.newStoreReserve?.enabled ?? false)}
                    onChange={(e) =>
                      setPath(["partnerSettlement", "newStoreReserve", "enabled"], e.target.checked)
                    }
                  />
                  <span>New Store Reserve</span>
                </label>
                <RuleNumField
                  label="Reserve Hold (%)"
                  value={draft.partnerSettlement?.newStoreReserve?.reservePercent ?? 10}
                  onChange={(val) =>
                    setPath(["partnerSettlement", "newStoreReserve", "reservePercent"], val)
                  }
                />
                <RuleNumField
                  label="Reserve Hold Orders"
                  value={draft.partnerSettlement?.newStoreReserve?.applyForFirstOrders ?? 15}
                  onChange={(val) =>
                    setPath(["partnerSettlement", "newStoreReserve", "applyForFirstOrders"], val)
                  }
                />
                <RuleNumField
                  label="Own-Fleet Del. Pass (%)"
                  value={draft.ownFleet?.paidDeliveryPartnerPassThroughPercent ?? 100}
                  onChange={(val) =>
                    setPath(["ownFleet", "paidDeliveryPartnerPassThroughPercent"], val)
                  }
                />
              </div>
            </div>
          </PanelCard>

          {/* MODULE 4: 7-DAY PARTNER & 1-DAY CAPTAIN CYCLES */}
          <PanelCard title="4. 7-Day Partner & 1-Day Captain Payout Cycles, Fares & Night Surge">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div>
                <label className="block text-[10px] font-semibold uppercase tracking-wider text-[#717680] mb-1">
                  Partner Settlement Cycle
                </label>
                <select
                  value={draft.settlement?.cycle || "WEEKLY"}
                  onChange={(e) => {
                    setPath(["settlement", "cycle"], e.target.value);
                    setPath(["partnerSettlement", "cycle"], e.target.value);
                  }}
                  className="h-8 w-full rounded-lg border border-[#d5d7da] bg-white px-2 text-xs font-semibold text-[#171717]"
                >
                  <option value="WEEKLY">Weekly (7-Day Cycle)</option>
                  <option value="BIWEEKLY">Bi-Weekly (14-Day)</option>
                  <option value="DAILY">Daily (T+1)</option>
                </select>
              </div>
              <RuleNumField
                label="Partner Cycle Hold (Days)"
                value={draft.settlement?.partnerCycleDays ?? 7}
                onChange={(val) => {
                  const days = Math.max(1, Math.round(val));
                  setPath(["settlement", "partnerCycleDays"], days);
                  setPath(["partnerSettlement", "partnerCycleDays"], days);
                }}
              />
              <RuleNumField
                label="Min UTR Disbursal (₹)"
                value={draft.settlement?.minSettlementPayout ?? 100}
                onChange={(val) => {
                  setPath(["settlement", "minSettlementPayout"], val);
                  setPath(["partnerSettlement", "minSettlementPayout"], val);
                }}
              />
              <RuleNumField
                label="Gateway MDR (%)"
                step="0.2"
                value={draft.settlement?.gatewayFeePercent ?? 2.0}
                onChange={(val) => setPath(["settlement", "gatewayFeePercent"], val)}
              />
              <RuleNumField
                label="Captain Cycle (Days)"
                value={draft.riderPayout?.cycleDays ?? 1}
                onChange={(val) =>
                  setPath(["riderPayout", "cycleDays"], Math.max(1, Math.round(val)))
                }
              />
              <RuleNumField
                label="Captain Base Fare (₹)"
                value={draft.riderPayout?.roundTripBaseFare ?? 40}
                onChange={(val) => {
                  setPath(["riderPayout", "roundTripBaseFare"], val);
                  setPath(["riderPayout", "basePay"], val);
                }}
              />
              <RuleNumField
                label="Captain Extra / km (₹)"
                value={draft.riderPayout?.roundTripExtraKmRate ?? 8}
                onChange={(val) => {
                  setPath(["riderPayout", "roundTripExtraKmRate"], val);
                  setPath(["riderPayout", "perKmRate"], val);
                }}
              />
              <RuleNumField
                label="Waiting / min (₹)"
                value={draft.riderPayout?.waitingRatePerMin ?? 2}
                onChange={(val) => setPath(["riderPayout", "waitingRatePerMin"], val)}
              />
              <RuleNumField
                label="Leg 1 Pickup Split (%)"
                value={draft.riderPayout?.optOutPickupSharePercent ?? 40}
                onChange={(val) => {
                  setPath(["riderPayout", "optOutPickupSharePercent"], val);
                  setPath(["riderPayout", "optOutDeliverySharePercent"], Math.max(0, 100 - val));
                }}
              />
              <RuleNumField
                label="Captain Min Floor (₹)"
                value={draft.riderPayout?.minimumFloor ?? 30}
                onChange={(val) => setPath(["riderPayout", "minimumFloor"], val)}
              />
              <RuleNumField
                label="Captain Max Cap (₹)"
                value={draft.riderPayout?.maximumCap ?? 600}
                onChange={(val) => setPath(["riderPayout", "maximumCap"], val)}
              />
              <RuleNumField
                label="Night Surge (22h–06h ₹)"
                value={draft.riderPayout?.nightSurge ?? 25}
                onChange={(val) => setPath(["riderPayout", "nightSurge"], val)}
              />
            </div>
          </PanelCard>

          {/* MODULE 5: CAPTAIN COD FLOAT RISK & AUTO-RECOVERY */}
          <PanelCard title="5. Captain COD Float Risk & Settlement Auto-Recovery">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 items-end">
              <RuleNumField
                label="Max Cash Limit (₹)"
                value={draft.codFloat?.maxCodLimit ?? draft.riderPayout?.codFloatLimit ?? 3000}
                onChange={(val) => {
                  setPath(["codFloat", "maxCodLimit"], Math.max(0, val));
                  setPath(["riderPayout", "codFloatLimit"], Math.max(0, val));
                }}
              />
              <RuleNumField
                label="Warning Threshold (%)"
                value={draft.codFloat?.warningThresholdPercent ?? 80}
                onChange={(val) => setPath(["codFloat", "warningThresholdPercent"], val)}
              />
              <RuleNumField
                label="Deposit Grace (Hours)"
                value={draft.codFloat?.depositGraceHours ?? 24}
                onChange={(val) => setPath(["codFloat", "depositGraceHours"], val)}
              />
              <label className="h-8 flex items-center gap-2 rounded-lg border border-[#d5d7da] bg-[#fafafa] px-2.5 text-xs font-semibold text-[#171717] cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(draft.codFloat?.autoBlockDispatchEnabled ?? true)}
                  onChange={(e) =>
                    setPath(["codFloat", "autoBlockDispatchEnabled"], e.target.checked)
                  }
                />
                <span>Auto-Block Over Limit</span>
              </label>
            </div>
          </PanelCard>

          {/* MODULE 6: INCENTIVES & DELIVERY KIT EMIS */}
          <PanelCard title="6. Delivery Kit EMI Policy & Daily/Weekly Captain Incentives">
            <div className="space-y-4">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <RuleNumField
                  label="Standard Kit Price (₹)"
                  value={draft.deliveryKit?.standardKit?.totalPrice ?? 999}
                  onChange={(val) => setPath(["deliveryKit", "standardKit", "totalPrice"], val)}
                />
                <RuleNumField
                  label="Std EMI Upfront (₹)"
                  value={draft.deliveryKit?.standardKit?.partPaymentUpfront ?? 300}
                  onChange={(val) =>
                    setPath(["deliveryKit", "standardKit", "partPaymentUpfront"], val)
                  }
                />
                <RuleNumField
                  label="Pro Kit Price (₹)"
                  value={draft.deliveryKit?.proKit?.totalPrice ?? 1499}
                  onChange={(val) => setPath(["deliveryKit", "proKit", "totalPrice"], val)}
                />
                <RuleNumField
                  label="Weekly 50-Trip Streak (₹)"
                  value={draft.incentives?.riderWeeklyStreak?.reward ?? 800}
                  onChange={(val) => setPath(["incentives", "riderWeeklyStreak", "reward"], val)}
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-[#e5e5e5]">
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-[#717680] mb-2">
                    Captain Daily Milestones
                  </p>
                  <div className="space-y-1.5">
                    {riderDailyMilestones.map((m, i) => (
                      <div key={i} className="flex items-center gap-2 text-xs">
                        <input
                          type="number"
                          value={m.trips}
                          onChange={(e) =>
                            setPath(
                              ["incentives", "riderDaily"],
                              riderDailyMilestones.map((r, idx) =>
                                idx === i ? { ...r, trips: Number(e.target.value || 0) } : r
                              )
                            )
                          }
                          className="h-7 w-16 rounded border border-[#d5d7da] px-2 font-semibold"
                        />
                        <span className="text-[#717680]">trips → Bonus ₹</span>
                        <input
                          type="number"
                          value={m.reward}
                          onChange={(e) =>
                            setPath(
                              ["incentives", "riderDaily"],
                              riderDailyMilestones.map((r, idx) =>
                                idx === i ? { ...r, reward: Number(e.target.value || 0) } : r
                              )
                            )
                          }
                          className="h-7 w-20 rounded border border-[#d5d7da] px-2 font-semibold text-[#05ac5f]"
                        />
                      </div>
                    ))}
                  </div>
                </div>
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-[#717680] mb-2">
                    Partner Monthly Volume Bonuses
                  </p>
                  <div className="space-y-1.5">
                    {partnerVolumeMilestones.map((m, i) => (
                      <div key={i} className="flex items-center gap-2 text-xs">
                        <input
                          type="number"
                          value={m.orders}
                          onChange={(e) =>
                            setPath(
                              ["incentives", "partnerVolume"],
                              partnerVolumeMilestones.map((r, idx) =>
                                idx === i ? { ...r, orders: Number(e.target.value || 0) } : r
                              )
                            )
                          }
                          className="h-7 w-16 rounded border border-[#d5d7da] px-2 font-semibold"
                        />
                        <span className="text-[#717680]">orders → Bonus ₹</span>
                        <input
                          type="number"
                          value={m.reward}
                          onChange={(e) =>
                            setPath(
                              ["incentives", "partnerVolume"],
                              partnerVolumeMilestones.map((r, idx) =>
                                idx === i ? { ...r, reward: Number(e.target.value || 0) } : r
                              )
                            )
                          }
                          className="h-7 w-20 rounded border border-[#d5d7da] px-2 font-semibold text-[#05ac5f]"
                        />
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          </PanelCard>

          {/* MODULE 7: PROMOS, STAGE CANCELLATION MATRIX & SLA PENALTIES */}
          <PanelCard title="7. Promos, Stage Cancellation Matrix & SLA Penalties">
            <div className="space-y-4">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <RuleNumField
                  label="Platform Coupon Share (%)"
                  value={draft.discount?.platformCouponSharePercent ?? 100}
                  onChange={(val) => setPath(["discount", "platformCouponSharePercent"], val)}
                />
                <RuleNumField
                  label="Max Promo Cap (₹)"
                  value={draft.discount?.maxPromoDiscountCapPerOrder ?? 150}
                  onChange={(val) => setPath(["discount", "maxPromoDiscountCapPerOrder"], val)}
                />
                <RuleNumField
                  label="Collab Promo Cap (₹)"
                  value={draft.discount?.collabMaxPromoDiscountCap ?? 120}
                  onChange={(val) => setPath(["discount", "collabMaxPromoDiscountCap"], val)}
                />
                <RuleNumField
                  label="Store Reject Penalty (₹)"
                  value={draft.penalties?.storeRejection ?? 150}
                  onChange={(val) => {
                    setPath(["penalties", "storeRejection"], val);
                    setPath(["penalties", "orderRejection"], val);
                  }}
                />
                <RuleNumField
                  label="Captain Cancel Penalty (₹)"
                  value={draft.penalties?.riderCancel ?? 75}
                  onChange={(val) => setPath(["penalties", "riderCancel"], val)}
                />
                <RuleNumField
                  label="Missing Item Penalty (₹)"
                  value={draft.penalties?.missingItem ?? 250}
                  onChange={(val) => setPath(["penalties", "missingItem"], val)}
                />
                <RuleNumField
                  label="Accept Timeout (mins)"
                  value={draft.slaEscalation?.storeAcceptTimeoutMinutes ?? 15}
                  onChange={(val) => setPath(["slaEscalation", "storeAcceptTimeoutMinutes"], val)}
                />
                <RuleNumField
                  label="Late Grace (mins)"
                  value={draft.lateFee?.gracePeriodMinutes ?? 15}
                  onChange={(val) => setPath(["lateFee", "gracePeriodMinutes"], val)}
                />
              </div>

              {/* Stage-wise Cancellation Matrix */}
              <div className="pt-2 border-t border-[#e5e5e5] overflow-x-auto">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-[#717680] mb-2">
                  Stage-by-Stage Cancellation Fee &amp; Refund Matrix
                </p>
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-[#e5e5e5] bg-[#fafafa] text-[#717680] font-semibold">
                    <tr>
                      <th className="py-1.5 px-2.5">Lifecycle Stage</th>
                      <th className="py-1.5 px-2.5">Cancel Fee (₹)</th>
                      <th className="py-1.5 px-2.5">Customer Refund (%)</th>
                      <th className="py-1.5 px-2.5">Self-Cancel Allowed</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#e5e5e5]/70">
                    {CANCELLATION_STAGE_ORDER.map((st) => {
                      const row = draft.cancellation?.[st.key] || {
                        cancellationFee: 0,
                        refundPct: 100,
                        allowCancel: true,
                      };
                      return (
                        <tr key={st.key}>
                          <td className="py-1.5 px-2.5 font-medium text-[#171717]">{st.label}</td>
                          <td className="py-1.5 px-2.5 w-28">
                            <input
                              type="number"
                              value={row.cancellationFee ?? 0}
                              onChange={(e) =>
                                setPath(
                                  ["cancellation", st.key, "cancellationFee"],
                                  Number(e.target.value || 0)
                                )
                              }
                              className="h-7 w-full rounded border border-[#d5d7da] px-2 font-semibold"
                            />
                          </td>
                          <td className="py-1.5 px-2.5 w-28">
                            <input
                              type="number"
                              value={row.refundPct ?? 0}
                              onChange={(e) =>
                                setPath(
                                  ["cancellation", st.key, "refundPct"],
                                  Number(e.target.value || 0)
                                )
                              }
                              className="h-7 w-full rounded border border-[#d5d7da] px-2 font-semibold"
                            />
                          </td>
                          <td className="py-1.5 px-2.5">
                            <input
                              type="checkbox"
                              checked={Boolean(row.allowCancel)}
                              onChange={(e) =>
                                setPath(["cancellation", st.key, "allowCancel"], e.target.checked)
                              }
                            />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </PanelCard>

          {auditLogs.length > 0 && (
            <PanelCard title={`Recent Rule Change Audit (${auditLogs.length})`}>
              <div className="divide-y divide-[#e5e5e5]/70 max-h-48 overflow-y-auto">
                {auditLogs.slice(0, 8).map((log, i) => (
                  <div key={log._id || i} className="py-2 flex items-center justify-between text-xs">
                    <span className="font-medium text-[#171717] truncate">
                      {log.reason || log.action}
                    </span>
                    <span className="text-[11px] font-mono text-[#717680] shrink-0 ml-2">
                      {String(log.timestamp || "").slice(0, 16)}
                    </span>
                  </div>
                ))}
              </div>
            </PanelCard>
          )}
        </div>

        {/* RIGHT 4 COLS: LIVE SPLIT SIMULATOR */}
        <div className="lg:col-span-4 rounded-lg border border-[#e5e5e5] bg-white p-4 space-y-4 lg:sticky lg:top-20">
          <div className="flex items-center justify-between border-b border-[#e5e5e5] pb-3">
            <div className="flex items-center gap-2">
              <Sliders className="size-4 text-[#286cf0]" />
              <h3 className="text-sm font-semibold text-[#171717]">Live Split Simulator</h3>
            </div>
            <button
              type="button"
              onClick={() => simMutation.mutate(simForm)}
              className="inline-flex items-center gap-1 rounded-lg border border-[#d5d7da] bg-white px-2.5 py-1 text-[11px] font-medium text-[#171717] hover:bg-[#fafafa] cursor-pointer"
            >
              <RefreshCw
                className={`size-3 ${simMutation.isPending ? "animate-spin" : ""}`}
              />
              <span>Run</span>
            </button>
          </div>

          <div className="grid grid-cols-2 gap-2.5 text-xs">
            <RuleNumField
              label="Order Items (₹)"
              value={simForm.itemsSubtotal}
              onChange={(val) => setSimForm({ ...simForm, itemsSubtotal: val })}
            />
            <RuleNumField
              label="Distance (km)"
              step="0.5"
              value={simForm.distanceKm}
              onChange={(val) => setSimForm({ ...simForm, distanceKm: val })}
            />
            <div>
              <label className="block text-[10px] font-semibold uppercase tracking-wider text-[#717680] mb-1">
                Partner Track
              </label>
              <select
                value={simForm.partnerType}
                onChange={(e) => setSimForm({ ...simForm, partnerType: e.target.value as any })}
                className="h-8 w-full rounded-lg border border-[#d5d7da] bg-white px-2 text-xs font-semibold text-[#171717]"
              >
                <option value="independent">Independent</option>
                <option value="regional_chain">Regional Chain</option>
                <option value="franchise_collab">Franchise Collab</option>
              </select>
            </div>
            <div>
              <label className="block text-[10px] font-semibold uppercase tracking-wider text-[#717680] mb-1">
                Override Comm. (%)
              </label>
              <input
                type="number"
                placeholder="Track Default"
                value={simForm.customCommissionPct ?? ""}
                onChange={(e) =>
                  setSimForm({
                    ...simForm,
                    customCommissionPct: e.target.value === "" ? undefined : Number(e.target.value),
                  })
                }
                className="h-8 w-full rounded-lg border border-[#d5d7da] bg-white px-2.5 text-xs font-semibold text-[#171717]"
              />
            </div>
          </div>

          <div className="flex flex-wrap gap-2 text-[11px] font-semibold text-[#171717]">
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={simForm.isGstRegistered}
                onChange={(e) => setSimForm({ ...simForm, isGstRegistered: e.target.checked })}
              />
              <span>Reg GSTIN (18%)</span>
            </label>
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={simForm.usesOwnRiders}
                onChange={(e) => setSimForm({ ...simForm, usesOwnRiders: e.target.checked })}
              />
              <span>Own Fleet</span>
            </label>
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={simForm.isMember}
                onChange={(e) => setSimForm({ ...simForm, isMember: e.target.checked })}
              />
              <span>Quick+</span>
            </label>
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={simForm.isExpress}
                onChange={(e) => setSimForm({ ...simForm, isExpress: e.target.checked })}
              />
              <span>Express</span>
            </label>
          </div>

          <button
            type="button"
            onClick={() => simMutation.mutate(simForm)}
            className="w-full h-8 rounded-lg bg-[#171717] text-white text-xs font-semibold cursor-pointer hover:bg-[#171717]/90"
          >
            Calculate Real Split
          </button>

          {quote && (
            <div className="rounded-lg border border-[#e5e5e5] bg-[#fafafa] p-3.5 space-y-2 text-xs">
              <div className="flex justify-between font-semibold text-[#171717] pb-1.5 border-b border-[#e5e5e5]">
                <span>Customer Payable</span>
                <span className="tabular-nums">{formatExactInr(quote.customerPayable)}</span>
              </div>
              <div className="flex justify-between text-[#717680]">
                <span>Items + Platform Fee</span>
                <span className="tabular-nums">
                  {formatExactInr(quote.itemsSubtotal)} + {formatExactInr(quote.platformFee)}
                </span>
              </div>
              <div className="flex justify-between text-[#717680]">
                <span>Customer Delivery + Total GST</span>
                <span className="tabular-nums">
                  {formatExactInr(quote.customerDeliveryFee)} + {formatExactInr(quote.totalGst)}
                </span>
              </div>
              <div className="flex justify-between font-medium text-[#171717] pt-1 border-t border-[#e5e5e5]">
                <span>Partner Net Share</span>
                <span className="tabular-nums">{formatExactInr(quote.settlement?.partnerNetShare)}</span>
              </div>
              <div className="flex justify-between font-medium text-[#171717]">
                <span>Rider Payout</span>
                <span className="tabular-nums">{formatExactInr(quote.settlement?.riderNetEarnings)}</span>
              </div>
              <div className="flex justify-between text-[#717680]">
                <span>
                  Commission ({Math.round((quote.settlement?.commissionRate || 0) * 100)}%) + Subsidy
                </span>
                <span className="tabular-nums">
                  {formatExactInr(quote.settlement?.platformCommission)} / -
                  {formatExactInr(quote.deliverySubsidy)}
                </span>
              </div>
              <div className="flex justify-between font-semibold pt-1.5 border-t border-[#e5e5e5]">
                <span>QuickPress Net Profit</span>
                <span
                  className={`tabular-nums ${
                    Number(quote.settlement?.platformNetRevenue || 0) >= 0
                      ? "text-[#05ac5f]"
                      : "text-[#eb4137]"
                  }`}
                >
                  {formatExactInr(quote.settlement?.platformNetRevenue)}
                </span>
              </div>
              <div className="flex items-center gap-1.5 text-[11px] font-medium text-[#05ac5f]">
                <Check className="size-3.5" />
                <span>Synced with live backend split engine</span>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function RuleNumField({
  label,
  value,
  onChange,
  step = "1",
}: {
  label: string;
  value: any;
  onChange: (n: number) => void;
  step?: string;
}) {
  return (
    <div>
      <label className="block text-[10px] font-semibold uppercase tracking-wider text-[#717680] mb-1 truncate">
        {label}
      </label>
      <input
        type="number"
        step={step}
        value={value ?? 0}
        onChange={(e) => onChange(Number(e.target.value || 0))}
        className="h-8 w-full rounded-lg border border-[#d5d7da] bg-white px-2.5 text-xs font-semibold text-[#171717] focus:border-[#286cf0] focus:outline-none"
      />
    </div>
  );
}
