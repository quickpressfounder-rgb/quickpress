import { useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Download, RefreshCw } from "lucide-react";
import { toast } from "sonner";

import { AdminShell } from "../components/AdminShell";
import { fetchService360, syncMasterServiceToPartners } from "../api/services";
import { exportCsvData } from "../lib/crm-pdf-export";
import { adminHead } from "../lib/head";
import { requireAdminSession } from "../lib/require-admin-session";
import { Service360Workspace } from "./-service-360-workspace";
import { DeleteCascadeConfirmDialog } from "./-service-dialogs";

export const Route = createFileRoute("/services/$serviceId")({
  beforeLoad: requireAdminSession,
  head: () =>
    adminHead(
      "Service 360° Analytics",
      "Full service sales, unique buyers, top area pincodes, top captains & partner rate card controls."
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
      void queryClient.invalidateQueries({ queryKey: ["admin", "services"] });
    },
    onError: () => toast.error("Failed to sync service to partner stores."),
  });

  const service = detailQuery.data;

  return (
    <AdminShell
      title={service ? service.name : "Service 360° Detail"}
      subtitle={
        service
          ? `${service.category} · ${Number(service.unitsSold || 0).toLocaleString("en-IN")} units sold · ${service.uniqueCustomersCount || 0} buyers`
          : "Loading real-time service telemetry..."
      }
      actions={
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void navigate({ to: "/services" })}
            className="inline-flex items-center gap-1.5 h-8 rounded-lg border border-[#d5d7da] bg-white px-3 text-xs font-medium text-[#171717] hover:bg-[#fafafa] cursor-pointer"
          >
            <ArrowLeft className="size-3.5" />
            All Services
          </button>
          <button
            type="button"
            onClick={() => service && exportCsvData(`service_360_${service.id}`, service.recentOrders)}
            disabled={!service || service.recentOrders.length === 0}
            className="inline-flex items-center gap-1.5 h-8 rounded-lg border border-[#d5d7da] bg-white px-3 text-xs font-medium text-[#171717] hover:bg-[#fafafa] disabled:opacity-50 cursor-pointer"
          >
            <Download className="size-3.5" />
            Export Orders
          </button>
          <button
            type="button"
            onClick={() => detailQuery.refetch()}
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
          <Link to="/services" className="hover:text-[#171717]">
            Services Command
          </Link>
          <span>/</span>
          <span>{service?.category || "Catalog"}</span>
          <span>/</span>
          <span className="text-[#171717] font-semibold">{service?.name || serviceId}</span>
        </nav>

        {detailQuery.isLoading ? (
          <div className="h-64 rounded-lg border border-[#e5e5e5] bg-white animate-pulse" />
        ) : detailQuery.isError || !service ? (
          <div className="rounded-lg border border-[#eb4137]/30 bg-[#eb4137]/5 p-8 text-center space-y-3">
            <p className="text-sm font-semibold text-[#eb4137]">Service not found or was deleted everywhere.</p>
            <button
              type="button"
              onClick={() => void navigate({ to: "/services" })}
              className="inline-flex items-center h-8 rounded-lg border border-[#d5d7da] bg-white px-3 text-xs font-medium text-[#171717] cursor-pointer"
            >
              Return to Services Command
            </button>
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
        onDeleted={() => void navigate({ to: "/services" })}
      />
    </AdminShell>
  );
}
