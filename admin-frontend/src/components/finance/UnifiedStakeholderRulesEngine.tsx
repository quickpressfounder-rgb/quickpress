import React, { useState, useMemo } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Sliders,
  Save,
  RotateCcw,
  Sparkles,
  Truck,
  Building2,
  Bike,
  Clock,
  CheckCircle2,
  AlertTriangle,
  IndianRupee,
  ShieldCheck,
  Percent,
  Receipt,
  Wallet,
  ArrowRight,
  Info,
  Calendar,
  Layers,
  Scale,
  Plus,
  Trash2,
  Award,
  Zap,
  MapPin,
  Globe,
  Search,
  CloudRain,
  Moon,
  Eye,
  Edit3,
  Filter,
  Check,
  ChevronDown,
} from "lucide-react";
import { Button } from "@/shared/ui/button";
import { Input } from "@/shared/ui/input";
import { Label } from "@/shared/ui/label";
import { Switch } from "@/shared/ui/switch";
import { Badge } from "@/shared/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/shared/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/shared/ui/tabs";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/shared/ui/dialog";
import { toast } from "sonner";
import { fetchCities, type CityIntelligence } from "@/api/cities";
import {
  fetchPartnerCommissionsList,
  getPodOptOutRates,
  removePartnerCustomCommission,
  updatePartnerCustomCommission,
  type PartnerCommissionSummary,
} from "@/api/finance-api";

interface UnifiedStakeholderRulesEngineProps {
  editableRules: any;
  updateField: (path: string, val: any) => void;
  isDirty: boolean;
  onSave: () => void;
  isSaving?: boolean;
  auditLogs?: any[];
}

