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
  phase = "pickup",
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
  const lastRouteKeyRef = useRef("");
  const fittedPointsCountRef = useRef<number>(0);
  const lastPhaseFittedRef = useRef<string | null>(null);
  const animatedPosRef = useRef<{ lat: number; lng: number } | null>(null);
  const animatedHeadingRef = useRef<number>(0);
  const prevRawRiderRef = useRef<{ lat: number; lng: number } | null>(null);
  const animFrameRef = useRef<number | null>(null);

  const [mapReady, setMapReady] = useState(false);
  const [mapError, setMapError] = useState<string | null>(null);
  const [distanceKm, setDistanceKm] = useState<number | null>(null);
  const [etaMins, setEtaMins] = useState<number | null>(null);
  const [layer, setLayer] = useState<OlaMapLayerType>("roadmap");

  const defaultCenter = { lat: 27.813, lng: 78.647 };

  const animateRiderMarker = useCallback(
    (targetPos: { lat: number; lng: number }, targetHeading: number, durationMs = 1800) => {
      const marker = markersRef.current.rider;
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
        const t = Math.min(1, (now - startTime) / durationMs);
        const ease = -(Math.cos(Math.PI * t) - 1) / 2;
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
        } catch {
          /* ignore */
        }
        if (t < 1) animFrameRef.current = requestAnimationFrame(frame);
        else animFrameRef.current = null;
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
    const fromLoc = riderLocation || storeLocation;
    const toLoc = destinationLocation || storeLocation;
    if (fromLoc && toLoc && fromLoc !== toLoc) {
      const dist = getDistanceKm(fromLoc.lat, fromLoc.lng, toLoc.lat, toLoc.lng);
      setDistanceKm(dist);
      setEtaMins(Math.max(2, Math.round((dist / 20) * 60)));
    } else {
      setDistanceKm(null);
      setEtaMins(null);
    }
  }, [riderLocation, destinationLocation, storeLocation]);

  useEffect(() => {
    let mounted = true;
    if (typeof window === "undefined" || !mapContainerRef.current) return;

    const initialCenter = storeLocation || riderLocation || destinationLocation || defaultCenter;
    void createQuickPressOlaMap(mapContainerRef.current, {
      center: { lat: initialCenter.lat, lng: initialCenter.lng },
      zoom: 15,
      tilt: 24,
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

      if (storeLocation?.lat && storeLocation?.lng) {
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

      if (destinationLocation?.lat && destinationLocation?.lng) {
        if (!markersRef.current.dest) {
          markersRef.current.dest = createOlaHtmlMarker({
            map,
            maplibregl,
            position: { lat: destinationLocation.lat, lng: destinationLocation.lng },
            element: createDestinationPinElement("customer", destinationLocation.label || "Customer"),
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

      const p1 = riderLocation || storeLocation;
      const p2 = destinationLocation || storeLocation;
      if (p1?.lat && p1?.lng && p2?.lat && p2?.lng && (Math.abs(p1.lat - p2.lat) > 0.0002 || Math.abs(p1.lng - p2.lng) > 0.0002)) {
        const key = `${p1.lat.toFixed(3)},${p1.lng.toFixed(3)}->${p2.lat.toFixed(3)},${p2.lng.toFixed(3)}`;
        if (lastRouteKeyRef.current !== key) {
          lastRouteKeyRef.current = key;
          try {
            const res = await computeRoute(
              { latitude: p1.lat, longitude: p1.lng },
              { latitude: p2.lat, longitude: p2.lng },
              "TWO_WHEELER"
            );
            if (cancelled) return;
            if (res?.polyline) {
              const decoded = decodePolyline(res.polyline);
              if (decoded.length > 1) {
                fullRouteRef.current = decoded.map((pt) => [pt.latitude, pt.longitude]);
                lastSegHintRef.current = 0;
                setDistanceKm(Number(res.distanceKm.toFixed(1)));
                setEtaMins(res.etaMinutes);
              }
            }
          } catch {
            /* preserve existing Ola route on transient failure */
          }
        }
      }

      if (riderLocation?.lat && riderLocation?.lng) {
        let heading =
          typeof riderLocation.heading === "number" && Number.isFinite(riderLocation.heading)
            ? riderLocation.heading
            : 0;
        if (!heading && prevRawRiderRef.current) {
          const moved = getDistanceKm(
            prevRawRiderRef.current.lat,
            prevRawRiderRef.current.lng,
            riderLocation.lat,
            riderLocation.lng
          );
          if (moved >= 0.004) {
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

        let displayPos = { lat: riderLocation.lat, lng: riderLocation.lng };
        if (fullRouteRef.current.length >= 2) {
          const split = snapAndSplitPolyline(
            { lat: riderLocation.lat, lng: riderLocation.lng },
            fullRouteRef.current,
            lastSegHintRef.current
          );
          lastSegHintRef.current = split.segmentIndex;
          if (split.offRouteMeters <= 35) displayPos = split.snapped;
          ctrl.setRoutes({
            coords: split.remainingCoords.length >= 2 ? split.remainingCoords : fullRouteRef.current,
            completedCoords: split.completedCoords,
            lineColor: phase === "delivery" ? "#2563EB" : "#05AC5F",
            casingColor: "#FFFFFF",
            showDirectionArrows: true,
          });
        }

        if (!markersRef.current.rider) {
          markersRef.current.rider = createOlaHtmlMarker({
            map,
            maplibregl,
            position: displayPos,
            element: createCaptainPuckElement("online", "scooter"),
            anchor: "center",
            rotation: heading,
            zIndex: 120,
          });
          animatedPosRef.current = { ...displayPos };
          animatedHeadingRef.current = heading;
        } else {
          animateRiderMarker(displayPos, heading);
        }
        boundsPts.push(displayPos);
      } else {
        if (markersRef.current.rider) {
          markersRef.current.rider.remove();
          markersRef.current.rider = undefined;
          animatedPosRef.current = null;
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

      const currentPhase = phase || "pickup";
      const shouldFit =
        boundsPts.length > 0 &&
        (lastPhaseFittedRef.current !== currentPhase ||
          (boundsPts.length >= 2 && fittedPointsCountRef.current < 2));

      if (shouldFit) {
        lastPhaseFittedRef.current = currentPhase;
        fittedPointsCountRef.current = boundsPts.length;
        ctrl.fitLatLngBounds(boundsPts, 48);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [mapReady, riderLocation, destinationLocation, storeLocation, phase, animateRiderMarker]);

  const handleRecenter = () => {
    const focus = storeLocation || riderLocation || destinationLocation || defaultCenter;
    ctrlRef.current?.panTo({ lat: focus.lat, lng: focus.lng });
    ctrlRef.current?.setZoom(16);
  };

  if (mapError) {
    return (
      <div className={`relative flex w-full items-center justify-center rounded-2xl border border-rose-200 bg-rose-50 px-4 text-center text-xs font-semibold text-rose-700 ${heightClassName}`}>
        {mapError}
      </div>
    );
  }

  return (
    <div className={`relative w-full overflow-hidden rounded-2xl border border-slate-200 bg-[#F6F8FA] shadow-sm select-none ${heightClassName}`}>
      <div ref={mapContainerRef} className="absolute inset-0 size-full z-0" />

      <div className="absolute top-3 left-3 z-10 flex flex-wrap items-center gap-1.5">
        <div className="flex items-center gap-2 rounded-xl bg-white/95 backdrop-blur-md px-3 py-1.5 shadow-md border border-slate-200 text-xs">
          <span className="flex size-2 rounded-full bg-[#05AC5F]" />
          <span className="font-bold text-slate-900">
            {phase === "pickup" ? "Captain Arriving" : "Captain Delivering"}
          </span>
          {distanceKm !== null ? (
            <>
              <span className="text-slate-300">·</span>
              <span className="font-black text-[#048A4C]">{distanceKm} km</span>
            </>
          ) : null}
          {etaMins !== null ? (
            <>
              <span className="text-slate-300">·</span>
              <span className="font-bold text-slate-600">~{etaMins} mins</span>
            </>
          ) : null}
        </div>
      </div>

      {showControls ? (
        <div className="absolute top-3 right-3 z-10 flex flex-col gap-1.5">
          <button
            type="button"
            onClick={handleRecenter}
            className="flex size-8 items-center justify-center rounded-xl bg-white/95 backdrop-blur-md text-slate-700 shadow-md border border-slate-200 hover:bg-slate-50 active:scale-95 transition-transform cursor-pointer"
            title="Recenter"
          >
            <Crosshair className="size-4 text-[#05AC5F]" />
          </button>
          <button
            type="button"
            onClick={() => setLayer((p) => (p === "night" ? "roadmap" : "night"))}
            className="flex size-8 items-center justify-center rounded-xl bg-white/95 backdrop-blur-md text-slate-700 shadow-md border border-slate-200 hover:bg-slate-50 active:scale-95 transition-transform cursor-pointer"
            title="Toggle Night View"
          >
            {layer === "night" ? <Sun className="size-4 text-amber-500" /> : <Moon className="size-4 text-indigo-500" />}
          </button>
          <button
            type="button"
            onClick={() => {
              const cur = ctrlRef.current?.getZoom() ?? 15;
              ctrlRef.current?.setZoom(Math.min(20, cur + 1));
            }}
            className="flex size-8 items-center justify-center rounded-xl bg-white/95 backdrop-blur-md text-slate-700 shadow-md border border-slate-200 hover:bg-slate-50 active:scale-95 transition-transform cursor-pointer"
            title="Zoom in"
          >
            <ZoomIn className="size-4" />
          </button>
          <button
            type="button"
            onClick={() => {
              const cur = ctrlRef.current?.getZoom() ?? 15;
              ctrlRef.current?.setZoom(Math.max(4, cur - 1));
            }}
            className="flex size-8 items-center justify-center rounded-xl bg-white/95 backdrop-blur-md text-slate-700 shadow-md border border-slate-200 hover:bg-slate-50 active:scale-95 transition-transform cursor-pointer"
            title="Zoom out"
          >
            <ZoomOut className="size-4" />
          </button>
        </div>
      ) : null}
    </div>
  );
}
