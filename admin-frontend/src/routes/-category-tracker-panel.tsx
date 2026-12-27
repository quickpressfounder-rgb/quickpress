import { ChevronRight, LayoutGrid, Pencil, Trash2 } from "lucide-react";

import { Button } from "@/shared/ui/button";
import { StatusPill } from "../components/AdminUI";
import { PanelCard } from "../components/layout/PagePrimitives";
import type { CategoryIntelligence } from "../api/services";
import { formatServiceInr } from "../lib/services-kpis";
import { ServiceCategoryIcon } from "./-service-icons";

export function CategoryTrackerStrip({
  categories,
  selectedCategoryId,
  onSelectCategory,
  onOpenManageTab,
}: {
  categories: CategoryIntelligence[];
  selectedCategoryId: string;
  onSelectCategory: (categoryNameOrAll: string) => void;
  onOpenManageTab: () => void;
}) {
  if (!categories.length) return null;

  return (
    <PanelCard
      title={`Category-Wise Live Tracker (${categories.length})`}
      description="Click any category to filter Services Directory by category, units, GMV & store coverage"
      icon={<LayoutGrid className="size-4 text-[#286cf0]" />}
      actions={
        <div className="flex items-center gap-2">
          {selectedCategoryId !== "all" && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => onSelectCategory("all")}
              className="h-8 rounded-lg border-[#d5d7da] bg-white text-xs font-medium text-[#171717]"
            >
              Show All Categories
            </Button>
          )}
          <Button
            size="sm"
            variant="outline"
            onClick={onOpenManageTab}
            className="h-8 rounded-lg border-[#d5d7da] bg-white text-xs font-medium text-[#171717]"
          >
            <span>Category Manager</span>
            <ChevronRight className="size-3.5 ml-1" />
          </Button>
        </div>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 tabular-nums">
        {categories.map((cat) => {
          const isSelected =
            selectedCategoryId !== "all" &&
            (selectedCategoryId.toLowerCase() === cat.name.toLowerCase() ||
              selectedCategoryId.toLowerCase() === cat.id.toLowerCase());
          const adoptionPct = Math.min(100, Math.max(0, cat.partnerAdoptionRate || 0));

          return (
            <button
              key={cat.id}
              type="button"
              onClick={() => onSelectCategory(isSelected ? "all" : cat.name)}
              className={`text-left rounded-lg border p-3.5 transition-all bg-white cursor-pointer ${
                isSelected
                  ? "border-[#286cf0] ring-2 ring-[#286cf0]/15"
                  : "border-[#e5e5e5] hover:border-[#286cf0]/50"
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-[#e5e5e5] bg-[#fafafa] text-[#286cf0]">
                    <ServiceCategoryIcon icon={cat.icon} category={cat.name} className="size-4" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-[#171717] truncate">{cat.name}</p>
                    <p className="text-[11px] text-[#717680]">
                      {cat.activeServices}/{cat.totalServices} Active · Avg ₹{Math.round(cat.avgBasePrice)}
                    </p>
                  </div>
                </div>
                <span className="shrink-0 rounded-md border border-[#e5e5e5] bg-[#fafafa] px-2 py-0.5 text-[10px] font-medium text-[#171717]">
                  {adoptionPct}% Hubs
                </span>
              </div>

              <div className="mt-3 pt-2.5 border-t border-[#e5e5e5] grid grid-cols-3 gap-2">
                <div>
                  <p className="text-[10px] uppercase text-[#717680]">Orders</p>
                  <p className="text-xs font-semibold text-[#171717]">{cat.totalOrders.toLocaleString("en-IN")}</p>
                </div>
                <div>
                  <p className="text-[10px] uppercase text-[#717680]">GMV</p>
                  <p className="text-xs font-semibold text-[#00a85b]">{formatServiceInr(cat.grossRevenue)}</p>
                </div>
                <div>
                  <p className="text-[10px] uppercase text-[#717680]">SLA Avg</p>
                  <p className="text-xs font-semibold text-[#171717]">{cat.avgSlaHours}h</p>
                </div>
              </div>

              <div className="mt-2.5 h-1.5 w-full rounded-full bg-[#f5f5f5] overflow-hidden">
                <div
                  className="h-full rounded-full bg-[#286cf0] transition-all"
                  style={{ width: `${adoptionPct}%` }}
                />
              </div>
            </button>
          );
        })}
      </div>
    </PanelCard>
  );
}

export function CategoryManagementGrid({
  categories,
  onEditCategory,
  onDeleteCategory,
  onFilterServices,
}: {
  categories: CategoryIntelligence[];
  onEditCategory: (cat: CategoryIntelligence) => void;
  onDeleteCategory: (cat: CategoryIntelligence) => void;
  onFilterServices: (categoryName: string) => void;
}) {
  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 tabular-nums">
      {categories.map((cat) => (
        <div
          key={cat.id}
          className="rounded-lg border border-[#e5e5e5] bg-white p-4 space-y-3"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex size-10 items-center justify-center rounded-lg border border-[#e5e5e5] bg-[#fafafa] text-[#286cf0]">
              <ServiceCategoryIcon icon={cat.icon} category={cat.name} className="size-5" />
            </div>
            <StatusPill value={cat.status} />
          </div>

          <div>
            <h4 className="font-semibold text-[#171717] text-sm">{cat.name}</h4>
            <p className="text-xs text-[#717680] mt-0.5 line-clamp-2">
              {cat.description || "Platform laundry & garment care services."}
            </p>
          </div>

          <div className="grid grid-cols-3 gap-2 rounded-lg border border-[#e5e5e5] bg-[#fafafa] p-2.5 text-center">
            <div>
              <p className="text-[10px] uppercase text-[#717680]">Items</p>
              <p className="text-xs font-semibold text-[#171717]">{cat.totalServices}</p>
            </div>
            <div>
              <p className="text-[10px] uppercase text-[#717680]">Orders</p>
              <p className="text-xs font-semibold text-[#171717]">{cat.totalOrders}</p>
            </div>
            <div>
              <p className="text-[10px] uppercase text-[#717680]">GMV</p>
              <p className="text-xs font-semibold text-[#00a85b]">{formatServiceInr(cat.grossRevenue)}</p>
            </div>
          </div>

          <div className="text-[11px] text-[#717680] flex items-center justify-between">
            <span>Top: <strong className="text-[#171717]">{cat.topServiceName}</strong></span>
            <span>{cat.offeringPartnersCount}/{cat.totalPartnerStores} Hubs</span>
          </div>

          <div className="pt-2 border-t border-[#e5e5e5] flex items-center justify-between gap-2">
            <Button
              size="sm"
              variant="outline"
              onClick={() => onFilterServices(cat.name)}
              className="h-7 rounded-md border-[#d5d7da] bg-white text-[11px] font-medium text-[#171717]"
            >
              View {cat.totalServices} Services
            </Button>
            <div className="flex items-center gap-1">
              <Button
                size="sm"
                variant="outline"
                onClick={() => onEditCategory(cat)}
                className="h-7 rounded-md border-[#d5d7da] bg-white text-[11px] font-medium text-[#171717]"
              >
                <Pencil className="size-3 mr-1" /> Edit
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() => onDeleteCategory(cat)}
                className="h-7 rounded-md border-[#eb4137]/30 bg-white text-[11px] font-medium text-[#eb4137]"
              >
                <Trash2 className="size-3" />
              </Button>
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}
