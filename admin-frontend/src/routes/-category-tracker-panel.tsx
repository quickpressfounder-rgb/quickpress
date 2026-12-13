import { ChevronRight, LayoutGrid, Pencil, Trash2 } from "lucide-react";

import { Button } from "@/shared/ui/button";
import { StatusPill } from "../components/AdminUI";
import type { CategoryIntelligence } from "../api/services";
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
    <div className="rounded-2xl border border-zinc-200/90 bg-white p-4 sm:p-5 shadow-[0_4px_20px_rgba(0,0,0,0.03)]">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-3.5">
        <div className="flex items-center gap-2.5">
          <div className="flex size-8 items-center justify-center rounded-xl border border-emerald-200 bg-emerald-50 text-emerald-700">
            <LayoutGrid className="size-4" />
          </div>
          <div>
            <h3 className="text-xs font-black uppercase tracking-wider text-zinc-900">
              Category-Wise Live Tracker ({categories.length})
            </h3>
            <p className="text-[11px] font-medium text-zinc-500">
              Click any category to filter the services master list below by category, orders, and hub coverage.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {selectedCategoryId !== "all" && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => onSelectCategory("all")}
              className="h-8 rounded-xl border-zinc-200 bg-white text-xs font-bold text-zinc-900 hover:bg-zinc-50"
            >
              Show All Categories
            </Button>
          )}
          <Button
            size="sm"
            variant="outline"
            onClick={onOpenManageTab}
            className="h-8 rounded-xl border-zinc-200 bg-white text-xs font-bold text-zinc-900 hover:bg-zinc-50"
          >
            <span>Category Manager</span>
            <ChevronRight className="size-3.5 ml-1" />
          </Button>
        </div>
      </div>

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
              className={`text-left rounded-xl border p-3.5 transition-all bg-white ${
                isSelected
                  ? "border-emerald-500 ring-2 ring-emerald-500/20"
                  : "border-zinc-200 hover:border-emerald-300"
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="flex size-9 shrink-0 items-center justify-center rounded-xl border border-emerald-200 bg-emerald-50 text-emerald-700">
                    <ServiceCategoryIcon icon={cat.icon} category={cat.name} className="size-4" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-black text-zinc-900 truncate">{cat.name}</p>
                    <p className="text-[11px] font-semibold text-zinc-500">
                      {cat.activeServices}/{cat.totalServices} Active · Avg ₹{Math.round(cat.avgBasePrice)}
                    </p>
                  </div>
                </div>
                <span className="shrink-0 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-black text-emerald-800">
                  {adoptionPct}% Hubs
                </span>
              </div>

              <div className="mt-3 pt-2.5 border-t border-zinc-100 grid grid-cols-3 gap-2">
                <div>
                  <p className="text-[10px] font-bold uppercase text-zinc-500">Orders</p>
                  <p className="text-xs font-black text-zinc-900">{cat.totalOrders.toLocaleString("en-IN")}</p>
                </div>
                <div>
                  <p className="text-[10px] font-bold uppercase text-zinc-500">Revenue</p>
                  <p className="text-xs font-black text-emerald-700">
                    ₹{cat.grossRevenue.toLocaleString("en-IN")}
                  </p>
                </div>
                <div>
                  <p className="text-[10px] font-bold uppercase text-zinc-500">SLA Avg</p>
                  <p className="text-xs font-black text-zinc-900">{cat.avgSlaHours}h</p>
                </div>
              </div>

              <div className="mt-2.5 h-1.5 w-full rounded-full bg-zinc-100 overflow-hidden">
                <div
                  className="h-full rounded-full bg-emerald-600 transition-all"
                  style={{ width: `${adoptionPct}%` }}
                />
              </div>
            </button>
          );
        })}
      </div>
    </div>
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
          className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-[0_4px_20px_rgba(0,0,0,0.03)] space-y-3"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex size-10 items-center justify-center rounded-xl border border-emerald-200 bg-emerald-50 text-emerald-700">
              <ServiceCategoryIcon icon={cat.icon} category={cat.name} className="size-5" />
            </div>
            <StatusPill value={cat.status} />
          </div>

          <div>
            <h4 className="font-black text-zinc-900 text-sm">{cat.name}</h4>
            <p className="text-xs text-zinc-500 mt-0.5 line-clamp-2">
              {cat.description || "Platform laundry & garment care services."}
            </p>
          </div>

          <div className="grid grid-cols-3 gap-2 rounded-xl border border-zinc-100 bg-zinc-50 p-2.5 text-center">
            <div>
              <p className="text-[10px] font-bold uppercase text-zinc-500">Items</p>
              <p className="text-xs font-black text-zinc-900">{cat.totalServices}</p>
            </div>
            <div>
              <p className="text-[10px] font-bold uppercase text-zinc-500">Orders</p>
              <p className="text-xs font-black text-zinc-900">{cat.totalOrders}</p>
            </div>
            <div>
              <p className="text-[10px] font-bold uppercase text-zinc-500">GMV</p>
              <p className="text-xs font-black text-emerald-700">₹{cat.grossRevenue.toLocaleString("en-IN")}</p>
            </div>
          </div>

          <div className="text-[11px] font-semibold text-zinc-600 flex items-center justify-between">
            <span>Top: <strong className="text-zinc-900">{cat.topServiceName}</strong></span>
            <span>{cat.offeringPartnersCount}/{cat.totalPartnerStores} Hubs</span>
          </div>

          <div className="pt-2 border-t border-zinc-100 flex items-center justify-between gap-2">
            <Button
              size="sm"
              variant="outline"
              onClick={() => onFilterServices(cat.name)}
              className="h-7 rounded-lg border-zinc-200 bg-white text-[11px] font-bold text-zinc-900 hover:bg-zinc-50"
            >
              View {cat.totalServices} Services
            </Button>
            <div className="flex items-center gap-1">
              <Button
                size="sm"
                variant="outline"
                onClick={() => onEditCategory(cat)}
                className="h-7 rounded-lg border-zinc-200 bg-white text-[11px] font-bold text-zinc-900 hover:bg-zinc-50"
              >
                <Pencil className="size-3 mr-1" /> Edit
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() => onDeleteCategory(cat)}
                className="h-7 rounded-lg border-rose-200 bg-rose-50 text-[11px] font-bold text-rose-800 hover:bg-rose-100"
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

