import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Activity, Loader2, Radio, RefreshCw, Save } from "lucide-react";
import { toast } from "sonner";

import { PanelCard } from "../layout/PagePrimitives";
import {
  fetchDispatchConfig,
  fetchLiveWaves,
  updateDispatchConfig,
} from "../../api/cities";

export function CityDispatchWavesPanel() {
  const queryClient = useQueryClient();

  const dispatchConfigQuery = useQuery({
    queryKey: ["admin", "dispatch", "config"],
    queryFn: fetchDispatchConfig,
    staleTime: 30000,
  });

  const liveWavesQuery = useQuery({
    queryKey: ["admin", "dispatch", "live-waves"],
    queryFn: fetchLiveWaves,
    refetchInterval: 15000,
  });

  const [form, setForm] = useState({
    wave1RadiusKm: 1.8,
    wave2RadiusKm: 4.0,
    wave3RadiusKm: 8.0,
    wave1TimeoutSec: 15,
    wave2TimeoutSec: 15,
  });

  useEffect(() => {
    if (dispatchConfigQuery.data) {
      setForm({
        wave1RadiusKm: dispatchConfigQuery.data.wave1RadiusKm ?? 1.8,
        wave2RadiusKm: dispatchConfigQuery.data.wave2RadiusKm ?? 4.0,
        wave3RadiusKm: dispatchConfigQuery.data.wave3RadiusKm ?? 8.0,
        wave1TimeoutSec: dispatchConfigQuery.data.wave1TimeoutSec ?? 15,
        wave2TimeoutSec: dispatchConfigQuery.data.wave2TimeoutSec ?? 15,
      });
    }
  }, [dispatchConfigQuery.data]);

  const updateMutation = useMutation({
    mutationFn: updateDispatchConfig,
    onSuccess: (updated) => {
      queryClient.setQueryData(["admin", "dispatch", "config"], updated);
      toast.success("Wave dispatch parameters updated.");
    },
    onError: (err: any) => {
      toast.error(err?.message || "Failed to save dispatch settings.");
    },
  });

  const liveWaves = liveWavesQuery.data?.liveWaves || [];

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
      <PanelCard
        className="lg:col-span-6"
        title="Concentric Wave Dispatch Parameters"
        description="Controls automated Wave 1 → Wave 2 → Wave 3 radar expansion around store hubs"
        icon={<Radio className="size-4" />}
      >
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="text-[11px] font-bold uppercase text-muted-foreground">
                Wave 1 Radius (km)
              </label>
              <input
                type="number"
                step="0.2"
                min="0.5"
                value={form.wave1RadiusKm}
                onChange={(e) => setForm({ ...form, wave1RadiusKm: Number(e.target.value) })}
                className="mt-1 h-9 w-full rounded-xl border border-input bg-card px-3 text-xs font-bold text-foreground tabular-nums"
              />
            </div>
            <div>
              <label className="text-[11px] font-bold uppercase text-muted-foreground">
                Wave 2 Radius (km)
              </label>
              <input
                type="number"
                step="0.5"
                min="1"
                value={form.wave2RadiusKm}
                onChange={(e) => setForm({ ...form, wave2RadiusKm: Number(e.target.value) })}
                className="mt-1 h-9 w-full rounded-xl border border-input bg-card px-3 text-xs font-bold text-foreground tabular-nums"
              />
            </div>
            <div>
              <label className="text-[11px] font-bold uppercase text-muted-foreground">
                Wave 3 Radius (km)
              </label>
              <input
                type="number"
                step="0.5"
                min="2"
                value={form.wave3RadiusKm}
                onChange={(e) => setForm({ ...form, wave3RadiusKm: Number(e.target.value) })}
                className="mt-1 h-9 w-full rounded-xl border border-input bg-card px-3 text-xs font-bold text-foreground tabular-nums"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="text-[11px] font-bold uppercase text-muted-foreground">
                Wave 1 Lock Window (sec)
              </label>
              <input
                type="number"
                min="5"
                value={form.wave1TimeoutSec}
                onChange={(e) => setForm({ ...form, wave1TimeoutSec: Number(e.target.value) })}
                className="mt-1 h-9 w-full rounded-xl border border-input bg-card px-3 text-xs font-bold text-foreground tabular-nums"
              />
            </div>
            <div>
              <label className="text-[11px] font-bold uppercase text-muted-foreground">
                Wave 2 Lock Window (sec)
              </label>
              <input
                type="number"
                min="5"
                value={form.wave2TimeoutSec}
                onChange={(e) => setForm({ ...form, wave2TimeoutSec: Number(e.target.value) })}
                className="mt-1 h-9 w-full rounded-xl border border-input bg-card px-3 text-xs font-bold text-foreground tabular-nums"
              />
            </div>
          </div>

          <div className="pt-2 flex justify-end">
            <button
              type="button"
              disabled={updateMutation.isPending}
              onClick={() => updateMutation.mutate(form)}
              className="inline-flex items-center gap-1.5 h-9 rounded-xl bg-primary px-4 text-xs font-bold text-primary-foreground hover:opacity-95 disabled:opacity-50 cursor-pointer"
            >
              {updateMutation.isPending ? (
                <Loader2 className="size-3.5 animate-spin" />
              ) : (
                <Save className="size-3.5" />
              )}
              <span>Save Wave Parameters</span>
            </button>
          </div>
        </div>
      </PanelCard>

      <PanelCard
        className="lg:col-span-6"
        title={`Active Dispatch Waves (${liveWaves.length})`}
        description="Real-time order broadcasts across concentric rider pods"
        icon={<Activity className="size-4" />}
        actions={
          <button
            type="button"
            onClick={() => void liveWavesQuery.refetch()}
            className="inline-flex items-center gap-1 h-8 rounded-xl border border-border bg-background px-2.5 text-xs font-bold text-foreground hover:bg-accent cursor-pointer"
          >
            <RefreshCw className={`size-3.5 ${liveWavesQuery.isFetching ? "animate-spin" : ""}`} />
            <span>Poll</span>
          </button>
        }
      >
        {liveWaves.length === 0 ? (
          <div className="py-10 text-center text-xs font-medium text-muted-foreground">
            No active dispatch waves in flight right now.
          </div>
        ) : (
          <div className="space-y-2.5 max-h-64 overflow-y-auto pr-1">
            {liveWaves.map((w) => (
              <div
                key={w.rideId}
                className="rounded-xl border border-border bg-card px-3.5 py-2.5 flex items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <p className="text-xs font-black text-foreground">
                    Order #{w.orderCode || w.orderId || w.rideId}
                  </p>
                  <p className="text-[11px] font-semibold text-muted-foreground truncate">
                    {w.tierLabel} • Dispatched {w.dispatchedAt}
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="rounded-lg border border-primary/35 bg-background px-2 py-1 text-[10px] font-black text-primary">
                    Wave {w.currentWave}
                  </span>
                  <span className="text-xs font-bold tabular-nums text-foreground">
                    {w.waveCaptainsCount} Captains
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </PanelCard>
    </div>
  );
}

