import { useCallback, useEffect, useRef, useState } from "react";
import { Crosshair, ExternalLink, Layers, Moon, Navigation, Sun, ZoomIn, ZoomOut } from "lucide-react";
import { triggerHaptic } from "../../lib/captain-audio";
import { riderLocationEngine } from "../../lib/rider-location-service";
import { useLanguage } from "../../lib/i18n";
import { calculateBearing, fetchStreetRoute } from "../../lib/voice-navigation-engine";
import {
  createBlinkitMap,
  createCaptainPuckElement,
  createDestinationPinElement,
  createSurgeHotspotElement,
  lerpAngle,
  snapAndSplitPolyline,
  type MapLibreController,
  type RiderMapLayerType,
} from "../../lib/maplibre-engine";

export type MapCoordinate = {
  lat: number;
  lng: number;
  label?: string;
  sublabel?: string;
};

export type SurgeHotspot = {
  id: string;
  name: string;
  lat: number;
  lng: number;
  bonus: number;
  multiplier: string;
  label: string;
  radiusMeters?: number;
  color?: string;
  demandLevel?: string;
  tag?: string;
  description?: string;
  ordersWaiting?: number;
  ridersOnline?: number;
  distanceKm?: number;
  distanceMeters?: number;
  etaMinutes?: number;
  isCurrentRiderInside?: boolean;
};

export const KASGANJ_SURGE_HOTSPOTS: SurgeHotspot[] = [];

export type GoogleMapLayerType = RiderMapLayerType;

export type LiveDeliveryMapProps = {
  riderLocation?: MapCoordinate | null;
  destinationLocation?: MapCoordinate | null;
  storeLocation?: MapCoordinate | null;
  targetAddressName?: string;
  phase?: "pickup" | "delivery" | "online" | "idle";
  heightClassName?: string;
  showControls?: boolean;
  showSurgePins?: boolean;
  surgeHotspots?: SurgeHotspot[];
  isRapidoTheme?: boolean;
  onOpenNavigation?: () => void;
  onSurgeClick?: (surge: SurgeHotspot) => void;
  activeLayerOverride?: GoogleMapLayerType;
  onLayerChange?: (layer: GoogleMapLayerType) => void;
};

export function getDistanceKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Number((R * c).toFixed(1));
}

function escapeText(value: string): string {
  return value.replace(/[&<>"']/g, (ch) => {
    switch (ch) {
      case "&":
        return "&amp;";
      case "<":
        return "&lt;";
      case ">":
        return "&gt;";
      case '"':
        return "&quot;";
      default:
        return "&#39;";
    }
  });
}

