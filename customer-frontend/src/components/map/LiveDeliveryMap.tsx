import { useCallback, useEffect, useRef, useState } from "react";
import { Crosshair, Moon, Sun, ZoomIn, ZoomOut } from "lucide-react";
import { computeRoute, decodePolyline } from "@/api/core/maps-api";
import {
  buildInterpolationWalk,
  calculateBearingDeg,
  createCaptainPuckElement,
  createDestinationPinElement,
  createOlaHtmlMarker,
  createQuickPressOlaMap,
  lerpAngle,
  sampleInterpolationWalk,
  snapAndSplitPolyline,
  type OlaHtmlMarkerHandle,
  type OlaMapController,
  type OlaMapLayerType,
} from "@/lib/ola-maps-engine";
import { subscribeOlaMapsError } from "@/shared/lib/ola-maps-loader";

export type MapCoordinate = {
  lat: number;
  lng: number;
  label?: string;
  sublabel?: string;
  heading?: number;
  speed?: number;
};

export type LiveDeliveryMapProps = {
  riderLocation?: MapCoordinate | null;
  destinationLocation?: MapCoordinate | null;
  storeLocation?: MapCoordinate | null;
  targetAddressName?: string;
  phase?: "pickup" | "delivery" | "online" | "idle";
  heightClassName?: string;
  showControls?: boolean;
  onOpenNavigation?: () => void;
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

export function LiveDeliveryMap({
  riderLocation,
  destinationLocation,
  storeLocation,
  phase = "delivery",
  heightClassName = "h-72",
  showControls = true,
}: LiveDeliveryMapProps) {
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const ctrlRef = useRef<OlaMapController | null>(null);
  const markersRef = useRef<{
    rider?: OlaHtmlMarkerHandle | undefined;
    dest?: OlaHtmlMarkerHandle | undefined;
    store?: OlaHtmlMarkerHandle | undefined;
  }>({});

  const fullRouteRef = useRef<[number, number][]>([]);
  const lastSegHintRef = useRef<number>(0);
  const lastRouteFetchRef = useRef<{ key: string; at: number }>({ key: "", at: 0 });
  const fittedPointsCountRef = useRef<number>(0);
  const lastPhaseFittedRef = useRef<string | null>(null);
  const routeStatsRef = useRef<{ totalKm: number; totalMins: number } | null>(null);

  const animatedRiderPosRef = useRef<{ lat: number; lng: number } | null>(null);
  const animatedHeadingRef = useRef<number>(0);
  const animFrameRef = useRef<number | null>(null);
  const prevRawRiderRef = useRef<{ lat: number; lng: number } | null>(null);

  const [mapReady, setMapReady] = useState(false);
  const [mapError, setMapError] = useState<string | null>(null);
  const [layer, setLayer] = useState<OlaMapLayerType>("roadmap");
  const [roadRemainingMeters, setRoadRemainingMeters] = useState<number | null>(null);
  const [roadEtaMins, setRoadEtaMins] = useState<number | null>(null);

  const defaultCenter = { lat: 27.813, lng: 78.647 };

  const animateRiderMarker = useCallback(
    (targetPos: { lat: number; lng: number }, targetHeading: number, durationMs = 1800) => {
      const marker = markersRef.current.rider;
      if (!marker) return;

      if (!animatedRiderPosRef.current) {
        animatedRiderPosRef.current = { ...targetPos };
        animatedHeadingRef.current = targetHeading;
        marker.setPosition(targetPos, targetHeading);
        return;
      }

      if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current);
      const startPos = { ...animatedRiderPosRef.current };
      const startHeading = animatedHeadingRef.current;
      const walk = buildInterpolationWalk(startPos, targetPos, fullRouteRef.current);
      const startTime = performance.now();

      const frame = (now: number) => {
        const t = Math.min(1, (now - startTime) / durationMs);
        const ease = -(Math.cos(Math.PI * t) - 1) / 2;
        const sampled = sampleInterpolationWalk(walk, ease);
        const goalBrg =
          walk.points.length > 2 && typeof sampled.tangentBearing === "number"
            ? lerpAngle(targetHeading, sampled.tangentBearing, 0.5)
            : targetHeading;
        const heading = lerpAngle(startHeading, goalBrg, ease);
        animatedRiderPosRef.current = { lat: sampled.lat, lng: sampled.lng };
        animatedHeadingRef.current = heading;
        try {
          marker.setPosition({ lat: sampled.lat, lng: sampled.lng }, heading);
        } catch {
          /* ignore */
        }
        if (t < 1) {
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
    let mounted = true;
    if (typeof window === "undefined" || !mapContainerRef.current) return;

    const initialCenter = riderLocation || destinationLocation || storeLocation || defaultCenter;
    void createQuickPressOlaMap(mapContainerRef.current, {
      center: { lat: initialCenter.lat, lng: initialCenter.lng },
      zoom: 15.2,
      tilt: 30,
      layer,
    })
      .then((ctrl) => {
        if (!mounted) {
          ctrl.destroy();
          return;
        }
        ctrlRef.current = ctrl;
        setMapReady(true);
      })
      .catch((err: unknown) => {
        if (mounted) {
          setMapError(err instanceof Error ? err.message : "Ola Maps unavailable.");
        }
      });

    return () => {
      mounted = false;
      if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current);
      markersRef.current.rider?.remove();
      markersRef.current.dest?.remove();
      markersRef.current.store?.remove();
      markersRef.current = {};
      ctrlRef.current?.destroy();
      ctrlRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    ctrlRef.current?.setLayer(layer);
  }, [layer]);

  useEffect(() => {
    const ctrl = ctrlRef.current;
    if (!mapReady || !ctrl) return;
    const { map, maplibregl } = ctrl;
    let cancelled = false;

    void (async () => {
      const boundsPts: { lat: number; lng: number }[] = [];

      // 1. Destination Pin
      if (destinationLocation?.lat && destinationLocation?.lng) {
        if (!markersRef.current.dest) {
          markersRef.current.dest = createOlaHtmlMarker({
            map,
            maplibregl,
            position: { lat: destinationLocation.lat, lng: destinationLocation.lng },
            element: createDestinationPinElement("customer", destinationLocation.label || "Doorstep"),
            anchor: "bottom",
            zIndex: 95,
          });
        } else {
          markersRef.current.dest.setPosition({ lat: destinationLocation.lat, lng: destinationLocation.lng });
        }
        boundsPts.push({ lat: destinationLocation.lat, lng: destinationLocation.lng });
      } else if (markersRef.current.dest) {
        markersRef.current.dest.remove();
        markersRef.current.dest = undefined;
      }

      // 2. Store Hub Pin
      const storeDistinct = Boolean(
        storeLocation?.lat &&
          storeLocation?.lng &&
          (!destinationLocation ||
            getDistanceKm(
              storeLocation.lat,
              storeLocation.lng,
              destinationLocation.lat,
              destinationLocation.lng
            ) > 0.04)
      );
      if (storeDistinct && storeLocation) {
        if (!markersRef.current.store) {
          markersRef.current.store = createOlaHtmlMarker({
            map,
            maplibregl,
            position: { lat: storeLocation.lat, lng: storeLocation.lng },
            element: createDestinationPinElement("store", storeLocation.label || "Store Hub"),
            anchor: "bottom",
            zIndex: 90,
          });
        } else {
          markersRef.current.store.setPosition({ lat: storeLocation.lat, lng: storeLocation.lng });
        }
        boundsPts.push({ lat: storeLocation.lat, lng: storeLocation.lng });
      } else if (markersRef.current.store) {
        markersRef.current.store.remove();
        markersRef.current.store = undefined;
      }

      // 3. Ola Routes Polyline + Progressive Split
      const routeStart = riderLocation?.lat && riderLocation?.lng ? riderLocation : storeLocation;
      if (routeStart?.lat && routeStart?.lng && destinationLocation?.lat && destinationLocation?.lng) {
        const key = `${routeStart.lat.toFixed(3)},${routeStart.lng.toFixed(3)}->${destinationLocation.lat.toFixed(3)},${destinationLocation.lng.toFixed(3)}`;
        const splitCheck =
          fullRouteRef.current.length >= 2 && riderLocation?.lat && riderLocation?.lng
            ? snapAndSplitPolyline(
                { lat: riderLocation.lat, lng: riderLocation.lng },
                fullRouteRef.current,
                lastSegHintRef.current
              )
            : null;

        const needRefetch =
          fullRouteRef.current.length < 2 ||
          (lastRouteFetchRef.current.key !== key &&
            Date.now() - lastRouteFetchRef.current.at > 15000 &&
            (!splitCheck || splitCheck.offRouteMeters > 55));

        if (needRefetch) {
          lastRouteFetchRef.current = { key, at: Date.now() };
          let fetchedCoords: [number, number][] = [];
          try {
            const res = await computeRoute(
              { latitude: routeStart.lat, longitude: routeStart.lng },
              { latitude: destinationLocation.lat, longitude: destinationLocation.lng },
              "TWO_WHEELER"
            );
            if (cancelled) return;
            if (res?.polyline) {
              const decoded = decodePolyline(res.polyline);
              if (decoded.length > 1) {
                fetchedCoords = decoded.map((pt) => [pt.latitude, pt.longitude]);
                routeStatsRef.current = {
                  totalKm: Math.max(0.1, res.distanceKm),
                  totalMins: Math.max(1, res.etaMinutes),
                };
                setRoadEtaMins(res.etaMinutes);
                setRoadRemainingMeters(res.distanceMeters || Math.round(res.distanceKm * 1000));
              }
            }
          } catch {
            /* preserve existing Ola route if transient */
          }
          if (fetchedCoords.length >= 2) {
            fullRouteRef.current = fetchedCoords;
            lastSegHintRef.current = 0;
          }
        }
      }

      // 4. Rider Scooter Marker
      let displayRiderPos: { lat: number; lng: number } | null = null;
      if (riderLocation?.lat && riderLocation?.lng) {
        let heading =
          typeof riderLocation.heading === "number" && Number.isFinite(riderLocation.heading)
            ? riderLocation.heading
            : 0;
        if (!heading && prevRawRiderRef.current) {
          const movedKm = getDistanceKm(
            prevRawRiderRef.current.lat,
            prevRawRiderRef.current.lng,
            riderLocation.lat,
            riderLocation.lng
          );
          if (movedKm >= 0.004) {
            heading = calculateBearingDeg(
              prevRawRiderRef.current.lat,
              prevRawRiderRef.current.lng,
              riderLocation.lat,
              riderLocation.lng
            );
          } else {
            heading = animatedHeadingRef.current;
          }
        }
        prevRawRiderRef.current = { lat: riderLocation.lat, lng: riderLocation.lng };

        if (fullRouteRef.current.length >= 2) {
          const split = snapAndSplitPolyline(
            { lat: riderLocation.lat, lng: riderLocation.lng },
            fullRouteRef.current,
            lastSegHintRef.current
          );
          lastSegHintRef.current = split.segmentIndex;
          displayRiderPos = split.offRouteMeters <= 35 ? split.snapped : { lat: riderLocation.lat, lng: riderLocation.lng };

          setRoadRemainingMeters(split.remainingMeters);
          const stats = routeStatsRef.current;
          setRoadEtaMins(
            split.remainingMeters <= 45
              ? 0
              : stats
                ? Math.max(1, Math.round(stats.totalMins * Math.min(1.15, (split.remainingMeters / 1000) / stats.totalKm)))
                : Math.max(1, Math.round(((split.remainingMeters / 1000) / 22) * 60))
          );

          const secondaryDashed =
            phase === "pickup" && storeDistinct && storeLocation && destinationLocation
              ? ([
                  [destinationLocation.lat, destinationLocation.lng],
                  [storeLocation.lat, storeLocation.lng],
                ] as [number, number][])
              : undefined;

          ctrl.setRoutes({
            coords:
              split.remainingCoords.length >= 2
                ? split.remainingCoords
                : fullRouteRef.current,
            completedCoords: split.completedCoords,
            lineColor: phase === "delivery" ? "#2563EB" : "#05AC5F",
            casingColor: "#FFFFFF",
            secondaryDashedCoords: secondaryDashed,
            secondaryColor: "#2563EB",
            showDirectionArrows: true,
          });
        } else {
          displayRiderPos = { lat: riderLocation.lat, lng: riderLocation.lng };
        }

        if (!markersRef.current.rider) {
          markersRef.current.rider = createOlaHtmlMarker({
            map,
            maplibregl,
            position: displayRiderPos,
            element: createCaptainPuckElement("online", "scooter"),
            anchor: "center",
            rotation: heading,
            zIndex: 120,
          });
          animatedRiderPosRef.current = { ...displayRiderPos };
          animatedHeadingRef.current = heading;
        } else {
          animateRiderMarker(displayRiderPos, heading);
        }

        boundsPts.push(displayRiderPos);
      } else {
        if (markersRef.current.rider) {
          markersRef.current.rider.remove();
          markersRef.current.rider = undefined;
          animatedRiderPosRef.current = null;
        }
        if (fullRouteRef.current.length >= 2) {
          ctrl.setRoutes({
            coords: fullRouteRef.current,
            lineColor: "#05AC5F",
            casingColor: "#FFFFFF",
            showDirectionArrows: true,
          });
        }
      }

      const currentPhaseKey = phase || "delivery";
      const shouldFit =
        boundsPts.length > 0 &&
        (lastPhaseFittedRef.current !== currentPhaseKey ||
          (boundsPts.length >= 2 && fittedPointsCountRef.current < 2));

      if (shouldFit) {
        lastPhaseFittedRef.current = currentPhaseKey;
        fittedPointsCountRef.current = boundsPts.length;
        ctrl.fitLatLngBounds(boundsPts, 52);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [
    mapReady,
    riderLocation?.lat,
    riderLocation?.lng,
    riderLocation?.heading,
    destinationLocation?.lat,
    destinationLocation?.lng,
    destinationLocation?.label,
    storeLocation?.lat,
    storeLocation?.lng,
    storeLocation?.label,
    phase,
    animateRiderMarker,
  ]);

  const handleRecenter = () => {
    const ctrl = ctrlRef.current;
    if (!ctrl) return;
    const pts: { lat: number; lng: number }[] = [];
    if (riderLocation?.lat && riderLocation?.lng) pts.push({ lat: riderLocation.lat, lng: riderLocation.lng });
    if (destinationLocation?.lat && destinationLocation?.lng) pts.push({ lat: destinationLocation.lat, lng: destinationLocation.lng });
    if (storeLocation?.lat && storeLocation?.lng) pts.push({ lat: storeLocation.lat, lng: storeLocation.lng });
    if (pts.length > 0) {
      ctrl.fitLatLngBounds(pts, 52);
    } else {
      ctrl.panTo(defaultCenter);
      ctrl.setZoom(15.5);
    }
  };

  const fallbackDistKm =
    riderLocation?.lat && riderLocation?.lng && destinationLocation?.lat && destinationLocation?.lng
      ? getDistanceKm(riderLocation.lat, riderLocation.lng, destinationLocation.lat, destinationLocation.lng)
      : storeLocation?.lat && storeLocation?.lng && destinationLocation?.lat && destinationLocation?.lng
        ? getDistanceKm(storeLocation.lat, storeLocation.lng, destinationLocation.lat, destinationLocation.lng)
        : null;

  const badgeDistanceLabel =
    roadRemainingMeters !== null
      ? roadRemainingMeters < 1000
        ? `${roadRemainingMeters} m`
        : `${(roadRemainingMeters / 1000).toFixed(1)} km`
      : fallbackDistKm !== null
        ? fallbackDistKm < 1
          ? `${Math.round(fallbackDistKm * 1000)} m`
          : `${fallbackDistKm} km`
        : null;

  if (mapError) {
    return (
      <div className={`relative flex w-full items-center justify-center rounded-2xl border border-rose-200 bg-rose-50 px-4 text-center text-xs font-semibold text-rose-700 ${heightClassName}`}>
        {mapError}
      </div>
    );
  }

  return (
    <div className={`relative w-full overflow-hidden bg-[#F6F8FA] select-none ${heightClassName}`}>
      <div ref={mapContainerRef} className="absolute inset-0 size-full z-0" />

      {badgeDistanceLabel !== null ? (
        <div className="pointer-events-none absolute bottom-3 left-3 z-10 inline-flex items-center gap-1.5 rounded-full border border-[#DDE5ED] bg-white/95 px-2.5 py-1 text-[11px] font-bold text-[#0C0C0C] shadow-xs">
          <span className="size-2 rounded-full bg-[#05AC5F]" />
          <span>
            {riderLocation?.lat
              ? `${badgeDistanceLabel} away${roadEtaMins !== null ? (roadEtaMins <= 0 ? " · Arriving" : ` · ~${roadEtaMins} min`) : ""}`
              : `${badgeDistanceLabel} route`}
          </span>
        </div>
      ) : null}

      {showControls ? (
        <div className="absolute bottom-3 right-3 z-10 flex items-center gap-1.5">
          <button
            type="button"
            onClick={handleRecenter}
            className="flex size-8 items-center justify-center rounded-full border border-[#DDE5ED] bg-white/95 text-[#05AC5F] hover:bg-white active:scale-95 transition-transform cursor-pointer"
            title="Recenter Full Route"
            aria-label="Recenter Full Route"
          >
            <Crosshair className="size-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setLayer((p) => (p === "night" ? "roadmap" : "night"))}
            className="flex size-8 items-center justify-center rounded-full border border-[#DDE5ED] bg-white/95 text-[#475467] hover:bg-white active:scale-95 transition-transform cursor-pointer"
            title="Toggle Night Map"
            aria-label="Toggle Night Map"
          >
            {layer === "night" ? <Sun className="size-3.5 text-amber-500" /> : <Moon className="size-3.5" />}
          </button>
          <button
            type="button"
            onClick={() => {
              const cur = ctrlRef.current?.getZoom() ?? 15;
              ctrlRef.current?.setZoom(Math.min(20, cur + 1));
            }}
            className="flex size-8 items-center justify-center rounded-full border border-[#DDE5ED] bg-white/95 text-[#0C0C0C] hover:bg-white active:scale-95 transition-transform cursor-pointer"
            title="Zoom in"
            aria-label="Zoom in"
          >
            <ZoomIn className="size-3.5" />
          </button>
          <button
            type="button"
            onClick={() => {
              const cur = ctrlRef.current?.getZoom() ?? 15;
              ctrlRef.current?.setZoom(Math.max(4, cur - 1));
            }}
            className="flex size-8 items-center justify-center rounded-full border border-[#DDE5ED] bg-white/95 text-[#0C0C0C] hover:bg-white active:scale-95 transition-transform cursor-pointer"
            title="Zoom out"
            aria-label="Zoom out"
          >
            <ZoomOut className="size-3.5" />
          </button>
        </div>
      ) : null}
    </div>
  );
}
