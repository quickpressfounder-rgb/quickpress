import { useEffect } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Download, RefreshCw } from "lucide-react";

import { AdminShell } from "../components/AdminShell";
import { Rider360Workspace } from "../components/riders/Rider360Workspace";
import { fetchRider360 } from "../api/riders";
import { onRealtimeEvent } from "../api/core/socket-client";
import { exportCsvData } from "../lib/crm-pdf-export";
import { adminHead } from "../lib/head";
import { requireAdminSession } from "../lib/require-admin-session";
import { formatRiderFleetType } from "../lib/riders-kpis";

export const Route = createFileRoute("/riders/$riderId")({
  beforeLoad: requireAdminSession,
  head: () =>
    adminHead(
      "Rider 360° Operations Console",
      "Full Rider 360° telemetry, KYC documents, Today vs Lifetime earnings, Trip Ledger, COD Vault & global controls."
    ),
  component: Rider360DetailPage,
});

function Rider360DetailPage() {
  const { riderId } = Route.useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const detailQuery = useQuery({
    queryKey: ["admin", "riders", "360", riderId],
    queryFn: () => fetchRider360(riderId),
    staleTime: 15000,
  });

  useEffect(() => {
    let t: ReturnType<typeof setTimeout> | null = null;
    const refresh = () => {
      if (t) clearTimeout(t);
      t = setTimeout(() => {
        void queryClient.invalidateQueries({ queryKey: ["admin", "riders"] });
      }, 450);
    };
    const u1 = onRealtimeEvent("rider.status_changed", refresh);
    const u2 = onRealtimeEvent("rider.online", refresh);
    const u3 = onRealtimeEvent("rider.offline", refresh);
    const u4 = onRealtimeEvent("admin:request_updated", refresh);
    const u5 = onRealtimeEvent("order:updated", refresh);
    return () => {
      if (t) clearTimeout(t);
      u1();
      u2();
      u3();
      u4();
      u5();
    };
  }, [queryClient]);

  const data = detailQuery.data;
  const p = data?.profile;

  return (
    <AdminShell
      title={p ? `Rider 360° — ${p.name}` : `Rider 360° — #${riderId}`}
      subtitle={
        p
          ? `${formatRiderFleetType(p.riderType)} · ${p.city || "Kasganj"} · ${data.overview?.totalTrips || 0} trips · Rating ${Number(data.overview?.averageRating || 5).toFixed(1)}★`
          : "Loading Rider 360° telemetry, KYC & ledger..."
      }
      actions={
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void navigate({ to: "/riders" })}
            className="inline-flex items-center gap-1.5 h-8 rounded-lg border border-[#d5d7da] bg-white px-3 text-xs font-medium text-[#171717] hover:bg-[#fafafa] cursor-pointer"
          >
            <ArrowLeft className="size-3.5" />
            All Riders
          </button>
          <button
            type="button"
            onClick={() =>
              data &&
              exportCsvData(
                `rider_360_trips_${p?.id || riderId}`,
                (data.trips || []).map((t) => ({
                  OrderCode: t.orderCode,
                  Service: t.service,
                  PartnerStore: t.partner,
                  Customer: t.customer,
                  DistanceKm: t.distanceKm,
                  Earning: t.earning,
                  Status: t.status,
                  PlacedAt: t.placedAt,
                  DeliveredAt: t.deliveredAt,
                }))
              )
            }
            disabled={!data || (data.trips || []).length === 0}
            className="inline-flex items-center gap-1.5 h-8 rounded-lg border border-[#d5d7da] bg-white px-3 text-xs font-medium text-[#171717] hover:bg-[#fafafa] disabled:opacity-50 cursor-pointer"
          >
            <Download className="size-3.5" />
            Export Trips
          </button>
          <button
            type="button"
            onClick={() => void detailQuery.refetch()}
            disabled={detailQuery.isRefetching}
            className="inline-flex items-center gap-1.5 h-8 rounded-lg border border-[#d5d7da] bg-white px-3 text-xs font-medium text-[#171717] hover:bg-[#fafafa] cursor-pointer"
          >
            <RefreshCw className={`size-3.5 ${detailQuery.isRefetching ? "animate-spin" : ""}`} />
            Refresh
          </button>
        </div>
      }
    >
      <div className="space-y-4">
        <nav className="flex items-center gap-1.5 text-xs font-medium text-[#717680]">
          <Link to="/riders" className="hover:text-[#171717]">
            Riders Command
          </Link>
          <span>/</span>
          <span>{p ? formatRiderFleetType(p.riderType) : "Fleet"}</span>
          <span>/</span>
          <span className="text-[#171717] font-semibold">{p?.name || riderId}</span>
        </nav>

        {detailQuery.isLoading ? (
          <div className="h-72 rounded-lg border border-[#e5e5e5] bg-white animate-pulse" />
        ) : detailQuery.isError || !data ? (
          <div className="rounded-lg border border-[#eb4137]/30 bg-[#eb4137]/5 p-8 text-center space-y-3">
            <p className="text-sm font-semibold text-[#eb4137]">
              Rider profile not found or unavailable.
            </p>
            <p className="text-xs text-[#717680]">
              This rider record may have been removed or merged under a canonical Captain ID.
            </p>
            <button
              type="button"
              onClick={() => void navigate({ to: "/riders" })}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#171717] px-3 py-1.5 text-xs font-medium text-white cursor-pointer"
            >
              Back to Riders Command
            </button>
          </div>
        ) : (
          <Rider360Workspace
            riderId={riderId}
            data={data}
            onDeleted={() => void navigate({ to: "/riders" })}
          />
        )}
      </div>
    </AdminShell>
  );
}

