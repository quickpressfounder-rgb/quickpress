import { useState } from "react";
import { ArrowRight, ChevronDown, ChevronUp, GitBranch } from "lucide-react";

import { Button } from "@/shared/ui/button";

export function ServiceArchitectureDiagram({
  categoriesCount,
  servicesCount,
  activeServicesCount,
  partnerRatesCount,
  activePartnersCount,
  pendingApprovalsCount,
  onJumpTab,
}: {
  categoriesCount: number;
  servicesCount: number;
  activeServicesCount: number;
  partnerRatesCount: number;
  activePartnersCount: number;
  pendingApprovalsCount: number;
  onJumpTab: (tab: "services" | "categories" | "partner_rates" | "service_approvals" | "riders_matrix") => void;
}) {
  const [expanded, setExpanded] = useState(true);

  return (
    <div className="rounded-2xl border border-zinc-200/90 bg-white p-4 sm:p-5 shadow-[0_4px_20px_rgba(0,0,0,0.03)]">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="flex size-9 items-center justify-center rounded-xl border border-emerald-200 bg-emerald-50 text-emerald-700">
            <GitBranch className="size-4" />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="text-xs font-black uppercase tracking-wider text-zinc-900">
                Catalog Architecture &amp; Live Cascade Diagram
              </h3>
              <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[10px] font-black text-emerald-800">
                Bidirectional Live Sync
              </span>
            </div>
            <p className="text-[11px] font-medium text-zinc-500 mt-0.5">
              Click any node below to inspect Categories, Master Services, Partner Store Rate Cards, or Pending Approvals.
            </p>
          </div>
        </div>

        <Button
          size="sm"
          variant="outline"
          onClick={() => setExpanded((v) => !v)}
          className="h-8 rounded-xl border-zinc-200 bg-white text-xs font-bold text-zinc-900 hover:bg-zinc-50"
        >
          {expanded ? (
            <>
              <ChevronUp className="size-3.5 mr-1.5" />
              <span>Minimize Diagram</span>
            </>
          ) : (
            <>
              <ChevronDown className="size-3.5 mr-1.5" />
              <span>Show Architecture Flow</span>
            </>
          )}
        </Button>
      </div>

      {expanded && (
        <div className="mt-4 space-y-3">
          <div className="grid gap-2.5 lg:grid-cols-[1fr_24px_1fr_24px_1fr_24px_1fr] items-stretch tabular-nums">
            {/* Node 1: Admin Master DB */}
            <button
              type="button"
              onClick={() => onJumpTab("categories")}
              className="text-left rounded-xl border-2 border-emerald-300 bg-emerald-50/70 p-3.5 transition-colors hover:bg-emerald-50"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10px] font-black uppercase tracking-wider text-zinc-600">
                  01 · Source of Truth
                </span>
                <span className="rounded-full border border-emerald-300 bg-white px-2 py-0.5 text-[10px] font-black text-emerald-800">
                  Master DB
                </span>
              </div>
              <p className="mt-1.5 text-sm font-black text-zinc-900">Admin Categories &amp; Catalog</p>
              <p className="mt-1 text-lg font-black text-zinc-900">
                {categoriesCount} Categories · {servicesCount} Items
              </p>
              <p className="mt-1 text-[11px] font-semibold text-zinc-600">
                {activeServicesCount} Active in public feed
              </p>
            </button>

            <div className="hidden lg:flex items-center justify-center text-zinc-400">
              <ArrowRight className="size-4" />
            </div>

            {/* Node 2: Partner Catalog Feed */}
            <button
              type="button"
              onClick={() => onJumpTab("services")}
              className="text-left rounded-xl border border-zinc-200 bg-zinc-50/70 p-3.5 transition-colors hover:border-emerald-300 hover:bg-white"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10px] font-black uppercase tracking-wider text-zinc-500">
                  02 · Onboarding Feed
                </span>
                <span className="rounded-full border border-zinc-200 bg-white px-2 py-0.5 text-[10px] font-bold text-zinc-800">
                  /api/partner/catalog
                </span>
              </div>
              <p className="mt-1.5 text-sm font-black text-zinc-900">Partner Signup &amp; Quick Add</p>
              <p className="mt-1 text-lg font-black text-zinc-900">{activeServicesCount} Pickable</p>
              <p className="mt-1 text-[11px] font-semibold text-zinc-600">
                Adds appear instantly · Deleted tombstoned
              </p>
            </button>

            <div className="hidden lg:flex items-center justify-center text-zinc-400">
              <ArrowRight className="size-4" />
            </div>

            {/* Node 3: Store Rate Cards */}
            <button
              type="button"
              onClick={() => onJumpTab("partner_rates")}
              className="text-left rounded-xl border border-zinc-200 bg-zinc-50/70 p-3.5 transition-colors hover:border-emerald-300 hover:bg-white"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10px] font-black uppercase tracking-wider text-zinc-500">
                  03 · Store Rate Cards
                </span>
                <span className="rounded-full border border-zinc-200 bg-white px-2 py-0.5 text-[10px] font-bold text-zinc-800">
                  partner_services
                </span>
              </div>
              <p className="mt-1.5 text-sm font-black text-zinc-900">Approved Partner Menus</p>
              <p className="mt-1 text-lg font-black text-zinc-900">{partnerRatesCount} Live Rates</p>
              <p className="mt-1 text-[11px] font-semibold text-zinc-600">
                Across {activePartnersCount} partner hubs
              </p>
            </button>

            <div className="hidden lg:flex items-center justify-center text-zinc-400">
              <ArrowRight className="size-4" />
            </div>

            {/* Node 4: Customer Storefront & Approvals */}
            <button
              type="button"
              onClick={() => onJumpTab(pendingApprovalsCount > 0 ? "service_approvals" : "riders_matrix")}
              className="text-left rounded-xl border border-zinc-200 bg-zinc-50/70 p-3.5 transition-colors hover:border-emerald-300 hover:bg-white"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10px] font-black uppercase tracking-wider text-zinc-500">
                  04 · Storefront &amp; Dispatch
                </span>
                <span
                  className={`rounded-full border px-2 py-0.5 text-[10px] font-black ${
                    pendingApprovalsCount > 0
                      ? "border-amber-300 bg-amber-50 text-amber-900"
                      : "border-emerald-200 bg-emerald-50 text-emerald-800"
                  }`}
                >
                  {pendingApprovalsCount > 0 ? `${pendingApprovalsCount} Pending` : "Synced"}
                </span>
              </div>
              <p className="mt-1.5 text-sm font-black text-zinc-900">Customer City Storefront</p>
              <p className="mt-1 text-lg font-black text-zinc-900">Zero Dead SKUs</p>
              <p className="mt-1 text-[11px] font-semibold text-zinc-600">
                Cache busts automatically on Admin edits
              </p>
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-dashed border-zinc-300 bg-zinc-50 px-3.5 py-2.5 text-[11px] font-medium text-zinc-800">
            <span>
              <strong className="font-black text-zinc-900">Add Rule:</strong> Saves to Master DB → appears immediately in Partner Onboarding &amp; Quick Add → optional 1-click Sync to Partner Rate Cards.
            </span>
            <span>
              <strong className="font-black text-zinc-900">Delete Rule:</strong> Tombstones ID → wipes matching rows from Master DB, Partner Rate Cards, Partner Profiles &amp; Customer cache.
            </span>
          </div>
        </div>
      )}
    </div>
  );
}

