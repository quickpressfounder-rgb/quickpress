import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";

import { AdminShell } from "../components/AdminShell";
import { Order360View } from "../components/orders/Order360View";
import { fetchOrders } from "../api/orders";
import { fetchPartners } from "../api/partners";
import { fetchRiders } from "../api/riders";
import { adminRoutes } from "../navigation/admin-routes";
import { adminHead } from "../lib/head";
import { requireAdminSession } from "../lib/require-admin-session";

export const Route = createFileRoute("/orders/$orderId")({
  ssr: false,
  beforeLoad: () => requireAdminSession(),
  head: () =>
    adminHead(
      "Order 360° Profile",
      "Full lifecycle, real-time logistics, ledger & custody governance."
    ),
  component: Order360DetailPage,
});

function Order360DetailPage() {
  const { orderId } = Route.useParams();
  const navigate = useNavigate();

  const ordersQuery = useQuery({
    queryKey: ["admin", "orders"],
    queryFn: fetchOrders,
    staleTime: 30000,
  });

  const partnersQuery = useQuery({
    queryKey: ["admin", "partners"],
    queryFn: () => fetchPartners(1, 200),
    staleTime: 60000,
  });

  const ridersQuery = useQuery({
    queryKey: ["admin", "riders"],
    queryFn: fetchRiders,
    staleTime: 30000,
  });

  const clean = orderId.trim().toLowerCase();
  const matchedOrder = (ordersQuery.data || []).find(
    (o) =>
      String(o.id || "").toLowerCase() === clean ||
      String(o.code || "").toLowerCase() === clean
  );

  return (
    <AdminShell
      title={`Order #${orderId} — Order 360° Profile`}
      subtitle="Full lifecycle, real-time logistics, custody & financial reconciliation"
    >
      <Order360View
        orderId={orderId}
        initialOrder={matchedOrder}
        availablePartners={partnersQuery.data || []}
        availableRiders={ridersQuery.data || []}
        onBack={() => void navigate({ to: adminRoutes.orders })}
      />
    </AdminShell>
  );
}

