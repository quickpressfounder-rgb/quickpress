import { useCallback, useEffect, useRef, useState } from "react";
import { Crosshair, ExternalLink, Layers, Moon, Navigation, Sun, ZoomIn, ZoomOut } from "lucide-react";
import { triggerHaptic } from "../../lib/captain-audio";
import { riderLocationEngine } from "../../lib/rider-location-service";
import { useLanguage } from "../../lib/i18n";
import { calculateBearing, fetchStreetRoute } from "../../lib/voice-navigation-engine";
import {
  buildInterpolationWalk,
  createCaptainPuckElement,
  createDestinationPinElement,
  createOlaHtmlMarker,
  createQuickPressOlaMap,
  createSurgeHotspotElement,
  lerpAngle,
  sampleInterpolationWalk,
  snapAndSplitPolyline,
  type OlaHtmlMarkerHandle,
  type OlaMapController,
  type OlaMapLayerType as EngineLayerType,
} from "../../lib/ola-maps-engine";
import { subscribeOlaMapsError } from "../../shared/lib/ola-maps-loader";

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

export type OlaMapLayerType = EngineLayerType;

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
  activeLayerOverride?: OlaMapLayerType;
  onLayerChange?: (layer: OlaMapLayerType) => void;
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
  const ctrlRef = useRef<OlaMapController | null>(null);
  const riderMarkerRef = useRef<OlaHtmlMarkerHandle | null>(null);
  const destMarkerRef = useRef<OlaHtmlMarkerHandle | null>(null);
  const storeMarkerRef = useRef<OlaHtmlMarkerHandle | null>(null);
  const surgeMarkersRef = useRef<Record<string, OlaHtmlMarkerHandle>>({});
  const infoWindowRef = useRef<any>(null);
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
  const [mapError, setMapError] = useState<string | null>(null);
  const [distanceKm, setDistanceKm] = useState<number | null>(null);
  const [etaMins, setEtaMins] = useState<number | null>(null);
  const [internalLayer, setInternalLayer] = useState<OlaMapLayerType>("roadmap");

  const activeLayer = activeLayerOverride || internalLayer;
  const defaultCenter = riderLocation || destinationLocation || storeLocation || { lat: 27.813, lng: 78.647 };

  const animateRiderMarker = useCallback(
    (targetPos: { lat: number; lng: number }, targetHeading: number, durationMs = 1100) => {
      const marker = riderMarkerRef.current;
      if (!marker) return;

      if (!animatedPosRef.current) {
        animatedPosRef.current = { ...targetPos };
        animatedHeadingRef.current = targetHeading;
        marker.setPosition(targetPos, targetHeading);
        return;
      }

      if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current);
      const startPos = { ...animatedPosRef.current };
      const startHeading = animatedHeadingRef.current;
      const walk = buildInterpolationWalk(startPos, targetPos, fullRouteRef.current);
      const startTime = performance.now();

      const frame = (now: number) => {
        const progress = Math.min(1, (now - startTime) / durationMs);
        const ease = -(Math.cos(Math.PI * progress) - 1) / 2;
        const sampled = sampleInterpolationWalk(walk, ease);
        const goalBrg =
          walk.points.length > 2 && typeof sampled.tangentBearing === "number"
            ? lerpAngle(targetHeading, sampled.tangentBearing, 0.5)
            : targetHeading;
        const heading = lerpAngle(startHeading, goalBrg, ease);
        animatedPosRef.current = { lat: sampled.lat, lng: sampled.lng };
        animatedHeadingRef.current = heading;
        try {
          marker.setPosition({ lat: sampled.lat, lng: sampled.lng }, heading);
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
    const unsub = subscribeOlaMapsError((reason) => setMapError(reason));
    return unsub;
  }, []);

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

  useEffect(() => {
    let isMounted = true;
    if (typeof window === "undefined" || !mapContainerRef.current) return;

    const initialCenter = riderLocation || destinationLocation || storeLocation || defaultCenter;
    void createQuickPressOlaMap(mapContainerRef.current, {
      center: { lat: initialCenter.lat, lng: initialCenter.lng },
      zoom: phase === "pickup" || phase === "delivery" ? 16 : 15,
      tilt: phase === "pickup" || phase === "delivery" ? 35 : 0,
      layer: activeLayer,
    })
      .then((ctrl) => {
        if (!isMounted) {
          ctrl.destroy();
          return;
        }
        ctrlRef.current = ctrl;
        setMapReady(true);
      })
      .catch((err: unknown) => {
        if (isMounted) {
          setMapError(err instanceof Error ? err.message : "Ola Maps unavailable.");
        }
      });

    return () => {
      isMounted = false;
      if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current);
      riderMarkerRef.current?.remove();
      riderMarkerRef.current = null;
      animatedPosRef.current = null;
      destMarkerRef.current?.remove();
      destMarkerRef.current = null;
      storeMarkerRef.current?.remove();
      storeMarkerRef.current = null;
      Object.values(surgeMarkersRef.current).forEach((m) => m.remove());
      surgeMarkersRef.current = {};
      infoWindowRef.current?.remove?.();
      ctrlRef.current?.destroy();
      ctrlRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    ctrlRef.current?.setLayer(activeLayer);
  }, [activeLayer]);

  useEffect(() => {
    const handleRecenterEvent = () => {
      const ctrl = ctrlRef.current;
      if (ctrl && riderLocation?.lat && riderLocation?.lng) {
        ctrl.panTo({ lat: riderLocation.lat, lng: riderLocation.lng });
        ctrl.setZoom(16.5);
      }
    };
    window.addEventListener("qp:recenter_rider_map", handleRecenterEvent);
    return () => window.removeEventListener("qp:recenter_rider_map", handleRecenterEvent);
  }, [riderLocation?.lat, riderLocation?.lng]);

  useEffect(() => {
    const ctrl = ctrlRef.current;
    if (!mapReady || !ctrl) return;
    const { map, maplibregl } = ctrl;
    let cancelled = false;

    void (async () => {
      const boundsPts: { lat: number; lng: number }[] = [];

      // 1. Track Rider Heading & Bearing
      let rawRiderPos: { lat: number; lng: number } | null = null;
      if (riderLocation) {
        rawRiderPos = { lat: riderLocation.lat, lng: riderLocation.lng };
        if (prevRiderRef.current) {
          const moved = getDistanceKm(
            prevRiderRef.current.lat,
            prevRiderRef.current.lng,
            riderLocation.lat,
            riderLocation.lng
          );
          if (moved >= 0.005) {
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
        boundsPts.push(rawRiderPos);
      }

      // 2. Destination Marker
      if (destinationLocation) {
        if (!destMarkerRef.current) {
          destMarkerRef.current = createOlaHtmlMarker({
            map,
            maplibregl,
            position: { lat: destinationLocation.lat, lng: destinationLocation.lng },
            element: createDestinationPinElement("customer", destinationLocation.label),
            anchor: "bottom",
            zIndex: 95,
          });
        } else {
          destMarkerRef.current.setPosition({ lat: destinationLocation.lat, lng: destinationLocation.lng });
        }
        boundsPts.push({ lat: destinationLocation.lat, lng: destinationLocation.lng });
      } else if (destMarkerRef.current) {
        destMarkerRef.current.remove();
        destMarkerRef.current = null;
      }

      // 3. Partner Store Marker
      if (storeLocation) {
        if (!storeMarkerRef.current) {
          storeMarkerRef.current = createOlaHtmlMarker({
            map,
            maplibregl,
            position: { lat: storeLocation.lat, lng: storeLocation.lng },
            element: createDestinationPinElement("store", storeLocation.label),
            anchor: "bottom",
            zIndex: 90,
          });
        } else {
          storeMarkerRef.current.setPosition({ lat: storeLocation.lat, lng: storeLocation.lng });
        }
        boundsPts.push({ lat: storeLocation.lat, lng: storeLocation.lng });
      } else if (storeMarkerRef.current) {
        storeMarkerRef.current.remove();
        storeMarkerRef.current = null;
      }

      // 4. Live Surge Hotspots
      const activeIds = new Set<string>();
      if (showSurgePins && surgeHotspots && surgeHotspots.length > 0) {
        for (const surge of surgeHotspots) {
          activeIds.add(surge.id);
          if (!surgeMarkersRef.current[surge.id]) {
            const el = createSurgeHotspotElement(`+₹${surge.bonus}`);
            const markerHandle = createOlaHtmlMarker({
              map,
              maplibregl,
              position: { lat: surge.lat, lng: surge.lng },
              element: el,
              anchor: "center",
              zIndex: 100,
              onClick: () => {
                triggerHaptic(30);
                onSurgeClick?.(surge);
                if (!infoWindowRef.current) {
                  infoWindowRef.current = new maplibregl.Popup({
                    closeButton: true,
                    closeOnClick: true,
                    offset: 14,
                  });
                }
                infoWindowRef.current
                  .setLngLat([surge.lng, surge.lat])
                  .setHTML(
                    `<div style="font-size:12px;font-weight:800;color:#0F172A;padding:2px 4px;">${escapeText(surge.name)}<div style="font-size:10px;color:#059669;margin-top:2px;">+₹${surge.bonus} · ${escapeText(surge.multiplier)}</div></div>`
                  )
                  .addTo(map);
              },
            });
            surgeMarkersRef.current[surge.id] = markerHandle;
          } else {
            surgeMarkersRef.current[surge.id]?.setPosition({ lat: surge.lat, lng: surge.lng });
          }
        }
      }
      Object.keys(surgeMarkersRef.current).forEach((id) => {
        if (!activeIds.has(id)) {
          surgeMarkersRef.current[id]?.remove();
          delete surgeMarkersRef.current[id];
        }
      });

      // 5. Real Ola Routes 2-Wheeler Street Line + Progressive Split + 60FPS Snap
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
          fullRouteRef.current = routeData.coordinates;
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
            riderMarkerRef.current = createOlaHtmlMarker({
              map,
              maplibregl,
              position: displayPos,
              element: createCaptainPuckElement(phase === "online" ? "online" : "nav", "scooter"),
              anchor: "center",
              rotation: lastBearingRef.current,
              zIndex: 120,
            });
            animatedPosRef.current = { ...displayPos };
            animatedHeadingRef.current = lastBearingRef.current;
          } else {
            animateRiderMarker(displayPos, lastBearingRef.current);
          }

          ctrl.setRoutes({
            coords: split.remainingCoords.length >= 2 ? split.remainingCoords : fullRouteRef.current,
            completedCoords: split.completedCoords,
            lineColor: phase === "delivery" ? "#2563EB" : "#05AC5F",
            casingColor: "#FFFFFF",
            showDirectionArrows: true,
          });
          hasRouteDrawnRef.current = true;
        } else if (rawRiderPos) {
          if (!riderMarkerRef.current) {
            riderMarkerRef.current = createOlaHtmlMarker({
              map,
              maplibregl,
              position: rawRiderPos,
              element: createCaptainPuckElement(phase === "online" ? "online" : "nav", "scooter"),
              anchor: "center",
              rotation: lastBearingRef.current,
              zIndex: 120,
            });
            animatedPosRef.current = { ...rawRiderPos };
            animatedHeadingRef.current = lastBearingRef.current;
          } else {
            animateRiderMarker(rawRiderPos, lastBearingRef.current);
          }
        }
      } else {
        if (rawRiderPos) {
          if (!riderMarkerRef.current) {
            riderMarkerRef.current = createOlaHtmlMarker({
              map,
              maplibregl,
              position: rawRiderPos,
              element: createCaptainPuckElement(phase === "online" ? "online" : "nav", "scooter"),
              anchor: "center",
              rotation: lastBearingRef.current,
              zIndex: 120,
            });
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
        boundsPts.length > 0 &&
        (lastFittedPhaseRef.current !== phaseKey ||
          (boundsPts.length >= 2 && lastFittedPointsCountRef.current < 2));

      if (shouldFitBounds) {
        lastFittedPhaseRef.current = phaseKey;
        lastFittedPointsCountRef.current = boundsPts.length;
        if (boundsPts.length > 1) {
          ctrl.fitLatLngBounds(boundsPts, 50);
        } else if (!hasCenteredInitialRef.current && riderLocation) {
          hasCenteredInitialRef.current = true;
          ctrl.panTo({ lat: riderLocation.lat, lng: riderLocation.lng });
          ctrl.setZoom(15.5);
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
    ctrlRef.current?.panTo({ lat: focus.lat, lng: focus.lng });
    ctrlRef.current?.setZoom(16.5);
  };

  const handleToggleLayer = () => {
    triggerHaptic(40);
    const order: OlaMapLayerType[] = ["roadmap", "night", "satellite"];
    const currIdx = order.indexOf(activeLayer);
    const nextLayer = order[(currIdx + 1) % order.length] ?? "roadmap";
    setInternalLayer(nextLayer);
    onLayerChange?.(nextLayer);
  };

  const handleZoomIn = () => {
    triggerHaptic(30);
    const cur = ctrlRef.current?.getZoom() ?? 15;
    ctrlRef.current?.setZoom(Math.min(20, cur + 1));
  };

  const handleZoomOut = () => {
    triggerHaptic(30);
    const cur = ctrlRef.current?.getZoom() ?? 15;
    ctrlRef.current?.setZoom(Math.max(4, cur - 1));
  };

  const handleOpenExternalGeoMap = () => {
    triggerHaptic(40);
    const target = destinationLocation || storeLocation;
    if (!target) return;
    const dest = `${target.lat},${target.lng}`;
    const q = encodeURIComponent(targetAddressName || target.label || dest);
    window.open(`geo:${dest}?q=${dest}(${q})`, "_blank");
  };

  const handleStartNavigation = () => {
    triggerHaptic(50);
    if (onOpenNavigation) {
      onOpenNavigation();
    } else {
      handleRecenter();
    }
  };

  if (mapError) {
    return (
      <div className={`relative flex w-full items-center justify-center rounded-2xl border border-rose-200 bg-rose-50 px-4 text-center text-xs font-semibold text-rose-700 ${heightClassName}`}>
        {mapError}
      </div>
    );
  }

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
            onClick={handleOpenExternalGeoMap}
            className="flex items-center gap-1.5 rounded-2xl bg-white/95 backdrop-blur-md px-3.5 py-2.5 text-xs font-black text-zinc-900 shadow-xl border border-zinc-300 hover:bg-zinc-50 active:scale-95 transition-transform cursor-pointer"
            title={t("Open Turn-by-Turn Road Navigation")}
          >
            <ExternalLink className="size-4 text-blue-600" />
            <span>{t("Open Map")}</span>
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
