import { useCallback, useEffect, useRef, useState } from "react";
import { Crosshair, Moon, Sun, ZoomIn, ZoomOut } from "lucide-react";
import { computeRoute, decodePolyline } from "@/api/core/maps-api";
import {
  createBlinkitMap,
  createCaptainPuckElement,
  createDestinationPinElement,
  lerpAngle,
  snapAndSplitPolyline,
  type MapLibreController,
  type RiderMapLayerType,
} from "@/lib/maplibre-engine";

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

// Haversine distance in Kilometres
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

function calculateBearingDeg(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const toDeg = (r: number) => (r * 180) / Math.PI;
  const y = Math.sin(toRad(lng2 - lng1)) * Math.cos(toRad(lat2));
  const x =
    Math.cos(toRad(lat1)) * Math.sin(toRad(lat2)) -
    Math.sin(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.cos(toRad(lng2 - lng1));
  return (toDeg(Math.atan2(y, x)) + 360) % 360;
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
  const ctrlRef = useRef<MapLibreController | null>(null);
  const markersRef = useRef<{ rider?: any; dest?: any; store?: any }>({});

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
  const [layer, setLayer] = useState<RiderMapLayerType>("roadmap");
  const [roadRemainingMeters, setRoadRemainingMeters] = useState<number | null>(null);
  const [roadEtaMins, setRoadEtaMins] = useState<number | null>(null);

  const defaultCenter = { lat: 27.813, lng: 78.647 };

  // Smooth 60FPS scooter interpolation (Blinkit live tracking feel)
  const animateRiderMarker = useCallback(
    (targetPos: { lat: number; lng: number }, targetHeading: number, durationMs = 750) => {
      const marker = markersRef.current.rider;
      if (!marker) return;

      if (!animatedRiderPosRef.current) {
        animatedRiderPosRef.current = { ...targetPos };
        animatedHeadingRef.current = targetHeading;
        marker.setLngLat([targetPos.lng, targetPos.lat]);
        marker.setRotation(targetHeading);
        return;
      }

      if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current);
      const startPos = { ...animatedRiderPosRef.current };
      const startHeading = animatedHeadingRef.current;
      const startTime = performance.now();

      const frame = (now: number) => {
        const t = Math.min(1, (now - startTime) / durationMs);
        const ease = 1 - Math.pow(1 - t, 3);
        const lat = startPos.lat + (targetPos.lat - startPos.lat) * ease;
        const lng = startPos.lng + (targetPos.lng - startPos.lng) * ease;
        const heading = lerpAngle(startHeading, targetHeading, ease);
        animatedRiderPosRef.current = { lat, lng };
        animatedHeadingRef.current = heading;
        try {
          marker.setLngLat([lng, lat]);
          marker.setRotation(heading);
        } catch { }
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

  // Initialize MapLibre Blinkit Vector Map
  useEffect(() => {
    let mounted = true;
    if (typeof window === "undefined" || !mapContainerRef.current) return;

    const initialCenter = riderLocation || destinationLocation || storeLocation || defaultCenter;
    void createBlinkitMap(mapContainerRef.current, {
      center: { lat: initialCenter.lat, lng: initialCenter.lng },
      zoom: 15.2,
      pitch: 28,
      layer,
    }).then((ctrl) => {
      if (!mounted) {
        ctrl.destroy();
        return;
      }
      ctrlRef.current = ctrl;
      setMapReady(true);
    });

    return () => {
      mounted = false;
      if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current);
      markersRef.current.rider?.remove?.();
      markersRef.current.dest?.remove?.();
      markersRef.current.store?.remove?.();
      markersRef.current = {};
      ctrlRef.current?.destroy();
      ctrlRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    ctrlRef.current?.setLayer(layer);
  }, [layer]);

  // Sync Markers + Snapped Progressive Blinkit Route Ribbon
  useEffect(() => {
    const ctrl = ctrlRef.current;
    if (!mapReady || !ctrl) return;
    const { map, ml } = ctrl;
    let cancelled = false;

    void (async () => {
      const bounds = new (ml as any).LngLatBounds();
      let pointsCount = 0;

      // 1. Destination Pin
      if (destinationLocation?.lat && destinationLocation?.lng) {
        if (!markersRef.current.dest) {
          markersRef.current.dest = new (ml as any).Marker({
            element: createDestinationPinElement("customer", destinationLocation.label || "Doorstep"),
            anchor: "bottom",
          })
            .setLngLat([destinationLocation.lng, destinationLocation.lat])
            .addTo(map);
        } else {
          markersRef.current.dest.setLngLat([destinationLocation.lng, destinationLocation.lat]);
        }
        bounds.extend([destinationLocation.lng, destinationLocation.lat]);
        pointsCount++;
      } else if (markersRef.current.dest) {
        markersRef.current.dest.remove();
        markersRef.current.dest = undefined;
      }

      // 2. Store Hub Pin (show if distinct from destination)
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
          markersRef.current.store = new (ml as any).Marker({
            element: createDestinationPinElement("store", storeLocation.label || "Store Hub"),
            anchor: "bottom",
          })
            .setLngLat([storeLocation.lng, storeLocation.lat])
            .addTo(map);
        } else {
          markersRef.current.store.setLngLat([storeLocation.lng, storeLocation.lat]);
        }
        bounds.extend([storeLocation.lng, storeLocation.lat]);
        pointsCount++;
      } else if (markersRef.current.store) {
        markersRef.current.store.remove();
        markersRef.current.store = undefined;
      }

      // 3. Route Polyline + Progressive Split (Origin -> Destination)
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
            (!splitCheck || splitCheck.offRouteMeters > 55) &&
            Date.now() - lastRouteFetchRef.current.at > 8000) ||
          Math.abs(
            (fullRouteRef.current[fullRouteRef.current.length - 1]?.[0] ?? 0) -
              destinationLocation.lat
          ) > 0.0004;

        if (needRefetch) {
          lastRouteFetchRef.current = { key, at: Date.now() };
          try {
            const routeResult = await computeRoute(
              { latitude: routeStart.lat, longitude: routeStart.lng },
              { latitude: destinationLocation.lat, longitude: destinationLocation.lng },
              "TWO_WHEELER"
            );
            if (cancelled) return;
            if (routeResult?.polyline) {
              const decoded = decodePolyline(routeResult.polyline);
              if (decoded && decoded.length > 1) {
                fullRouteRef.current = decoded.map((pt) => [pt.latitude, pt.longitude]);
                lastSegHintRef.current = 0;
                routeStatsRef.current = {
                  totalKm: Math.max(0.1, routeResult.distanceKm),
                  totalMins: Math.max(1, routeResult.etaMinutes),
                };
                setRoadRemainingMeters(routeResult.distanceMeters || Math.round(routeResult.distanceKm * 1000));
                setRoadEtaMins(routeResult.etaMinutes);
              }
            }
          } catch {
            if (fullRouteRef.current.length < 2) {
              fullRouteRef.current = [
                [routeStart.lat, routeStart.lng],
                [destinationLocation.lat, destinationLocation.lng],
              ];
            }
          }
        }
      }

      // 4. Rider Scooter Marker (road-snapped + 60FPS glide)
      let displayRiderPos: { lat: number; lng: number } | null = null;
      if (riderLocation?.lat && riderLocation?.lng) {
        let heading = Number(riderLocation.heading || 0);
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
            phase === "pickup" && storeDistinct && storeLocation
              ? ([
                  [destinationLocation!.lat, destinationLocation!.lng],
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
          markersRef.current.rider = new (ml as any).Marker({
            element: createCaptainPuckElement("online", "scooter"),
            rotationAlignment: "map",
          })
            .setLngLat([displayRiderPos.lng, displayRiderPos.lat])
            .setRotation(heading)
            .addTo(map);
          animatedRiderPosRef.current = { ...displayRiderPos };
          animatedHeadingRef.current = heading;
        } else {
          animateRiderMarker(displayRiderPos, heading);
        }

        bounds.extend([displayRiderPos.lng, displayRiderPos.lat]);
        pointsCount++;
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
        pointsCount > 0 &&
        (lastPhaseFittedRef.current !== currentPhaseKey ||
          (pointsCount >= 2 && fittedPointsCountRef.current < 2));

      if (shouldFit) {
        lastPhaseFittedRef.current = currentPhaseKey;
        fittedPointsCountRef.current = pointsCount;
        if (pointsCount > 1) {
          try {
            map.fitBounds(bounds, { padding: 52, maxZoom: 16.2, pitch: 28, duration: 750 });
          } catch { }
        } else {
          const single = displayRiderPos || destinationLocation || storeLocation || defaultCenter;
          map.flyTo({ center: [single.lng, single.lat], zoom: 15.6, pitch: 28, duration: 600 });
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
    const { map, ml } = ctrl;
    const bounds = new (ml as any).LngLatBounds();
    let count = 0;
    if (riderLocation?.lat && riderLocation?.lng) {
      bounds.extend([riderLocation.lng, riderLocation.lat]);
      count++;
    }
    if (destinationLocation?.lat && destinationLocation?.lng) {
      bounds.extend([destinationLocation.lng, destinationLocation.lat]);
      count++;
    }
    if (storeLocation?.lat && storeLocation?.lng) {
      bounds.extend([storeLocation.lng, storeLocation.lat]);
      count++;
    }
    if (count > 1) {
      map.fitBounds(bounds, { padding: 52, maxZoom: 16.2, pitch: 28, duration: 750 });
    } else if (count === 1) {
      const target = riderLocation || destinationLocation || storeLocation || defaultCenter;
      map.flyTo({ center: [target.lng, target.lat], zoom: 16, pitch: 28, duration: 700 });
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

  return (
    <div
      className={`relative w-full overflow-hidden bg-[#F6F8FA] select-none ${heightClassName}`}
    >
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
            onClick={() => ctrlRef.current?.map.zoomIn({ duration: 220 })}
            className="flex size-8 items-center justify-center rounded-full border border-[#DDE5ED] bg-white/95 text-[#0C0C0C] hover:bg-white active:scale-95 transition-transform cursor-pointer"
            title="Zoom in"
            aria-label="Zoom in"
          >
            <ZoomIn className="size-3.5" />
          </button>
          <button
            type="button"
            onClick={() => ctrlRef.current?.map.zoomOut({ duration: 220 })}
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