export function UnifiedStakeholderRulesEngine({
  editableRules,
  updateField,
  isDirty,
  onSave,
  isSaving = false,
  auditLogs = [],
}: UnifiedStakeholderRulesEngineProps) {
  // Active Stakeholder Tab
  const [activeRoleTab, setActiveRoleTab] = useState<
    "customer" | "partner" | "rider" | "gst" | "penalties" | "history"
  >("customer");

  // Geographic Scope Selection ("City::Area") — Strictly City/Area-wise, no Universal pricing
  const [selectedScope, setSelectedScope] = useState<string>("Kasganj::Soron Gate");
  const queryClient = useQueryClient();

  // Partner / Collab Override inline editor state
  const [partnerOverrideSearch, setPartnerOverrideSearch] = useState("");
  const [editingPartner, setEditingPartner] = useState<PartnerCommissionSummary | null>(null);
  const [editingPartnerRatePct, setEditingPartnerRatePct] = useState("15");
  const [editingPartnerReason, setEditingPartnerReason] = useState("Collab / Store Custom Commission");
  const [simPartnerTrack, setSimPartnerTrack] = useState<"zone" | "franchise_collab" | "regional_chain" | "standard">("zone");

  // Modals for Area Management
  const [isMatrixModalOpen, setIsMatrixModalOpen] = useState(false);
  const [isAddAreaModalOpen, setIsAddAreaModalOpen] = useState(false);
  const [matrixSearchQuery, setMatrixSearchQuery] = useState("");

  // New Area Form State
  const [newAreaCity, setNewAreaCity] = useState("Kasganj");
  const [newAreaName, setNewAreaName] = useState("");
  const [newAreaBaseFee, setNewAreaBaseFee] = useState("25");
  const [newAreaPerKm, setNewAreaPerKm] = useState("7.0");
  const [newAreaFreeDelivery, setNewAreaFreeDelivery] = useState("149");
  const [newAreaCommission, setNewAreaCommission] = useState("12");
  const [newAreaRiderBase, setNewAreaRiderBase] = useState("30");
  const [newAreaRiderPerKm, setNewAreaRiderPerKm] = useState("7.0");

  // Query: Operational Cities & Zones
  const citiesQuery = useQuery<CityIntelligence[]>({
    queryKey: ["admin", "cities", "list"],
    queryFn: fetchCities,
    staleTime: 60000,
  });

  // Query: Pod Captain Opt-Out Rate Alerts (>= 15%)
  const podOptOutQuery = useQuery({
    queryKey: ["admin", "finance", "pod-opt-out-rates"],
    queryFn: () => getPodOptOutRates(15.0),
    staleTime: 60000,
  });

  // Query: Partner & Collab Store Commission Overrides
  const partnerCommissionsQuery = useQuery<PartnerCommissionSummary[]>({
    queryKey: ["finance", "partner-commissions"],
    queryFn: fetchPartnerCommissionsList,
    staleTime: 30000,
  });

  const setPartnerOverrideMutation = useMutation({
    mutationFn: ({ partnerId, ratePct, reason }: { partnerId: string; ratePct: number; reason: string }) =>
      updatePartnerCustomCommission(partnerId, ratePct, reason),
    onSuccess: (res, vars) => {
      updateField(`commission.partnerOverrides.${vars.partnerId}`, {
        rate: Math.round((vars.ratePct / 100) * 10000) / 10000,
        ratePct: vars.ratePct,
        reason: vars.reason,
      });
      queryClient.invalidateQueries({ queryKey: ["finance", "partner-commissions"] });
      queryClient.invalidateQueries({ queryKey: ["finance", "rules"] });
      queryClient.invalidateQueries({ queryKey: ["admin", "partners"] });
      setEditingPartner(null);
      toast.success(`Custom commission ${res.ratePct ?? vars.ratePct}% saved & synced across QuickPress`);
    },
    onError: (err: any) => toast.error(err?.message || "Failed to save store commission override"),
  });

  const removePartnerOverrideMutation = useMutation({
    mutationFn: (partnerId: string) => removePartnerCustomCommission(partnerId),
    onSuccess: (_, partnerId) => {
      const nextOverrides = { ...(editableRules?.commission?.partnerOverrides || {}) };
      delete nextOverrides[partnerId];
      updateField("commission.partnerOverrides", nextOverrides);
      queryClient.invalidateQueries({ queryKey: ["finance", "partner-commissions"] });
      queryClient.invalidateQueries({ queryKey: ["finance", "rules"] });
      queryClient.invalidateQueries({ queryKey: ["admin", "partners"] });
      toast.success("Store reverted to default track / volume tier rate");
    },
    onError: (err: any) => toast.error(err?.message || "Failed to revert store commission"),
  });

  // Consolidated List of Operational Hubs and Areas
  const allOperationalAreas = useMemo(() => {
    const list: Array<{ city: string; area: string; key: string }> = [
      { city: "Kasganj", area: "Soron Gate", key: "Kasganj::Soron Gate" },
      { city: "Kasganj", area: "Outer Bypass", key: "Kasganj::Outer Bypass" },
      { city: "Kasganj", area: "Bilram Gate", key: "Kasganj::Bilram Gate" },
      { city: "Kasganj", area: "City Center", key: "Kasganj::City Center" },
      { city: "New Delhi", area: "Connaught Place", key: "New Delhi::Connaught Place" },
      { city: "New Delhi", area: "South Extension", key: "New Delhi::South Extension" },
      { city: "Aligarh", area: "Center Hub", key: "Aligarh::Center Hub" },
    ];

    // Merge from cities query if available
    if (citiesQuery.data) {
      citiesQuery.data.forEach((c) => {
        if (c.zones) {
          c.zones.forEach((z) => {
            const key = `${c.city}::${z.name}`;
            if (!list.some((item) => item.key.toLowerCase() === key.toLowerCase())) {
              list.push({ city: c.city, area: z.name, key });
            }
          });
        }
      });
    }

    // Merge any existing overrides from editableRules
    const existing = editableRules?.delivery?.cityAreaPricing || [];
    existing.forEach((p: any) => {
      const key = `${p.city}::${p.area}`;
      if (!list.some((item) => item.key.toLowerCase() === key.toLowerCase())) {
        list.push({ city: p.city, area: p.area, key });
      }
    });

    return list;
  }, [citiesQuery.data, editableRules?.delivery?.cityAreaPricing]);

  // Current Scope Helpers — Strictly City & Area Wise (No Universal Pricing)
  const isAreaScope = true;

  const activeOverrideIndex = useMemo(() => {
    const [c, a] = (selectedScope && selectedScope.includes("::"))
      ? selectedScope.split("::")
      : ["Kasganj", "Soron Gate"];
    const list = editableRules?.delivery?.cityAreaPricing || [];
    return list.findIndex(
      (item: any) =>
        item.city?.toLowerCase() === c?.toLowerCase() &&
        item.area?.toLowerCase() === a?.toLowerCase()
    );
  }, [selectedScope, editableRules?.delivery?.cityAreaPricing]);

  const activeAreaOverride = activeOverrideIndex >= 0
    ? editableRules?.delivery?.cityAreaPricing[activeOverrideIndex]
    : null;

  const hasActiveAreaOverride = Boolean(activeAreaOverride);

  const [currentScopeCity, currentScopeArea] = (selectedScope && selectedScope.includes("::"))
    ? selectedScope.split("::")
    : ["Kasganj", "Soron Gate"];
  const currentScopeLabel = `${currentScopeCity} – ${currentScopeArea}`;

  // Update a field specifically for the active city & area scope
  const handleUpdateAreaField = (fieldKey: string, val: any) => {
    const [city, area] = (selectedScope && selectedScope.includes("::"))
      ? selectedScope.split("::")
      : ["Kasganj", "Soron Gate"];
    const currentList = [...(editableRules?.delivery?.cityAreaPricing || [])];

    if (activeOverrideIndex >= 0) {
      currentList[activeOverrideIndex] = {
        ...currentList[activeOverrideIndex],
        [fieldKey]: val,
      };
    } else {
      // Auto-initialize zone rule
      currentList.push({
        id: `del-${Date.now()}`,
        city,
        area,
        basePrice: editableRules?.pricing?.universalBasePrice ?? "69",
        expressPrice: editableRules?.pricing?.universalExpressPrice ?? "99",
        baseFee: editableRules?.delivery?.baseFee ?? "29",
        perKmRate: editableRules?.delivery?.perKmRate ?? "8.0",
        minFee: editableRules?.delivery?.minimumDeliveryFee ?? "25",
        minimumOrderValue: editableRules?.pricing?.minimumOrderValue ?? "99",
        freeDeliveryThreshold: editableRules?.delivery?.freeDeliveryThreshold ?? "499",
        targetPlatformProfit: editableRules?.delivery?.targetPlatformProfit ?? "50",
        expressDeliveryFee: editableRules?.pricing?.universalExpressPrice ?? "40",
        rainSurge: editableRules?.surge?.rainSurgeFee ?? "20",
        nightSurge: editableRules?.delivery?.nightSurge ?? "25",
        partnerCommissionPercent: String(100 - (Number(editableRules?.commission?.partnerPayoutPercent) || 85)),
        riderBasePay: editableRules?.riderPayout?.basePay ?? "35",
        riderPerKmRate: editableRules?.riderPayout?.perKmRate ?? "8.0",
        minimumFloor: editableRules?.riderPayout?.minimumFloor ?? "30",
        active: true,
        [fieldKey]: val,
      });
    }

    updateField("delivery.cityAreaPricing", currentList);
  };

  // One-click create custom override for the selected area
  const handleCustomizeArea = () => {
    if (hasActiveAreaOverride) return;
    const [city, area] = (selectedScope && selectedScope.includes("::"))
      ? selectedScope.split("::")
      : ["Kasganj", "Soron Gate"];
    const currentList = [...(editableRules?.delivery?.cityAreaPricing || [])];

    currentList.push({
      id: `del-${Date.now()}`,
      city,
      area,
      baseFee: editableRules?.delivery?.baseFee ?? "25",
      perKmRate: editableRules?.delivery?.perKmRate ?? "7.0",
      minFee: editableRules?.delivery?.minimumDeliveryFee ?? "25",
      minimumOrderValue: editableRules?.pricing?.minimumOrderValue ?? "99",
      freeDeliveryThreshold: editableRules?.delivery?.freeDeliveryThreshold ?? "499",
      targetPlatformProfit: editableRules?.delivery?.targetPlatformProfit ?? "50",
      expressDeliveryFee: editableRules?.pricing?.universalExpressPrice ?? "35",
      rainSurge: editableRules?.surge?.rainSurgeFee ?? "15",
      nightSurge: editableRules?.delivery?.nightSurge ?? "20",
      partnerCommissionPercent: "12",
      riderBasePay: "30",
      riderPerKmRate: "7.0",
      minimumFloor: "25",
      active: true,
    });

    updateField("delivery.cityAreaPricing", currentList);
    toast.success(`Custom pricing rules enabled for ${area}, ${city}`);
  };

  // Revert active area to inherit default city rates
  const handleRevertToNationalMaster = () => {
    if (!hasActiveAreaOverride) return;
    const currentList = [...(editableRules?.delivery?.cityAreaPricing || [])];
    currentList.splice(activeOverrideIndex, 1);
    updateField("delivery.cityAreaPricing", currentList);
    toast.info(`${currentScopeLabel} reset to baseline city rate.`);
  };

  // Delete an area override by ID
  const handleDeleteAreaOverrideById = (id: string) => {
    const currentList = (editableRules?.delivery?.cityAreaPricing || []).filter(
      (item: any) => item.id !== id
    );
    updateField("delivery.cityAreaPricing", currentList);
    toast.info("Area override removed.");
  };

  // Add new area override from dialog
  const handleCreateNewAreaFromDialog = () => {
    if (!newAreaName.trim()) {
      toast.error("Please enter an Area / Zone name");
      return;
    }

    const currentList = [...(editableRules?.delivery?.cityAreaPricing || [])];
    const key = `${newAreaCity}::${newAreaName.trim()}`;

    currentList.push({
      id: `del-${Date.now()}`,
      city: newAreaCity,
      area: newAreaName.trim(),
      baseFee: newAreaBaseFee,
      perKmRate: newAreaPerKm,
      minFee: "25",
      minimumOrderValue: "99",
      freeDeliveryThreshold: newAreaFreeDelivery,
      expressDeliveryFee: "35",
      rainSurge: "15",
      nightSurge: "20",
      partnerCommissionPercent: newAreaCommission,
      riderBasePay: newAreaRiderBase,
      riderPerKmRate: newAreaRiderPerKm,
      minimumFloor: "25",
      active: true,
    });

    updateField("delivery.cityAreaPricing", currentList);
    setSelectedScope(key);
    setIsAddAreaModalOpen(false);
    setNewAreaName("");
    toast.success(`Added new operational area: ${newAreaName.trim()}, ${newAreaCity}`);
  };

  // Effective Values (Takes area override if active, else fallback to national master)
  const effectiveFreeDeliveryThreshold = Number(
    isAreaScope && activeAreaOverride?.freeDeliveryThreshold !== undefined
      ? activeAreaOverride.freeDeliveryThreshold
      : (editableRules?.delivery?.freeDeliveryThreshold ?? 199)
  );

  const effectiveDeliveryBaseFee = Number(
    isAreaScope && activeAreaOverride?.baseFee !== undefined
      ? activeAreaOverride.baseFee
      : (editableRules?.delivery?.baseFee ?? 29)
  );

  const effectivePerKmRate = Number(
    isAreaScope && activeAreaOverride?.perKmRate !== undefined
      ? activeAreaOverride.perKmRate
      : (editableRules?.delivery?.perKmRate ?? 8.0)
  );

  const effectiveMov = Number(
    isAreaScope && activeAreaOverride?.minimumOrderValue !== undefined
      ? activeAreaOverride.minimumOrderValue
      : (editableRules?.pricing?.minimumOrderValue ?? 99)
  );

  const effectiveTargetProfit = Number(
    isAreaScope && activeAreaOverride?.targetPlatformProfit !== undefined
      ? activeAreaOverride.targetPlatformProfit
      : (editableRules?.delivery?.targetPlatformProfit ?? 50)
  );

  const marginProtectionActive = Boolean(editableRules?.delivery?.marginProtectionEnabled ?? true);
  const gatewayFeePercent = Number(editableRules?.settlement?.gatewayFeePercent ?? 2.0);
  const platformFeeCharge = Number(editableRules?.fees?.platformFee ?? editableRules?.pricing?.platformFee ?? 15);

  const globalStandardCommission = Number(
    editableRules?.commission?.standardPercent ??
      editableRules?.commission?.platformCommissionPercent ??
      25,
  );
  const globalSilverThreshold = Number(editableRules?.commission?.silverThreshold ?? 100);
  const globalGoldThreshold = Number(editableRules?.commission?.goldThreshold ?? 300);

  const effectivePartnerCommission = Number(
    isAreaScope && activeAreaOverride?.partnerCommissionPercent !== undefined
      ? activeAreaOverride.partnerCommissionPercent
      : globalStandardCommission
  );
  const collabFranchisePct = Number(editableRules?.collab?.franchiseCollab?.defaultCommissionPercent ?? 15);
  const collabRegionalPct = Number(editableRules?.collab?.regionalChain?.defaultCommissionPercent ?? 18);
  const simulatedPartnerCommission =
    simPartnerTrack === "franchise_collab"
      ? collabFranchisePct
      : simPartnerTrack === "regional_chain"
        ? collabRegionalPct
        : simPartnerTrack === "standard"
          ? globalStandardCommission
          : effectivePartnerCommission;

  const effectiveRiderBasePay = Number(
    isAreaScope && activeAreaOverride?.riderBasePay !== undefined
      ? activeAreaOverride.riderBasePay
      : (editableRules?.riderPayout?.basePay ?? 35)
  );

  const effectiveRiderPerKmRate = Number(
    isAreaScope && activeAreaOverride?.riderPerKmRate !== undefined
      ? activeAreaOverride.riderPerKmRate
      : (editableRules?.riderPayout?.perKmRate ?? 8.0)
  );

  const effectiveRainSurge = Number(
    isAreaScope && activeAreaOverride?.rainSurge !== undefined
      ? activeAreaOverride.rainSurge
      : (editableRules?.surge?.rainSurgeFee ?? 20)
  );

  const effectiveNightSurge = Number(
    isAreaScope && activeAreaOverride?.nightSurge !== undefined
      ? activeAreaOverride.nightSurge
      : (editableRules?.delivery?.nightSurge ?? 25)
  );

  const handlingFee =
    editableRules?.fees?.handlingFeeEnabled !== false
      ? Number(editableRules?.fees?.handlingFee || 5)
      : 0;

  const packagingFee = editableRules?.fees?.packagingFeeEnabled
    ? Number(editableRules?.fees?.packagingFee || 10)
    : 0;

  const expressCustomerFee = Number(
    editableRules?.pricing?.universalExpressPrice ||
      editableRules?.delivery?.expressDeliveryFee ||
      40
  );

  // Customer Cart Simulator State
  const [simCartValue, setSimCartValue] = useState<number>(180);
  const [simCustomerIsExpress, setSimCustomerIsExpress] = useState<boolean>(false);
  const [simCustomerIsRain, setSimCustomerIsRain] = useState<boolean>(false);

  // Customer Cart Calculations
  const isFreeDeliveryEligible = simCartValue >= effectiveFreeDeliveryThreshold;
  const simRiderRoundTripCost = Number(editableRules?.riderPayout?.roundTripBaseFare ?? 40);
  const simCommissionEarned = Math.round((simCartValue * (effectivePartnerCommission / 100)) * 100) / 100;
  const simPgEstimate = Math.round((simCartValue * (gatewayFeePercent / 100)) * 100) / 100;
  const simProjectedMarginIfFree = simCommissionEarned + platformFeeCharge + handlingFee - simRiderRoundTripCost - simPgEstimate;
  const simGuardBlockedFree = marginProtectionActive && isFreeDeliveryEligible && simProjectedMarginIfFree < effectiveTargetProfit;
  const isFreeDelivery = isFreeDeliveryEligible && !simGuardBlockedFree;
  const simGuardShortfallFee = simGuardBlockedFree
    ? Math.max(effectiveDeliveryBaseFee, Math.ceil(effectiveTargetProfit - simProjectedMarginIfFree))
    : effectiveDeliveryBaseFee;
  const effectiveSimDeliveryFee = isFreeDelivery ? 0 : (marginProtectionActive ? Math.max(effectiveDeliveryBaseFee, simGuardShortfallFee) : effectiveDeliveryBaseFee);
  const effectiveSimSurgeFee = simCustomerIsRain ? effectiveRainSurge : 0;
  const effectiveSimExpressFee = simCustomerIsExpress ? expressCustomerFee : 0;
  const totalCustomerPay =
    simCartValue +
    effectiveSimDeliveryFee +
    platformFeeCharge +
    handlingFee +
    packagingFee +
    effectiveSimSurgeFee +
    effectiveSimExpressFee;
  const simProjectedNetMargin = Math.round((simCommissionEarned + effectiveSimDeliveryFee + platformFeeCharge + handlingFee - simRiderRoundTripCost - simPgEstimate) * 100) / 100;

  // Partner Calculator State (supports Registered GSTIN vs Unregistered <₹20L + Own Fleet)
  const [simPartnerGmv, setSimPartnerGmv] = useState<number>(1000);
  const [simPartnerGstMode, setSimPartnerGstMode] = useState<"regular" | "unregistered_pan" | "unregistered_nopan">("regular");
  const [simPartnerOwnFleet, setSimPartnerOwnFleet] = useState<boolean>(false);
  const [simPartnerFreeDelivery, setSimPartnerFreeDelivery] = useState<boolean>(false);
  const [simPartnerDeliveryFee, setSimPartnerDeliveryFee] = useState<number>(35);

  const isSimRegGst = simPartnerGstMode === "regular";
  const simItemGstRate = isSimRegGst
    ? Number(editableRules?.partnerSettlement?.registered?.itemGstPercent ?? editableRules?.gst?.registeredLaundryGstPercent ?? 18)
    : Number(editableRules?.partnerSettlement?.unregistered?.itemGstPercent ?? editableRules?.gst?.unregisteredLaundryGstPercent ?? 0);
  const simTcsRate = isSimRegGst
    ? Number(editableRules?.partnerSettlement?.registered?.tcsPercent ?? editableRules?.gst?.tcsPercent ?? 0.5)
    : Number(editableRules?.partnerSettlement?.unregistered?.tcsPercent ?? editableRules?.gst?.unregisteredTcsPercent ?? 0);
  const simTdsRate =
    simPartnerGstMode === "unregistered_nopan"
      ? Number(editableRules?.gst?.tdsNoPanPercent ?? 5)
      : Number(editableRules?.gst?.tdsPercent ?? 0.1);
  const simCommGstRate = Number(editableRules?.gst?.commissionGstPercent ?? 18);

  const simLaundryGstAmount = Math.round((simPartnerGmv * simItemGstRate) / 100 * 100) / 100;
  const platformCommissionAmount = Math.round(((simPartnerGmv * simulatedPartnerCommission) / 100) * 100) / 100;
  const platformGstAmount = Math.round(((platformCommissionAmount * simCommGstRate) / 100) * 100) / 100;
  const partnerTds194o = Math.round(((simPartnerGmv * simTdsRate) / 100) * 100) / 100;
  const partnerTcsSec52 = Math.round(((simPartnerGmv * simTcsRate) / 100) * 100) / 100;
  const simOwnFleetDeliveryCredit = simPartnerOwnFleet && !simPartnerFreeDelivery ? simPartnerDeliveryFee : 0;
  const partnerGrossShare = simPartnerGmv + simLaundryGstAmount + simOwnFleetDeliveryCredit;
  const partnerNetDisbursal = Math.max(
    0,
    Math.round((partnerGrossShare - platformCommissionAmount - platformGstAmount - partnerTds194o - partnerTcsSec52) * 100) / 100
  );

  // Rider Fare Simulator State
  const [simRiderDistance, setSimRiderDistance] = useState<number>(3.5);
  const [simRiderWaitingMins, setSimRiderWaitingMins] = useState<number>(5);
  const [simRiderIsExpress, setSimRiderIsExpress] = useState<boolean>(false);
  const [simRiderIsRain, setSimRiderIsRain] = useState<boolean>(false);

  const riderBaseDistance = 2.0;
  const riderWaitingRate = Number(editableRules?.riderPayout?.waitingRatePerMin) || 2.0;
  const riderExpressBonus = Number(editableRules?.delivery?.expressDeliveryFee || 25);

  const extraDistanceKm = Math.max(0, simRiderDistance - riderBaseDistance);
  const extraDistancePay = extraDistanceKm * effectiveRiderPerKmRate;
  const chargeableWaitingMins = Math.max(0, simRiderWaitingMins - 5); // 5 mins free
  const waitingPay = chargeableWaitingMins * riderWaitingRate;
  const expressBonusPay = simRiderIsExpress ? riderExpressBonus : 0;
  const rainBonusPay = simRiderIsRain ? effectiveRainSurge : 0;
  const totalRiderPay = Math.max(
    Number(editableRules?.riderPayout?.minimumFloor || 30),
    Math.min(
      Number(editableRules?.riderPayout?.maximumCap || 600),
      effectiveRiderBasePay + extraDistancePay + waitingPay + expressBonusPay + rainBonusPay
    )
  );

  // Candy Crush Level Milestone Incentives Handlers
  const handleUpdateIncentiveLevel = (index: number, key: string, val: any) => {
    const list = [...(editableRules?.incentives?.candyCrushLevels || [])];
    if (list[index]) {
      list[index] = { ...list[index], [key]: val };
      updateField("incentives.candyCrushLevels", list);
    }
  };

  const handleAddIncentiveLevel = () => {
    const list = [...(editableRules?.incentives?.candyCrushLevels || [])];
    const newLevel = list.length + 1;
    list.push({
      level: newLevel,
      title: `Tier ${newLevel} Fleet Pro`,
      target: String(newLevel * 3),
      reward: String(newLevel * 75),
      badge: `Level ${newLevel}`,
      flavor: "Performance Incentive",
    });
    updateField("incentives.candyCrushLevels", list);
    toast.success(`Level ${newLevel} incentive tier added.`);
  };

  const handleDeleteIncentiveLevel = (index: number) => {
    const list = [...(editableRules?.incentives?.candyCrushLevels || [])];
    list.splice(index, 1);
    updateField("incentives.candyCrushLevels", list);
    toast.info("Incentive tier removed.");
  };

  // Tax Override Handlers
  const [newTaxCategory, setNewTaxCategory] = useState("");
  const [newTaxRate, setNewTaxRate] = useState("12");

  const handleAddTaxOverride = () => {
    if (!newTaxCategory.trim()) {
      toast.error("Please enter a service category name");
      return;
    }
    const list = [...(editableRules?.gst?.categoryTaxOverrides || [])];
    list.push({
      id: `tax-${Date.now()}`,
      category: newTaxCategory.trim(),
      gstRatePercent: newTaxRate,
      active: true,
    });
    updateField("gst.categoryTaxOverrides", list);
    setNewTaxCategory("");
    setNewTaxRate("12");
    toast.success("GST rate override added.");
  };

  const handleDeleteTaxOverride = (id: string) => {
    const list = (editableRules?.gst?.categoryTaxOverrides || []).filter((t: any) => t.id !== id);
    updateField("gst.categoryTaxOverrides", list);
    toast.info("GST rate override removed.");
  };

  return (
    <div className="space-y-6">
      {/* =========================================================================
          TOP COMMAND HEADER WITH ONE-CLICK SAVE CONTROLLER
         ========================================================================= */}
      <div className="bg-white rounded-3xl border border-zinc-200/90 shadow-2xs p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-zinc-100 pb-4">
          <div className="flex items-center gap-3.5">
            <div className="size-12 rounded-2xl bg-emerald-50 border border-emerald-200 flex items-center justify-center text-emerald-700 shadow-2xs">
              <Sliders className="size-6 stroke-[2.5]" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-lg font-black tracking-tight text-zinc-950">
                  QuickPress Unified Rules &amp; Fare Engine
                </h2>
                {isDirty && (
                  <Badge className="bg-amber-50 text-amber-800 border border-amber-300 font-bold text-[10px]">
                    Unsaved Changes
                  </Badge>
                )}
              </div>
              <p className="text-xs text-zinc-500 mt-0.5">
                Centralized configuration for <strong>Customers</strong>, <strong>Partners</strong>, <strong>Riders</strong>, <strong>GST/Taxes</strong>, and <strong>Penalties</strong> with full <strong>Area &amp; City-Wise Control</strong>.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0 flex-wrap">
            <div className="w-56">
              <Select value={selectedScope} onValueChange={(v) => setSelectedScope(v)}>
                <SelectTrigger className="h-9 w-full bg-white border-zinc-300 text-xs font-bold text-zinc-900 shadow-2xs">
                  <SelectValue placeholder="Select Area / City" />
                </SelectTrigger>
                <SelectContent className="max-h-72">
                  <div className="px-2 py-1 text-[10px] font-black uppercase text-zinc-400 bg-zinc-50 my-1">
                    Operating Cities &amp; Hubs
                  </div>
                  {allOperationalAreas.map((item) => {
                    const hasOverride = (editableRules?.delivery?.cityAreaPricing || []).some(
                      (p: any) =>
                        p.city?.toLowerCase() === item.city?.toLowerCase() &&
                        p.area?.toLowerCase() === item.area?.toLowerCase()
                    );
                    return (
                      <SelectItem key={item.key} value={item.key} className="text-xs font-medium">
                        <div className="flex items-center justify-between w-full gap-2">
                          <span>{item.city} – {item.area}</span>
                          {hasOverride && (
                            <span className="text-[9px] px-1.5 py-0.2 rounded bg-emerald-100 text-emerald-800 font-bold">
                              Active
                            </span>
                          )}
                        </div>
                      </SelectItem>
                    );
                  })}
                </SelectContent>
              </Select>
            </div>

            <Button
              size="sm"
              onClick={() => setIsAddAreaModalOpen(true)}
              className="h-9 bg-zinc-900 hover:bg-zinc-800 text-white font-bold text-xs rounded-xl shadow-2xs gap-1.5 cursor-pointer"
            >
              <Plus className="size-3.5" />
              <span>Add Area</span>
            </Button>

            <Button
              onClick={() => setIsMatrixModalOpen(true)}
              variant="outline"
              className="border-zinc-300 hover:bg-zinc-100 text-zinc-900 font-bold text-xs px-3.5 py-2 rounded-xl gap-2 shadow-2xs cursor-pointer h-9"
            >
              <Globe className="size-4 text-zinc-600" />
              <span>All-Areas Matrix</span>
            </Button>

            <Button
              onClick={onSave}
              disabled={isSaving}
              className="bg-emerald-700 hover:bg-emerald-800 text-white font-black text-xs px-4 py-2 rounded-xl gap-2 shadow-xs transition-all cursor-pointer h-9"
            >
              <Save className="size-4" />
              <span>{isSaving ? "Saving Live Rules..." : "Save Live Rules"}</span>
            </Button>
          </div>
        </div>

        {/* Stakeholder Role Switcher Tabs */}
        <div className="bg-zinc-100/90 p-1.5 rounded-2xl border border-zinc-200 shadow-2xs overflow-x-auto">
          <Tabs value={activeRoleTab} onValueChange={(v) => setActiveRoleTab(v as any)}>
            <TabsList className="flex items-center gap-1 bg-transparent p-0 h-auto w-max min-w-full">
              <TabsTrigger
                value="customer"
                className="px-3.5 py-2 rounded-xl text-xs font-bold transition-all data-[state=active]:bg-white data-[state=active]:text-sky-950 data-[state=active]:shadow-xs flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <span>🛒</span>
                <span>1. Customer Pricing</span>
              </TabsTrigger>

              <TabsTrigger
                value="partner"
                className="px-3.5 py-2 rounded-xl text-xs font-bold transition-all data-[state=active]:bg-white data-[state=active]:text-emerald-950 data-[state=active]:shadow-xs flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <span>🏪</span>
                <span>2. Partner Commercials</span>
              </TabsTrigger>

              <TabsTrigger
                value="rider"
                className="px-3.5 py-2 rounded-xl text-xs font-bold transition-all data-[state=active]:bg-white data-[state=active]:text-teal-950 data-[state=active]:shadow-xs flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <span>🛵</span>
                <span>3. Rider Pay &amp; Incentives</span>
              </TabsTrigger>

              <TabsTrigger
                value="gst"
                className="px-3.5 py-2 rounded-xl text-xs font-bold transition-all data-[state=active]:bg-white data-[state=active]:text-purple-950 data-[state=active]:shadow-xs flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <Receipt className="size-3.5 text-purple-700" />
                <span>4. GST &amp; Tax Engine</span>
              </TabsTrigger>

              <TabsTrigger
                value="penalties"
                className="px-3.5 py-2 rounded-xl text-xs font-bold transition-all data-[state=active]:bg-white data-[state=active]:text-rose-950 data-[state=active]:shadow-xs flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <Scale className="size-3.5 text-rose-700" />
                <span>5. Penalties &amp; Fines</span>
              </TabsTrigger>

              <TabsTrigger
                value="history"
                className="px-3.5 py-2 rounded-xl text-xs font-bold transition-all data-[state=active]:bg-white data-[state=active]:text-zinc-950 data-[state=active]:shadow-xs flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <Clock className="size-3.5 text-zinc-500" />
                <span>6. Audit History</span>
              </TabsTrigger>
            </TabsList>
          </Tabs>
        </div>
      </div>

      {/* =========================================================================
          ROLE 1: CUSTOMER RULES & CHECKOUT PRICING (AREA-AWARE)
         ========================================================================= */}
      {activeRoleTab === "customer" && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="lg:col-span-2 space-y-5">
              {/* Free Delivery & Distance Fare */}
              <div className="bg-white rounded-3xl border border-zinc-200 p-6 space-y-4 shadow-2xs">
                <div className="flex items-center justify-between border-b border-zinc-100 pb-3">
                  <div className="flex items-center gap-2.5">
                    <span className="size-8 rounded-xl bg-sky-50 text-sky-700 flex items-center justify-center font-bold text-sm">
                      📦
                    </span>
                    <div>
                      <h3 className="text-sm font-black text-zinc-950">Free Delivery &amp; Distance Fare Limits</h3>
                      <p className="text-[11px] text-zinc-500">
                        Zone thresholds for <strong>{currentScopeLabel}</strong>
                      </p>
                    </div>
                  </div>
                  {isAreaScope && (
                    <Badge className="bg-blue-50 text-blue-800 border border-blue-200 text-[10px] font-bold">
                      {hasActiveAreaOverride ? "Custom Override" : "Inherits Master"}
                    </Badge>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div className="space-y-1.5 bg-zinc-50/80 p-3.5 rounded-2xl border border-zinc-200">
                    <div className="flex items-center justify-between">
                      <Label className="text-xs font-bold text-zinc-800">Free Delivery Min (₹)</Label>
                      <span className="text-[9px] px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 font-bold">Free</span>
                    </div>
                    <div className="relative">
                      <span className="absolute left-3 top-2.5 text-xs font-bold text-zinc-500">₹</span>
                      <Input
                        type="number"
                        min="0"
                        step="10"
                        value={
                          isAreaScope && activeAreaOverride?.freeDeliveryThreshold !== undefined
                            ? activeAreaOverride.freeDeliveryThreshold
                            : (editableRules?.delivery?.freeDeliveryThreshold ?? "149")
                        }
                        onChange={(e) => {
                          if (isAreaScope) handleUpdateAreaField("freeDeliveryThreshold", e.target.value);
                          else updateField("delivery.freeDeliveryThreshold", e.target.value);
                        }}
                        className="bg-white border-zinc-300 text-emerald-800 font-black text-sm pl-7 shadow-2xs"
                      />
                    </div>
                    <p className="text-[10px] text-zinc-500">Orders ≥ this get 100% free delivery.</p>
                  </div>

                  <div className="space-y-1.5 bg-zinc-50/80 p-3.5 rounded-2xl border border-zinc-200">
                    <div className="flex items-center justify-between">
                      <Label className="text-xs font-bold text-zinc-800">Delivery Fee Below Min (₹)</Label>
                      <span className="text-[9px] px-1.5 py-0.5 rounded bg-rose-100 text-rose-800 font-bold">Fee</span>
                    </div>
                    <div className="relative">
                      <span className="absolute left-3 top-2.5 text-xs font-bold text-zinc-500">₹</span>
                      <Input
                        type="number"
                        min="0"
                        step="5"
                        value={
                          isAreaScope && activeAreaOverride?.baseFee !== undefined
                            ? activeAreaOverride.baseFee
                            : (editableRules?.delivery?.baseFee ?? "29")
                        }
                        onChange={(e) => {
                          if (isAreaScope) handleUpdateAreaField("baseFee", e.target.value);
                          else updateField("delivery.baseFee", e.target.value);
                        }}
                        className="bg-white border-zinc-300 text-rose-800 font-black text-sm pl-7 shadow-2xs"
                      />
                    </div>
                    <p className="text-[10px] text-zinc-500">Charged if cart is below threshold.</p>
                  </div>

                  <div className="space-y-1.5 bg-zinc-50/80 p-3.5 rounded-2xl border border-zinc-200">
                    <div className="flex items-center justify-between">
                      <Label className="text-xs font-bold text-zinc-800">Minimum Order Value (MOV ₹)</Label>
                      <span className="text-[9px] px-1.5 py-0.5 rounded bg-zinc-200 text-zinc-800 font-bold">MOV</span>
                    </div>
                    <div className="relative">
                      <span className="absolute left-3 top-2.5 text-xs font-bold text-zinc-500">₹</span>
                      <Input
                        type="number"
                        min="0"
                        step="10"
                        value={
                          isAreaScope && activeAreaOverride?.minimumOrderValue !== undefined
                            ? activeAreaOverride.minimumOrderValue
                            : (editableRules?.pricing?.minimumOrderValue ?? "99")
                        }
                        onChange={(e) => {
                          if (isAreaScope) handleUpdateAreaField("minimumOrderValue", e.target.value);
                          else updateField("pricing.minimumOrderValue", e.target.value);
                        }}
                        className="bg-white border-zinc-300 text-zinc-950 font-black text-sm pl-7 shadow-2xs"
                      />
                    </div>
                    <p className="text-[10px] text-zinc-500">Minimum basket subtotal required to checkout.</p>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
                  <div className="space-y-1.5 bg-zinc-50/80 p-3.5 rounded-2xl border border-zinc-200">
                    <Label className="text-xs font-bold text-zinc-800">Extra Distance Rate (₹/km)</Label>
                    <div className="relative">
                      <span className="absolute left-3 top-2.5 text-xs font-bold text-zinc-500">₹</span>
                      <Input
                        type="number"
                        min="0"
                        step="0.5"
                        value={
                          isAreaScope && activeAreaOverride?.perKmRate !== undefined
                            ? activeAreaOverride.perKmRate
                            : (editableRules?.delivery?.perKmRate ?? "8.0")
                        }
                        onChange={(e) => {
                          if (isAreaScope) handleUpdateAreaField("perKmRate", e.target.value);
                          else updateField("delivery.perKmRate", e.target.value);
                        }}
                        className="bg-white border-zinc-300 text-zinc-900 font-bold text-sm pl-7 shadow-2xs"
                      />
                    </div>
                    <p className="text-[10px] text-zinc-500">Delivery charge beyond standard 2 km radius.</p>
                  </div>

                  <div className="space-y-1.5 bg-zinc-50/80 p-3.5 rounded-2xl border border-zinc-200">
                    <Label className="text-xs font-bold text-zinc-800">Express Turnaround Multiplier (x)</Label>
                    <Input
                      type="number"
                      step="0.05"
                      value={editableRules?.pricing?.expressMultiplier ?? "1.35"}
                      onChange={(e) => updateField("pricing.expressMultiplier", e.target.value)}
                      className="bg-white border-zinc-300 text-zinc-900 font-bold text-sm shadow-2xs"
                    />
                    <p className="text-[10px] text-zinc-500">Multiplier (+35%) applied for priority orders.</p>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
                  <div className="space-y-1.5 bg-emerald-50/50 p-3.5 rounded-2xl border border-emerald-200">
                    <div className="flex items-center justify-between">
                      <Label className="text-xs font-bold text-zinc-900">Safety Guard Profit Floor (₹)</Label>
                      <span className="text-[9px] px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 font-bold">Margin Floor</span>
                    </div>
                    <div className="relative">
                      <span className="absolute left-3 top-2.5 text-xs font-bold text-zinc-500">₹</span>
                      <Input
                        type="number"
                        min="0"
                        step="5"
                        value={editableRules?.delivery?.targetPlatformProfit ?? "50"}
                        onChange={(e) => updateField("delivery.targetPlatformProfit", e.target.value)}
                        className="bg-white border-emerald-300 text-emerald-900 font-black text-sm pl-7 shadow-2xs"
                      />
                    </div>
                    <p className="text-[10px] text-zinc-500">
                      Backend-only minimum net contribution per order before subsidies (never shown to customers/partners).
                    </p>
                  </div>

                  <div className="space-y-1.5 bg-zinc-50/80 p-3.5 rounded-2xl border border-zinc-200">
                    <div className="flex items-center justify-between">
                      <Label className="text-xs font-bold text-zinc-800">Margin Protection Engine</Label>
                      <span className="text-[9px] px-1.5 py-0.5 rounded bg-zinc-200 text-zinc-800 font-bold">Auto-Balance</span>
                    </div>
                    <div className="flex items-center justify-between pt-1">
                      <span className="text-xs font-bold text-zinc-700">
                        {(editableRules?.delivery?.marginProtectionEnabled ?? true) ? "Active (Self-Balancing)" : "Disabled (Unrestricted)"}
                      </span>
                      <Switch
                        checked={Boolean(editableRules?.delivery?.marginProtectionEnabled ?? true)}
                        onCheckedChange={(checked) => updateField("delivery.marginProtectionEnabled", checked)}
                      />
                    </div>
                    <p className="text-[10px] text-zinc-500">Auto-balances customer delivery fee to protect platform profit floor.</p>
                  </div>
                </div>

                {/* Global Platform Fees & PG Rate Controls */}
                <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 pt-2 border-t border-zinc-100">
                  <div className="space-y-1.5 bg-zinc-50/80 p-3 rounded-2xl border border-zinc-200">
                    <Label className="text-[11px] font-bold text-zinc-800">Platform Fee (₹)</Label>
                    <div className="relative">
                      <span className="absolute left-3 top-2.5 text-xs font-bold text-zinc-500">₹</span>
                      <Input
                        type="number"
                        min="0"
                        step="1"
                        value={editableRules?.fees?.platformFee ?? editableRules?.pricing?.platformFee ?? "15"}
                        onChange={(e) => {
                          updateField("fees.platformFee", e.target.value);
                          updateField("pricing.platformFee", e.target.value);
                        }}
                        className="bg-white border-zinc-300 font-black text-sm pl-7 shadow-2xs"
                      />
                    </div>
                    <p className="text-[10px] text-zinc-500">Flat checkout service fee.</p>
                  </div>

                  <div className="space-y-1.5 bg-zinc-50/80 p-3 rounded-2xl border border-zinc-200">
                    <div className="flex items-center justify-between">
                      <Label className="text-[11px] font-bold text-zinc-800">Handling Fee (₹)</Label>
                      <Switch
                        checked={Boolean(editableRules?.fees?.handlingFeeEnabled)}
                        onCheckedChange={(c) => updateField("fees.handlingFeeEnabled", c)}
                      />
                    </div>
                    <div className="relative">
                      <span className="absolute left-3 top-2.5 text-xs font-bold text-zinc-500">₹</span>
                      <Input
                        type="number"
                        min="0"
                        step="1"
                        value={editableRules?.fees?.handlingFee ?? "0"}
                        onChange={(e) => {
                          updateField("fees.handlingFee", e.target.value);
                          updateField("pricing.handlingFee", e.target.value);
                        }}
                        className="bg-white border-zinc-300 font-bold text-sm pl-7 shadow-2xs"
                      />
                    </div>
                    <p className="text-[10px] text-zinc-500">Optional handling surcharge.</p>
                  </div>

                  <div className="space-y-1.5 bg-zinc-50/80 p-3 rounded-2xl border border-zinc-200">
                    <div className="flex items-center justify-between">
                      <Label className="text-[11px] font-bold text-zinc-800">Packaging Fee (₹)</Label>
                      <Switch
                        checked={Boolean(editableRules?.fees?.packagingFeeEnabled)}
                        onCheckedChange={(c) => updateField("fees.packagingFeeEnabled", c)}
                      />
                    </div>
                    <div className="relative">
                      <span className="absolute left-3 top-2.5 text-xs font-bold text-zinc-500">₹</span>
                      <Input
                        type="number"
                        min="0"
                        step="1"
                        value={editableRules?.fees?.packagingFee ?? "0"}
                        onChange={(e) => updateField("fees.packagingFee", e.target.value)}
                        className="bg-white border-zinc-300 font-bold text-sm pl-7 shadow-2xs"
                      />
                    </div>
                    <p className="text-[10px] text-zinc-500">Optional garment cover fee.</p>
                  </div>

                  <div className="space-y-1.5 bg-zinc-50/80 p-3 rounded-2xl border border-zinc-200">
                    <Label className="text-[11px] font-bold text-zinc-800">Gateway PG Cost (%)</Label>
                    <Input
                      type="number"
                      min="0"
                      max="10"
                      step="0.1"
                      value={editableRules?.settlement?.gatewayFeePercent ?? "2.0"}
                      onChange={(e) => updateField("settlement.gatewayFeePercent", e.target.value)}
                      className="bg-white border-zinc-300 font-bold text-sm shadow-2xs"
                    />
                    <p className="text-[10px] text-zinc-500">Razorpay fee factored into guard.</p>
                  </div>
                </div>

                {/* QuickPress Plus Zero-Loss Rules */}
                <div className="grid grid-cols-1 sm:grid-cols-5 gap-3 pt-2 border-t border-zinc-100">
                  <div className="space-y-1.5 bg-sky-50/70 p-3 rounded-2xl border border-sky-200">
                    <Label className="text-[11px] font-bold text-sky-950">Plus 0–5km MOV (₹)</Label>
                    <div className="relative">
                      <span className="absolute left-3 top-2.5 text-xs font-bold text-zinc-500">₹</span>
                      <Input
                        type="number"
                        min="0"
                        step="10"
                        value={editableRules?.delivery?.plusFreeDeliveryMinOrder ?? "249"}
                        onChange={(e) => updateField("delivery.plusFreeDeliveryMinOrder", e.target.value)}
                        className="bg-white border-sky-300 text-sky-950 font-black text-sm pl-7 shadow-2xs"
                      />
                    </div>
                    <p className="text-[10px] text-zinc-500">Free delivery up to 5 km.</p>
                  </div>

                  <div className="space-y-1.5 bg-sky-50/70 p-3 rounded-2xl border border-sky-200">
                    <Label className="text-[11px] font-bold text-sky-950">Plus 5–8km MOV (₹)</Label>
                    <div className="relative">
                      <span className="absolute left-3 top-2.5 text-xs font-bold text-zinc-500">₹</span>
                      <Input
                        type="number"
                        min="0"
                        step="10"
                        value={editableRules?.delivery?.plusFreeDelivery8KmMinOrder ?? "399"}
                        onChange={(e) => updateField("delivery.plusFreeDelivery8KmMinOrder", e.target.value)}
                        className="bg-white border-sky-300 text-sky-950 font-black text-sm pl-7 shadow-2xs"
                      />
                    </div>
                    <p className="text-[10px] text-zinc-500">Free delivery in 5–8 km.</p>
                  </div>

                  <div className="space-y-1.5 bg-sky-50/70 p-3 rounded-2xl border border-sky-200">
                    <Label className="text-[11px] font-bold text-sky-950">Plus Max Radius (km)</Label>
                    <Input
                      type="number"
                      min="1"
                      max="25"
                      step="0.5"
                      value={editableRules?.delivery?.plusFreeDeliveryMaxKm ?? "8.0"}
                      onChange={(e) => updateField("delivery.plusFreeDeliveryMaxKm", e.target.value)}
                      className="bg-white border-sky-300 text-sky-950 font-black text-sm shadow-2xs"
                    />
                    <p className="text-[10px] text-zinc-500">Max free radius.</p>
                  </div>

                  <div className="space-y-1.5 bg-sky-50/70 p-3 rounded-2xl border border-sky-200">
                    <Label className="text-[11px] font-bold text-sky-950">Plus Monthly Cap</Label>
                    <Input
                      type="number"
                      min="1"
                      step="1"
                      value={editableRules?.delivery?.plusMonthlyFreeDeliveryCap ?? "5"}
                      onChange={(e) => updateField("delivery.plusMonthlyFreeDeliveryCap", e.target.value)}
                      className="bg-white border-sky-300 text-sky-950 font-black text-sm shadow-2xs"
                    />
                    <p className="text-[10px] text-zinc-500">Free orders/mo cap.</p>
                  </div>

                  <div className="space-y-1.5 bg-sky-50/70 p-3 rounded-2xl border border-sky-200">
                    <Label className="text-[11px] font-bold text-sky-950">Plus % Discount MOV (₹)</Label>
                    <div className="relative">
                      <span className="absolute left-3 top-2.5 text-xs font-bold text-zinc-500">₹</span>
                      <Input
                        type="number"
                        min="0"
                        step="50"
                        value={editableRules?.delivery?.plusDiscountMinOrder ?? "499"}
                        onChange={(e) => updateField("delivery.plusDiscountMinOrder", e.target.value)}
                        className="bg-white border-sky-300 text-sky-950 font-black text-sm pl-7 shadow-2xs"
                      />
                    </div>
                    <p className="text-[10px] text-zinc-500">Min subtotal for % off.</p>
                  </div>
                </div>
              </div>

              {/* Card 4: Coupon & Referral Cost-Sharing Policy */}
              <div className="bg-white rounded-3xl border border-zinc-200 p-6 space-y-4 shadow-2xs">
                <div className="flex items-center justify-between border-b border-zinc-100 pb-3">
                  <div className="flex items-center gap-2.5">
                    <span className="size-8 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center">
                      <Percent className="size-4" />
                    </span>
                    <div>
                      <h3 className="text-sm font-black text-zinc-950">Coupon &amp; Referral Cost-Sharing Policy</h3>
                      <p className="text-xs text-zinc-500">
                        Controls who absorbs promo discounts between QuickPress &amp; Store Partners across Settlement
                      </p>
                    </div>
                  </div>
                  <Badge className="bg-emerald-50 text-emerald-800 border-emerald-200 text-[10px] font-bold">
                    {editableRules?.discount?.couponFundingSource === "PARTNER_FUNDED"
                      ? "100% Partner Funded"
                      : editableRules?.discount?.couponFundingSource === "SHARED_SPLIT"
                      ? `${editableRules?.discount?.platformCouponSharePercent ?? 50}% Platform Split`
                      : "100% QuickPress Funded"}
                  </Badge>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="space-y-1.5 bg-zinc-50/70 p-3.5 rounded-2xl border border-zinc-200">
                    <Label className="text-xs font-bold text-zinc-800">Coupon Funding Owner</Label>
                    <Select
                      value={editableRules?.discount?.couponFundingSource ?? "QUICKPRESS_FUNDED"}
                      onValueChange={(val) => {
                        updateField("discount.couponFundingSource", val);
                        if (val === "QUICKPRESS_FUNDED") {
                          updateField("discount.platformCouponSharePercent", "100");
                        } else if (val === "PARTNER_FUNDED") {
                          updateField("discount.platformCouponSharePercent", "0");
                        } else if (Number(editableRules?.discount?.platformCouponSharePercent ?? 100) === 100 || Number(editableRules?.discount?.platformCouponSharePercent ?? 100) === 0) {
                          updateField("discount.platformCouponSharePercent", "50");
                        }
                      }}
                    >
                      <SelectTrigger className="bg-white border-zinc-300 font-bold text-xs">
                        <SelectValue placeholder="Select funding source" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="QUICKPRESS_FUNDED">QuickPress Funded (100% Platform Absorbed)</SelectItem>
                        <SelectItem value="PARTNER_FUNDED">Partner Funded (100% Deducted in Settlement)</SelectItem>
                        <SelectItem value="SHARED_SPLIT">Shared Split (Platform + Partner % Split)</SelectItem>
                      </SelectContent>
                    </Select>
                    <p className="text-[10.5px] text-zinc-500">
                      Applied across Checkout Quotes, Commission Breakdown &amp; Partner Weekly Payouts.
                    </p>
                  </div>

                  <div className="space-y-1.5 bg-zinc-50/70 p-3.5 rounded-2xl border border-zinc-200">
                    <div className="flex items-center justify-between">
                      <Label className="text-xs font-bold text-zinc-800">Platform Share (%)</Label>
                      <span className="text-[10px] font-bold text-emerald-700">
                        Partner Share: {Math.max(0, 100 - Number(editableRules?.discount?.platformCouponSharePercent ?? 100))}%
                      </span>
                    </div>
                    <Input
                      type="number"
                      min="0"
                      max="100"
                      step="5"
                      disabled={editableRules?.discount?.couponFundingSource !== "SHARED_SPLIT"}
                      value={editableRules?.discount?.platformCouponSharePercent ?? "100"}
                      onChange={(e) => updateField("discount.platformCouponSharePercent", e.target.value)}
                      className="bg-white border-zinc-300 font-black text-sm disabled:opacity-60"
                    />
                    <p className="text-[10.5px] text-zinc-500">
                      Editable when Shared Split is active; remaining % adjusts Partner settlement.
                    </p>
                  </div>

                  <div className="space-y-1.5 bg-zinc-50/70 p-3.5 rounded-2xl border border-zinc-200">
                    <Label className="text-xs font-bold text-zinc-800">Max Promo Cap — Standard Store (₹)</Label>
                    <div className="relative">
                      <span className="absolute left-3 top-2.5 text-xs font-bold text-zinc-500">₹</span>
                      <Input
                        type="number"
                        min="0"
                        step="10"
                        value={editableRules?.discount?.maxPromoDiscountCapPerOrder ?? "150"}
                        onChange={(e) => updateField("discount.maxPromoDiscountCapPerOrder", e.target.value)}
                        className="bg-white border-zinc-300 font-black text-sm pl-7"
                      />
                    </div>
                    <p className="text-[10.5px] text-zinc-500">Server-side checkout ceiling per order.</p>
                  </div>

                  <div className="space-y-1.5 bg-zinc-50/70 p-3.5 rounded-2xl border border-zinc-200">
                    <Label className="text-xs font-bold text-zinc-800">Max Promo Cap — Collab / Franchise (₹)</Label>
                    <div className="relative">
                      <span className="absolute left-3 top-2.5 text-xs font-bold text-zinc-500">₹</span>
                      <Input
                        type="number"
                        min="0"
                        step="10"
                        value={editableRules?.discount?.collabMaxPromoDiscountCap ?? "120"}
                        onChange={(e) => updateField("discount.collabMaxPromoDiscountCap", e.target.value)}
                        className="bg-white border-zinc-300 font-black text-sm pl-7"
                      />
                    </div>
                    <p className="text-[10.5px] text-zinc-500">Strict ceiling on 12%–15% commission Collab stores.</p>
                  </div>
                </div>

                <div className="flex items-center justify-between flex-wrap gap-3 p-3.5 bg-zinc-50/70 rounded-2xl border border-zinc-200">
                  <div>
                    <Label className="text-xs font-bold text-zinc-800">Referral Reward Sponsor</Label>
                    <p className="text-[10.5px] text-zinc-500">Determines whether referrer/referee credits come from QuickPress marketing budget or split.</p>
                  </div>
                  <div className="w-64">
                    <Select
                      value={editableRules?.discount?.referralRewardSponsor ?? "QUICKPRESS_FUNDED"}
                      onValueChange={(val) => updateField("discount.referralRewardSponsor", val)}
                    >
                      <SelectTrigger className="bg-white border-zinc-300 font-bold text-xs">
                        <SelectValue placeholder="Referral sponsor" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="QUICKPRESS_FUNDED">QuickPress Marketing Budget (100%)</SelectItem>
                        <SelectItem value="SHARED_SPLIT">Shared Platform + Store Split</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>
              </div>
            </div>

            {/* Live Customer Cart Simulator */}
            <div className="space-y-4">
              <div className="bg-gradient-to-br from-sky-50 via-white to-sky-50/60 rounded-3xl border border-sky-200 p-6 shadow-2xs space-y-4 sticky top-6">
                <div className="flex items-center justify-between border-b border-sky-100 pb-3">
                  <div className="flex items-center gap-2">
                    <Sparkles className="size-4 text-sky-600" />
                    <h3 className="text-xs font-black uppercase tracking-wider text-sky-950">
                      Live Customer Cart Simulator
                    </h3>
                  </div>
                  <Badge className="bg-sky-100 text-sky-800 border-sky-300 text-[10px] font-bold">
                    Instant
                  </Badge>
                </div>

                <div className="text-[11px] text-zinc-600 bg-white/80 p-2.5 rounded-xl border border-sky-100 font-medium">
                  Testing pricing for: <strong>{currentScopeLabel}</strong>
                </div>

                <div className="space-y-3">
                  <div>
                    <div className="flex items-center justify-between text-xs font-bold text-zinc-700 mb-1">
                      <span>Simulated Cart Value:</span>
                      <span className="font-black text-zinc-950">₹{simCartValue}</span>
                    </div>
                    <input
                      type="range"
                      min="50"
                      max="600"
                      step="10"
                      value={simCartValue}
                      onChange={(e) => setSimCartValue(Number(e.target.value))}
                      className="w-full accent-sky-600 cursor-pointer"
                    />
                  </div>

                  <div className="flex items-center justify-between p-2.5 bg-white rounded-xl border border-sky-100 text-xs font-bold">
                    <span>Express 24h Turnaround (+₹{expressCustomerFee})</span>
                    <Switch checked={simCustomerIsExpress} onCheckedChange={setSimCustomerIsExpress} />
                  </div>

                  <div className="flex items-center justify-between p-2.5 bg-white rounded-xl border border-sky-100 text-xs font-bold">
                    <span>Active Weather Surge (+₹{effectiveRainSurge})</span>
                    <Switch checked={simCustomerIsRain} onCheckedChange={setSimCustomerIsRain} />
                  </div>
                </div>

                {/* Receipt Breakdown */}
                <div className="bg-white p-4 rounded-2xl border border-sky-200 space-y-2 text-xs">
                  <div className="flex justify-between text-zinc-600">
                    <span>Cart Subtotal</span>
                    <span className="font-bold text-zinc-900">₹{simCartValue}</span>
                  </div>
                  <div className="flex justify-between text-zinc-600">
                    <span>Delivery Charge</span>
                    <span className={`font-bold ${isFreeDelivery ? "text-emerald-600" : "text-zinc-900"}`}>
                      {isFreeDelivery ? "FREE (Above ₹" + effectiveFreeDeliveryThreshold + ")" : `₹${effectiveSimDeliveryFee}`}
                    </span>
                  </div>
                  <div className="flex justify-between text-zinc-600">
                    <span>Platform Fee</span>
                    <span className="font-bold text-zinc-900">₹{platformFeeCharge}</span>
                  </div>
                  {handlingFee > 0 && (
                    <div className="flex justify-between text-zinc-600">
                      <span>Handling Fee</span>
                      <span className="font-bold text-zinc-900">₹{handlingFee}</span>
                    </div>
                  )}
                  {packagingFee > 0 && (
                    <div className="flex justify-between text-zinc-600">
                      <span>Packaging Fee</span>
                      <span className="font-bold text-zinc-900">₹{packagingFee}</span>
                    </div>
                  )}
                  {simCustomerIsExpress && (
                    <div className="flex justify-between text-amber-700">
                      <span>Express Priority</span>
                      <span className="font-bold">+₹{effectiveSimExpressFee}</span>
                    </div>
                  )}
                  {simCustomerIsRain && (
                    <div className="flex justify-between text-blue-700">
                      <span>Weather Surge</span>
                      <span className="font-bold">+₹{effectiveSimSurgeFee}</span>
                    </div>
                  )}
                  <div className="pt-2 border-t border-zinc-100 flex justify-between font-black text-sm text-zinc-950">
                    <span>Total Customer Pays</span>
                    <span className="text-emerald-700">₹{totalCustomerPay}</span>
                  </div>
                  <div className="pt-2 border-t border-dashed border-zinc-200 flex items-center justify-between text-[10px]">
                    <span className="font-semibold text-zinc-500">Admin Safety Guard Check</span>
                    <span className={`font-bold ${simProjectedNetMargin >= effectiveTargetProfit || !marginProtectionActive ? "text-emerald-700" : "text-amber-700"}`}>
                      Net ₹{simProjectedNetMargin.toFixed(0)} vs Floor ₹{effectiveTargetProfit}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* =========================================================================
          ROLE 2: PARTNER COMMERCIALS & COMMISSION ENGINE (AREA-AWARE)
         ========================================================================= */}
      {activeRoleTab === "partner" && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="lg:col-span-2 space-y-5">
              <div className="bg-white rounded-3xl border border-zinc-200 p-6 space-y-4 shadow-2xs">
                <div className="flex items-center justify-between border-b border-zinc-100 pb-3">
                  <div className="flex items-center gap-2.5">
                    <span className="size-8 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center font-bold text-sm">
                      🤝
                    </span>
                    <div>
                      <h3 className="text-sm font-black text-zinc-950">Laundromat Partner Commercials</h3>
                      <p className="text-[11px] text-zinc-500">
                        Commission take rate and settlement terms for <strong>{currentScopeLabel}</strong>
                      </p>
                    </div>
                  </div>
                  <Badge className="bg-emerald-50 text-emerald-800 border border-emerald-200 text-[10px] font-bold">
                    {isAreaScope ? "Area Rule" : "National Master"}
                  </Badge>
                </div>

                <div className="rounded-2xl border border-indigo-200/80 bg-indigo-50/40 p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <h4 className="text-xs font-black text-indigo-950 uppercase tracking-wide">
                        National Default Commission &amp; Tier Slabs
                      </h4>
                      <p className="text-[10.5px] text-indigo-900/75 font-medium">
                        Applies platform-wide across all Partner settlements, rate cards &amp; GST invoices.
                      </p>
                    </div>
                    <Badge className="bg-indigo-100 text-indigo-800 border-indigo-200 text-[10px] font-bold">
                      Default: {globalStandardCommission}%
                    </Badge>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="space-y-1 bg-white p-3 rounded-xl border border-indigo-200/80">
                      <Label className="text-[11px] font-black text-zinc-900">Standard Tier (%)</Label>
                      <Input
                        type="number"
                        min="0"
                        max="50"
                        step="0.5"
                        value={editableRules?.commission?.standardPercent ?? "25"}
                        onChange={(e) => {
                          const val = e.target.value;
                          const num = parseFloat(val);
                          updateField("commission.standardPercent", val);
                          updateField("commission.platformCommissionPercent", val);
                          if (Number.isFinite(num)) {
                            updateField("commission.partnerPayoutPercent", String(Math.max(0, 100 - num)));
                          }
                        }}
                        className="h-9 bg-zinc-50 border-zinc-300 font-black text-sm text-indigo-950"
                      />
                      <p className="text-[10px] text-zinc-500">0 – {globalSilverThreshold - 1} orders/mo</p>
                    </div>

                    <div className="space-y-1 bg-white p-3 rounded-xl border border-zinc-200">
                      <Label className="text-[11px] font-bold text-zinc-800">Silver Tier (%)</Label>
                      <Input
                        type="number"
                        min="0"
                        max="50"
                        step="0.5"
                        value={editableRules?.commission?.silverPercent ?? "22"}
                        onChange={(e) => updateField("commission.silverPercent", e.target.value)}
                        className="h-9 bg-zinc-50 border-zinc-300 font-bold text-sm"
                      />
                      <p className="text-[10px] text-zinc-500">
                        From{" "}
                        <input
                          type="number"
                          min="1"
                          value={globalSilverThreshold}
                          onChange={(e) => updateField("commission.silverThreshold", e.target.value)}
                          className="w-12 rounded border border-zinc-200 bg-zinc-50 px-1 text-center font-bold text-zinc-800"
                          aria-label="Silver tier order threshold"
                        />{" "}
                        orders/mo
                      </p>
                    </div>

                    <div className="space-y-1 bg-white p-3 rounded-xl border border-zinc-200">
                      <Label className="text-[11px] font-bold text-zinc-800">Gold Tier (%)</Label>
                      <Input
                        type="number"
                        min="0"
                        max="50"
                        step="0.5"
                        value={editableRules?.commission?.goldPercent ?? "20"}
                        onChange={(e) => updateField("commission.goldPercent", e.target.value)}
                        className="h-9 bg-zinc-50 border-zinc-300 font-bold text-sm"
                      />
                      <p className="text-[10px] text-zinc-500">
                        From{" "}
                        <input
                          type="number"
                          min="1"
                          value={globalGoldThreshold}
                          onChange={(e) => updateField("commission.goldThreshold", e.target.value)}
                          className="w-12 rounded border border-zinc-200 bg-zinc-50 px-1 text-center font-bold text-zinc-800"
                          aria-label="Gold tier order threshold"
                        />{" "}
                        orders/mo
                      </p>
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1.5 bg-emerald-50/50 p-4 rounded-2xl border border-emerald-200">
                    <div className="flex items-center justify-between">
                      <Label className="text-xs font-black text-emerald-950">Zone Take Rate Override (%)</Label>
                      <span className="text-[9px] px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 font-bold">
                        {effectivePartnerCommission}% Net
                      </span>
                    </div>
                    <div className="relative">
                      <Input
                        type="number"
                        min="0"
                        max="50"
                        step="0.5"
                        value={effectivePartnerCommission}
                        onChange={(e) => {
                          const val = e.target.value;
                          if (isAreaScope) {
                            handleUpdateAreaField("partnerCommissionPercent", val);
                          } else {
                            updateField("commission.partnerPayoutPercent", String(100 - Number(val)));
                          }
                        }}
                        className="bg-white border-emerald-300 text-emerald-950 font-black text-base shadow-2xs"
                      />
                    </div>
                    <p className="text-[10px] text-zinc-500">
                      Partner receives <strong>{100 - effectivePartnerCommission}%</strong> of GMV.
                    </p>
                  </div>

                  <div className="space-y-1.5 bg-zinc-50/80 p-4 rounded-2xl border border-zinc-200">
                    <Label className="text-xs font-bold text-zinc-800">Partner Settlement Schedule &amp; Day</Label>
                    <div className="grid grid-cols-2 gap-2">
                      <Select
                        value={editableRules?.settlement?.cycle ?? "WEEKLY"}
                        onValueChange={(v) => {
                          updateField("settlement.cycle", v);
                          updateField("partnerSettlement.cycle", v);
                        }}
                      >
                        <SelectTrigger className="bg-white border-zinc-300 text-xs font-bold text-zinc-900 shadow-2xs h-10">
                          <SelectValue placeholder="Select Cycle" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="WEEKLY">Weekly Cycle</SelectItem>
                          <SelectItem value="BIWEEKLY">Bi-Weekly Cycle</SelectItem>
                          <SelectItem value="DAILY">Daily Auto-Settle</SelectItem>
                          <SelectItem value="T_PLUS_1">T+1 Bank Disbursal</SelectItem>
                          <SelectItem value="T_PLUS_2">T+2 Settlement</SelectItem>
                          <SelectItem value="INSTANT_FLOAT">Instant Escrow</SelectItem>
                        </SelectContent>
                      </Select>
                      <Select
                        value={editableRules?.settlement?.payoutDay ?? "WEDNESDAY"}
                        onValueChange={(v) => {
                          updateField("settlement.payoutDay", v);
                          updateField("partnerSettlement.payoutDay", v);
                        }}
                      >
                        <SelectTrigger className="bg-white border-zinc-300 text-xs font-bold text-zinc-900 shadow-2xs h-10">
                          <SelectValue placeholder="Payout Day" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="MONDAY">Monday</SelectItem>
                          <SelectItem value="TUESDAY">Tuesday</SelectItem>
                          <SelectItem value="WEDNESDAY">Wednesday</SelectItem>
                          <SelectItem value="THURSDAY">Thursday</SelectItem>
                          <SelectItem value="FRIDAY">Friday</SelectItem>
                          <SelectItem value="SATURDAY">Saturday</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <p className="text-[10px] text-zinc-500">Automated payout disbursal schedule via RazorpayX Escrow.</p>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2">
                  <div className="space-y-1.5 bg-zinc-50/80 p-3.5 rounded-2xl border border-zinc-200">
                    <Label className="text-xs font-bold text-zinc-800">Section 194-O TDS Rate (%)</Label>
                    <Input
                      type="number"
                      step="0.1"
                      value={editableRules?.gst?.tdsPercent ?? "0.1"}
                      onChange={(e) => updateField("gst.tdsPercent", e.target.value)}
                      className="bg-white border-zinc-300 font-bold text-xs"
                    />
                    <p className="text-[10px] text-zinc-500">0.1% with valid PAN · 5% Sec 206AA without PAN.</p>
                  </div>

                  <div className="space-y-1.5 bg-zinc-50/80 p-3.5 rounded-2xl border border-zinc-200">
                    <Label className="text-xs font-bold text-zinc-800">Minimum Payout Disbursal (₹)</Label>
                    <Input
                      type="number"
                      min="50"
                      value={editableRules?.settlement?.minSettlementPayout ?? "100"}
                      onChange={(e) => updateField("settlement.minSettlementPayout", e.target.value)}
                      className="bg-white border-zinc-300 font-bold text-xs shadow-2xs"
                    />
                    <p className="text-[10px] text-zinc-500">Balances below this roll over to next cycle.</p>
                  </div>

                  <div className="space-y-1.5 bg-zinc-50/80 p-3.5 rounded-2xl border border-zinc-200">
                    <Label className="text-xs font-bold text-zinc-800">Partner Store Onboarding Fee (₹)</Label>
                    <Input
                      type="number"
                      min="0"
                      value={editableRules?.partner?.onboardingFee ?? "0"}
                      onChange={(e) => updateField("partner.onboardingFee", e.target.value)}
                      className="bg-white border-zinc-300 font-bold text-xs shadow-2xs"
                    />
                    <p className="text-[10px] text-zinc-500">One-time kit &amp; verification charge.</p>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
                  <div className="space-y-1.5 bg-amber-50/60 p-3.5 rounded-2xl border border-amber-200">
                    <div className="flex items-center justify-between gap-2">
                      <Label className="text-xs font-bold text-amber-950">Individual/HUF ₹5L Exemption</Label>
                      <Switch
                        checked={Boolean(editableRules?.gst?.enableIndividual5LakhExemption)}
                        onCheckedChange={(v) => updateField("gst.enableIndividual5LakhExemption", v)}
                      />
                    </div>
                    <p className="text-[10px] text-amber-900">
                      When ON (after CA sign-off), 0% TDS up to ₹5L FY GMV for Individual/HUF; auto-switches to 0.1% above ₹5L.
                    </p>
                  </div>

                  <div className="space-y-1.5 bg-indigo-50/60 p-3.5 rounded-2xl border border-indigo-200">
                    <div className="flex items-center justify-between gap-2">
                      <Label className="text-xs font-bold text-indigo-950">Kasganj Intro Rate ({editableRules?.commission?.introCommissionPercent ?? "21"}%)</Label>
                      <Switch
                        checked={Boolean(editableRules?.commission?.introCommissionEnabled)}
                        onCheckedChange={(v) => updateField("commission.introCommissionEnabled", v)}
                      />
                    </div>
                    <div className="flex items-center gap-1.5">
                      <Input
                        type="number"
                        min="10"
                        max="35"
                        step="0.5"
                        value={editableRules?.commission?.introCommissionPercent ?? "21"}
                        onChange={(e) => updateField("commission.introCommissionPercent", e.target.value)}
                        className="h-7 w-16 bg-white text-xs font-bold"
                        aria-label="Intro commission rate percent"
                      />
                      <span className="text-[10px] text-zinc-600">% for first</span>
                      <Input
                        type="number"
                        min="1"
                        max="500"
                        value={editableRules?.commission?.introMaxOrders ?? "50"}
                        onChange={(e) => updateField("commission.introMaxOrders", e.target.value)}
                        className="h-7 w-16 bg-white text-xs font-bold"
                        aria-label="Intro commission max orders"
                      />
                      <span className="text-[10px] text-zinc-600">orders</span>
                    </div>
                  </div>
                </div>
              </div>

              {/* Collab & Partner Track Commercial Defaults */}
              <div className="bg-white rounded-3xl border border-zinc-200 p-6 space-y-4 shadow-2xs">
                <div className="flex items-center justify-between border-b border-zinc-100 pb-3 flex-wrap gap-2">
                  <div>
                    <h3 className="text-sm font-black text-zinc-950">Collab &amp; Partner Track Commercial Rules</h3>
                    <p className="text-[11px] text-zinc-500">
                      Default commission bands, per-partner MOV floors, and Own-Fleet subsidy rules applied across Partner Onboarding, Cart &amp; Checkout.
                    </p>
                  </div>
                  <Badge className="bg-emerald-50 text-emerald-800 border border-emerald-200 text-[10px] font-bold">
                    Multi-Track Live
                  </Badge>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  {/* Track 1: National Franchise Collab */}
                  <div className="rounded-2xl border border-emerald-200 bg-emerald-50/40 p-4 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-black text-emerald-950">Franchise Collab</span>
                      <Badge className="bg-emerald-100 text-emerald-800 border-emerald-200 text-[9px] font-bold">
                        {editableRules?.collab?.franchiseCollab?.minCommissionPercent ?? "12"}–{editableRules?.collab?.franchiseCollab?.maxCommissionPercent ?? "15"}%
                      </Badge>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <Label className="text-[10px] font-bold text-zinc-700">Default Comm (%)</Label>
                        <Input
                          type="number"
                          min="5"
                          max="35"
                          step="0.5"
                          value={editableRules?.collab?.franchiseCollab?.defaultCommissionPercent ?? "15"}
                          onChange={(e) => updateField("collab.franchiseCollab.defaultCommissionPercent", e.target.value)}
                          className="h-8 bg-white text-xs font-black"
                        />
                      </div>
                      <div>
                        <Label className="text-[10px] font-bold text-zinc-700">Wash MOV (₹)</Label>
                        <Input
                          type="number"
                          min="0"
                          step="10"
                          value={editableRules?.collab?.franchiseCollab?.washMov ?? "349"}
                          onChange={(e) => updateField("collab.franchiseCollab.washMov", e.target.value)}
                          className="h-8 bg-white text-xs font-black"
                        />
                      </div>
                      <div>
                        <Label className="text-[10px] font-bold text-zinc-700">Dry/Exp MOV (₹)</Label>
                        <Input
                          type="number"
                          min="0"
                          step="10"
                          value={editableRules?.collab?.franchiseCollab?.dryCleanExpressMov ?? "499"}
                          onChange={(e) => updateField("collab.franchiseCollab.dryCleanExpressMov", e.target.value)}
                          className="h-8 bg-white text-xs font-bold"
                        />
                      </div>
                      <div>
                        <Label className="text-[10px] font-bold text-zinc-700">Free-Del Subsidy</Label>
                        <Select
                          value={editableRules?.collab?.franchiseCollab?.defaultSubsidyOwner ?? "partner"}
                          onValueChange={(v) => updateField("collab.franchiseCollab.defaultSubsidyOwner", v)}
                        >
                          <SelectTrigger className="h-8 bg-white text-[11px] font-bold">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="partner">Partner Pays</SelectItem>
                            <SelectItem value="platform">Platform Pays</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                    </div>
                    <label className="flex items-center justify-between pt-1 text-[10px] font-semibold text-zinc-700 cursor-pointer">
                      <span>Require Verified Brand NOC</span>
                      <Switch
                        checked={Boolean(editableRules?.collab?.franchiseCollab?.requireVerifiedNoc ?? true)}
                        onCheckedChange={(v) => updateField("collab.franchiseCollab.requireVerifiedNoc", v)}
                      />
                    </label>
                  </div>

                  {/* Track 2: Regional Multi-Hub Chain */}
                  <div className="rounded-2xl border border-zinc-200 bg-zinc-50/70 p-4 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-black text-zinc-950">Regional Multi-Hub</span>
                      <Badge className="bg-zinc-200 text-zinc-800 text-[9px] font-bold">
                        {editableRules?.collab?.regionalChain?.minCommissionPercent ?? "15"}–{editableRules?.collab?.regionalChain?.maxCommissionPercent ?? "20"}%
                      </Badge>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <Label className="text-[10px] font-bold text-zinc-700">Default Comm (%)</Label>
                        <Input
                          type="number"
                          min="5"
                          max="40"
                          step="0.5"
                          value={editableRules?.collab?.regionalChain?.defaultCommissionPercent ?? "18"}
                          onChange={(e) => updateField("collab.regionalChain.defaultCommissionPercent", e.target.value)}
                          className="h-8 bg-white text-xs font-black"
                        />
                      </div>
                      <div>
                        <Label className="text-[10px] font-bold text-zinc-700">Store MOV (₹)</Label>
                        <Input
                          type="number"
                          min="0"
                          step="10"
                          value={editableRules?.collab?.regionalChain?.mov ?? "299"}
                          onChange={(e) => updateField("collab.regionalChain.mov", e.target.value)}
                          className="h-8 bg-white text-xs font-black"
                        />
                      </div>
                      <div className="col-span-2">
                        <Label className="text-[10px] font-bold text-zinc-700">Own-Fleet Free Delivery Subsidy</Label>
                        <Select
                          value={editableRules?.collab?.regionalChain?.defaultSubsidyOwner ?? "partner"}
                          onValueChange={(v) => updateField("collab.regionalChain.defaultSubsidyOwner", v)}
                        >
                          <SelectTrigger className="h-8 bg-white text-[11px] font-bold">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="partner">Partner Pays</SelectItem>
                            <SelectItem value="platform">Platform Pays</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                    </div>
                    <p className="text-[10px] text-zinc-500">Zero-royalty multi-hub laundromat networks.</p>
                  </div>

                  {/* Track 3: Independent Store Rules */}
                  <div className="rounded-2xl border border-zinc-200 bg-zinc-50/70 p-4 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-black text-zinc-950">Independent Laundromat</span>
                      <Badge className="bg-zinc-200 text-zinc-800 text-[9px] font-bold">Tier Slabs</Badge>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <Label className="text-[10px] font-bold text-zinc-700">Standard MOV (₹)</Label>
                        <Input
                          type="number"
                          min="0"
                          step="10"
                          value={editableRules?.collab?.independent?.standardMov ?? "249"}
                          onChange={(e) => updateField("collab.independent.standardMov", e.target.value)}
                          className="h-8 bg-white text-xs font-black"
                        />
                      </div>
                      <div>
                        <Label className="text-[10px] font-bold text-zinc-700">Steam Wave MOV (₹)</Label>
                        <Input
                          type="number"
                          min="0"
                          step="10"
                          value={editableRules?.collab?.independent?.steamWaveMov ?? "149"}
                          onChange={(e) => updateField("collab.independent.steamWaveMov", e.target.value)}
                          className="h-8 bg-white text-xs font-black"
                        />
                      </div>
                      <div className="col-span-2">
                        <Label className="text-[10px] font-bold text-zinc-700">Default Free Delivery Subsidy</Label>
                        <Select
                          value={editableRules?.collab?.independent?.defaultSubsidyOwner ?? "platform"}
                          onValueChange={(v) => updateField("collab.independent.defaultSubsidyOwner", v)}
                        >
                          <SelectTrigger className="h-8 bg-white text-[11px] font-bold">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="platform">Platform Pays (QuickPress Fleet)</SelectItem>
                            <SelectItem value="partner">Partner Pays</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                    </div>
                    <p className="text-[10px] text-zinc-500">Applies morning/evening Steam Wave ₹149 rule.</p>
                  </div>
                </div>
              </div>

              {/* Per-Store & Collab Partner Custom Commission Overrides */}
              <div className="bg-white rounded-3xl border border-zinc-200 p-6 space-y-4 shadow-2xs">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-zinc-100 pb-3">
                  <div>
                    <h3 className="text-sm font-black text-zinc-950">Store &amp; Collab Custom Commission Overrides</h3>
                    <p className="text-[11px] text-zinc-500">
                      Set per-store custom commission (12%–25%) with 2-way sync across Partner Directory, Cart Quotes &amp; Settlements.
                    </p>
                  </div>
                  <div className="relative w-full sm:w-64">
                    <Search className="absolute left-3 top-2.5 size-3.5 text-zinc-400" />
                    <Input
                      placeholder="Search store, ID or city..."
                      value={partnerOverrideSearch}
                      onChange={(e) => setPartnerOverrideSearch(e.target.value)}
                      className="h-8 pl-8 text-xs bg-zinc-50 border-zinc-200"
                    />
                  </div>
                </div>

                {editingPartner && (
                  <div className="p-4 rounded-2xl border border-emerald-200 bg-emerald-50/40 flex flex-col sm:flex-row items-start sm:items-end justify-between gap-3">
                    <div className="space-y-1">
                      <div className="text-xs font-black text-emerald-950">
                        Editing Commission: {editingPartner.businessName} ({editingPartner.partnerId})
                      </div>
                      <div className="text-[10.5px] text-zinc-600">
                        Current: {editingPartner.effectiveCommissionPct}% · Track: {editingPartner.partnerType || "independent"} · Fleet: {editingPartner.usesOwnRiders ? "Own Fleet" : "QuickPress Fleet"}
                      </div>
                    </div>
                    <div className="flex items-end gap-2 flex-wrap">
                      <div className="w-24">
                        <Label className="text-[10px] font-bold text-zinc-700">Rate (%)</Label>
                        <Input
                          type="number"
                          min="1"
                          max="45"
                          step="0.5"
                          value={editingPartnerRatePct}
                          onChange={(e) => setEditingPartnerRatePct(e.target.value)}
                          className="h-8 bg-white text-xs font-black"
                        />
                      </div>
                      <div className="w-48">
                        <Label className="text-[10px] font-bold text-zinc-700">Reason / SLA Note</Label>
                        <Input
                          value={editingPartnerReason}
                          onChange={(e) => setEditingPartnerReason(e.target.value)}
                          className="h-8 bg-white text-xs"
                        />
                      </div>
                      <Button
                        size="sm"
                        disabled={setPartnerOverrideMutation.isPending}
                        onClick={() => {
                          const num = Number(editingPartnerRatePct);
                          if (!Number.isFinite(num) || num <= 0 || num > 60) {
                            toast.error("Enter a valid commission percentage between 1 and 60");
                            return;
                          }
                          setPartnerOverrideMutation.mutate({
                            partnerId: editingPartner.partnerId,
                            ratePct: num,
                            reason: editingPartnerReason.trim() || "Finance Rule Custom Rate",
                          });
                        }}
                        className="h-8 text-xs font-bold bg-emerald-700 hover:bg-emerald-800 text-white cursor-pointer"
                      >
                        Apply Override
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => setEditingPartner(null)}
                        className="h-8 text-xs"
                      >
                        Cancel
                      </Button>
                    </div>
                  </div>
                )}

                <div className="divide-y divide-zinc-100 rounded-2xl border border-zinc-200 max-h-64 overflow-y-auto text-xs">
                  {(partnerCommissionsQuery.data || [])
                    .filter((p) => {
                      const q = partnerOverrideSearch.trim().toLowerCase();
                      if (!q) return true;
                      return (
                        p.businessName?.toLowerCase().includes(q) ||
                        p.partnerId?.toLowerCase().includes(q) ||
                        p.city?.toLowerCase().includes(q) ||
                        p.partnerType?.toLowerCase().includes(q)
                      );
                    })
                    .slice(0, 12)
                    .map((p) => (
                      <div key={p.partnerId} className="px-3.5 py-2.5 flex items-center justify-between gap-3 hover:bg-zinc-50/70">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-bold text-zinc-900 truncate">{p.businessName}</span>
                            <Badge className="bg-zinc-100 text-zinc-700 border-zinc-200 text-[9px] font-bold">
                              {p.partnerType === "franchise_collab" ? "Franchise Collab" : p.partnerType === "regional_chain" ? "Regional Chain" : "Independent"}
                            </Badge>
                            {p.usesOwnRiders && (
                              <Badge className="bg-sky-50 text-sky-800 border-sky-200 text-[9px] font-bold">Own Fleet</Badge>
                            )}
                          </div>
                          <div className="text-[10px] text-zinc-500 mt-0.5">
                            {p.partnerId} · {p.city || "Kasganj"} · {p.monthlyOrders ?? p.orderCount ?? 0} orders/mo{p.overrideReason ? ` · ${p.overrideReason}` : ""}
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <Badge className={`${p.isCustomOverride || p.customCommissionPct !== null ? "bg-emerald-100 text-emerald-900 border-emerald-300" : "bg-zinc-100 text-zinc-800 border-zinc-200"} font-black text-[11px]`}>
                            {p.effectiveCommissionPct}%
                          </Badge>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              setEditingPartner(p);
                              setEditingPartnerRatePct(String(p.effectiveCommissionPct));
                              setEditingPartnerReason(p.overrideReason || (p.partnerType === "franchise_collab" ? "Collab Custom Rate" : "Store Custom Commission"));
                            }}
                            className="h-7 text-[11px] font-bold border-zinc-300 cursor-pointer"
                          >
                            Set Rate
                          </Button>
                          {(p.isCustomOverride || p.customCommissionPct !== null) && (
                            <Button
                              size="sm"
                              variant="ghost"
                              disabled={removePartnerOverrideMutation.isPending}
                              onClick={() => removePartnerOverrideMutation.mutate(p.partnerId)}
                              className="h-7 text-[11px] text-rose-700 hover:bg-rose-50 cursor-pointer"
                            >
                              Reset
                            </Button>
                          )}
                        </div>
                      </div>
                    ))}
                  {(partnerCommissionsQuery.data || []).length === 0 && (
                    <div className="py-6 text-center text-zinc-400 text-xs">
                      {partnerCommissionsQuery.isLoading ? "Loading stores..." : "No partner stores found."}
                    </div>
                  )}
                </div>
              </div>

              {/* Card 4: Own-Fleet Store Delivery Payout Rules */}
              <div className="bg-white rounded-3xl border border-zinc-200 p-6 space-y-4 shadow-2xs">
                <div className="flex items-center justify-between border-b border-zinc-100 pb-3">
                  <div className="flex items-center gap-2.5">
                    <span className="size-8 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center">
                      <Building2 className="size-4" />
                    </span>
                    <div>
                      <h3 className="text-sm font-black text-zinc-950">Own-Fleet Store Delivery Payout Rules</h3>
                      <p className="text-xs text-zinc-500">
                        Governs delivery pass-through, free-delivery subsidy caps &amp; COD offset for Own-Rider stores
                      </p>
                    </div>
                  </div>
                  <Badge className="bg-zinc-100 text-zinc-800 border-zinc-200 text-[10px] font-bold">
                    Partner Self-Delivery
                  </Badge>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="space-y-1.5 bg-zinc-50/70 p-3.5 rounded-2xl border border-zinc-200">
                    <Label className="text-xs font-bold text-zinc-800">Paid Delivery Pass-Through (%)</Label>
                    <Input
                      type="number"
                      min="0"
                      max="100"
                      step="5"
                      value={editableRules?.ownFleet?.paidDeliveryPartnerPassThroughPercent ?? "100"}
                      onChange={(e) => updateField("ownFleet.paidDeliveryPartnerPassThroughPercent", e.target.value)}
                      className="bg-white border-zinc-300 font-black text-sm"
                    />
                    <p className="text-[10.5px] text-zinc-500">Share of customer-paid delivery fee credited to Own-Fleet store (default 100%).</p>
                  </div>

                  <div className="space-y-1.5 bg-zinc-50/70 p-3.5 rounded-2xl border border-zinc-200">
                    <Label className="text-xs font-bold text-zinc-800">Free Delivery Max Subsidy Cap (₹)</Label>
                    <div className="relative">
                      <span className="absolute left-3 top-2.5 text-xs font-bold text-zinc-500">₹</span>
                      <Input
                        type="number"
                        min="0"
                        step="5"
                        value={editableRules?.ownFleet?.freeDeliveryMaxSubsidyCapInr ?? "0"}
                        onChange={(e) => updateField("ownFleet.freeDeliveryMaxSubsidyCapInr", e.target.value)}
                        className="bg-white border-zinc-300 font-black text-sm pl-7"
                      />
                    </div>
                    <p className="text-[10.5px] text-zinc-500">Ceiling on platform-funded delivery subsidy on ₹0 delivery orders (0 = uncapped).</p>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div className="flex items-center justify-between p-3.5 bg-zinc-50/70 rounded-2xl border border-zinc-200">
                    <div className="pr-3">
                      <p className="text-xs font-bold text-zinc-900">Apply Commission on Delivery Fee</p>
                      <p className="text-[10.5px] text-zinc-500">Keep OFF to charge commission strictly on garment items subtotal.</p>
                    </div>
                    <Switch
                      checked={Boolean(editableRules?.ownFleet?.commissionAppliesOnDeliveryFee)}
                      onCheckedChange={(chk) => updateField("ownFleet.commissionAppliesOnDeliveryFee", chk)}
                    />
                  </div>

                  <div className="flex items-center justify-between p-3.5 bg-zinc-50/70 rounded-2xl border border-zinc-200">
                    <div className="pr-3">
                      <p className="text-xs font-bold text-zinc-900">Auto-Deduct Own-Rider COD in Payout</p>
                      <p className="text-[10.5px] text-zinc-500">Offsets COD cash collected by store staff so commission settles cleanly.</p>
                    </div>
                    <Switch
                      checked={Boolean(editableRules?.ownFleet?.autoDeductCodCollectedByOwnRider ?? true)}
                      onCheckedChange={(chk) => updateField("ownFleet.autoDeductCodCollectedByOwnRider", chk)}
                    />
                  </div>
                </div>
              </div>

              {/* Card 5: New-Store Rolling Reserve & Hold Days */}
              <div className="bg-white rounded-3xl border border-zinc-200 p-6 space-y-4 shadow-2xs">
                <div className="flex items-center justify-between border-b border-zinc-100 pb-3">
                  <div className="flex items-center gap-2.5">
                    <span className="size-8 rounded-xl bg-amber-50 text-amber-700 flex items-center justify-center">
                      <ShieldCheck className="size-4" />
                    </span>
                    <div>
                      <h3 className="text-sm font-black text-zinc-950">New-Store Rolling Reserve &amp; Hold Days</h3>
                      <p className="text-xs text-zinc-500">
                        Holds a small refundable % buffer on newly onboarded stores to cover initial damage/refund risk
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2.5">
                    <span className="text-[11px] font-bold text-zinc-700">
                      {editableRules?.partnerSettlement?.newStoreReserve?.enabled ? "Reserve Active" : "Disabled"}
                    </span>
                    <Switch
                      checked={Boolean(editableRules?.partnerSettlement?.newStoreReserve?.enabled)}
                      onCheckedChange={(chk) => updateField("partnerSettlement.newStoreReserve.enabled", chk)}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                  <div className="space-y-1.5 bg-zinc-50/70 p-3 rounded-2xl border border-zinc-200">
                    <Label className="text-[11px] font-bold text-zinc-800">Reserve Hold (%)</Label>
                    <Input
                      type="number"
                      min="0"
                      max="50"
                      step="1"
                      value={editableRules?.partnerSettlement?.newStoreReserve?.reservePercent ?? "10"}
                      onChange={(e) => updateField("partnerSettlement.newStoreReserve.reservePercent", e.target.value)}
                      className="bg-white border-zinc-300 font-black text-sm"
                    />
                    <p className="text-[10px] text-zinc-500">% held from net payout</p>
                  </div>

                  <div className="space-y-1.5 bg-zinc-50/70 p-3 rounded-2xl border border-zinc-200">
                    <Label className="text-[11px] font-bold text-zinc-800">Release Hold (Days)</Label>
                    <Input
                      type="number"
                      min="0"
                      max="30"
                      step="1"
                      value={editableRules?.partnerSettlement?.newStoreReserve?.holdDays ?? "3"}
                      onChange={(e) => updateField("partnerSettlement.newStoreReserve.holdDays", e.target.value)}
                      className="bg-white border-zinc-300 font-black text-sm"
                    />
                    <p className="text-[10px] text-zinc-500">Days before auto-release</p>
                  </div>

                  <div className="space-y-1.5 bg-zinc-50/70 p-3 rounded-2xl border border-zinc-200">
                    <Label className="text-[11px] font-bold text-zinc-800">Apply First Orders</Label>
                    <Input
                      type="number"
                      min="1"
                      step="1"
                      value={editableRules?.partnerSettlement?.newStoreReserve?.applyForFirstOrders ?? "15"}
                      onChange={(e) => updateField("partnerSettlement.newStoreReserve.applyForFirstOrders", e.target.value)}
                      className="bg-white border-zinc-300 font-black text-sm"
                    />
                    <p className="text-[10px] text-zinc-500">Orders under reserve check</p>
                  </div>

                  <div className="space-y-1.5 bg-zinc-50/70 p-3 rounded-2xl border border-zinc-200">
                    <Label className="text-[11px] font-bold text-zinc-800">Unlock Threshold</Label>
                    <Input
                      type="number"
                      min="1"
                      step="1"
                      value={editableRules?.partnerSettlement?.newStoreReserve?.minCompletedOrdersToUnlock ?? "15"}
                      onChange={(e) => updateField("partnerSettlement.newStoreReserve.minCompletedOrdersToUnlock", e.target.value)}
                      className="bg-white border-zinc-300 font-black text-sm"
                    />
                    <p className="text-[10px] text-zinc-500">Delivered orders to unlock</p>
                  </div>
                </div>
              </div>
            </div>

            {/* Live Partner Earning Simulator */}
            <div className="space-y-4">
              <div className="bg-gradient-to-br from-emerald-50 via-white to-emerald-50/60 rounded-3xl border border-emerald-200 p-6 shadow-2xs space-y-4 sticky top-6">
                <div className="flex items-center justify-between border-b border-emerald-100 pb-3">
                  <div className="flex items-center gap-2">
                    <Building2 className="size-4 text-emerald-700" />
                    <h3 className="text-xs font-black uppercase tracking-wider text-emerald-950">
                      Partner Disbursal Simulator
                    </h3>
                  </div>
                  <Badge className="bg-emerald-100 text-emerald-800 border-emerald-300 text-[10px] font-bold">
                    194-O Reconciled
                  </Badge>
                </div>

                <div className="text-[11px] text-zinc-600 bg-white/80 p-2.5 rounded-xl border border-emerald-100 font-medium space-y-2">
                  <div>
                    Zone Scope: <strong>{currentScopeLabel}</strong> (Simulated Commission: <strong>{simulatedPartnerCommission}%</strong>)
                  </div>
                  <div className="grid grid-cols-4 gap-1">
                    {[
                      { id: "zone", label: `Zone (${effectivePartnerCommission}%)` },
                      { id: "franchise_collab", label: `Collab (${collabFranchisePct}%)` },
                      { id: "regional_chain", label: `Chain (${collabRegionalPct}%)` },
                      { id: "standard", label: `Base (${globalStandardCommission}%)` },
                    ].map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setSimPartnerTrack(opt.id as any)}
                        className={`px-1.5 py-1 rounded-lg text-[9.5px] font-bold border transition-all ${
                          simPartnerTrack === opt.id
                            ? "bg-emerald-700 text-white border-emerald-800"
                            : "bg-zinc-50 text-zinc-700 border-zinc-200 hover:bg-zinc-100"
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-3">
                  <div>
                    <div className="flex items-center justify-between text-xs font-bold text-zinc-700 mb-1">
                      <span>Simulated Order GMV (Ex-GST):</span>
                      <span className="font-black text-zinc-950">₹{simPartnerGmv}</span>
                    </div>
                    <input
                      type="range"
                      min="200"
                      max="5000"
                      step="50"
                      value={simPartnerGmv}
                      onChange={(e) => setSimPartnerGmv(Number(e.target.value))}
                      className="w-full accent-emerald-600 cursor-pointer"
                    />
                  </div>

                  {/* GST Profile Selector */}
                  <div className="grid grid-cols-3 gap-1.5">
                    {[
                      { id: "regular", label: "Reg GSTIN (18%)" },
                      { id: "unregistered_pan", label: "Unreg w/ PAN" },
                      { id: "unregistered_nopan", label: "Unreg No PAN" },
                    ].map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setSimPartnerGstMode(opt.id as any)}
                        className={`px-2 py-1.5 rounded-xl text-[10px] font-bold border transition-all ${
                          simPartnerGstMode === opt.id
                            ? "bg-emerald-600 text-white border-emerald-700 shadow-2xs"
                            : "bg-white text-zinc-700 border-zinc-200 hover:bg-zinc-50"
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>

                  {/* Fleet & Free Delivery Simulation */}
                  <div className="flex items-center justify-between gap-2 text-[11px] bg-white px-3 py-2 rounded-xl border border-emerald-100">
                    <label className="flex items-center gap-1.5 font-semibold text-zinc-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={simPartnerOwnFleet}
                        onChange={(e) => setSimPartnerOwnFleet(e.target.checked)}
                        className="accent-emerald-600 rounded"
                      />
                      <span>Own-Rider Fleet</span>
                    </label>
                    {simPartnerOwnFleet && (
                      <label className="flex items-center gap-1.5 font-semibold text-zinc-700 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={simPartnerFreeDelivery}
                          onChange={(e) => setSimPartnerFreeDelivery(e.target.checked)}
                          className="accent-emerald-600 rounded"
                        />
                        <span>Free Delivery (₹0)</span>
                      </label>
                    )}
                  </div>
                </div>

                <div className="bg-white p-4 rounded-2xl border border-emerald-200 space-y-2 text-xs">
                  <div className="flex justify-between text-zinc-600">
                    <span>Taxable Order Subtotal</span>
                    <span className="font-bold text-zinc-900">₹{simPartnerGmv}</span>
                  </div>
                  <div className="flex justify-between text-emerald-700">
                    <span>
                      {isSimRegGst ? `+ Item GST (${simItemGstRate}% Pass-Through)` : "Item GST (Notif. 65/2017-CT)"}
                    </span>
                    <span className="font-bold">
                      {simLaundryGstAmount > 0 ? `+₹${simLaundryGstAmount.toFixed(2)}` : "₹0.00"}
                    </span>
                  </div>
                  {simPartnerOwnFleet && (
                    <div className="flex justify-between text-blue-700">
                      <span>Own-Fleet Delivery ({simPartnerFreeDelivery ? "Free Delivery" : "Pass-Through"})</span>
                      <span className="font-bold">+₹{simOwnFleetDeliveryCredit.toFixed(2)}</span>
                    </div>
                  )}
                  <div className="flex justify-between text-rose-700">
                    <span>Less: Platform Commission ({simulatedPartnerCommission}%)</span>
                    <span className="font-bold">-₹{platformCommissionAmount.toFixed(2)}</span>
                  </div>
                  <div className="flex justify-between text-rose-700">
                    <span>
                      Less: Comm. GST ({simCommGstRate}% SAC 9983{isSimRegGst ? " · B2B ITC" : " · No ITC"})
                    </span>
                    <span className="font-bold">-₹{platformGstAmount.toFixed(2)}</span>
                  </div>
                  <div className="flex justify-between text-rose-700">
                    <span>Less: Sec 194-O TDS ({simTdsRate}%)</span>
                    <span className="font-bold">-₹{partnerTds194o.toFixed(2)}</span>
                  </div>
                  <div className="flex justify-between text-rose-700">
                    <span>Less: Sec 52 TCS ({simTcsRate}%)</span>
                    <span className="font-bold">
                      {partnerTcsSec52 > 0 ? `-₹${partnerTcsSec52.toFixed(2)}` : "₹0.00"}
                    </span>
                  </div>
                  <div className="pt-2 border-t border-zinc-100 flex justify-between font-black text-sm text-zinc-950">
                    <span>Net Partner Bank Disbursal</span>
                    <span className="text-emerald-700">₹{partnerNetDisbursal.toFixed(2)}</span>
                  </div>

                  <div className="mt-2 pt-2 border-t border-dashed border-zinc-200 space-y-1 text-[10px] text-zinc-500">
                    <div className="flex justify-between">
                      <span>Customer Bill Total</span>
                      <span className="font-bold text-zinc-800">
                        ₹{(simPartnerGmv + simLaundryGstAmount + simOwnFleetDeliveryCredit).toFixed(2)} + Fees
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span>Partner ITC Eligible on Comm GST</span>
                      <span className={`font-bold ${isSimRegGst ? "text-emerald-700" : "text-zinc-500"}`}>
                        {isSimRegGst ? `Yes (+₹${platformGstAmount.toFixed(2)})` : "No (Unregistered)"}
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* =========================================================================
          ROLE 3: RIDER PAY & INCENTIVES ENGINE (AREA-AWARE + CANDY CRUSH MILESTONES)
         ========================================================================= */}
      {activeRoleTab === "rider" && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="lg:col-span-2 space-y-5">
              {/* Rider Core Tariff */}
              <div className="bg-white rounded-3xl border border-zinc-200 p-6 space-y-4 shadow-2xs">
                <div className="flex items-center justify-between border-b border-zinc-100 pb-3">
                  <div className="flex items-center gap-2.5">
                    <span className="size-8 rounded-xl bg-teal-50 text-teal-700 flex items-center justify-center font-bold text-sm">
                      🛵
                    </span>
                    <div>
                      <h3 className="text-sm font-black text-zinc-950">Rider Delivery Tariff &amp; Per-KM Pay</h3>
                      <p className="text-[11px] text-zinc-500">
                        Distance payouts and door waiting fee for <strong>{currentScopeLabel}</strong>
                      </p>
                    </div>
                  </div>
                  <Badge className="bg-teal-50 text-teal-800 border border-teal-200 text-[10px] font-bold">
                    {isAreaScope ? "Area Rule" : "National Master"}
                  </Badge>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div className="space-y-1.5 bg-teal-50/50 p-3.5 rounded-2xl border border-teal-200">
                    <Label className="text-xs font-black text-teal-950">Base Tariff (First 2 KM) (₹)</Label>
                    <div className="relative">
                      <span className="absolute left-3 top-2.5 text-xs font-bold text-zinc-500">₹</span>
                      <Input
                        type="number"
                        min="10"
                        step="1"
                        value={effectiveRiderBasePay}
                        onChange={(e) => {
                          if (isAreaScope) handleUpdateAreaField("riderBasePay", e.target.value);
                          else updateField("riderPayout.basePay", e.target.value);
                        }}
                        className="bg-white border-teal-300 text-teal-950 font-black text-sm pl-7 shadow-2xs"
                      />
                    </div>
                    <p className="text-[10px] text-zinc-500">Guaranteed fixed charge for pickup &amp; first 2 km.</p>
                  </div>

                  <div className="space-y-1.5 bg-zinc-50/80 p-3.5 rounded-2xl border border-zinc-200">
                    <Label className="text-xs font-bold text-zinc-800">Extra KM Rate (₹/km)</Label>
                    <div className="relative">
                      <span className="absolute left-3 top-2.5 text-xs font-bold text-zinc-500">₹</span>
                      <Input
                        type="number"
                        min="0"
                        step="0.5"
                        value={effectiveRiderPerKmRate}
                        onChange={(e) => {
                          if (isAreaScope) handleUpdateAreaField("riderPerKmRate", e.target.value);
                          else updateField("riderPayout.perKmRate", e.target.value);
                        }}
                        className="bg-white border-zinc-300 text-zinc-950 font-bold text-sm pl-7 shadow-2xs"
                      />
                    </div>
                    <p className="text-[10px] text-zinc-500">Rate beyond 2 km distance.</p>
                  </div>

                  <div className="space-y-1.5 bg-zinc-50/80 p-3.5 rounded-2xl border border-zinc-200">
                    <Label className="text-xs font-bold text-zinc-800">Doorstep Waiting Rate (₹/min)</Label>
                    <div className="relative">
                      <span className="absolute left-3 top-2.5 text-xs font-bold text-zinc-500">₹</span>
                      <Input
                        type="number"
                        min="0"
                        step="0.5"
                        value={editableRules?.riderPayout?.waitingRatePerMin ?? "2.0"}
                        onChange={(e) => updateField("riderPayout.waitingRatePerMin", e.target.value)}
                        className="bg-white border-zinc-300 text-zinc-950 font-bold text-sm pl-7 shadow-2xs"
                      />
                    </div>
                    <p className="text-[10px] text-zinc-500">Applied after 5 mins free waiting.</p>
                  </div>
                </div>

                {/* 1-Rider Full Round-Trip Settlement Controls */}
                <div className="mt-2 pt-4 border-t border-zinc-100 space-y-3">
                  <div className="flex items-center justify-between bg-emerald-50/70 p-3.5 rounded-2xl border border-emerald-200">
                    <div>
                      <p className="text-xs font-black text-emerald-950">Single-Rider Full Round-Trip Payout</p>
                      <p className="text-[10.5px] text-emerald-800">
                        Same Captain picks up &amp; delivers; full payout credits once on delivery OTP completion.
                      </p>
                    </div>
                    <Switch
                      checked={Boolean(editableRules?.riderPayout?.singleRiderMode ?? true)}
                      onCheckedChange={(checked) => updateField("riderPayout.singleRiderMode", checked)}
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                    <div className="space-y-1 bg-zinc-50/80 p-3 rounded-2xl border border-zinc-200">
                      <Label className="text-[11px] font-bold text-zinc-800">Round-Trip Base (₹)</Label>
                      <Input
                        type="number"
                        min="15"
                        step="1"
                        value={editableRules?.riderPayout?.roundTripBaseFare ?? "40"}
                        onChange={(e) => updateField("riderPayout.roundTripBaseFare", e.target.value)}
                        className="bg-white border-zinc-300 font-black text-xs shadow-2xs"
                      />
                      <p className="text-[10px] text-zinc-500">0–2 km full trip.</p>
                    </div>

                    <div className="space-y-1 bg-zinc-50/80 p-3 rounded-2xl border border-zinc-200">
                      <Label className="text-[11px] font-bold text-zinc-800">Round-Trip /km (₹)</Label>
                      <Input
                        type="number"
                        min="0"
                        step="0.5"
                        value={editableRules?.riderPayout?.roundTripExtraKmRate ?? "8"}
                        onChange={(e) => updateField("riderPayout.roundTripExtraKmRate", e.target.value)}
                        className="bg-white border-zinc-300 font-black text-xs shadow-2xs"
                      />
                      <p className="text-[10px] text-zinc-500">Extra per km &gt; 2 km.</p>
                    </div>

                    <div className="space-y-1 bg-zinc-50/80 p-3 rounded-2xl border border-zinc-200">
                      <Label className="text-[11px] font-bold text-zinc-800">Round-Trip Min (₹)</Label>
                      <Input
                        type="number"
                        min="15"
                        step="1"
                        value={editableRules?.riderPayout?.roundTripMinFare ?? "35"}
                        onChange={(e) => updateField("riderPayout.roundTripMinFare", e.target.value)}
                        className="bg-white border-zinc-300 font-black text-xs shadow-2xs"
                      />
                      <p className="text-[10px] text-zinc-500">Min guaranteed fare.</p>
                    </div>

                    <div className="space-y-1 bg-zinc-50/80 p-3 rounded-2xl border border-zinc-200">
                      <Label className="text-[11px] font-bold text-zinc-800">Opt-Out Pickup %</Label>
                      <Input
                        type="number"
                        min="10"
                        max="80"
                        step="5"
                        value={editableRules?.riderPayout?.optOutPickupSharePercent ?? "40"}
                        onChange={(e) => {
                          const pk = Math.max(0, Math.min(100, Number(e.target.value) || 0));
                          updateField("riderPayout.optOutPickupSharePercent", e.target.value);
                          updateField("riderPayout.optOutDeliverySharePercent", String(100 - pk));
                        }}
                        className="bg-white border-zinc-300 font-black text-xs shadow-2xs"
                      />
                      <p className="text-[10px] text-zinc-500">Captain 2 gets max({100 - Number(editableRules?.riderPayout?.optOutPickupSharePercent ?? 40)}%, ₹30).</p>
                    </div>
                  </div>

                  {/* Live Pod Captain Opt-Out Rate Monitor (Alert >= 15%) */}
                  <div className="mt-3 rounded-2xl border border-zinc-200 bg-zinc-50 p-3.5">
                    <div className="flex items-center justify-between gap-2 mb-2">
                      <span className="text-xs font-extrabold text-zinc-900 flex items-center gap-1.5">
                        <AlertTriangle className="size-3.5 text-amber-600" />
                        Pod-Wise Captain Opt-Out Rate Monitor (&gt;= 15% Fixed-Slot Trigger)
                      </span>
                      <Badge className={`text-[10px] font-bold ${(podOptOutQuery.data?.alertsCount ?? 0) > 0 ? "bg-rose-100 text-rose-800 border-rose-300" : "bg-emerald-100 text-emerald-800 border-emerald-300"}`}>
                        {(podOptOutQuery.data?.alertsCount ?? 0) > 0 ? `${podOptOutQuery.data?.alertsCount} Pod Alert(s)` : "All Pods Healthy"}
                      </Badge>
                    </div>
                    {(podOptOutQuery.data?.pods?.length ?? 0) === 0 ? (
                      <p className="text-[11px] text-zinc-500">No pod trip volume recorded yet.</p>
                    ) : (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {podOptOutQuery.data?.pods.slice(0, 6).map((p) => (
                          <div key={`${p.city}-${p.podId}`} className={`rounded-xl border px-3 py-2 text-[11px] ${p.alertTriggered ? "bg-rose-50 border-rose-300 text-rose-900" : "bg-white border-zinc-200 text-zinc-800"}`}>
                            <div className="flex items-center justify-between font-bold">
                              <span>{p.podId} ({p.city})</span>
                              <span>{p.captainOptOutRatePct}% ({p.optOutCount}/{p.totalOrders})</span>
                            </div>
                            <p className="text-[10px] opacity-80 mt-0.5">{p.recommendedAction}</p>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 pt-2">
                  <div className="space-y-1.5 bg-zinc-50/80 p-3.5 rounded-2xl border border-zinc-200">
                    <Label className="text-xs font-bold text-zinc-800">Minimum Floor Guarantee (₹)</Label>
                    <Input
                      type="number"
                      min="10"
                      value={editableRules?.riderPayout?.minimumFloor ?? "30"}
                      onChange={(e) => updateField("riderPayout.minimumFloor", e.target.value)}
                      className="bg-white border-zinc-300 font-bold text-xs shadow-2xs"
                    />
                    <p className="text-[10px] text-zinc-500">Rider never earns less than this per completed trip.</p>
                  </div>

                  <div className="space-y-1.5 bg-zinc-50/80 p-3.5 rounded-2xl border border-zinc-200">
                    <Label className="text-xs font-bold text-zinc-800">Maximum Safety Ceiling (₹)</Label>
                    <Input
                      type="number"
                      min="100"
                      value={editableRules?.riderPayout?.maximumCap ?? "600"}
                      onChange={(e) => updateField("riderPayout.maximumCap", e.target.value)}
                      className="bg-white border-zinc-300 font-bold text-xs shadow-2xs"
                    />
                    <p className="text-[10px] text-zinc-500">Single trip upper safety cap.</p>
                  </div>

                  <div className="space-y-1.5 bg-zinc-50/80 p-3.5 rounded-2xl border border-zinc-200">
                    <Label className="text-xs font-bold text-zinc-800">Free Waiting Grace (mins)</Label>
                    <Input
                      type="number"
                      min="0"
                      value={editableRules?.riderPayout?.freeWaitingMinutes ?? "5"}
                      onChange={(e) => updateField("riderPayout.freeWaitingMinutes", e.target.value)}
                      className="bg-white border-zinc-300 font-bold text-xs shadow-2xs"
                    />
                    <p className="text-[10px] text-zinc-500">Grace minutes before waiting pay applies.</p>
                  </div>

                  <div className="space-y-1.5 bg-zinc-50/80 p-3.5 rounded-2xl border border-zinc-200">
                    <Label className="text-xs font-bold text-zinc-800">Express Priority Fee / Bonus (₹)</Label>
                    <Input
                      type="number"
                      min="0"
                      value={editableRules?.expressPickup?.fee ?? editableRules?.delivery?.expressDeliveryFee ?? "40"}
                      onChange={(e) => {
                        const val = e.target.value;
                        updateField("expressPickup.fee", val);
                        updateField("delivery.expressDeliveryFee", val);
                        const riderPct = Number(editableRules?.expressPickup?.riderSharePercent ?? 80);
                        updateField("riderPayout.expressBonus", String(Math.round(((Number(val) || 0) * riderPct) / 100)));
                      }}
                      className="bg-white border-zinc-300 font-bold text-xs shadow-2xs"
                    />
                    <p className="text-[10px] text-zinc-500">Split {editableRules?.expressPickup?.riderSharePercent ?? 80}% Rider / {editableRules?.expressPickup?.partnerSharePercent ?? 20}% Partner.</p>
                  </div>
                </div>

                {/* Late Night & Weather Bonus Controls */}
                <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 pt-2 border-t border-zinc-100">
                  <div className="space-y-1.5 bg-zinc-50/80 p-3 rounded-2xl border border-zinc-200">
                    <div className="flex items-center justify-between">
                      <Label className="text-[11px] font-bold text-zinc-800">Late Night Bonus (₹)</Label>
                      <Switch
                        checked={Boolean(editableRules?.riderPayout?.lateNightEnabled ?? true)}
                        onCheckedChange={(v) => updateField("riderPayout.lateNightEnabled", v)}
                      />
                    </div>
                    <Input
                      type="number"
                      min="0"
                      value={editableRules?.riderPayout?.nightSurge ?? editableRules?.delivery?.nightSurge ?? "25"}
                      onChange={(e) => {
                        updateField("riderPayout.nightSurge", e.target.value);
                        updateField("delivery.nightSurge", e.target.value);
                      }}
                      className="h-8 bg-white font-bold text-xs"
                    />
                  </div>

                  <div className="space-y-1.5 bg-zinc-50/80 p-3 rounded-2xl border border-zinc-200">
                    <Label className="text-[11px] font-bold text-zinc-800">Night Start (24h)</Label>
                    <Input
                      value={editableRules?.riderPayout?.lateNightStartTime ?? "22:00"}
                      onChange={(e) => updateField("riderPayout.lateNightStartTime", e.target.value)}
                      className="h-8 bg-white font-mono font-bold text-xs"
                    />
                  </div>

                  <div className="space-y-1.5 bg-zinc-50/80 p-3 rounded-2xl border border-zinc-200">
                    <Label className="text-[11px] font-bold text-zinc-800">Night End (24h)</Label>
                    <Input
                      value={editableRules?.riderPayout?.lateNightEndTime ?? "06:00"}
                      onChange={(e) => updateField("riderPayout.lateNightEndTime", e.target.value)}
                      className="h-8 bg-white font-mono font-bold text-xs"
                    />
                  </div>

                  <div className="space-y-1.5 bg-zinc-50/80 p-3 rounded-2xl border border-zinc-200">
                    <div className="flex items-center justify-between">
                      <Label className="text-[11px] font-bold text-zinc-800">Rain Surge (₹)</Label>
                      <Switch
                        checked={Boolean(editableRules?.surge?.enabled)}
                        onCheckedChange={(v) => updateField("surge.enabled", v)}
                      />
                    </div>
                    <Input
                      type="number"
                      min="0"
                      value={editableRules?.surge?.rainSurgeFee ?? "20"}
                      onChange={(e) => {
                        updateField("surge.rainSurgeFee", e.target.value);
                        updateField("surge.surgeFee", e.target.value);
                        updateField("riderPayout.rainSurge", e.target.value);
                        updateField("delivery.rainSurge", e.target.value);
                      }}
                      className="h-8 bg-white font-bold text-xs"
                    />
                  </div>
                </div>
              </div>

              {/* Candy Crush Level Milestone Incentives */}
              <div className="bg-white rounded-3xl border border-zinc-200 p-6 space-y-4 shadow-2xs">
                <div className="flex items-center justify-between border-b border-zinc-100 pb-3 flex-wrap gap-2">
                  <div className="flex items-center gap-2.5">
                    <div className="size-8 rounded-xl bg-amber-50 text-amber-700 flex items-center justify-center font-bold text-sm">
                      🏆
                    </div>
                    <div>
                      <h3 className="text-sm font-black text-zinc-950">
                        Level-Wise Milestone Incentives (Daily Gamification)
                      </h3>
                      <p className="text-[11px] text-zinc-500">
                        Candy Crush style tiered trip bonuses to motivate rider engagement
                      </p>
                    </div>
                  </div>

                  <Button
                    size="sm"
                    onClick={handleAddIncentiveLevel}
                    className="bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs rounded-xl shadow-2xs gap-1.5 cursor-pointer"
                  >
                    <Plus className="size-3.5" />
                    <span>Add Level Tier</span>
                  </Button>
                </div>

                <div className="space-y-2.5">
                  {(editableRules?.incentives?.candyCrushLevels || [
                    { level: 1, title: "Tier 1 Starter", target: "3", reward: "75", badge: "Bronze" },
                    { level: 2, title: "Tier 2 Cruiser", target: "6", reward: "160", badge: "Silver" },
                    { level: 3, title: "Tier 3 Champion", target: "10", reward: "300", badge: "Gold" },
                    { level: 4, title: "Tier 4 Legend", target: "15", reward: "550", badge: "Platinum" },
                    { level: 5, title: "Tier 5 Master", target: "20", reward: "800", badge: "Diamond" },
                  ]).map((lvl: any, idx: number) => (
                    <div
                      key={idx}
                      className="flex items-center justify-between p-3.5 bg-zinc-50/90 rounded-2xl border border-zinc-200 gap-3 flex-wrap"
                    >
                      <div className="flex items-center gap-3">
                        <span className="size-7 rounded-xl bg-amber-100 text-amber-900 flex items-center justify-center font-black text-xs">
                          L{lvl.level || idx + 1}
                        </span>
                        <div>
                          <input
                            type="text"
                            value={lvl.title || `Tier ${idx + 1}`}
                            onChange={(e) => handleUpdateIncentiveLevel(idx, "title", e.target.value)}
                            className="font-bold text-xs text-zinc-900 bg-transparent border-b border-transparent hover:border-zinc-300 focus:border-amber-500 focus:outline-none"
                          />
                          <p className="text-[10px] text-zinc-500">Completed daily trips milestone</p>
                        </div>
                      </div>

                      <div className="flex items-center gap-4">
                        <div className="flex items-center gap-1.5">
                          <Label className="text-xs font-bold text-zinc-600">Target Trips:</Label>
                          <Input
                            type="number"
                            min="1"
                            value={lvl.target}
                            onChange={(e) => handleUpdateIncentiveLevel(idx, "target", e.target.value)}
                            className="w-16 h-8 text-xs font-black text-zinc-900 bg-white"
                          />
                        </div>

                        <div className="flex items-center gap-1.5">
                          <Label className="text-xs font-bold text-zinc-600">Bonus Reward (₹):</Label>
                          <Input
                            type="number"
                            min="0"
                            step="25"
                            value={lvl.reward}
                            onChange={(e) => handleUpdateIncentiveLevel(idx, "reward", e.target.value)}
                            className="w-20 h-8 text-xs font-black text-emerald-800 bg-white"
                          />
                        </div>

                        <Button
                          size="icon"
                          variant="ghost"
                          onClick={() => handleDeleteIncentiveLevel(idx)}
                          className="size-8 text-zinc-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg cursor-pointer"
                        >
                          <Trash2 className="size-4" />
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>

                {/* Weekly Streak Bonus */}
                <div className="p-4 bg-gradient-to-r from-amber-50/80 to-orange-50/60 rounded-2xl border border-amber-200 flex items-center justify-between flex-wrap gap-3">
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-2">
                      <Zap className="size-4 text-amber-600" />
                      <span className="font-black text-xs text-amber-950">Weekly Consistent Streak Bonus</span>
                    </div>
                    <p className="text-[11px] text-zinc-600">
                      Riders completing 40+ trips across 6 days in a calendar week receive this jackpot.
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold text-zinc-700">Weekly Reward:</span>
                    <div className="relative">
                      <span className="absolute left-2.5 top-1.5 text-xs font-bold text-zinc-500">₹</span>
                      <Input
                        type="number"
                        min="0"
                        step="50"
                        value={editableRules?.incentives?.riderWeeklyStreak?.reward ?? "1200"}
                        onChange={(e) => updateField("incentives.riderWeeklyStreak.reward", Number(e.target.value))}
                        className="w-24 h-8 text-xs font-black text-amber-950 bg-white pl-6 shadow-2xs"
                      />
                    </div>
                  </div>
                </div>
              </div>

              {/* Card 3: Captain COD Float & Deposit Rules */}
              <div className="bg-white rounded-3xl border border-zinc-200 p-6 space-y-4 shadow-2xs">
                <div className="flex items-center justify-between border-b border-zinc-100 pb-3">
                  <div className="flex items-center gap-2.5">
                    <span className="size-8 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center">
                      <Wallet className="size-4" />
                    </span>
                    <div>
                      <h3 className="text-sm font-black text-zinc-950">Captain COD Float &amp; Deposit Rules</h3>
                      <p className="text-xs text-zinc-500">
                        Live cash-in-hand limit that blocks COD dispatch above threshold and syncs Rider Float status
                      </p>
                    </div>
                  </div>
                  <Badge className="bg-amber-50 text-amber-800 border-amber-200 text-[10px] font-bold">
                    Warn @ ₹{Math.round(((Number(editableRules?.codFloat?.maxCodLimit ?? 3000) * Number(editableRules?.codFloat?.warningThresholdPercent ?? 80)) / 100))}
                  </Badge>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div className="space-y-1.5 bg-zinc-50/70 p-3.5 rounded-2xl border border-zinc-200">
                    <Label className="text-xs font-bold text-zinc-800">Max COD Float Limit (₹)</Label>
                    <div className="relative">
                      <span className="absolute left-3 top-2.5 text-xs font-bold text-zinc-500">₹</span>
                      <Input
                        type="number"
                        min="500"
                        step="500"
                        value={editableRules?.codFloat?.maxCodLimit ?? "3000"}
                        onChange={(e) => updateField("codFloat.maxCodLimit", e.target.value)}
                        className="bg-white border-zinc-300 font-black text-sm pl-7"
                      />
                    </div>
                    <p className="text-[10px] text-zinc-500">Hard cap enforced in Smart 2-Ride &amp; Rider Float.</p>
                  </div>

                  <div className="space-y-1.5 bg-zinc-50/70 p-3.5 rounded-2xl border border-zinc-200">
                    <Label className="text-xs font-bold text-zinc-800">Warning Threshold (%)</Label>
                    <Input
                      type="number"
                      min="10"
                      max="99"
                      step="5"
                      value={editableRules?.codFloat?.warningThresholdPercent ?? "80"}
                      onChange={(e) => updateField("codFloat.warningThresholdPercent", e.target.value)}
                      className="bg-white border-zinc-300 font-black text-sm"
                    />
                    <p className="text-[10px] text-zinc-500">Shows deposit alert in Captain App.</p>
                  </div>

                  <div className="space-y-1.5 bg-zinc-50/70 p-3.5 rounded-2xl border border-zinc-200">
                    <Label className="text-xs font-bold text-zinc-800">Deposit Grace (Hours)</Label>
                    <Input
                      type="number"
                      min="1"
                      max="168"
                      step="1"
                      value={editableRules?.codFloat?.depositGraceHours ?? "24"}
                      onChange={(e) => updateField("codFloat.depositGraceHours", e.target.value)}
                      className="bg-white border-zinc-300 font-black text-sm"
                    />
                    <p className="text-[10px] text-zinc-500">Target cash handover SLA.</p>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div className="flex items-center justify-between p-3.5 bg-zinc-50/70 rounded-2xl border border-zinc-200">
                    <div className="pr-3">
                      <p className="text-xs font-bold text-zinc-900">Auto-Block COD Dispatch Above Cap</p>
                      <p className="text-[10.5px] text-zinc-500">Stops new pickup assignments until Captain deposits excess cash.</p>
                    </div>
                    <Switch
                      checked={Boolean(editableRules?.codFloat?.autoBlockDispatchEnabled ?? true)}
                      onCheckedChange={(chk) => updateField("codFloat.autoBlockDispatchEnabled", chk)}
                    />
                  </div>

                  <div className="flex items-center justify-between p-3.5 bg-zinc-50/70 rounded-2xl border border-zinc-200">
                    <div className="pr-3">
                      <p className="text-xs font-bold text-zinc-900">Auto-Recover Float from Payouts</p>
                      <p className="text-[10.5px] text-zinc-500">Permits settlement reconciliation against overdue COD cash balance.</p>
                    </div>
                    <Switch
                      checked={Boolean(editableRules?.codFloat?.settlementAutoRecoveryEnabled ?? true)}
                      onCheckedChange={(chk) => updateField("codFloat.settlementAutoRecoveryEnabled", chk)}
                    />
                  </div>
                </div>
              </div>
            </div>

            {/* Live Trip Fare Simulator */}
            <div className="space-y-4">
              <div className="bg-gradient-to-br from-teal-50 via-white to-teal-50/60 rounded-3xl border border-teal-200 p-6 shadow-2xs space-y-4 sticky top-6">
                <div className="flex items-center justify-between border-b border-teal-100 pb-3">
                  <div className="flex items-center gap-2">
                    <Bike className="size-4 text-teal-700" />
                    <h3 className="text-xs font-black uppercase tracking-wider text-teal-950">
                      Live Trip Fare Simulator
                    </h3>
                  </div>
                  <Badge className="bg-teal-100 text-teal-800 border-teal-300 text-[10px] font-bold">
                    Floor Protected
                  </Badge>
                </div>

                <div className="text-[11px] text-zinc-600 bg-white/80 p-2.5 rounded-xl border border-teal-100 font-medium">
                  Zone Scope: <strong>{currentScopeLabel}</strong> (Base Pay: ₹{effectiveRiderBasePay})
                </div>

                <div className="space-y-3">
                  <div>
                    <div className="flex items-center justify-between text-xs font-bold text-zinc-700 mb-1">
                      <span>Trip Distance:</span>
                      <span className="font-black text-zinc-950">{simRiderDistance.toFixed(1)} km</span>
                    </div>
                    <input
                      type="range"
                      min="0.5"
                      max="15.0"
                      step="0.5"
                      value={simRiderDistance}
                      onChange={(e) => setSimRiderDistance(Number(e.target.value))}
                      className="w-full accent-teal-600 cursor-pointer"
                    />
                  </div>

                  <div>
                    <div className="flex items-center justify-between text-xs font-bold text-zinc-700 mb-1">
                      <span>Doorstep Waiting:</span>
                      <span className="font-black text-zinc-950">{simRiderWaitingMins} mins</span>
                    </div>
                    <input
                      type="range"
                      min="0"
                      max="25"
                      step="1"
                      value={simRiderWaitingMins}
                      onChange={(e) => setSimRiderWaitingMins(Number(e.target.value))}
                      className="w-full accent-teal-600 cursor-pointer"
                    />
                  </div>

                  <div className="flex items-center justify-between p-2.5 bg-white rounded-xl border border-teal-100 text-xs font-bold">
                    <span>Express Priority Pickup (+₹{riderExpressBonus})</span>
                    <Switch checked={simRiderIsExpress} onCheckedChange={setSimRiderIsExpress} />
                  </div>

                  <div className="flex items-center justify-between p-2.5 bg-white rounded-xl border border-teal-100 text-xs font-bold">
                    <span>Active Rain Bonus (+₹{effectiveRainSurge})</span>
                    <Switch checked={simRiderIsRain} onCheckedChange={setSimRiderIsRain} />
                  </div>
                </div>

                <div className="bg-white p-4 rounded-2xl border border-teal-200 space-y-2 text-xs">
                  <div className="flex justify-between text-zinc-600">
                    <span>Base Tariff (First 2 KM)</span>
                    <span className="font-bold text-zinc-900">₹{effectiveRiderBasePay}</span>
                  </div>
                  {extraDistanceKm > 0 && (
                    <div className="flex justify-between text-zinc-600">
                      <span>Distance Extra ({extraDistanceKm.toFixed(1)} km @ ₹{effectiveRiderPerKmRate}/km)</span>
                      <span className="font-bold text-zinc-900">₹{extraDistancePay.toFixed(2)}</span>
                    </div>
                  )}
                  {waitingPay > 0 && (
                    <div className="flex justify-between text-zinc-600">
                      <span>Doorstep Waiting ({chargeableWaitingMins} mins)</span>
                      <span className="font-bold text-zinc-900">₹{waitingPay.toFixed(2)}</span>
                    </div>
                  )}
                  {simRiderIsExpress && (
                    <div className="flex justify-between text-amber-700">
                      <span>Express Bonus</span>
                      <span className="font-bold">+₹{expressBonusPay}</span>
                    </div>
                  )}
                  {simRiderIsRain && (
                    <div className="flex justify-between text-blue-700">
                      <span>Rain Surge Bonus</span>
                      <span className="font-bold">+₹{rainBonusPay}</span>
                    </div>
                  )}
                  <div className="pt-2 border-t border-zinc-100 flex justify-between font-black text-sm text-zinc-950">
                    <span>Total Rider Earnings</span>
                    <span className="text-teal-700">₹{totalRiderPay.toFixed(2)}</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* =========================================================================
          ROLE 4: GST & STATUTORY TAX ENGINE (AREA & STATE SPECIFIC)
         ========================================================================= */}
      {activeRoleTab === "gst" && (
        <div className="space-y-6">
          <div className="bg-white rounded-3xl border border-zinc-200 p-6 space-y-5 shadow-2xs">
            <div className="flex items-center justify-between border-b border-zinc-100 pb-3">
              <div className="flex items-center gap-2.5">
                <span className="size-8 rounded-xl bg-purple-50 text-purple-700 flex items-center justify-center font-bold text-sm">
                  📜
                </span>
                <div>
                  <h3 className="text-sm font-black text-zinc-950">Statutory GST &amp; Tax Engine Configuration</h3>
                  <p className="text-[11px] text-zinc-500">
                    SAC codes, CGST, SGST, IGST, Section 194-O TDS &amp; 52 TCS parameters
                  </p>
                </div>
              </div>
              <Badge className="bg-purple-50 text-purple-800 border border-purple-200 text-[10px] font-bold">
                Tax Compliance
              </Badge>
            </div>

            {/* State Tax Jurisdiction Box */}
            <div className="p-4 bg-purple-50/50 rounded-2xl border border-purple-200 grid grid-cols-1 md:grid-cols-4 gap-3 items-end">
              <div className="md:col-span-2 space-y-0.5">
                <div className="flex items-center gap-2">
                  <Receipt className="size-4 text-purple-700" />
                  <span className="font-black text-xs text-purple-950">
                    Jurisdiction GSTIN, Home State &amp; Tax Pricing Mode
                  </span>
                </div>
                <p className="text-[11px] text-zinc-600">
                  Used on every GST invoice for <strong>{currentScopeCity}</strong> (intra-state splits into CGST + SGST; inter-state bills IGST).
                </p>
              </div>
              <div className="space-y-1">
                <Label className="text-[10px] font-bold text-purple-950">Company GSTIN (15-char)</Label>
                <Input
                  value={editableRules?.gst?.quickpressGstin ?? "09AAECQ1234F1Z5"}
                  onChange={(e) => updateField("gst.quickpressGstin", e.target.value.toUpperCase())}
                  className="h-9 bg-white border-purple-200 font-mono text-xs font-bold text-purple-950"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-1">
                  <Label className="text-[10px] font-bold text-purple-950">Home State</Label>
                  <Input
                    value={editableRules?.gst?.defaultState ?? "Uttar Pradesh"}
                    onChange={(e) => updateField("gst.defaultState", e.target.value)}
                    className="h-9 bg-white border-purple-200 text-xs font-bold"
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-[10px] font-bold text-purple-950">Mode</Label>
                  <Select
                    value={String(editableRules?.gst?.pricingMode ?? "exclusive")}
                    onValueChange={(v) => updateField("gst.pricingMode", v)}
                  >
                    <SelectTrigger className="h-9 bg-white border-purple-200 text-xs font-bold">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="exclusive">Exclusive</SelectItem>
                      <SelectItem value="inclusive">Inclusive</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4">
              <div className="space-y-1.5 bg-zinc-50/80 p-3.5 rounded-2xl border border-zinc-200">
                <Label className="text-xs font-bold text-zinc-800">Primary Laundry SAC Code</Label>
                <Input
                  value={editableRules?.gst?.defaultSacCode ?? "9997"}
                  onChange={(e) => updateField("gst.defaultSacCode", e.target.value)}
                  className="bg-white font-mono text-xs font-bold shadow-2xs"
                />
                <p className="text-[10px] text-zinc-500">SAC 9997 (999712 Wash / 999713 Dry Clean).</p>
              </div>

              <div className="space-y-1.5 bg-zinc-50/80 p-3.5 rounded-2xl border border-zinc-200">
                <Label className="text-xs font-bold text-zinc-800">Sec 194-O TDS w/ Valid PAN (%)</Label>
                <Input
                  type="number"
                  step="0.1"
                  value={String(editableRules?.gst?.tdsPercent ?? "0.1")}
                  onChange={(e) => updateField("gst.tdsPercent", e.target.value)}
                  className="bg-white font-mono text-xs font-bold shadow-2xs"
                />
                <p className="text-[10px] text-zinc-500">0.1% with valid 10-char PAN (5% Sec 206AA if missing).</p>
              </div>

              <div className="space-y-1.5 bg-zinc-50/80 p-3.5 rounded-2xl border border-zinc-200">
                <Label className="text-xs font-bold text-zinc-800">Delivery Fee GST (Notif. 09/2026-CT(R))</Label>
                <Select
                  value={String(editableRules?.gst?.deliveryGstPercent ?? "18")}
                  onValueChange={(v) => updateField("gst.deliveryGstPercent", v)}
                >
                  <SelectTrigger className="bg-white border-zinc-300 text-xs font-bold h-9">
                    <SelectValue placeholder="Delivery GST" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="5">5% (Sec 9(5) Without ITC — Gig Riders)</SelectItem>
                    <SelectItem value="18">18% (Standard Ancillary Composite)</SelectItem>
                  </SelectContent>
                </Select>
                <p className="text-[10px] text-zinc-500">Applied separately from Platform Fee 18% GST.</p>
              </div>

              <div className="space-y-1.5 bg-zinc-50/80 p-3.5 rounded-2xl border border-zinc-200">
                <Label className="text-xs font-bold text-zinc-800">Platform &amp; Commission GST (%)</Label>
                <Input
                  type="number"
                  step="0.5"
                  value={String(editableRules?.gst?.platformGstPercent ?? "18")}
                  onChange={(e) => {
                    updateField("gst.platformGstPercent", e.target.value);
                    updateField("gst.commissionGstPercent", e.target.value);
                  }}
                  className="bg-white font-mono text-xs font-bold shadow-2xs"
                />
                <p className="text-[10px] text-zinc-500">SAC 9983 applied on Platform Fee &amp; Commission.</p>
              </div>
            </div>

            {/* Distinct GST Partner vs Unregistered Partner Payout & Tax Rules Matrix */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 pt-2">
              {/* Regular GSTIN Partner Rules Card */}
              <div className="rounded-2xl border border-emerald-200 bg-emerald-50/30 p-4 space-y-3">
                <div className="flex items-center justify-between border-b border-emerald-200/70 pb-2">
                  <div>
                    <h4 className="text-xs font-black text-emerald-950 uppercase tracking-wider">
                      Regular GSTIN Partner Payout Rules
                    </h4>
                    <p className="text-[11px] text-zinc-600">
                      Franchises &amp; &ge;₹20L stores · Verified 15-char GSTIN
                    </p>
                  </div>
                  <Badge className="bg-emerald-600 text-white text-[10px] font-bold">
                    18% Item GST + 0.5% TCS
                  </Badge>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
                  <div className="space-y-1">
                    <Label className="text-[11px] font-bold text-zinc-700">Item GST Rate (%)</Label>
                    <Input
                      type="number"
                      step="1"
                      value={String(editableRules?.partnerSettlement?.registered?.itemGstPercent ?? editableRules?.gst?.registeredLaundryGstPercent ?? "18")}
                      onChange={(e) => {
                        updateField("partnerSettlement.registered.itemGstPercent", e.target.value);
                        updateField("gst.registeredLaundryGstPercent", e.target.value);
                      }}
                      className="h-8 bg-white font-mono font-bold text-xs"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-[11px] font-bold text-zinc-700">Sec 52 TCS (%)</Label>
                    <Input
                      type="number"
                      step="0.1"
                      value={String(editableRules?.partnerSettlement?.registered?.tcsPercent ?? editableRules?.gst?.tcsPercent ?? "0.5")}
                      onChange={(e) => {
                        updateField("partnerSettlement.registered.tcsPercent", e.target.value);
                        updateField("gst.tcsPercent", e.target.value);
                      }}
                      className="h-8 bg-white font-mono font-bold text-xs"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-[11px] font-bold text-zinc-700">Payout Cycle</Label>
                    <Select
                      value={String(editableRules?.partnerSettlement?.registered?.cycle ?? "WEEKLY")}
                      onValueChange={(v) => updateField("partnerSettlement.registered.cycle", v)}
                    >
                      <SelectTrigger className="h-8 bg-white text-xs font-bold">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="WEEKLY">Weekly (Wednesday)</SelectItem>
                        <SelectItem value="BIWEEKLY">Bi-Weekly</SelectItem>
                        <SelectItem value="DAILY">Daily Express</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px]">
                  <span className="text-emerald-900 font-semibold">
                    Payout = (Items + 18% Item GST + Eligible Own-Fleet) − (Comm% + 18% Comm GST + 0.5% TCS + 0.1%/5% TDS) − COD
                  </span>
                  <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 font-bold text-[10px]">
                    GSTR-2B ITC Eligible ✓
                  </span>
                </div>
              </div>

              {/* Unregistered Partner (<₹20L) Rules Card */}
              <div className="rounded-2xl border border-amber-200 bg-amber-50/30 p-4 space-y-3">
                <div className="flex items-center justify-between border-b border-amber-200/70 pb-2">
                  <div>
                    <h4 className="text-xs font-black text-amber-950 uppercase tracking-wider">
                      Unregistered Partner (&lt;₹20L) Payout Rules
                    </h4>
                    <p className="text-[11px] text-zinc-600">
                      Notif. 65/2017-CT · Composition Sec 10(2A) legally blocked
                    </p>
                  </div>
                  <Badge className="bg-amber-600 text-white text-[10px] font-bold">
                    0% Item GST · 0% TCS
                  </Badge>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
                  <div className="space-y-1">
                    <Label className="text-[11px] font-bold text-zinc-700">Item GST Rate (%)</Label>
                    <Input
                      type="number"
                      step="1"
                      value={String(editableRules?.partnerSettlement?.unregistered?.itemGstPercent ?? editableRules?.gst?.unregisteredLaundryGstPercent ?? "0")}
                      onChange={(e) => {
                        updateField("partnerSettlement.unregistered.itemGstPercent", e.target.value);
                        updateField("gst.unregisteredLaundryGstPercent", e.target.value);
                        updateField("gst.laundryGstPercent", e.target.value);
                      }}
                      className="h-8 bg-white font-mono font-bold text-xs"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-[11px] font-bold text-zinc-700">Sec 52 TCS (%)</Label>
                    <Input
                      type="number"
                      step="0.1"
                      value={String(editableRules?.partnerSettlement?.unregistered?.tcsPercent ?? "0")}
                      onChange={(e) => {
                        updateField("partnerSettlement.unregistered.tcsPercent", e.target.value);
                        updateField("gst.unregisteredTcsPercent", e.target.value);
                      }}
                      className="h-8 bg-white font-mono font-bold text-xs"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-[11px] font-bold text-zinc-700">Payout Cycle</Label>
                    <Select
                      value={String(editableRules?.partnerSettlement?.unregistered?.cycle ?? "WEEKLY")}
                      onValueChange={(v) => updateField("partnerSettlement.unregistered.cycle", v)}
                    >
                      <SelectTrigger className="h-8 bg-white text-xs font-bold">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="WEEKLY">Weekly (Wednesday)</SelectItem>
                        <SelectItem value="BIWEEKLY">Bi-Weekly</SelectItem>
                        <SelectItem value="DAILY">Daily Express</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px] border-t border-amber-200/60">
                  <label className="flex items-center gap-2 font-bold text-amber-950 cursor-pointer">
                    <Switch
                      checked={Boolean(editableRules?.gst?.enableIndividual5LakhExemption ?? editableRules?.partnerSettlement?.unregistered?.enable5LakhExemption)}
                      onCheckedChange={(c) => {
                        updateField("gst.enableIndividual5LakhExemption", c);
                        updateField("partnerSettlement.unregistered.enable5LakhExemption", c);
                      }}
                    />
                    <span>Sec 194-O ₹5L Individual/HUF Exemption (0% TDS up to ₹5L FY GMV)</span>
                  </label>
                  <span className="px-2 py-0.5 rounded bg-zinc-100 text-zinc-700 font-bold text-[10px]">
                    FY Alerts: ₹15L / ₹18L / ₹20L
                  </span>
                </div>
              </div>
            </div>

            {/* Category Tax Overrides Table */}
            <div className="space-y-3 pt-2">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <h4 className="text-xs font-black uppercase tracking-wider text-zinc-950">
                  Service Category Tax Rate Overrides
                </h4>
                <div className="flex items-center gap-2">
                  <Input
                    placeholder="e.g. Premium Silk Care"
                    value={newTaxCategory}
                    onChange={(e) => setNewTaxCategory(e.target.value)}
                    className="w-48 h-8 text-xs bg-white"
                  />
                  <Select value={newTaxRate} onValueChange={setNewTaxRate}>
                    <SelectTrigger className="w-24 h-8 text-xs bg-white">
                      <SelectValue placeholder="Rate" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="5">5%</SelectItem>
                      <SelectItem value="12">12%</SelectItem>
                      <SelectItem value="18">18%</SelectItem>
                    </SelectContent>
                  </Select>
                  <Button
                    size="sm"
                    onClick={handleAddTaxOverride}
                    className="h-8 text-xs bg-purple-700 hover:bg-purple-800 text-white font-bold rounded-lg cursor-pointer"
                  >
                    <Plus className="size-3.5 mr-1" />
                    <span>Add</span>
                  </Button>
                </div>
              </div>

              <div className="divide-y divide-zinc-100 rounded-2xl border border-zinc-200 bg-zinc-50/50 p-2 text-xs">
                {(editableRules?.gst?.categoryTaxOverrides || [
                  { id: "tax-1", category: "Dry Cleaning (Standard)", gstRatePercent: "18", active: true },
                  { id: "tax-2", category: "Wash & Fold Daily", gstRatePercent: "12", active: true },
                  { id: "tax-3", category: "Shoe & Sneaker Spa", gstRatePercent: "18", active: true },
                  { id: "tax-4", category: "Curtains & Heavy Linens", gstRatePercent: "18", active: true },
                ]).map((tax: any) => (
                  <div key={tax.id} className="py-2.5 px-3 flex items-center justify-between">
                    <div>
                      <span className="font-bold text-zinc-900">{tax.category}</span>
                      <span className="text-[10px] text-zinc-500 ml-2 font-mono">SAC 998721</span>
                    </div>
                    <div className="flex items-center gap-3">
                      <Badge className="bg-purple-100 text-purple-800 border-purple-200 font-bold text-xs">
                        {tax.gstRatePercent}% GST
                      </Badge>
                      <Button
                        size="icon"
                        variant="ghost"
                        onClick={() => handleDeleteTaxOverride(tax.id)}
                        className="size-7 text-zinc-400 hover:text-rose-600 rounded-md cursor-pointer"
                      >
                        <Trash2 className="size-3.5" />
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* =========================================================================
          ROLE 5: PENALTIES, CLAIMS & CANCELLATION ENGINE
         ========================================================================= */}
      {activeRoleTab === "penalties" && (
        <div className="space-y-6">
          <div className="bg-white rounded-3xl border border-zinc-200 p-6 space-y-5 shadow-2xs">
            <div className="flex items-center justify-between border-b border-zinc-100 pb-3">
              <div className="flex items-center gap-2.5">
                <span className="size-8 rounded-xl bg-rose-50 text-rose-700 flex items-center justify-center font-bold text-sm">
                  ⚖️
                </span>
                <div>
                  <h3 className="text-sm font-black text-zinc-950">Platform Penalty, Fines &amp; Protection Engine</h3>
                  <p className="text-[11px] text-zinc-500">
                    Surcharges for SLA violations, unassigned cancellations &amp; garment damage claims
                  </p>
                </div>
              </div>
              <Badge className="bg-rose-50 text-rose-800 border border-rose-200 text-[10px] font-bold">
                Quality SLA
              </Badge>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4">
              <div className="space-y-1.5 bg-rose-50/50 p-4 rounded-2xl border border-rose-200">
                <Label className="text-xs font-black text-rose-950">Store Rejection / Auto-Timeout Fine (₹)</Label>
                <div className="relative">
                  <span className="absolute left-3 top-2.5 text-xs font-bold text-zinc-500">₹</span>
                  <Input
                    type="number"
                    min="0"
                    value={editableRules?.penalties?.storeRejection ?? "150"}
                    onChange={(e) => updateField("penalties.storeRejection", e.target.value)}
                    className="bg-white border-rose-300 text-rose-950 font-black text-sm pl-7 shadow-2xs"
                  />
                </div>
                <p className="text-[10px] text-zinc-500">Deducted from partner next settlement if order ignored &gt; 15 mins.</p>
              </div>

              <div className="space-y-1.5 bg-rose-50/50 p-4 rounded-2xl border border-rose-200">
                <Label className="text-xs font-black text-rose-950">Rider Mid-Trip Rejection Fine (₹)</Label>
                <div className="relative">
                  <span className="absolute left-3 top-2.5 text-xs font-bold text-zinc-500">₹</span>
                  <Input
                    type="number"
                    min="0"
                    value={editableRules?.penalties?.riderCancel ?? "75"}
                    onChange={(e) => updateField("penalties.riderCancel", e.target.value)}
                    className="bg-white border-rose-300 text-rose-950 font-black text-sm pl-7 shadow-2xs"
                  />
                </div>
                <p className="text-[10px] text-zinc-500">Deducted from rider float if trip cancelled after acceptance.</p>
              </div>

              <div className="space-y-1.5 bg-rose-50/50 p-4 rounded-2xl border border-rose-200">
                <Label className="text-xs font-black text-rose-950">Customer Late Cancellation Fee (₹)</Label>
                <div className="relative">
                  <span className="absolute left-3 top-2.5 text-xs font-bold text-zinc-500">₹</span>
                  <Input
                    type="number"
                    min="0"
                    value={editableRules?.penalties?.customerLateCancel ?? "50"}
                    onChange={(e) => updateField("penalties.customerLateCancel", e.target.value)}
                    className="bg-white border-rose-300 text-rose-950 font-black text-sm pl-7 shadow-2xs"
                  />
                </div>
                <p className="text-[10px] text-zinc-500">Charged if cancelled after rider has reached location.</p>
              </div>

              <div className="space-y-1.5 bg-zinc-50/80 p-4 rounded-2xl border border-zinc-200">
                <Label className="text-xs font-bold text-zinc-800">Damaged Item Max Liability Multiplier (x)</Label>
                <Input
                  type="number"
                  step="0.5"
                  value={editableRules?.penalties?.damageMultiplier ?? "5.0"}
                  onChange={(e) => updateField("penalties.damageMultiplier", e.target.value)}
                  className="bg-white border-zinc-300 font-bold text-xs shadow-2xs"
                />
                <p className="text-[10px] text-zinc-500">Up to 5x service fee or maximum item invoice proof.</p>
              </div>

              <div className="space-y-1.5 bg-zinc-50/80 p-4 rounded-2xl border border-zinc-200">
                <Label className="text-xs font-bold text-zinc-800">Customer Doorstep No-Show Fee (₹)</Label>
                <div className="relative">
                  <span className="absolute left-3 top-2.5 text-xs font-bold text-zinc-500">₹</span>
                  <Input
                    type="number"
                    min="0"
                    value={editableRules?.penalties?.doorstepNoShow ?? "60"}
                    onChange={(e) => updateField("penalties.doorstepNoShow", e.target.value)}
                    className="bg-white border-zinc-300 font-bold text-xs pl-7 shadow-2xs"
                  />
                </div>
                <p className="text-[10px] text-zinc-500">Paid to rider if customer unreachable &gt; 15 mins.</p>
              </div>

              <div className="space-y-1.5 bg-zinc-50/80 p-4 rounded-2xl border border-zinc-200">
                <Label className="text-xs font-bold text-zinc-800">Partner Late Handover Slab (₹/hr)</Label>
                <div className="relative">
                  <span className="absolute left-3 top-2.5 text-xs font-bold text-zinc-500">₹</span>
                  <Input
                    type="number"
                    min="0"
                    value={editableRules?.penalties?.lateHandoverPerHr ?? "30"}
                    onChange={(e) => updateField("penalties.lateHandoverPerHr", e.target.value)}
                    className="bg-white border-zinc-300 font-bold text-xs pl-7 shadow-2xs"
                  />
                </div>
                <p className="text-[10px] text-zinc-500">Surcharge for orders delivered past turnaround promise.</p>
              </div>
            </div>

            {/* Order Stage Cancellation Fees & Delay Grace Policy */}
            <div className="pt-4 border-t border-zinc-100 space-y-3">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <div>
                  <h4 className="text-xs font-black uppercase tracking-wider text-zinc-950">
                    Stage-Wise Cancellation Fees &amp; SLA Grace Window
                  </h4>
                  <p className="text-[11px] text-zinc-500">
                    Applied automatically when orders cancel via Customer App or Admin Console
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <Label className="text-xs font-bold text-zinc-700">Late SLA Grace (mins):</Label>
                  <Input
                    type="number"
                    min="0"
                    max="120"
                    value={editableRules?.lateFee?.gracePeriodMinutes ?? "15"}
                    onChange={(e) => updateField("lateFee.gracePeriodMinutes", e.target.value)}
                    className="w-20 h-8 bg-white border-zinc-300 font-bold text-xs"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3">
                {[
                  { key: "PICKUP_ASSIGNED", label: "Pickup Assigned Fee (₹)" },
                  { key: "PICKUP_ARRIVED", label: "Rider Arrived Fee (₹)" },
                  { key: "AT_STORE", label: "At Store Fee (₹)" },
                  { key: "PROCESSING", label: "In Processing Fee (₹)" },
                ].map((st) => (
                  <div key={st.key} className="space-y-1 bg-zinc-50/80 p-3 rounded-2xl border border-zinc-200">
                    <Label className="text-[11px] font-bold text-zinc-800">{st.label}</Label>
                    <div className="grid grid-cols-2 gap-2">
                      <Input
                        type="number"
                        min="0"
                        value={editableRules?.cancellation?.[st.key]?.cancellationFee ?? "0"}
                        onChange={(e) => updateField(`cancellation.${st.key}.cancellationFee`, e.target.value)}
                        className="h-8 bg-white font-bold text-xs"
                        aria-label={`${st.label} amount`}
                      />
                      <Input
                        type="number"
                        min="0"
                        max="100"
                        value={editableRules?.cancellation?.[st.key]?.refundPct ?? "100"}
                        onChange={(e) => updateField(`cancellation.${st.key}.refundPct`, e.target.value)}
                        className="h-8 bg-white font-bold text-xs"
                        aria-label={`${st.label} refund percent`}
                      />
                    </div>
                    <p className="text-[9.5px] text-zinc-500">Left: Fee (₹) · Right: Refund (%)</p>
                  </div>
                ))}
              </div>
            </div>

            {/* Express / Same-Day SLA Escalation & Auto-Penalty Triggers */}
            <div className="border-t border-zinc-100 pt-5 space-y-4">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <div className="flex items-center gap-2.5">
                  <span className="size-8 rounded-xl bg-rose-50 text-rose-700 flex items-center justify-center">
                    <Clock className="size-4" />
                  </span>
                  <div>
                    <h4 className="text-xs font-black uppercase tracking-wider text-zinc-950">
                      Express / Same-Day SLA Escalation &amp; Auto-Penalty Triggers
                    </h4>
                    <p className="text-[11px] text-zinc-500">
                      Enforces acceptance timeouts, free monthly rejection allowance &amp; automatic settlement deduction
                    </p>
                  </div>
                </div>
                <Badge className="bg-rose-50 text-rose-800 border-rose-200 text-[10px] font-bold">
                  Max {editableRules?.slaEscalation?.maxUnpenalizedRejectionsPerMonth ?? "2"} Free Rejections/Mo
                </Badge>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-5 gap-3">
                <div className="space-y-1.5 bg-zinc-50/70 p-3 rounded-2xl border border-zinc-200">
                  <Label className="text-[11px] font-bold text-zinc-800">Accept Timeout (Mins)</Label>
                  <Input
                    type="number"
                    min="1"
                    max="120"
                    value={editableRules?.slaEscalation?.storeAcceptTimeoutMinutes ?? "15"}
                    onChange={(e) => updateField("slaEscalation.storeAcceptTimeoutMinutes", e.target.value)}
                    className="h-8 bg-white font-black text-xs"
                  />
                  <p className="text-[9.5px] text-zinc-500">Window before store timeout</p>
                </div>

                <div className="space-y-1.5 bg-zinc-50/70 p-3 rounded-2xl border border-zinc-200">
                  <Label className="text-[11px] font-bold text-zinc-800">Standard Handover (Hrs)</Label>
                  <Input
                    type="number"
                    min="1"
                    max="96"
                    value={editableRules?.slaEscalation?.readyHandoverSlaHours ?? "24"}
                    onChange={(e) => updateField("slaEscalation.readyHandoverSlaHours", e.target.value)}
                    className="h-8 bg-white font-black text-xs"
                  />
                  <p className="text-[9.5px] text-zinc-500">Regular wash SLA target</p>
                </div>

                <div className="space-y-1.5 bg-zinc-50/70 p-3 rounded-2xl border border-zinc-200">
                  <Label className="text-[11px] font-bold text-zinc-800">Express Ready (Hrs)</Label>
                  <Input
                    type="number"
                    min="1"
                    max="24"
                    value={editableRules?.slaEscalation?.expressReadySlaHours ?? "4"}
                    onChange={(e) => updateField("slaEscalation.expressReadySlaHours", e.target.value)}
                    className="h-8 bg-white font-black text-xs"
                  />
                  <p className="text-[9.5px] text-zinc-500">Express 4h readiness SLA</p>
                </div>

                <div className="space-y-1.5 bg-zinc-50/70 p-3 rounded-2xl border border-zinc-200">
                  <Label className="text-[11px] font-bold text-zinc-800">Free Rejections / Mo</Label>
                  <Input
                    type="number"
                    min="0"
                    max="20"
                    value={editableRules?.slaEscalation?.maxUnpenalizedRejectionsPerMonth ?? "2"}
                    onChange={(e) => updateField("slaEscalation.maxUnpenalizedRejectionsPerMonth", e.target.value)}
                    className="h-8 bg-white font-black text-xs"
                  />
                  <p className="text-[9.5px] text-zinc-500">Fine triggers above count</p>
                </div>

                <div className="space-y-1.5 bg-zinc-50/70 p-3 rounded-2xl border border-zinc-200">
                  <Label className="text-[11px] font-bold text-zinc-800">Escalation Action</Label>
                  <Select
                    value={editableRules?.slaEscalation?.timeoutActionMode ?? "reassign_and_fine"}
                    onValueChange={(val) => updateField("slaEscalation.timeoutActionMode", val)}
                  >
                    <SelectTrigger className="h-8 bg-white border-zinc-300 font-bold text-xs">
                      <SelectValue placeholder="Mode" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="reassign_and_fine">Reassign + Fine</SelectItem>
                      <SelectItem value="auto_fine">Auto-Fine Only</SelectItem>
                      <SelectItem value="warn_only">Warn Only (No Fine)</SelectItem>
                    </SelectContent>
                  </Select>
                  <p className="text-[9.5px] text-zinc-500">Enforcement behavior</p>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div className="flex items-center justify-between p-3.5 bg-zinc-50/70 rounded-2xl border border-zinc-200">
                  <div className="pr-3">
                    <p className="text-xs font-bold text-zinc-900">Auto-Reassign on Store Accept Timeout</p>
                    <p className="text-[10.5px] text-zinc-500">Routes order to backup hub when acceptance window expires.</p>
                  </div>
                  <Switch
                    checked={Boolean(editableRules?.slaEscalation?.autoReassignOnTimeout ?? true)}
                    onCheckedChange={(chk) => updateField("slaEscalation.autoReassignOnTimeout", chk)}
                  />
                </div>

                <div className="flex items-center justify-between p-3.5 bg-zinc-50/70 rounded-2xl border border-zinc-200">
                  <div className="pr-3">
                    <p className="text-xs font-bold text-zinc-900">Auto-Deduct SLA Penalties in Settlement</p>
                    <p className="text-[10.5px] text-zinc-500">Reflects applied financial_penalties automatically inside Partner Payout Cycles.</p>
                  </div>
                  <Switch
                    checked={Boolean(editableRules?.slaEscalation?.autoDeductLatePenaltyInSettlement ?? true)}
                    onCheckedChange={(chk) => updateField("slaEscalation.autoDeductLatePenaltyInSettlement", chk)}
                  />
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* =========================================================================
          ROLE 6: VERSION HISTORY & AUDIT LOG
         ========================================================================= */}
      {activeRoleTab === "history" && (
        <div className="bg-white rounded-3xl border border-zinc-200 p-6 space-y-4 shadow-2xs">
          <div className="flex items-center justify-between border-b border-zinc-100 pb-3">
            <div>
              <h3 className="text-sm font-black text-zinc-950">Rules Audit &amp; Version History</h3>
              <p className="text-xs text-zinc-500">Record of all rule updates published across operational hubs</p>
            </div>
            <Badge className="bg-zinc-100 text-zinc-800 font-bold text-[10px]">
              Audit Trail
            </Badge>
          </div>

          <div className="divide-y divide-zinc-100 text-xs">
            {auditLogs.length > 0 ? (
              auditLogs.slice(0, 15).map((log: any, idx: number) => (
                <div key={idx} className="py-3 flex items-center justify-between">
                  <div className="space-y-0.5">
                    <div className="font-bold text-zinc-900">{log.action || log.reason || "Financial Rules Published"}</div>
                    <div className="text-[11px] text-zinc-500">
                      By {log.performedBy || log.actor || "Super Admin"} • {log.timestamp ? new Date(log.timestamp).toLocaleString("en-IN") : "Recent"}
                    </div>
                  </div>
                  <Badge className="bg-emerald-50 text-emerald-800 border border-emerald-200 font-mono text-[10px]">
                    ACTIVE
                  </Badge>
                </div>
              ))
            ) : (
              <div className="py-8 text-center text-zinc-400">
                Current rules are live and synchronized with the backend.
              </div>
            )}
          </div>
        </div>
      )}

      {/* =========================================================================
          DIALOG 1: ALL-AREAS PRICING & COMMERCIALS MATRIX
         ========================================================================= */}
      <Dialog open={isMatrixModalOpen} onOpenChange={setIsMatrixModalOpen}>
        <DialogContent className="sm:max-w-4xl max-h-[88vh] overflow-y-auto rounded-3xl p-6 bg-white">
          <DialogHeader>
            <div className="flex items-center justify-between pr-6">
              <div className="flex items-center gap-2.5">
                <div className="size-10 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-center text-emerald-700">
                  <Globe className="size-5" />
                </div>
                <div>
                  <DialogTitle className="text-base font-black text-zinc-950">
                    Pan-India Operational Hubs &amp; Area Pricing Matrix
                  </DialogTitle>
                  <DialogDescription className="text-xs text-zinc-500">
                    Compare base delivery fees, per-km rates, partner commission &amp; rider pay across all areas
                  </DialogDescription>
                </div>
              </div>
            </div>
          </DialogHeader>

          <div className="space-y-4 pt-3">
            {/* Search Filter */}
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <div className="relative flex-1 min-w-[240px]">
                <Search className="absolute left-3 top-2.5 size-4 text-zinc-400" />
                <Input
                  placeholder="Search by city or area name..."
                  value={matrixSearchQuery}
                  onChange={(e) => setMatrixSearchQuery(e.target.value)}
                  className="pl-9 text-xs h-9 bg-zinc-50 border-zinc-200"
                />
              </div>

              <Button
                onClick={() => {
                  setIsMatrixModalOpen(false);
                  setIsAddAreaModalOpen(true);
                }}
                className="h-9 bg-emerald-700 hover:bg-emerald-800 text-white font-bold text-xs rounded-xl gap-1.5 shadow-2xs cursor-pointer"
              >
                <Plus className="size-3.5" />
                <span>Add Area Override</span>
              </Button>
            </div>

            {/* Matrix Table */}
            <div className="rounded-2xl border border-zinc-200 overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-zinc-100/80 text-zinc-700 font-bold uppercase text-[10px] border-b border-zinc-200">
                  <tr>
                    <th className="p-3">City &amp; Area</th>
                    <th className="p-3">Scope Status</th>
                    <th className="p-3">Customer Delivery</th>
                    <th className="p-3">Free Delivery Min (₹)</th>
                    <th className="p-3">Partner Comm.</th>
                    <th className="p-3">Rider Base &amp; /km</th>
                    <th className="p-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100">
                  {/* Operational Areas Rows (Strictly City & Area Wise) */}
                  {allOperationalAreas
                    .filter((item) =>
                      matrixSearchQuery
                        ? item.city.toLowerCase().includes(matrixSearchQuery.toLowerCase()) ||
                          item.area.toLowerCase().includes(matrixSearchQuery.toLowerCase())
                        : true
                    )
                    .map((item) => {
                      const override = (editableRules?.delivery?.cityAreaPricing || []).find(
                        (p: any) =>
                          p.city?.toLowerCase() === item.city?.toLowerCase() &&
                          p.area?.toLowerCase() === item.area?.toLowerCase()
                      );
                      const hasOverride = Boolean(override);

                      return (
                        <tr key={item.key} className="hover:bg-zinc-50/80 transition-colors">
                          <td className="p-3">
                            <span className="font-bold text-zinc-900">{item.area}</span>
                            <span className="text-[10px] text-zinc-500 block">{item.city}</span>
                          </td>

                          <td className="p-3">
                            {hasOverride ? (
                              <Badge className="bg-blue-100 text-blue-800 border-blue-200 font-black text-[9px]">
                                Custom Override
                              </Badge>
                            ) : (
                              <Badge className="bg-zinc-100 text-zinc-700 font-medium text-[9px]">
                                Inherits Default
                              </Badge>
                            )}
                          </td>

                          <td className="p-3 font-bold">
                            ₹{override?.baseFee ?? (editableRules?.delivery?.baseFee ?? "29")}{" "}
                            <span className="text-[10px] text-zinc-500 font-normal">
                              (+₹{override?.perKmRate ?? (editableRules?.delivery?.perKmRate ?? "8")}/km)
                            </span>
                          </td>

                          <td className="p-3 font-bold text-emerald-700">
                            ₹{override?.freeDeliveryThreshold ?? (editableRules?.delivery?.freeDeliveryThreshold ?? "499")}
                          </td>

                          <td className="p-3 font-bold">
                            {override?.partnerCommissionPercent ?? globalStandardCommission}%
                          </td>

                          <td className="p-3 font-bold">
                            ₹{override?.riderBasePay ?? (editableRules?.riderPayout?.basePay ?? "35")}{" "}
                            <span className="text-[10px] text-zinc-500 font-normal">
                              (+₹{override?.riderPerKmRate ?? (editableRules?.riderPayout?.perKmRate ?? "8")}/km)
                            </span>
                          </td>

                          <td className="p-3 text-right">
                            <div className="flex items-center justify-end gap-1.5">
                              <Button
                                size="sm"
                                onClick={() => {
                                  setSelectedScope(item.key);
                                  setIsMatrixModalOpen(false);
                                }}
                                className="h-7 text-[11px] font-bold bg-zinc-900 hover:bg-zinc-800 text-white rounded-lg cursor-pointer"
                              >
                                Configure
                              </Button>

                              {hasOverride && (
                                <Button
                                  size="icon"
                                  variant="ghost"
                                  onClick={() => handleDeleteAreaOverrideById(override.id)}
                                  className="size-7 text-zinc-400 hover:text-rose-600 rounded-md cursor-pointer"
                                >
                                  <Trash2 className="size-3.5" />
                                </Button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                </tbody>
              </table>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* =========================================================================
          DIALOG 2: ADD NEW OPERATIONAL AREA OVERRIDE
         ========================================================================= */}
      <Dialog open={isAddAreaModalOpen} onOpenChange={setIsAddAreaModalOpen}>
        <DialogContent className="sm:max-w-md rounded-3xl p-6 bg-white">
          <DialogHeader>
            <DialogTitle className="text-base font-black text-zinc-950">
              Create New Operational Area Override
            </DialogTitle>
            <DialogDescription className="text-xs text-zinc-500">
              Configure specialized delivery pricing and commissions for a city sector or zone
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 pt-3">
            <div className="space-y-1.5">
              <Label className="text-xs font-bold text-zinc-800">Operating City</Label>
              <Select value={newAreaCity} onValueChange={setNewAreaCity}>
                <SelectTrigger className="text-xs h-9 bg-zinc-50">
                  <SelectValue placeholder="Select City" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="Kasganj">Kasganj (Uttar Pradesh)</SelectItem>
                  <SelectItem value="New Delhi">New Delhi (Delhi NCR)</SelectItem>
                  <SelectItem value="Aligarh">Aligarh (Uttar Pradesh)</SelectItem>
                  <SelectItem value="Bareilly">Bareilly (Uttar Pradesh)</SelectItem>
                  <SelectItem value="Agra">Agra (Uttar Pradesh)</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-bold text-zinc-800">Area / Sector Name</Label>
              <Input
                placeholder="e.g. Nadarrai Gate / Rohini Sector 7"
                value={newAreaName}
                onChange={(e) => setNewAreaName(e.target.value)}
                className="text-xs h-9 bg-zinc-50"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label className="text-xs font-bold text-zinc-800">Customer Base Fee (₹)</Label>
                <Input
                  type="number"
                  value={newAreaBaseFee}
                  onChange={(e) => setNewAreaBaseFee(e.target.value)}
                  className="text-xs h-9"
                />
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs font-bold text-zinc-800">Per KM Rate (₹/km)</Label>
                <Input
                  type="number"
                  step="0.5"
                  value={newAreaPerKm}
                  onChange={(e) => setNewAreaPerKm(e.target.value)}
                  className="text-xs h-9"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label className="text-xs font-bold text-zinc-800">Free Delivery Above (₹)</Label>
                <Input
                  type="number"
                  value={newAreaFreeDelivery}
                  onChange={(e) => setNewAreaFreeDelivery(e.target.value)}
                  className="text-xs h-9"
                />
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs font-bold text-zinc-800">Partner Commission (%)</Label>
                <Input
                  type="number"
                  value={newAreaCommission}
                  onChange={(e) => setNewAreaCommission(e.target.value)}
                  className="text-xs h-9"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label className="text-xs font-bold text-zinc-800">Rider Base Tariff (₹)</Label>
                <Input
                  type="number"
                  value={newAreaRiderBase}
                  onChange={(e) => setNewAreaRiderBase(e.target.value)}
                  className="text-xs h-9"
                />
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs font-bold text-zinc-800">Rider Extra KM (₹/km)</Label>
                <Input
                  type="number"
                  step="0.5"
                  value={newAreaRiderPerKm}
                  onChange={(e) => setNewAreaRiderPerKm(e.target.value)}
                  className="text-xs h-9"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-zinc-100">
              <Button
                variant="outline"
                onClick={() => setIsAddAreaModalOpen(false)}
                className="text-xs h-9"
              >
                Cancel
              </Button>
              <Button
                onClick={handleCreateNewAreaFromDialog}
                className="text-xs h-9 bg-emerald-700 hover:bg-emerald-800 text-white font-bold"
              >
                Create Area Override
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
