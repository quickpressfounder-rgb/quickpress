import { Award, Building2, Download, FileSpreadsheet, Truck, Users } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/shared/ui/button";
import { PanelCard } from "../layout/PagePrimitives";
import { exportCsvData, exportLeaderboardPdf } from "../../lib/crm-pdf-export";
import type { CrmEntityType, CrmLeaderboardResponse } from "../../api/crm";

export function CrmLeaderboardTab({
  data,
  timeframe,
  geoLabel,
  onOpenDossier,
}: {
  data: CrmLeaderboardResponse | undefined;
  timeframe: string;
  geoLabel: string;
  onOpenDossier: (entityType: CrmEntityType, id: string) => void;
}) {
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-card p-4">
        <div className="flex items-center gap-2.5">
          <Award className="size-5 text-primary" />
          <div>
            <h3 className="text-sm font-black text-foreground">
              Territory Leaderboard &amp; Performance Rankings
            </h3>
            <p className="text-xs text-muted-foreground">
              Ranked strictly on reconciled delivered/paid volume in <strong>{geoLabel}</strong>
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              if (!data) return;
              exportCsvData("crm_leaderboard_partners", data.partners);
              toast.success("Leaderboard CSV downloaded");
            }}
            className="h-8 text-xs font-bold"
          >
            <FileSpreadsheet className="size-3.5 mr-1" /> Export CSV
          </Button>
          <Button
            size="sm"
            onClick={() => exportLeaderboardPdf(data, timeframe, geoLabel)}
            className="h-8 text-xs font-bold"
          >
            <Download className="size-3.5 mr-1" /> Download PDF
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <PanelCard
          title="Top Partner Stores"
          description="By reconciled GMV & orders"
          actions={<Building2 className="size-4 text-primary" />}
        >
          <div className="divide-y divide-border/60">
            {(data?.partners || []).length === 0 ? (
              <p className="py-6 text-center text-xs text-muted-foreground">No partner data in range.</p>
            ) : (
              data!.partners.map((p) => (
                <div
                  key={p.id}
                  onClick={() => onOpenDossier("partner", p.id)}
                  className="py-2.5 flex items-center justify-between hover:bg-card px-2 -mx-2 rounded-lg cursor-pointer"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-foreground truncate">
                      #{p.rank} {p.name}
                    </p>
                    <p className="text-[10px] text-muted-foreground">
                      {p.city} · {p.orders} orders · Cancel {p.cancellationRate}%
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="text-xs font-black tabular-nums text-foreground">
                      ₹{Math.round(p.gmv).toLocaleString("en-IN")}
                    </p>
                    <p className="text-[10px] text-muted-foreground">{p.rating.toFixed(1)}★</p>
                  </div>
                </div>
              ))
            )}
          </div>
        </PanelCard>

        <PanelCard
          title="Top Delivery Captains"
          description="By completed trips & payouts"
          actions={<Truck className="size-4 text-primary" />}
        >
          <div className="divide-y divide-border/60">
            {(data?.riders || []).length === 0 ? (
              <p className="py-6 text-center text-xs text-muted-foreground">No captain deliveries in range.</p>
            ) : (
              data!.riders.map((r) => (
                <div
                  key={r.id}
                  onClick={() => onOpenDossier("rider", r.id)}
                  className="py-2.5 flex items-center justify-between hover:bg-card px-2 -mx-2 rounded-lg cursor-pointer"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-foreground truncate">
                      #{r.rank} {r.name}
                    </p>
                    <p className="text-[10px] text-muted-foreground">
                      {r.city} · {r.deliveries} trips
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="text-xs font-black tabular-nums text-foreground">
                      ₹{Math.round(r.earnings).toLocaleString("en-IN")}
                    </p>
                    <p className="text-[10px] text-muted-foreground">{r.rating.toFixed(1)}★</p>
                  </div>
                </div>
              ))
            )}
          </div>
        </PanelCard>

        <PanelCard
          title="Top Customers"
          description="By verified spend & loyalty"
          actions={<Users className="size-4 text-primary" />}
        >
          <div className="divide-y divide-border/60">
            {(data?.customers || []).length === 0 ? (
              <p className="py-6 text-center text-xs text-muted-foreground">No customer spend in range.</p>
            ) : (
              data!.customers.map((c) => (
                <div
                  key={c.id}
                  onClick={() => onOpenDossier("customer", c.id)}
                  className="py-2.5 flex items-center justify-between hover:bg-card px-2 -mx-2 rounded-lg cursor-pointer"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-foreground truncate">
                      #{c.rank} {c.name}
                    </p>
                    <p className="text-[10px] text-muted-foreground">
                      {c.city} · {c.orders} orders · {c.membership}
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="text-xs font-black tabular-nums text-foreground">
                      ₹{Math.round(c.spend).toLocaleString("en-IN")}
                    </p>
                    <p className="text-[10px] text-muted-foreground">{c.loyaltyPoints} pts</p>
                  </div>
                </div>
              ))
            )}
          </div>
        </PanelCard>
      </div>
    </div>
  );
}

