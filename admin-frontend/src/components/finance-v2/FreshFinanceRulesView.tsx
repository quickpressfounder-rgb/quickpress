import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, RefreshCw, Save, Sliders } from "lucide-react";
import { toast } from "sonner";
import {
  fetchFinanceV2Rules,
  saveFinanceV2Rules,
  simulateFinanceV2Split,
} from "@/api/finance-v2";

function num(v: any, fallback = 0): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function formatInr(n: number | undefined) {
  const val = Number(n || 0);
  const abs = Math.abs(val).toLocaleString("en-IN", { maximumFractionDigits: 2 });
  return val < 0 ? `-₹${abs}` : `₹${abs}`;
}

export function FreshFinanceRulesView() {
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState<any>(null);
  const [reason, setReason] = useState("Updated platform commercial & tax rules");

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
  }>({
    itemsSubtotal: 499,
    distanceKm: 2.5,
    couponDiscount: 0,
    isExpress: false,
    isMember: false,
    partnerType: "independent",
    isGstRegistered: false,
    usesOwnRiders: false,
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
    mutationFn: () => saveFinanceV2Rules(draft, reason),
    onSuccess: () => {
      toast.success("Fresh Finance Rules saved & synced across Customer, Partner, and Captain apps.");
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
        cursor[key] = { ...(cursor[key] || {}) };
        cursor = cursor[key];
      }
      cursor[path[path.length - 1]!] = value;
      return next;
    });
  };

  if (!draft) {
    return (
      <div className="rounded-2xl border border-border bg-card p-8 text-center text-xs font-semibold text-muted-foreground">
        Loading active Finance Rules...
      </div>
    );
  }

  const quote = simMutation.data?.quote;
  const auditLogs: any[] = rulesQuery.data?.auditLogs || [];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-black tracking-tight text-foreground">
            Fresh Finance Rules — Single Source of Truth
          </h2>
          <p className="text-xs text-muted-foreground">
            5 simple sections controlling Customer Cart/Checkout, Independent &amp; Collab Commissions, Captain Pay, Indian Tax (GST/TCS/TDS), and Profit Floor.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <input
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Audit reason..."
            className="h-9 w-56 rounded-xl border border-input bg-background px-3 text-xs text-foreground"
          />
          <button
            type="button"
            disabled={saveMutation.isPending}
            onClick={() => saveMutation.mutate()}
            className="inline-flex items-center gap-1.5 h-9 rounded-xl bg-primary hover:bg-primary/90 px-4 text-xs font-bold text-primary-foreground disabled:opacity-50 cursor-pointer"
          >
            <Save className="size-3.5" />
            <span>{saveMutation.isPending ? "Saving..." : "Save & Sync All Apps"}</span>
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* LEFT 8 COLS: 5 CLEAN RULE SECTIONS */}
        <div className="lg:col-span-8 space-y-4">
          {/* SECTION 1: CUSTOMER PRICING & MOV */}
          <div className="rounded-2xl border border-border bg-card p-5 space-y-4 shadow-2xs">
            <h3 className="text-sm font-black text-foreground border-b border-border/70 pb-2.5">
              1. Customer Pricing, Platform Fee &amp; Minimum Order Value (MOV)
            </h3>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              <RuleNumField
                label="Platform Fee (₹)"
                value={draft.fees?.platformFee ?? draft.pricing?.platformFee ?? 15}
                onChange={(val) => {
                  setPath(["fees", "platformFee"], val);
                  setPath(["pricing", "platformFee"], val);
                }}
              />
              <RuleNumField
                label="Independent Wash MOV (₹)"
                value={draft.collab?.independent?.standardMov ?? 249}
                onChange={(val) => setPath(["collab", "independent", "standardMov"], val)}
              />
              <RuleNumField
                label="Steam Express Wave MOV (₹)"
                value={draft.collab?.independent?.steamWaveMov ?? 149}
                onChange={(val) => setPath(["collab", "independent", "steamWaveMov"], val)}
              />
              <RuleNumField
                label="Customer Base Del. Fee (₹)"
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
                label="Express Pickup Fee (₹)"
                value={draft.expressPickup?.fee ?? 40}
                onChange={(val) => setPath(["expressPickup", "fee"], val)}
              />
              <RuleNumField
                label="Minimum Guard Profit Floor (₹)"
                value={draft.delivery?.targetPlatformProfit ?? 50}
                onChange={(val) => setPath(["delivery", "targetPlatformProfit"], val)}
              />
            </div>
          </div>

          {/* SECTION 2: PARTNER COMMISSIONS & COLLAB TRACKS */}
          <div className="rounded-2xl border border-border bg-card p-5 space-y-4 shadow-2xs">
            <h3 className="text-sm font-black text-foreground border-b border-border/70 pb-2.5">
              2. Partner Commission Slabs &amp; Collab Tracks
            </h3>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              <RuleNumField
                label="Standard Tier (% · 0–99)"
                value={Math.round(num(draft.commission?.standardRate, 0.25) * 1000) / 10}
                onChange={(val) => setPath(["commission", "standardRate"], Math.round(val * 10) / 1000)}
              />
              <RuleNumField
                label="Silver Tier (% · 100+)"
                value={Math.round(num(draft.commission?.silverRate, 0.22) * 1000) / 10}
                onChange={(val) => setPath(["commission", "silverRate"], Math.round(val * 10) / 1000)}
              />
              <RuleNumField
                label="Gold Tier (% · 300+)"
                value={Math.round(num(draft.commission?.goldRate, 0.20) * 1000) / 10}
                onChange={(val) => setPath(["commission", "goldRate"], Math.round(val * 10) / 1000)}
              />
              <RuleNumField
                label="Regional Chain Comm. (%)"
                value={draft.collab?.regionalChain?.defaultCommissionPercent ?? 18}
                onChange={(val) => setPath(["collab", "regionalChain", "defaultCommissionPercent"], val)}
              />
              <RuleNumField
                label="Regional Chain MOV (₹)"
                value={draft.collab?.regionalChain?.mov ?? 299}
                onChange={(val) => setPath(["collab", "regionalChain", "mov"], val)}
              />
              <RuleNumField
                label="Franchise Collab Comm. (%)"
                value={draft.collab?.franchiseCollab?.defaultCommissionPercent ?? 15}
                onChange={(val) => setPath(["collab", "franchiseCollab", "defaultCommissionPercent"], val)}
              />
              <RuleNumField
                label="Franchise Wash MOV (₹)"
                value={draft.collab?.franchiseCollab?.washMov ?? 349}
                onChange={(val) => setPath(["collab", "franchiseCollab", "washMov"], val)}
              />
              <RuleNumField
                label="Franchise Dry-Clean MOV (₹)"
                value={draft.collab?.franchiseCollab?.dryCleanExpressMov ?? 499}
                onChange={(val) => setPath(["collab", "franchiseCollab", "dryCleanExpressMov"], val)}
              />
              <RuleNumField
                label="Min Disbursal Threshold (₹)"
                value={draft.settlement?.minSettlementPayout ?? 100}
                onChange={(val) => {
                  setPath(["settlement", "minSettlementPayout"], val);
                  setPath(["partnerSettlement", "minSettlementPayout"], val);
                }}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-muted-foreground mb-1">
                  Franchise Own-Fleet Free Del. Subsidy Owner
                </label>
                <select
                  value={draft.collab?.franchiseCollab?.defaultSubsidyOwner || "partner"}
                  onChange={(e) => setPath(["collab", "franchiseCollab", "defaultSubsidyOwner"], e.target.value)}
                  className="h-9 w-full rounded-xl border border-border bg-background px-3 text-xs font-semibold text-foreground"
                >
                  <option value="partner">Partner Store Absorbs (Recommended)</option>
                  <option value="platform">Platform Funded</option>
                </select>
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-muted-foreground mb-1">
                  Settlement Payout Cycle
                </label>
                <select
                  value={draft.settlement?.cycle || "WEEKLY"}
                  onChange={(e) => {
                    setPath(["settlement", "cycle"], e.target.value);
                    setPath(["partnerSettlement", "cycle"], e.target.value);
                  }}
                  className="h-9 w-full rounded-xl border border-border bg-background px-3 text-xs font-semibold text-foreground"
                >
                  <option value="WEEKLY">Weekly (Wednesday Bank Cycle)</option>
                  <option value="BIWEEKLY">Bi-Weekly</option>
                  <option value="DAILY">Daily (T+1)</option>
                </select>
              </div>
            </div>
          </div>

          {/* SECTION 3: CAPTAIN PAYOUT & COD FLOAT */}
          <div className="rounded-2xl border border-border bg-card p-5 space-y-4 shadow-2xs">
            <h3 className="text-sm font-black text-foreground border-b border-border/70 pb-2.5">
              3. Delivery Captain Payout &amp; Fleet COD Rules
            </h3>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              <RuleNumField
                label="Continuous Base Fare (₹)"
                value={draft.riderPayout?.roundTripBaseFare ?? 40}
                onChange={(val) => {
                  setPath(["riderPayout", "roundTripBaseFare"], val);
                  setPath(["riderPayout", "basePay"], val);
                }}
              />
              <RuleNumField
                label="Base Distance Included (km)"
                value={draft.riderPayout?.roundTripBaseDistanceKm ?? 2.0}
                step="0.5"
                onChange={(val) => {
                  setPath(["riderPayout", "roundTripBaseDistanceKm"], val);
                  setPath(["riderPayout", "baseDistanceKm"], val);
                }}
              />
              <RuleNumField
                label="Extra / km Captain Pay (₹)"
                value={draft.riderPayout?.roundTripExtraKmRate ?? 8}
                onChange={(val) => {
                  setPath(["riderPayout", "roundTripExtraKmRate"], val);
                  setPath(["riderPayout", "perKmRate"], val);
                }}
              />
              <RuleNumField
                label="Split Leg 1 Pickup Share (%)"
                value={draft.riderPayout?.optOutPickupSharePercent ?? 40}
                onChange={(val) => {
                  setPath(["riderPayout", "optOutPickupSharePercent"], val);
                  setPath(["riderPayout", "optOutDeliverySharePercent"], Math.max(0, 100 - val));
                }}
              />
              <RuleNumField
                label="Split Leg 2 Delivery Share (%)"
                value={draft.riderPayout?.optOutDeliverySharePercent ?? 60}
                onChange={(val) => {
                  setPath(["riderPayout", "optOutDeliverySharePercent"], val);
                  setPath(["riderPayout", "optOutPickupSharePercent"], Math.max(0, 100 - val));
                }}
              />
              <RuleNumField
                label="Captain Commission Rate (%)"
                value={Math.round(num(draft.commission?.captainCommissionRate, 0) * 100)}
                onChange={(val) => setPath(["commission", "captainCommissionRate"], val / 100)}
              />
            </div>
          </div>

          {/* SECTION 4: 2026 INDIAN GST, TCS & TDS */}
          <div className="rounded-2xl border border-border bg-card p-5 space-y-4 shadow-2xs">
            <h3 className="text-sm font-black text-foreground border-b border-border/70 pb-2.5">
              4. Indian GST, Sec 52 TCS &amp; Sec 194-O TDS Rules
            </h3>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              <RuleNumField
                label="Reg. GSTIN Service GST (%)"
                value={Math.round(num(draft.gst?.registeredLaundryGstRate, 0.18) * 100)}
                onChange={(val) => setPath(["gst", "registeredLaundryGstRate"], val / 100)}
              />
              <RuleNumField
                label="Unreg. <₹20L Service GST (%)"
                value={Math.round(num(draft.gst?.unregisteredLaundryGstRate, 0) * 100)}
                onChange={(val) => {
                  setPath(["gst", "unregisteredLaundryGstRate"], val / 100);
                  setPath(["gst", "laundryGstRate"], val / 100);
                }}
              />
              <RuleNumField
                label="Platform & Comm. GST (%)"
                value={Math.round(num(draft.gst?.platformGstRate, 0.18) * 100)}
                onChange={(val) => {
                  setPath(["gst", "platformGstRate"], val / 100);
                  setPath(["gst", "commissionGstRate"], val / 100);
                }}
              />
              <RuleNumField
                label="Delivery GST (% · 5 or 18)"
                value={Math.round(num(draft.gst?.deliveryGstRate, 0.05) * 100)}
                onChange={(val) => setPath(["gst", "deliveryGstRate"], val / 100)}
              />
              <RuleNumField
                label="Reg. Sec 52 TCS (%)"
                value={Math.round(num(draft.gst?.registeredTcsRate ?? draft.gst?.tcsRate, 0.005) * 1000) / 10}
                step="0.1"
                onChange={(val) => {
                  setPath(["gst", "registeredTcsRate"], val / 100);
                  setPath(["gst", "tcsRate"], val / 100);
                }}
              />
              <RuleNumField
                label="Sec 194-O TDS w/ PAN (%)"
                value={Math.round(num(draft.gst?.tdsRate, 0.001) * 1000) / 10}
                step="0.1"
                onChange={(val) => setPath(["gst", "tdsRate"], val / 100)}
              />
            </div>
            <p className="text-[11px] font-medium text-muted-foreground">
              Sec 10(2A) Composition Scheme partners remain blocked automatically at onboarding &amp; KYC per GST compliance.
            </p>
          </div>

          {/* SECTION 5: PROMOS, REFERRALS & CANCELLATION POLICY */}
          <div className="rounded-2xl border border-border bg-card p-5 space-y-4 shadow-2xs">
            <h3 className="text-sm font-black text-foreground border-b border-border/70 pb-2.5">
              5. Promos, Referrals &amp; Cancellation Fee Caps
            </h3>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              <RuleNumField
                label="Platform Coupon Share (%)"
                value={draft.discount?.platformCouponSharePercent ?? 100}
                onChange={(val) => setPath(["discount", "platformCouponSharePercent"], val)}
              />
              <RuleNumField
                label="Max Promo Discount Cap (₹)"
                value={draft.discount?.maxPromoDiscountCapPerOrder ?? 150}
                onChange={(val) => setPath(["discount", "maxPromoDiscountCapPerOrder"], val)}
              />
              <RuleNumField
                label="Collab Max Promo Cap (₹)"
                value={draft.discount?.collabMaxPromoDiscountCap ?? 120}
                onChange={(val) => setPath(["discount", "collabMaxPromoDiscountCap"], val)}
              />
              <RuleNumField
                label="Cancel After Pickup Fee (₹)"
                value={draft.cancellation?.PICKED_UP?.cancellationFee ?? 60}
                onChange={(val) => setPath(["cancellation", "PICKED_UP", "cancellationFee"], val)}
              />
              <RuleNumField
                label="Cancel In-Wash Fee (₹)"
                value={draft.cancellation?.PROCESSING?.cancellationFee ?? 100}
                onChange={(val) => setPath(["cancellation", "PROCESSING", "cancellationFee"], val)}
              />
              <RuleNumField
                label="Late Handover Grace (mins)"
                value={draft.lateFee?.gracePeriodMinutes ?? 15}
                onChange={(val) => setPath(["lateFee", "gracePeriodMinutes"], val)}
              />
            </div>
          </div>

          {/* Recent Rule Audit Log */}
          {auditLogs.length > 0 && (
            <div className="rounded-2xl border border-border bg-background overflow-hidden shadow-2xs">
              <div className="border-b border-border bg-card px-5 py-3">
                <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                  Recent Rule Change Audit ({auditLogs.length})
                </h4>
              </div>
              <div className="divide-y divide-border/60 max-h-48 overflow-y-auto">
                {auditLogs.slice(0, 8).map((log, i) => (
                  <div key={log._id || i} className="px-5 py-2.5 flex items-center justify-between text-xs">
                    <span className="font-semibold text-foreground truncate">{log.reason || log.action}</span>
                    <span className="text-[11px] font-mono text-muted-foreground shrink-0 ml-2">
                      {String(log.timestamp || "").slice(0, 16)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* RIGHT 4 COLS: LIVE SPLIT SIMULATOR */}
        <div className="lg:col-span-4 rounded-2xl border border-border bg-card p-5 space-y-4 lg:sticky lg:top-20 shadow-2xs">
          <div className="flex items-center justify-between border-b border-border/70 pb-3">
            <div className="flex items-center gap-2">
              <Sliders className="size-4 text-primary" />
              <h3 className="text-sm font-black text-foreground">
                Live Split Simulator
              </h3>
            </div>
            <button
              type="button"
              onClick={() => simMutation.mutate(simForm)}
              className="inline-flex items-center gap-1 rounded-lg border border-border bg-background px-2.5 py-1 text-[11px] font-bold text-foreground hover:bg-accent cursor-pointer"
            >
              <RefreshCw className={`size-3 ${simMutation.isPending ? "animate-spin" : ""}`} />
              <span>Run</span>
            </button>
          </div>

          <div className="grid grid-cols-2 gap-2.5 text-xs">
            <div>
              <label className="block text-[10px] font-bold uppercase text-muted-foreground mb-1">Order Items (₹)</label>
              <input
                type="number"
                value={simForm.itemsSubtotal}
                onChange={(e) => setSimForm({ ...simForm, itemsSubtotal: Number(e.target.value || 0) })}
                className="h-8 w-full rounded-xl border border-border bg-background px-2.5 text-xs font-bold text-foreground"
              />
            </div>
            <div>
              <label className="block text-[10px] font-bold uppercase text-muted-foreground mb-1">Distance (km)</label>
              <input
                type="number"
                step="0.5"
                value={simForm.distanceKm}
                onChange={(e) => setSimForm({ ...simForm, distanceKm: Number(e.target.value || 0) })}
                className="h-8 w-full rounded-xl border border-border bg-background px-2.5 text-xs font-bold text-foreground"
              />
            </div>
            <div className="col-span-2">
              <label className="block text-[10px] font-bold uppercase text-muted-foreground mb-1">Partner Track</label>
              <select
                value={simForm.partnerType}
                onChange={(e) =>
                  setSimForm({ ...simForm, partnerType: e.target.value as any })
                }
                className="h-8 w-full rounded-xl border border-border bg-background px-2.5 text-xs font-semibold text-foreground"
              >
                <option value="independent">Independent Store</option>
                <option value="regional_chain">Regional Chain</option>
                <option value="franchise_collab">National Franchise Collab</option>
              </select>
            </div>
          </div>

          <div className="flex flex-wrap gap-2 text-[11px] font-semibold text-foreground">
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
              <span>Own-Rider Fleet</span>
            </label>
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={simForm.isMember}
                onChange={(e) => setSimForm({ ...simForm, isMember: e.target.checked })}
              />
              <span>Quick+ Member</span>
            </label>
          </div>

          <button
            type="button"
            onClick={() => simMutation.mutate(simForm)}
            className="w-full h-9 rounded-xl bg-secondary text-secondary-foreground text-xs font-bold cursor-pointer hover:bg-secondary/90"
          >
            Calculate Real Split
          </button>

          {quote && (
            <div className="rounded-xl border border-border bg-background p-3.5 space-y-2 text-xs">
              <div className="flex justify-between font-bold text-foreground pb-1.5 border-b border-border/70">
                <span>Customer Payable</span>
                <span className="tabular-nums">{formatInr(quote.customerPayable)}</span>
              </div>
              <div className="flex justify-between text-muted-foreground">
                <span>Items + Platform Fee</span>
                <span className="tabular-nums">
                  {formatInr(quote.itemsSubtotal)} + {formatInr(quote.platformFee)}
                </span>
              </div>
              <div className="flex justify-between text-muted-foreground">
                <span>Customer Delivery + Total GST</span>
                <span className="tabular-nums">
                  {formatInr(quote.customerDeliveryFee)} + {formatInr(quote.totalGst)}
                </span>
              </div>
              <div className="flex justify-between font-semibold text-foreground pt-1 border-t border-border/70">
                <span>Partner Net Share</span>
                <span className="tabular-nums">{formatInr(quote.settlement?.partnerNetShare)}</span>
              </div>
              <div className="flex justify-between font-semibold text-foreground">
                <span>Rider Payout</span>
                <span className="tabular-nums">{formatInr(quote.settlement?.riderNetEarnings)}</span>
              </div>
              <div className="flex justify-between text-muted-foreground">
                <span>Commission ({Math.round((quote.settlement?.commissionRate || 0) * 100)}%) + Subsidy</span>
                <span className="tabular-nums">
                  {formatInr(quote.settlement?.platformCommission)} / -{formatInr(quote.deliverySubsidy)}
                </span>
              </div>
              <div className="flex justify-between font-black pt-1.5 border-t border-border/70">
                <span>QuickPress Net Profit</span>
                <span
                  className={`tabular-nums ${
                    Number(quote.settlement?.platformNetRevenue || 0) >= 0 ? "text-primary" : "text-destructive"
                  }`}
                >
                  {formatInr(quote.settlement?.platformNetRevenue)}
                </span>
              </div>
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-primary">
                <Check className="size-3.5" />
                <span>Synced with live backend option-A engine</span>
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
      <label className="block text-[10px] font-bold uppercase tracking-wider text-muted-foreground mb-1 truncate">
        {label}
      </label>
      <input
        type="number"
        step={step}
        value={value ?? 0}
        onChange={(e) => onChange(Number(e.target.value || 0))}
        className="h-9 w-full rounded-xl border border-border bg-background px-3 text-xs font-bold text-foreground focus:border-ring focus:outline-none"
      />
    </div>
  );
}

