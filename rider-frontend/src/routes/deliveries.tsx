import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { GoToPickupHUD, type ActiveOrderData } from "../components/dashboard/GoToPickupHUD";
import { CaptainSidebarDrawer } from "../components/layout/CaptainSidebarDrawer";
import { useRiderContext } from "../context/RiderContext";
import { requireRiderAuth } from "../lib/auth-guard";
import { safeStorage } from "../lib/safe-storage";
import { ScreenErrorBoundary } from "../components/common/ScreenErrorBoundary";

export const Route = createFileRoute("/deliveries")({
  beforeLoad: () => {
    requireRiderAuth();
  },
  head: () => ({
    meta: [
      { title: "Active Delivery — QuickPress Captain" },
      {
        name: "description",
        content: "QuickPress Captain Active Pickup & Drop Navigation",
      },
    ],
  }),
  component: () => (
    <ScreenErrorBoundary fallbackTitle="Active Delivery Navigation Temporarily Unavailable">
      <CaptainActiveDeliveryRoute />
    </ScreenErrorBoundary>
  ),
});

function CaptainActiveDeliveryRoute() {
  const navigate = useNavigate();
  const { session } = useRiderContext();
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);

  const [activeOrder, setActiveOrder] = useState<ActiveOrderData | null>(() => {
    return safeStorage.getObject<ActiveOrderData>("qp_active_rider_order", null);
  });

  useEffect(() => {
    if (!activeOrder) {
      navigate({ to: "/orders" });
    }
  }, [activeOrder, navigate]);

  const handleTripEnd = () => {
    try {
      localStorage.removeItem("qp_active_rider_order");
      const nextTab = localStorage.getItem("qp_open_tab_once");
      if (nextTab === "waiting") {
        localStorage.removeItem("qp_open_tab_once");
        navigate({ to: "/orders", search: { tab: "waiting" } as any });
        return;
      }
    } catch {}
    navigate({ to: "/dashboard" });
  };

  if (!activeOrder) {
    return null;
  }

  return (
    <>
      <CaptainSidebarDrawer
        isOpen={isDrawerOpen}
        onClose={() => setIsDrawerOpen(false)}
        captainName={session?.fullName || "Captain"}
        captainId={session?.riderId || ""}
        rating={4.94}
      />
      <GoToPickupHUD
        order={activeOrder}
        onOpenDrawer={() => setIsDrawerOpen(true)}
        onTripCompleted={handleTripEnd}
        onCancelTrip={handleTripEnd}
        onBackToTrips={() => navigate({ to: "/orders", search: { tab: "waiting" } as any })}
      />
    </>
  );
}