export function LiveDeliveryMap({
  riderLocation,
  destinationLocation,
  storeLocation,
  targetAddressName,
  phase = "pickup",
  heightClassName = "h-72",
  showControls = true,
  showSurgePins = false,
  surgeHotspots,
  onOpenNavigation,
  onSurgeClick,
  activeLayerOverride,
  onLayerChange,
}: LiveDeliveryMapProps) {
  const { t } = useLanguage();
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const ctrlRef = useRef<MapLibreController | null>(null);
  const riderMarkerRef = useRef<any>(null);
  const destMarkerRef = useRef<any>(null);
  const storeMarkerRef = useRef<any>(null);
  const surgeMarkersRef = useRef<Record<string, any>>({});
  const prevRiderRef = useRef<{ lat: number; lng: number } | null>(null);
  const lastBearingRef = useRef<number>(0);
  const lastRouteCoordsRef = useRef<{ rLat: number; rLng: number; tLat: number; tLng: number } | null>(null);
  const fullRouteRef = useRef<[number, number][]>([]);
  const lastSegHintRef = useRef<number>(0);
  const routeStatsRef = useRef<{ totalKm: number; totalMins: number } | null>(null);
  const animatedPosRef = useRef<{ lat: number; lng: number } | null>(null);
  const animatedHeadingRef = useRef<number>(0);
  const animFrameRef = useRef<number | null>(null);
  const hasRouteDrawnRef = useRef<boolean>(false);
  const lastFittedPhaseRef = useRef<string | null>(null);
  const lastFittedPointsCountRef = useRef<number>(0);
  const hasCenteredInitialRef = useRef<boolean>(false);
  const hasRealRouteEtaRef = useRef<boolean>(false);

  const [mapReady, setMapReady] = useState(false);
  const [distanceKm, setDistanceKm] = useState<number | null>(null);
  const [etaMins, setEtaMins] = useState<number | null>(null);
  const [internalLayer, setInternalLayer] = useState<GoogleMapLayerType>("roadmap");

  const activeLayer = activeLayerOverride || internalLayer;
  const defaultCenter = riderLocation || destinationLocation || storeLocation || { lat: 27.813, lng: 78.647 };

  const animateRiderMarker = useCallback(
    (targetPos: { lat: number; lng: number }, targetHeading: number, durationMs = 680) => {
      const marker = riderMarkerRef.current;
      if (!marker) return;

      if (!animatedPosRef.current) {
        animatedPosRef.current = { ...targetPos };
        animatedHeadingRef.current = targetHeading;
        marker.setLngLat([targetPos.lng, targetPos.lat]);
        marker.setRotation(targetHeading);
        return;
      }

      if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current);
      const startPos = { ...animatedPosRef.current };
      const startHeading = animatedHeadingRef.current;
      const startTime = performance.now();

      const frame = (now: number) => {
        const progress = Math.min(1, (now - startTime) / durationMs);
        const ease = 1 - Math.pow(1 - progress, 3);
        const lat = startPos.lat + (targetPos.lat - startPos.lat) * ease;
        const lng = startPos.lng + (targetPos.lng - startPos.lng) * ease;
        const heading = lerpAngle(startHeading, targetHeading, ease);
        animatedPosRef.current = { lat, lng };
        animatedHeadingRef.current = heading;
        try {
          marker.setLngLat([lng, lat]);
          marker.setRotation(heading);
        } catch { }
        if (progress < 1) {
          animFrameRef.current = requestAnimationFrame(frame);
        } else {
          animFrameRef.current = null;
        }
      };

      animFrameRef.current = requestAnimationFrame(frame);
    },
    []
  );

  useEffect(() => {
    const dest = destinationLocation || storeLocation;
    if (riderLocation && dest) {
      if (!hasRealRouteEtaRef.current) {
        const dist = getDistanceKm(riderLocation.lat, riderLocation.lng, dest.lat, dest.lng);
        setDistanceKm(dist);
        setEtaMins(dist <= 0.05 ? 0 : Math.max(1, Math.round((dist / 24) * 60)));
      }
    } else {
      hasRealRouteEtaRef.current = false;
      setDistanceKm(null);
      setEtaMins(null);
    }
  }, [riderLocation, destinationLocation, storeLocation]);

  // Initialize MapLibre 3D Engine (zero WebView Google Maps JS errors)
  useEffect(() => {
    let isMounted = true;
    if (typeof window === "undefined" || !mapContainerRef.current) return;

    const initialCenter = riderLocation || destinationLocation || storeLocation || defaultCenter;
    void createBlinkitMap(mapContainerRef.current, {
      center: { lat: initialCenter.lat, lng: initialCenter.lng },
      zoom: phase === "pickup" || phase === "delivery" ? 16 : 15,
      pitch: phase === "pickup" || phase === "delivery" ? 35 : 0,
      layer: activeLayer,
    }).then((ctrl) => {
      if (!isMounted) {
        ctrl.destroy();
        return;
      }
      ctrlRef.current = ctrl;
      setMapReady(true);
    });

    return () => {
      isMounted = false;
      if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current);
      riderMarkerRef.current?.remove?.();
      riderMarkerRef.current = null;
      animatedPosRef.current = null;
      destMarkerRef.current?.remove?.();
      destMarkerRef.current = null;
      storeMarkerRef.current?.remove?.();
      storeMarkerRef.current = null;
      Object.values(surgeMarkersRef.current).forEach((m) => m?.remove?.());
      surgeMarkersRef.current = {};
      ctrlRef.current?.destroy();
      ctrlRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Update Map Layer
  useEffect(() => {
    ctrlRef.current?.setLayer(activeLayer);
  }, [activeLayer]);

  // Recenter cross-component event from Online View
  useEffect(() => {
    const handleRecenterEvent = () => {
      const ctrl = ctrlRef.current;
      if (ctrl && riderLocation?.lat && riderLocation?.lng) {
        ctrl.map.flyTo({
          center: [riderLocation.lng, riderLocation.lat],
          zoom: 16.5,
          pitch: 30,
          duration: 900,
        });
      }
    };
    window.addEventListener("qp:recenter_rider_map", handleRecenterEvent);
    return () => window.removeEventListener("qp:recenter_rider_map", handleRecenterEvent);
  }, [riderLocation?.lat, riderLocation?.lng]);

  // Update Markers, Surge Pins & Route Polyline
  useEffect(() => {
    const ctrl = ctrlRef.current;
    if (!mapReady || !ctrl) return;
    const { map, ml } = ctrl;
    let cancelled = false;

    void (async () => {
      const bounds = new (ml as any).LngLatBounds();
      let pointsCount = 0;

      // 1. Captain Directional Puck (moved smoothly below once snapped onto polyline)
      let rawRiderPos: { lat: number; lng: number } | null = null;
      if (riderLocation?.lat && riderLocation?.lng) {
        if (prevRiderRef.current) {
          const moved = getDistanceKm(prevRiderRef.current.lat, prevRiderRef.current.lng, riderLocation.lat, riderLocation.lng);
          if (moved >= 0.004) {
            lastBearingRef.current = calculateBearing(
              prevRiderRef.current.lat,
              prevRiderRef.current.lng,
              riderLocation.lat,
              riderLocation.lng
            );
            prevRiderRef.current = { lat: riderLocation.lat, lng: riderLocation.lng };
          }
        } else {
          prevRiderRef.current = { lat: riderLocation.lat, lng: riderLocation.lng };
        }
        rawRiderPos = { lat: riderLocation.lat, lng: riderLocation.lng };
        bounds.extend([riderLocation.lng, riderLocation.lat]);
        pointsCount++;
      } else if (riderMarkerRef.current) {
        riderMarkerRef.current.remove();
        riderMarkerRef.current = null;
        animatedPosRef.current = null;
      }

      // 2. Customer Pin
      if (destinationLocation?.lat && destinationLocation?.lng) {
        if (!destMarkerRef.current) {
          destMarkerRef.current = new (ml as any).Marker({
            element: createDestinationPinElement("customer"),
            anchor: "bottom",
          })
            .setLngLat([destinationLocation.lng, destinationLocation.lat])
            .addTo(map);
        } else {
          destMarkerRef.current.setLngLat([destinationLocation.lng, destinationLocation.lat]);
        }
        bounds.extend([destinationLocation.lng, destinationLocation.lat]);
        pointsCount++;
      } else if (destMarkerRef.current) {
        destMarkerRef.current.remove();
        destMarkerRef.current = null;
      }

      // 3. Partner Store Pin
      if (storeLocation?.lat && storeLocation?.lng) {
        if (!storeMarkerRef.current) {
          storeMarkerRef.current = new (ml as any).Marker({
            element: createDestinationPinElement("store"),
            anchor: "bottom",
          })
            .setLngLat([storeLocation.lng, storeLocation.lat])
            .addTo(map);
        } else {
          storeMarkerRef.current.setLngLat([storeLocation.lng, storeLocation.lat]);
        }
        bounds.extend([storeLocation.lng, storeLocation.lat]);
        pointsCount++;
      } else if (storeMarkerRef.current) {
        storeMarkerRef.current.remove();
        storeMarkerRef.current = null;
      }

      // 4. Surge Hotspots (only in online/idle map view when enabled)
      const activeIds = new Set<string>();
      if (showSurgePins && Array.isArray(surgeHotspots)) {
        for (const surge of surgeHotspots) {
          activeIds.add(surge.id);
          if (!surgeMarkersRef.current[surge.id]) {
            const el = createSurgeHotspotElement(surge.label || `${surge.multiplier}x`);
            el.addEventListener("click", (ev) => {
              ev.stopPropagation();
              triggerHaptic(40);
              onSurgeClick?.(surge);
              map.flyTo({ center: [surge.lng, surge.lat], zoom: 16, duration: 750 });
            });
            const popupHtml = `
              <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; min-width: 180px; padding: 2px;">
                <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;margin-bottom:4px;">
                  <strong style="font-size:12px;color:#09090b;">${escapeText(surge.name)}</strong>
                  <span style="background:#f59e0b;color:#fff;font-size:9px;font-weight:800;padding:1px 6px;border-radius:9999px;">${escapeText(surge.demandLevel || t("HIGH"))}</span>
                </div>
                <div style="font-size:11px;color:#00873D;font-weight:700;">
                  ${escapeText(t("{multiplier} Surge Active · +₹{bonus} Extra per Ride", { multiplier: surge.multiplier, bonus: surge.bonus }))}
                </div>
              </div>
            `;
            const popup = new (ml as any).Popup({ offset: 18 }).setHTML(popupHtml);
            surgeMarkersRef.current[surge.id] = new (ml as any).Marker({ element: el })
              .setLngLat([surge.lng, surge.lat])
              .setPopup(popup)
              .addTo(map);
          } else {
            surgeMarkersRef.current[surge.id].setLngLat([surge.lng, surge.lat]);
          }
        }
      }
      Object.keys(surgeMarkersRef.current).forEach((id) => {
        if (!activeIds.has(id)) {
          surgeMarkersRef.current[id]?.remove?.();
          delete surgeMarkersRef.current[id];
        }
      });

      // 5. Real Street Route Line + Progressive Route Splitting + 60FPS Snap
      const targetPoint = destinationLocation || storeLocation;
      if (riderLocation && targetPoint) {
        const lastR = lastRouteCoordsRef.current;
        const preSplit =
          fullRouteRef.current.length >= 2
            ? snapAndSplitPolyline(
                { lat: riderLocation.lat, lng: riderLocation.lng },
                fullRouteRef.current,
                lastSegHintRef.current
              )
            : null;
        const shouldRefetchRoute =
          !lastR ||
          !hasRouteDrawnRef.current ||
          fullRouteRef.current.length < 2 ||
          (preSplit && preSplit.offRouteMeters > 55 && Math.abs(lastR.rLat - riderLocation.lat) > 0.0004) ||
          Math.abs(lastR.tLat - targetPoint.lat) > 0.0001 ||
          Math.abs(lastR.tLng - targetPoint.lng) > 0.0001;

        if (shouldRefetchRoute) {
          lastRouteCoordsRef.current = {
            rLat: riderLocation.lat,
            rLng: riderLocation.lng,
            tLat: targetPoint.lat,
            tLng: targetPoint.lng,
          };
          const routeData = await fetchStreetRoute(
            { lat: riderLocation.lat, lng: riderLocation.lng },
            { lat: targetPoint.lat, lng: targetPoint.lng },
            targetAddressName || "Target"
          );
          if (cancelled) return;
          fullRouteRef.current =
            routeData.coordinates.length >= 2
              ? routeData.coordinates
              : [
                  [riderLocation.lat, riderLocation.lng],
                  [targetPoint.lat, targetPoint.lng],
                ];
          lastSegHintRef.current = 0;
          routeStatsRef.current = {
            totalKm: Math.max(0.1, routeData.totalDistanceKm),
            totalMins: Math.max(1, routeData.totalDurationMins),
          };
          hasRealRouteEtaRef.current = true;
          setDistanceKm(Number(routeData.totalDistanceKm.toFixed(1)));
          setEtaMins(routeData.totalDurationMins);
          riderLocationEngine.reportNavEta(routeData.totalDurationMins, routeData.totalDistanceKm);
        }

        if (fullRouteRef.current.length >= 2) {
          const split = snapAndSplitPolyline(
            { lat: riderLocation.lat, lng: riderLocation.lng },
            fullRouteRef.current,
            lastSegHintRef.current
          );
          lastSegHintRef.current = split.segmentIndex;

          const remKm = Number((split.remainingMeters / 1000).toFixed(1));
          const stats = routeStatsRef.current;
          const dynEta =
            split.remainingMeters <= 45
              ? 0
              : stats
                ? Math.max(1, Math.round(stats.totalMins * Math.min(1.15, (split.remainingMeters / 1000) / stats.totalKm)))
                : Math.max(1, Math.round(((split.remainingMeters / 1000) / 24) * 60));

          setDistanceKm(remKm);
          setEtaMins(dynEta);
          riderLocationEngine.reportNavEta(dynEta, remKm);

          const displayPos =
            split.offRouteMeters <= 35 ? split.snapped : { lat: riderLocation.lat, lng: riderLocation.lng };

          if (!riderMarkerRef.current) {
            riderMarkerRef.current = new (ml as any).Marker({
              element: createCaptainPuckElement(phase === "online" ? "online" : "nav"),
              rotationAlignment: "map",
            })
              .setLngLat([displayPos.lng, displayPos.lat])
              .setRotation(lastBearingRef.current)
              .addTo(map);
            animatedPosRef.current = { ...displayPos };
            animatedHeadingRef.current = lastBearingRef.current;
          } else {
            animateRiderMarker(displayPos, lastBearingRef.current);
          }

          ctrl.setRoutes({
            coords:
              split.remainingCoords.length >= 2 ? split.remainingCoords : fullRouteRef.current,
            completedCoords: split.completedCoords,
            lineColor: phase === "delivery" ? "#2563EB" : "#05AC5F",
            casingColor: "#FFFFFF",
            showDirectionArrows: true,
          });
          hasRouteDrawnRef.current = true;
        }
      } else {
        if (rawRiderPos) {
          if (!riderMarkerRef.current) {
            riderMarkerRef.current = new (ml as any).Marker({
              element: createCaptainPuckElement(phase === "online" ? "online" : "nav"),
              rotationAlignment: "map",
            })
              .setLngLat([rawRiderPos.lng, rawRiderPos.lat])
              .setRotation(lastBearingRef.current)
              .addTo(map);
            animatedPosRef.current = { ...rawRiderPos };
            animatedHeadingRef.current = lastBearingRef.current;
          } else {
            animateRiderMarker(rawRiderPos, lastBearingRef.current);
          }
        }
        if (hasRouteDrawnRef.current) {
          ctrl.clearRoutes();
          fullRouteRef.current = [];
          hasRouteDrawnRef.current = false;
          lastRouteCoordsRef.current = null;
        }
      }

      const phaseKey = phase || "default";
      const shouldFitBounds =
        pointsCount > 0 &&
        (lastFittedPhaseRef.current !== phaseKey ||
          (pointsCount >= 2 && lastFittedPointsCountRef.current < 2));

      if (shouldFitBounds) {
        lastFittedPhaseRef.current = phaseKey;
        lastFittedPointsCountRef.current = pointsCount;
        if (pointsCount > 1) {
          try {
            map.fitBounds(bounds, { padding: 48, maxZoom: 16, duration: 700 });
          } catch {}
        } else if (!hasCenteredInitialRef.current && riderLocation) {
          hasCenteredInitialRef.current = true;
          map.flyTo({ center: [riderLocation.lng, riderLocation.lat], zoom: 15.5, duration: 600 });
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [
    mapReady,
    riderLocation?.lat,
    riderLocation?.lng,
    destinationLocation?.lat,
    destinationLocation?.lng,
    storeLocation?.lat,
    storeLocation?.lng,
    showSurgePins,
    surgeHotspots,
    phase,
    targetAddressName,
    onSurgeClick,
    animateRiderMarker,
    t,
  ]);

  const handleRecenter = () => {
    triggerHaptic(40);
    const focus = riderLocation || destinationLocation || storeLocation || defaultCenter;
    ctrlRef.current?.map.flyTo({
      center: [focus.lng, focus.lat],
      zoom: 16.5,
      pitch: phase === "pickup" || phase === "delivery" ? 35 : 0,
      duration: 850,
    });
  };

  const handleToggleLayer = () => {
    triggerHaptic(40);
    const order: GoogleMapLayerType[] = ["roadmap", "night", "satellite"];
    const currIdx = order.indexOf(activeLayer);
    const nextLayer = order[(currIdx + 1) % order.length] ?? "roadmap";
    setInternalLayer(nextLayer);
    onLayerChange?.(nextLayer);
  };

  const handleZoomIn = () => {
    triggerHaptic(30);
    ctrlRef.current?.map.zoomIn({ duration: 250 });
  };

  const handleZoomOut = () => {
    triggerHaptic(30);
    ctrlRef.current?.map.zoomOut({ duration: 250 });
  };

  const handleOpenGoogleMaps = () => {
    triggerHaptic(40);
    const target = destinationLocation || storeLocation;
    if (!target) return;
    const origin = riderLocation ? `${riderLocation.lat},${riderLocation.lng}` : "";
    const dest = `${target.lat},${target.lng}`;
    const url = origin
      ? `https://www.google.com/maps/dir/?api=1&origin=${origin}&destination=${dest}&travelmode=two_wheeler`
      : `https://www.google.com/maps/dir/?api=1&destination=${dest}&travelmode=two_wheeler`;
    window.open(url, "_blank");
  };

  const handleStartNavigation = () => {
    triggerHaptic(50);
    if (onOpenNavigation) {
      onOpenNavigation();
    } else {
      handleRecenter();
    }
  };

  return (
    <div className={`relative w-full overflow-hidden bg-slate-100 select-none ${heightClassName}`}>
      <div ref={mapContainerRef} className="absolute inset-0 size-full z-0" />

      {(phase === "pickup" || phase === "delivery") && (
        <div className="absolute top-3 left-3 z-10 flex flex-wrap items-center gap-1.5">
          <div className="flex items-center gap-2 rounded-2xl bg-white/95 backdrop-blur-md px-3 py-1.5 shadow-lg border border-emerald-200 text-xs text-zinc-900">
            <span className="flex size-2 rounded-full bg-[#00C853] animate-pulse" />
            <span className="font-black text-black">
              {phase === "pickup" ? t("To Pickup") : t("To Customer")}
            </span>
            {distanceKm !== null ? (
              <>
                <span className="text-zinc-400">·</span>
                <span className="font-mono font-black text-black">{t("{distance} km", { distance: distanceKm })}</span>
              </>
            ) : null}
            {etaMins !== null ? (
              <>
                <span className="text-zinc-400">·</span>
                <span className="font-bold text-black">{t("~{mins} mins", { mins: etaMins })}</span>
              </>
            ) : null}
          </div>
        </div>
      )}

      {showControls ? (
        <div className="absolute top-16 right-3 z-20 flex flex-col gap-2">
          <button
            type="button"
            onClick={handleRecenter}
            className="flex size-10 items-center justify-center rounded-2xl bg-white/95 backdrop-blur-md text-[#00C853] shadow-md border border-emerald-200 hover:bg-emerald-50 active:scale-95 transition-transform cursor-pointer"
            title={t("Recenter on Captain (GPS)")}
          >
            <Crosshair className="size-5" />
          </button>

          <button
            type="button"
            onClick={handleToggleLayer}
            className="flex size-10 items-center justify-center rounded-2xl bg-white/95 backdrop-blur-md text-zinc-700 shadow-md border border-zinc-200 hover:bg-zinc-50 active:scale-95 transition-transform cursor-pointer"
            title={t("Map View: {layer} (Tap to switch)", { layer: activeLayer })}
          >
            {activeLayer === "night" ? (
              <Moon className="size-4.5 text-indigo-500" />
            ) : activeLayer === "satellite" ? (
              <Layers className="size-4.5 text-[#00C853]" />
            ) : (
              <Sun className="size-4.5 text-amber-500" />
            )}
          </button>

          <button
            type="button"
            onClick={handleZoomIn}
            className="flex size-10 items-center justify-center rounded-2xl bg-white/95 backdrop-blur-md text-zinc-700 shadow-md border border-zinc-200 hover:bg-zinc-50 active:scale-95 transition-transform cursor-pointer"
            title={t("Zoom in")}
          >
            <ZoomIn className="size-4.5" />
          </button>
          <button
            type="button"
            onClick={handleZoomOut}
            className="flex size-10 items-center justify-center rounded-2xl bg-white/95 backdrop-blur-md text-zinc-700 shadow-md border border-zinc-200 hover:bg-zinc-50 active:scale-95 transition-transform cursor-pointer"
            title={t("Zoom out")}
          >
            <ZoomOut className="size-4.5" />
          </button>
        </div>
      ) : null}

      <div className="absolute bottom-3 right-3 z-10 flex items-center gap-2">
        {destinationLocation || storeLocation ? (
          <button
            type="button"
            onClick={handleOpenGoogleMaps}
            className="flex items-center gap-1.5 rounded-2xl bg-white/95 backdrop-blur-md px-3.5 py-2.5 text-xs font-black text-zinc-900 shadow-xl border border-zinc-300 hover:bg-zinc-50 active:scale-95 transition-transform cursor-pointer"
            title={t("Open Turn-by-Turn Road Navigation in Google Maps")}
          >
            <ExternalLink className="size-4 text-blue-600" />
            <span>{t("Google Maps")}</span>
          </button>
        ) : null}

        {onOpenNavigation ? (
          <button
            type="button"
            onClick={handleStartNavigation}
            className="flex items-center gap-2 rounded-2xl bg-[#00C853] px-4 py-2.5 text-xs font-black text-white shadow-xl shadow-emerald-500/25 hover:bg-[#00B248] active:scale-95 transition-transform cursor-pointer border border-emerald-400"
            title={t("Start In-App Voice Turn-by-Turn GPS Navigation")}
          >
            <Navigation className="size-4 fill-white stroke-none" />
            <span>{t("Turn-by-Turn GPS")}</span>
          </button>
        ) : null}
      </div>
    </div>
  );
}
