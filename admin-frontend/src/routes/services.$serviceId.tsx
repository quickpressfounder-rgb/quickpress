import { useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, RefreshCw } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/shared/ui/button";
import { AdminShell } from "../components/AdminShell";
import { fetchService360, syncMasterServiceToPartners } from "../api/services";
import { adminHead } from "../lib/head";
import { requireAdminSession } from "../lib/require-admin-session";
import { Service360Workspace } from "./-service-360-workspace";
import { DeleteCascadeConfirmDialog } from "./-service-dialogs";

export const Route = createFileRoute("/services/$serviceId")({
  beforeLoad: requireAdminSession,
  head: () =>
    adminHead(
      "Service 360° Analytics",
      "Full category service performance, partner store rate cards, order funnel, and sync verification."
    ),
  component: ServiceDetailPage,
});

function ServiceDetailPage() {
  const { serviceId } = Route.useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);

  const detailQuery = useQuery({
    queryKey: ["admin", "services", "360", serviceId],
    queryFn: () => fetchService360(serviceId),
  });

  const syncMutation = useMutation({
    mutationFn: (overridePrice: boolean) => syncMasterServiceToPartners(serviceId, overridePrice),
    onSuccess: (res) => {
      toast.success(`Synced to stores: ${res.created} added, ${res.updated} updated.`);
      queryClient.invalidateQueries({ queryKey: ["admin", "services"] });
    },
    onError: () => toast.error("Failed to sync service to partner stores."),
  });

  const service = detailQuery.data;

  return (
    <AdminShell
      title={service ? service.name : "Service 360° Detail"}
      subtitle={
        service
          ? `${service.category} · ${service.priceSpread && service.priceSpread.min > 0 ? `Store Rates ₹${service.priceSpread.min}–₹${service.priceSpread.max}/${service.unit}` : `Partner-Defined Rates`} · Live Funnel & Rate Card Controls`
          : "Loading real-time service telemetry..."
      }
      actions={
        <div className="flex items-center gap-2">
          <Button
            size="sm"
            variant="outline"
            onClick={() => navigate({ to: "/services" })}
            className="h-8 rounded-xl border-zinc-200 bg-white text-xs font-bold text-zinc-900 hover:bg-zinc-50"
          >
            <ArrowLeft className="size-3.5 mr-1.5" />
            All Services
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={() => detailQuery.refetch()}
            disabled={detailQuery.isRefetching}
            className="h-8 rounded-xl border-zinc-200 bg-white text-xs font-bold text-zinc-900 hover:bg-zinc-50"
          >
            <RefreshCw className={`size-3.5 mr-1.5 ${detailQuery.isRefetching ? "animate-spin" : ""}`} />
            Refresh
          </Button>
        </div>
      }
    >
      <div className="space-y-4">
        <nav className="flex items-center gap-1.5 text-xs font-bold text-zinc-500">
          <Link to="/services" className="hover:text-zinc-900">
            Services
          </Link>
          <span>/</span>
          <span>{service?.category || "Catalog"}</span>
          <span>/</span>
          <span className="text-zinc-900">{service?.name || serviceId}</span>
        </nav>

        {detailQuery.isLoading ? (
          <div className="h-64 rounded-2xl border border-zinc-200 bg-white animate-pulse" />
        ) : detailQuery.isError || !service ? (
          <div className="rounded-2xl border border-rose-200 bg-rose-50 p-8 text-center space-y-3">
            <p className="text-sm font-black text-rose-900">Service not found or was deleted everywhere.</p>
            <Button
              size="sm"
              variant="outline"
              onClick={() => navigate({ to: "/services" })}
              className="rounded-xl border-zinc-200 bg-white text-xs font-bold text-zinc-900"
            >
              Return to Master Services
            </Button>
          </div>
        ) : (
          <Service360Workspace
            service={service}
            fullPage
            onSync={(override) => syncMutation.mutate(override)}
            onRequestDelete={() => setConfirmDeleteOpen(true)}
          />
        )}
      </div>

      <DeleteCascadeConfirmDialog
        service={confirmDeleteOpen && service ? service : null}
        onClose={() => setConfirmDeleteOpen(false)}
        onDeleted={() => navigate({ to: "/services" })}
      />
    </AdminShell>
  );
}

