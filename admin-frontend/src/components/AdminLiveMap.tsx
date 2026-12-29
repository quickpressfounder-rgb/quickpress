/**
 * Live Fleet & Order GPS Telemetry — 100% Google Maps Platform JS SDK
 *
 * Real-time GPS operations tracking:
 * - Online & on-delivery riders with custom Blinkit scooter puck, speed & vehicle plate
 * - Partner laundry store hubs with operational badges
 * - In-transit order routes (Hub -> Rider -> Customer Drop)
 * - Blinkit daylight Google Map style + Satellite Hybrid mode + Spiderfier disambiguation
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  BatteryCharging,
  Bike,
  ExternalLink,
  Gauge,
  Layers,
  MapPin,
  Navigation,
  Package,
  Radio,
  RefreshCw,
  Store,
} from "lucide-react";

import { fetchLiveMap, fetchRiderLiveLocation } from "@/api/core/maps-api";
import { fetchOrders, type AdminOrder } from "@/api/orders";
import { fetchPartners } from "@/api/partners";
import { fetchRiders } from "@/api/riders";
import { onRealtimeEvent } from "@/api/core/socket-client";
import {
  createCaptainPuckElement,
  createGoogleHtmlMarker,
  createQuickPressGoogleMap,
  escapeHtml,
  type GoogleHtmlMarkerHandle,
  type GoogleMapController,
} from "@/lib/google-maps-engine";
import { subscribeGoogleMapsAuthError } from "@/shared/lib/google-maps-loader";
import { Button } from "@/shared/ui/button";

// Kasganj Default Center (re-centers automatically onto live units when present)
const KASGANJ_CENTER = { lat: 27.8083, lng: 78.6473 };

export type TelemetryUnit = {
  id: string;
  type: "rider" | "partner" | "order";
  name: string;
  lat: number;
  lng: number;
  status: string;
  phone?: string;
  vehicle?: string;
  plate?: string;
  speed?: string;
  battery?: number;
  orderId?: string;
  address?: string;
  lastUpdated?: string;
  riderId?: string;
};

function createTelemetryMarkerEl(unit: TelemetryUnit): HTMLElement {
  const el = document.createElement("div");
  if (unit.type === "rider") {
    el.innerHTML = `
      <div class="relative flex flex-col items-center cursor-pointer group">
        <div class="relative flex items-center justify-center">
          <div class="qp-radar-ring absolute -inset-1.5 rounded-full bg-emerald-500/35"></div>
          <div class="size-9 rounded-full bg-[#05AC5F] border-2 border-white text-white flex items-center justify-center shadow-lg transition-transform group-hover:scale-110">
            <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><circle cx="18.5" cy="17.5" r="3.5"/><circle cx="5.5" cy="17.5" r="3.5"/><circle cx="15" cy="5" r="1"/><path d="M12 17.5V14l-3-3 4-3 2 3h2"/></svg>
          </div>
        </div>
        <div style="margin-top:3px;background:#09090B;color:#FFFFFF;font-size:9.5px;font-weight:800;padding:2px 7px;border-radius:9999px;white-space:nowrap;border:1px solid rgba(255,255,255,0.2);box-shadow:0 3px 8px rgba(0,0,0,0.25);">
          ${escapeHtml(unit.name)} · ${escapeHtml(unit.speed || "Live")}
        </div>
      </div>
    `;
    return el;
  }

  if (unit.type === "partner") {
    el.innerHTML = `
      <div class="relative flex flex-col items-center cursor-pointer group">
        <div class="size-9 rounded-xl bg-indigo-700 border-2 border-white text-white flex items-center justify-center shadow-lg transition-transform group-hover:scale-110">
          <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m2 7 4.41-4.41A2 2 0 0 1 7.83 2h8.34a2 2 0 0 1 1.42.59L22 7"/><path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8"/><path d="M15 22v-4a2 2 0 0 0-2-2h-2a2 2 0 0 0-2 2v4"/><path d="M2 7h20"/></svg>
        </div>
        <div style="margin-top:3px;background:#1E1B4B;color:#E0E7FF;font-size:9.5px;font-weight:800;padding:2px 7px;border-radius:9999px;white-space:nowrap;border:1px solid #4338CA;box-shadow:0 3px 8px rgba(0,0,0,0.25);">
          ${escapeHtml(unit.name.replace("QuickPress", "QP"))}
        </div>
      </div>
    `;
    return el;
  }

  el.innerHTML = `
    <div class="relative flex flex-col items-center cursor-pointer group">
      <div class="size-8 rounded-full bg-amber-500 border-2 border-white text-zinc-950 flex items-center justify-center shadow-lg transition-transform group-hover:scale-110">
        <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m7.5 4.27 9 5.15"/><path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z"/><path d="m3.3 7 8.7 5 8.7-5"/><path d="M12 22V12"/></svg>
      </div>
      <div style="margin-top:3px;background:#D97706;color:#FFFFFF;font-size:9.5px;font-weight:800;padding:2px 6px;border-radius:9999px;white-space:nowrap;box-shadow:0 3px 8px rgba(0,0,0,0.25);">
        ${escapeHtml(unit.name)}
      </div>
    </div>
  `;
  return el;
}

export function AdminLiveMap({
  className = "h-[440px]",
  onSelectRider,
  onSelectOrder,
}: {
  className?: string;
  onSelectRider?: (riderId: string) => void;
  onSelectOrder?: (orderId: string) => void;
}) {
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const ctrlRef = useRef<GoogleMapController | null>(null);
  const markerHandlesRef = useRef<GoogleHtmlMarkerHandle[]>([]);

  const queryClient = useQueryClient();
  const [mapReady, setMapReady] = useState(false);
  const [mapError, setMapError] = useState<string | null>(null);
  const [filterType, setFilterType] = useState<"all" | "rider" | "partner" | "order">("all");
  const [selectedUnit, setSelectedUnit] = useState<TelemetryUnit | null>(null);
  const [tileMode, setTileMode] = useState<"street" | "satellite">("street");
  const [isRefreshing, setIsRefreshing] = useState(false);

  useEffect(() => {
    const unsubAuth = subscribeGoogleMapsAuthError((reason) => setMapError(reason));
    return unsubAuth;
  }, []);

  useEffect(() => {
    const unsubRider = onRealtimeEvent("rider.status_changed", () => {
      queryClient.invalidateQueries({ queryKey: ["admin", "maps", "live"] });
      queryClient.invalidateQueries({ queryKey: ["admin", "riders"] });
    });
    const unsubPartner = onRealtimeEvent("partner.status_changed", () => {
      queryClient.invalidateQueries({ queryKey: ["admin", "maps", "live"] });
      queryClient.invalidateQueries({ queryKey: ["admin", "partners"] });
    });
    const unsubLoc = onRealtimeEvent("location.updated", () => {
      queryClient.invalidateQueries({ queryKey: ["admin", "maps", "live"] });
    });
    return () => {
      unsubRider();
      unsubPartner();
      unsubLoc();
    };
  }, [queryClient]);

  const liveMap = useQuery({
    queryKey: ["admin", "maps", "live"],
    queryFn: fetchLiveMap,
    refetchInterval: 20000,
  });

  const ridersQuery = useQuery({
    queryKey: ["admin", "riders"],
    queryFn: fetchRiders,
    refetchInterval: 30000,
  });

  const partnersQuery = useQuery({
    queryKey: ["admin", "partners"],
    queryFn: () => fetchPartners(1, 50),
    refetchInterval: 60000,
  });

  const ordersQuery = useQuery({
    queryKey: ["admin", "orders"],
    queryFn: fetchOrders,
    refetchInterval: 30000,
  });

  const telemetryUnits: TelemetryUnit[] = useMemo(() => {
    const units: TelemetryUnit[] = [];

    const allRiders = ridersQuery.data || [];
    const liveFixes = liveMap.data?.riders || [];

    allRiders.forEach((r) => {
      const fix = liveFixes.find(
        (f) => f.id === r.id || f.label.toLowerCase() === r.name.toLowerCase(),
      );
      const lat = fix?.latitude ?? (r as any).latitude ?? (r as any).lat;
      const lng = fix?.longitude ?? (r as any).longitude ?? (r as any).lng;
      if (typeof lat !== "number" || typeof lng !== "number") return;

      const speedVal = fix?.speedKmph ?? (fix as { speed?: number } | undefined)?.speed;
      units.push({
        id: r.id,
        type: "rider",
        name: r.name,
        lat,
        lng,
        status: r.live === "On delivery" ? "On Delivery" : "Online & Available",
        phone: r.phone,
        vehicle: r.vehicle || "Motorbike",
        plate: r.plate && r.plate !== "—" ? r.plate : "PENDING-KYC",
        speed: speedVal ? `${speedVal} km/h` : r.live === "On delivery" ? "In Motion" : "0 km/h (Standby)",
        battery: (fix as any)?.battery,
        address: [r.zone, r.city].filter(Boolean).join(", "),
        lastUpdated: fix?.updatedAt ? new Date(fix.updatedAt).toLocaleTimeString() : "Live",
        riderId: r.id,
        orderId: (r as any).currentOrderId,
      });
    });

    const partners = partnersQuery.data || [];
    partners.forEach((p) => {
      const lat = (p as any).location?.latitude ?? (p as any).latitude ?? (p as any).lat;
      const lng = (p as any).location?.longitude ?? (p as any).longitude ?? (p as any).lng;
      if (typeof lat !== "number" || typeof lng !== "number") return;

      units.push({
        id: p.id,
        type: "partner",
        name: p.businessName || p.ownerName,
        lat,
        lng,
        status: String(p.status).toLowerCase() === "active" ? "Operational · Accepting Orders" : p.status || "Store Hub",
        phone: p.phone,
        address: [p.address, p.zone, p.city].filter(Boolean).join(", "),
        lastUpdated: "Active Hub",
      });
    });

    const orders: AdminOrder[] = Array.isArray(ordersQuery.data) ? ordersQuery.data : [];
    const activeInTransit = orders.filter((o: AdminOrder) =>
      ["picked up", "processing", "out for delivery", "delivery assigned"].includes(o.status?.toLowerCase() || ""),
    );

    activeInTransit.forEach((o: AdminOrder) => {
      const lat = (o as any).address?.latitude ?? (o as any).deliveryAddress?.latitude ?? (o as any).latitude;
      const lng = (o as any).address?.longitude ?? (o as any).deliveryAddress?.longitude ?? (o as any).longitude;
      if (typeof lat !== "number" || typeof lng !== "number") return;

      units.push({
        id: o.id,
        type: "order",
        name: `Order #${o.id.slice(-6).toUpperCase()}`,
        lat,
        lng,
        status: o.status || "Out for Delivery",
        orderId: o.id,
        address: (o as any).address?.line || o.city || "",
        speed: (o as any).eta ? `ETA: ${(o as any).eta}` : "In Transit",
        lastUpdated: "Live Order Delivery",
      });
    });

    return units;
  }, [ridersQuery.data, liveMap.data, partnersQuery.data, ordersQuery.data]);

  const ridersCount = telemetryUnits.filter((u) => u.type === "rider").length;
  const hubsCount = telemetryUnits.filter((u) => u.type === "partner").length;
  const ordersCount = telemetryUnits.filter((u) => u.type === "order").length;

  const displayedUnits = useMemo(() => {
    if (filterType === "all") return telemetryUnits;
    return telemetryUnits.filter((u) => u.type === filterType);
  }, [telemetryUnits, filterType]);

  // Initialize Google Map
  useEffect(() => {
    let active = true;
    if (typeof window === "undefined" || !mapContainerRef.current) return;

    void createQuickPressGoogleMap(mapContainerRef.current, {
      center: KASGANJ_CENTER,
      zoom: 14,
      layer: tileMode === "satellite" ? "satellite" : "roadmap",
      zoomControl: true,
    })
      .then((ctrl) => {
        if (!active) {
          ctrl.destroy();
          return;
        }
        ctrlRef.current = ctrl;
        setMapReady(true);
      })
      .catch((err: unknown) => {
        if (active) {
          setMapError(err instanceof Error ? err.message : "Google Maps unavailable.");
        }
      });

    return () => {
      active = false;
      markerHandlesRef.current.forEach((h) => h.remove());
      markerHandlesRef.current = [];
      ctrlRef.current?.destroy();
      ctrlRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    ctrlRef.current?.setLayer(tileMode === "satellite" ? "satellite" : "roadmap");
  }, [tileMode]);

  // Update markers & active delivery corridor on Google Map
  useEffect(() => {
    const ctrl = ctrlRef.current;
    if (!mapReady || !ctrl) return;
    const { map, gm } = ctrl;

    markerHandlesRef.current.forEach((h) => h.remove());
    markerHandlesRef.current = [];

    const coordOccurrences = new Map<string, number>();

    displayedUnits.forEach((unit) => {
      const coordKey = `${unit.lat.toFixed(4)}_${unit.lng.toFixed(4)}`;
      const indexAtCoord = coordOccurrences.get(coordKey) || 0;
      coordOccurrences.set(coordKey, indexAtCoord + 1);

      let renderLat = unit.lat;
      let renderLng = unit.lng;
      if (indexAtCoord > 0) {
        const angle = indexAtCoord * (Math.PI / 3);
        const radius = 0.00028 * Math.ceil(indexAtCoord / 6);
        renderLat += radius * Math.cos(angle);
        renderLng += radius * 1.2 * Math.sin(angle);
      }

      const handle = createGoogleHtmlMarker({
        map,
        gm,
        position: { lat: renderLat, lng: renderLng },
        element: createTelemetryMarkerEl(unit),
        anchor: "center",
        zIndex: unit.type === "rider" ? 120 : unit.type === "order" ? 105 : 95,
        onClick: () => {
          setSelectedUnit(unit);
          map.panTo({ lat: renderLat, lng: renderLng });
        },
      });
      markerHandlesRef.current.push(handle);
    });

    const riderUnit = displayedUnits.find(
      (u) => u.type === "rider" && u.status.includes("Delivery"),
    );
    const orderUnit = displayedUnits.find((u) => u.type === "order");
    const hubUnit = displayedUnits.find((u) => u.type === "partner");

    if (riderUnit && orderUnit && hubUnit) {
      ctrl.setRoutes({
        coords: [
          [hubUnit.lat, hubUnit.lng],
          [riderUnit.lat, riderUnit.lng],
          [orderUnit.lat, orderUnit.lng],
        ],
        lineColor: "#05AC5F",
        casingColor: "#FFFFFF",
        showDirectionArrows: true,
      });
    } else {
      ctrl.clearRoutes();
    }
  }, [mapReady, displayedUnits]);

  const handleRecenter = () => {
    const ctrl = ctrlRef.current;
    if (!ctrl) return;
    if (displayedUnits.length > 0) {
      ctrl.fitLatLngBounds(
        displayedUnits.map((u) => ({ lat: u.lat, lng: u.lng })),
        56
      );
    } else {
      ctrl.map.panTo(KASGANJ_CENTER);
      ctrl.map.setZoom(14);
    }
    setSelectedUnit(null);
  };

  const handleManualRefresh = async () => {
    setIsRefreshing(true);
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["admin", "maps", "live"] }),
      queryClient.invalidateQueries({ queryKey: ["admin", "riders"] }),
      queryClient.invalidateQueries({ queryKey: ["admin", "orders"] }),
    ]);
    setTimeout(() => setIsRefreshing(false), 500);
  };

  return (
    <div className="space-y-3">
      {/* 1. TELEMETRY HUD & CONTROL BAR */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-zinc-200/90 bg-white p-3.5 text-zinc-950 shadow-2xs">
        <div className="flex items-center gap-2.5">
          <span className="relative flex size-3">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75"></span>
            <span className="relative inline-flex size-3 rounded-full bg-emerald-600"></span>
          </span>
          <div>
            <div className="flex items-center gap-2">
              <span className="font-mono text-xs font-black tracking-wider uppercase text-emerald-700">
                GOOGLE MAPS FLEET TELEMETRY
              </span>
              <span className="rounded-md bg-emerald-50 px-1.5 py-0.2 text-[10px] font-bold text-emerald-800 border border-emerald-200">
                ALL INDIA FLEET GRID
              </span>
            </div>
            <p className="text-[11px] text-zinc-500">
              Google Maps Platform · Socket Sync · High Precision Telemetry
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 text-xs">
          <div className="flex items-center gap-1.5 rounded-xl bg-zinc-50 px-2.5 py-1.5 border border-zinc-200">
            <Bike className="size-3.5 text-emerald-600" />
            <span className="text-zinc-600 font-medium">Fleet:</span>
            <strong className="text-zinc-950 font-black">{ridersCount} Online</strong>
          </div>

          <div className="flex items-center gap-1.5 rounded-xl bg-zinc-50 px-2.5 py-1.5 border border-zinc-200">
            <Store className="size-3.5 text-indigo-600" />
            <span className="text-zinc-600 font-medium">Hubs:</span>
            <strong className="text-zinc-950 font-black">{hubsCount} Active</strong>
          </div>

          <div className="flex items-center gap-1.5 rounded-xl bg-zinc-50 px-2.5 py-1.5 border border-zinc-200">
            <Package className="size-3.5 text-amber-600" />
            <span className="text-zinc-600 font-medium">Transit:</span>
            <strong className="text-zinc-950 font-black">{ordersCount} In-Flight</strong>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <Button
            size="sm"
            variant="outline"
            className="h-8 rounded-xl border-zinc-200 bg-white text-xs font-bold text-zinc-800 hover:bg-zinc-50 shadow-2xs"
            onClick={() => setTileMode((m) => (m === "street" ? "satellite" : "street"))}
          >
            <Layers className="size-3.5 mr-1 text-sky-600" />
            {tileMode === "street" ? "Satellite" : "Street"}
          </Button>

          <Button
            size="sm"
            variant="outline"
            className="h-8 rounded-xl border-zinc-200 bg-white text-xs font-bold text-zinc-800 hover:bg-zinc-50 shadow-2xs"
            onClick={handleRecenter}
          >
            <Navigation className="size-3.5 mr-1 text-emerald-600" />
            Center
          </Button>

          <Button
            size="sm"
            variant="outline"
            disabled={isRefreshing}
            className="h-8 rounded-xl border-zinc-700 bg-zinc-800 text-xs font-bold text-zinc-200 hover:bg-zinc-700"
            onClick={handleManualRefresh}
          >
            <RefreshCw className={`size-3.5 mr-1 ${isRefreshing ? "animate-spin" : ""}`} />
            Ping
          </Button>
        </div>
      </div>

      {/* 2. FILTER PILLS BAR */}
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-1.5 flex-wrap">
          <button
            onClick={() => setFilterType("all")}
            className={`rounded-xl px-3 py-1.5 text-xs font-bold transition-colors ${
              filterType === "all"
                ? "bg-primary text-primary-foreground shadow-xs"
                : "bg-muted text-muted-foreground hover:bg-accent"
            }`}
          >
            All Units ({telemetryUnits.length})
          </button>
          <button
            onClick={() => setFilterType("rider")}
            className={`flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold transition-colors ${
              filterType === "rider"
                ? "bg-emerald-700 text-white shadow-xs"
                : "bg-zinc-100 text-zinc-600 hover:bg-zinc-200"
            }`}
          >
            <Bike className="size-3.5 text-emerald-500" />
            Riders on Duty ({ridersCount})
          </button>
          <button
            onClick={() => setFilterType("partner")}
            className={`flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold transition-colors ${
              filterType === "partner"
                ? "bg-indigo-700 text-white shadow-xs"
                : "bg-zinc-100 text-zinc-600 hover:bg-zinc-200"
            }`}
          >
            <Store className="size-3.5 text-indigo-500" />
            Partner Hubs ({hubsCount})
          </button>
          <button
            onClick={() => setFilterType("order")}
            className={`flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold transition-colors ${
              filterType === "order"
                ? "bg-amber-600 text-white shadow-xs"
                : "bg-zinc-100 text-zinc-600 hover:bg-zinc-200"
            }`}
          >
            <Package className="size-3.5 text-amber-500" />
            Live In-Transit ({ordersCount})
          </button>
        </div>

        <span className="text-[11px] font-semibold text-zinc-500 flex items-center gap-1">
          <Radio className="size-3 text-emerald-500 animate-pulse" />
          Click any unit pin on Google Maps to inspect live telemetry
        </span>
      </div>

      {/* 3. INTERACTIVE GOOGLE MAP CONTAINER */}
      <div className="relative overflow-hidden rounded-2xl border border-zinc-200 shadow-inner bg-[#F6F8FA]">
        {mapError ? (
          <div className={`flex w-full items-center justify-center bg-rose-50 px-4 text-center text-xs font-semibold text-rose-700 ${className}`}>
            {mapError}
          </div>
        ) : (
          <div ref={mapContainerRef} className={`w-full ${className} z-0`} />
        )}

        {selectedUnit && (
          <div className="absolute bottom-4 left-4 z-50 max-w-sm rounded-2xl border border-zinc-200/90 bg-white/95 p-4 shadow-xl backdrop-blur-md">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div
                  className={`flex size-10 items-center justify-center rounded-xl font-bold shadow-xs ${
                    selectedUnit.type === "rider"
                      ? "bg-emerald-600 text-white"
                      : selectedUnit.type === "partner"
                        ? "bg-indigo-600 text-white"
                        : "bg-amber-500 text-zinc-950"
                  }`}
                >
                  {selectedUnit.type === "rider" ? (
                    <Bike className="size-5" />
                  ) : selectedUnit.type === "partner" ? (
                    <Store className="size-5" />
                  ) : (
                    <Package className="size-5" />
                  )}
                </div>
                <div>
                  <h4 className="text-xs font-black text-zinc-900">{selectedUnit.name}</h4>
                  <span
                    className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                      selectedUnit.type === "rider"
                        ? "bg-emerald-100 text-emerald-800"
                        : selectedUnit.type === "partner"
                          ? "bg-indigo-100 text-indigo-800"
                          : "bg-amber-100 text-amber-800"
                    }`}
                  >
                    {selectedUnit.status}
                  </span>
                </div>
              </div>

              <button
                onClick={() => setSelectedUnit(null)}
                className="rounded-lg p-1 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700"
              >
                ✕
              </button>
            </div>

            <div className="mt-3 grid grid-cols-2 gap-2 rounded-xl bg-zinc-50 p-2.5 text-xs">
              <div>
                <p className="text-[10px] font-bold uppercase text-zinc-400">GPS Coordinates</p>
                <p className="font-mono font-bold text-zinc-900">
                  {selectedUnit.lat.toFixed(4)}° N, {selectedUnit.lng.toFixed(4)}° E
                </p>
              </div>

              {selectedUnit.speed && (
                <div>
                  <p className="text-[10px] font-bold uppercase text-zinc-400">Current Velocity</p>
                  <p className="font-bold text-emerald-700 flex items-center gap-1">
                    <Gauge className="size-3 text-emerald-600" />
                    {selectedUnit.speed}
                  </p>
                </div>
              )}

              {selectedUnit.battery !== undefined && (
                <div>
                  <p className="text-[10px] font-bold uppercase text-zinc-400">Device Battery</p>
                  <p className="font-bold text-sky-700 flex items-center gap-1">
                    <BatteryCharging className="size-3 text-sky-600" />
                    {selectedUnit.battery}% 4G VoLTE
                  </p>
                </div>
              )}

              {selectedUnit.plate && (
                <div>
                  <p className="text-[9px] font-bold uppercase text-zinc-400">License Plate</p>
                  <span className="font-mono font-black text-zinc-900 bg-amber-100 px-1.5 py-0.5 rounded border border-amber-300">
                    {selectedUnit.plate}
                  </span>
                </div>
              )}
            </div>

            {selectedUnit.address && (
              <p className="mt-2 text-[11px] text-zinc-500 flex items-center gap-1">
                <MapPin className="size-3 text-rose-500 shrink-0" />
                <span>{selectedUnit.address}</span>
              </p>
            )}

            {selectedUnit.type === "rider" && onSelectRider && selectedUnit.riderId && (
              <Button
                size="sm"
                className="mt-3 w-full rounded-xl bg-primary hover:bg-primary/90 text-primary-foreground text-xs font-bold h-8"
                onClick={() => onSelectRider(selectedUnit.riderId!)}
              >
                <ExternalLink className="size-3 mr-1.5" />
                Open Rider 360° Profile
              </Button>
            )}

            {selectedUnit.type === "order" && onSelectOrder && selectedUnit.orderId && (
              <Button
                size="sm"
                className="mt-3 w-full rounded-xl bg-amber-500 hover:bg-amber-600 text-zinc-950 text-xs font-bold h-8"
                onClick={() => onSelectOrder(selectedUnit.orderId!)}
              >
                <ExternalLink className="size-3 mr-1.5" />
                Inspect Order Details
              </Button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

/** Single-rider live Google Maps fix, used inside the Rider 360° drawer. */
export function AdminRiderLiveLocation({ riderId }: { riderId: string }) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const ctrlRef = useRef<GoogleMapController | null>(null);
  const markerRef = useRef<GoogleHtmlMarkerHandle | null>(null);
  const circleRef = useRef<any>(null);
  const [mapReady, setMapReady] = useState(false);
  const [mapError, setMapError] = useState<string | null>(null);

  const fixQuery = useQuery({
    queryKey: ["admin", "maps", "live", riderId],
    queryFn: () => fetchRiderLiveLocation(riderId),
    refetchInterval: 10000,
  });

  const liveMapQuery = useQuery({
    queryKey: ["admin", "maps", "live"],
    queryFn: fetchLiveMap,
    refetchInterval: 10000,
  });

  const point = useMemo(() => {
    if (fixQuery.data) return fixQuery.data;
    const fromMap = liveMapQuery.data?.riders.find((r) => r.id === riderId);
    if (fromMap) return fromMap;
    return null;
  }, [fixQuery.data, liveMapQuery.data, riderId]);

  useEffect(() => {
    const unsub = subscribeGoogleMapsAuthError((reason) => setMapError(reason));
    return unsub;
  }, []);

  useEffect(() => {
    let active = true;
    if (typeof window === "undefined" || !containerRef.current) return;

    const initialPos = point
      ? { lat: point.latitude, lng: point.longitude }
      : KASGANJ_CENTER;

    void createQuickPressGoogleMap(containerRef.current, {
      center: initialPos,
      zoom: 15.5,
      layer: "roadmap",
    })
      .then((ctrl) => {
        if (!active) {
          ctrl.destroy();
          return;
        }
        ctrlRef.current = ctrl;
        setMapReady(true);
      })
      .catch((err: unknown) => {
        if (active) {
          setMapError(err instanceof Error ? err.message : "Google Maps unavailable.");
        }
      });

    return () => {
      active = false;
      markerRef.current?.remove();
      markerRef.current = null;
      circleRef.current?.setMap(null);
      circleRef.current = null;
      ctrlRef.current?.destroy();
      ctrlRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const ctrl = ctrlRef.current;
    if (!mapReady || !ctrl || !point) return;
    const { map, gm } = ctrl;
    const pos = { lat: point.latitude, lng: point.longitude };

    if (!markerRef.current) {
      markerRef.current = createGoogleHtmlMarker({
        map,
        gm,
        position: pos,
        element: createCaptainPuckElement("online", "scooter"),
        anchor: "center",
        rotation: point.heading ?? 0,
        zIndex: 120,
      });
    } else {
      markerRef.current.setPosition(pos, point.heading ?? undefined);
    }

    if (!circleRef.current) {
      circleRef.current = new gm.maps.Circle({
        map,
        center: pos,
        radius: 40,
        strokeColor: "#05AC5F",
        strokeOpacity: 0.7,
        strokeWeight: 1.5,
        fillColor: "#05AC5F",
        fillOpacity: 0.14,
      });
    } else {
      circleRef.current.setCenter(pos);
    }

    map.panTo(pos);
  }, [mapReady, point]);

  const speedLabel =
    typeof point?.speedKmph === "number"
      ? `${Math.round(point.speedKmph)} km/h`
      : "Live GPS";

  return (
    <div className="space-y-3">
      <div className="relative overflow-hidden rounded-2xl border border-zinc-200 bg-[#F6F8FA] shadow-inner">
        {mapError ? (
          <div className="flex h-60 w-full items-center justify-center bg-rose-50 px-4 text-center text-xs font-semibold text-rose-700">
            {mapError}
          </div>
        ) : (
          <div ref={containerRef} className="h-60 w-full" />
        )}
        <div className="absolute top-2 right-2 z-20 rounded-full bg-white/95 px-2.5 py-1 text-[10px] font-bold text-emerald-800 shadow-xs flex items-center gap-1 border border-emerald-200">
          <span className="size-2 rounded-full bg-emerald-500 animate-pulse" />
          {point ? "Google Maps Live GPS" : "Awaiting GPS Fix"}
        </div>
      </div>

      <div className="grid grid-cols-3 gap-2 text-center text-xs">
        <div className="rounded-xl border border-zinc-100 bg-zinc-50 p-2">
          <p className="text-[10px] font-bold uppercase text-zinc-400">Coordinates</p>
          <p className="font-mono font-bold text-zinc-800">
            {point ? `${point.latitude.toFixed(4)}, ${point.longitude.toFixed(4)}` : "—"}
          </p>
        </div>
        <div className="rounded-xl border border-zinc-100 bg-zinc-50 p-2">
          <p className="text-[10px] font-bold uppercase text-zinc-400">Velocity</p>
          <p className="font-bold text-emerald-700">{speedLabel}</p>
        </div>
        <div className="rounded-xl border border-zinc-100 bg-zinc-50 p-2">
          <p className="text-[10px] font-bold uppercase text-zinc-400">Heading</p>
          <p className="font-bold text-sky-700">
            {typeof point?.heading === "number" ? `${Math.round(point.heading)}°` : "—"}
          </p>
        </div>
      </div>
    </div>
  );
}
