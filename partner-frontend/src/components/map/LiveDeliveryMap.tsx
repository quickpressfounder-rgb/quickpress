import { useEffect, useRef, useState } from "react";
import { Crosshair, Moon, Sun, ZoomIn, ZoomOut } from "lucide-react";
import { computeRoute, decodePolyline } from "@/api/core/maps-api";
import {
  createBlinkitMap,
  createCaptainPuckElement,
  createDestinationPinElement,
  type MapLibreController,
  type RiderMapLayerType,
} from "@/lib/maplibre-engine";

export type MapCoordinate = {
  lat: number;
  lng: number;
  label?: string;
  sublabel?: string;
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
  const ctrlRef = useRef<MapLibreController | null>(null);
  const markersRef = useRef<{ rider?: any; dest?: any; store?: any }>({});
  const lastRouteKeyRef = useRef("");
  const fittedPointsCountRef = useRef<number>(0);
  const lastPhaseFittedRef = useRef<string | null>(null);

  const [mapReady, setMapReady] = useState(false);
  const [distanceKm, setDistanceKm] = useState<number | null>(null);
  const [etaMins, setEtaMins] = useState<number | null>(null);
  const [layer, setLayer] = useState<RiderMapLayerType>("roadmap");

  const defaultCenter = { lat: 27.813, lng: 78.647 };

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
    void createBlinkitMap(mapContainerRef.current, {
      center: { lat: initialCenter.lat, lng: initialCenter.lng },
      zoom: 15,
      pitch: 24,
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

  useEffect(() => {
    const ctrl = ctrlRef.current;
    if (!mapReady || !ctrl) return;
    const { map, ml } = ctrl;
    let cancelled = false;

    void (async () => {
      const bounds = new (ml as any).LngLatBounds();
      let pointsCount = 0;

      if (riderLocation?.lat && riderLocation?.lng) {
        if (!markersRef.current.rider) {
          markersRef.current.rider = new (ml as any).Marker({
            element: createCaptainPuckElement(),
          })
            .setLngLat([riderLocation.lng, riderLocation.lat])
            .addTo(map);
        } else {
          markersRef.current.rider.setLngLat([riderLocation.lng, riderLocation.lat]);
        }
        bounds.extend([riderLocation.lng, riderLocation.lat]);
        pointsCount++;
      }

      if (storeLocation?.lat && storeLocation?.lng) {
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
      }

      if (destinationLocation?.lat && destinationLocation?.lng) {
        if (!markersRef.current.dest) {
          markersRef.current.dest = new (ml as any).Marker({
            element: createDestinationPinElement("customer", destinationLocation.label || "Customer"),
            anchor: "bottom",
          })
            .setLngLat([destinationLocation.lng, destinationLocation.lat])
            .addTo(map);
        } else {
          markersRef.current.dest.setLngLat([destinationLocation.lng, destinationLocation.lat]);
        }
        bounds.extend([destinationLocation.lng, destinationLocation.lat]);
        pointsCount++;
      }

      const p1 = riderLocation || storeLocation;
      const p2 = destinationLocation || storeLocation;
      if (p1?.lat && p1?.lng && p2?.lat && p2?.lng && (Math.abs(p1.lat - p2.lat) > 0.0002 || Math.abs(p1.lng - p2.lng) > 0.0002)) {
        const key = `${p1.lat.toFixed(3)},${p1.lng.toFixed(3)}->${p2.lat.toFixed(3)},${p2.lng.toFixed(3)}`;
        if (lastRouteKeyRef.current !== key) {
          lastRouteKeyRef.current = key;
          let coords: [number, number][] = [
            [p1.lat, p1.lng],
            [p2.lat, p2.lng],
          ];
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
                coords = decoded.map((pt) => [pt.latitude, pt.longitude]);
                setDistanceKm(Number(res.distanceKm.toFixed(1)));
                setEtaMins(res.etaMinutes);
              }
            }
          } catch { }
          ctrl.setRoutes({
            coords,
            lineColor: "#05AC5F",
            casingColor: "#FFFFFF",
            showDirectionArrows: true,
          });
        }
      }

      const currentPhase = phase || "pickup";
      const shouldFit =
        pointsCount > 0 &&
        (lastPhaseFittedRef.current !== currentPhase ||
          (pointsCount >= 2 && fittedPointsCountRef.current < 2));

      if (shouldFit) {
        lastPhaseFittedRef.current = currentPhase;
        fittedPointsCountRef.current = pointsCount;
        if (pointsCount > 1) {
          try {
            map.fitBounds(bounds, { padding: 44, maxZoom: 16, duration: 700 });
          } catch { }
        } else {
          const single = storeLocation || riderLocation || destinationLocation || defaultCenter;
          map.flyTo({ center: [single.lng, single.lat], zoom: 15.5, duration: 600 });
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [mapReady, riderLocation, destinationLocation, storeLocation, phase]);

  const handleRecenter = () => {
    const focus = storeLocation || riderLocation || destinationLocation || defaultCenter;
    ctrlRef.current?.map.flyTo({ center: [focus.lng, focus.lat], zoom: 16, pitch: 24, duration: 750 });
  };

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
            onClick={() => ctrlRef.current?.map.zoomIn({ duration: 220 })}
            className="flex size-8 items-center justify-center rounded-xl bg-white/95 backdrop-blur-md text-slate-700 shadow-md border border-slate-200 hover:bg-slate-50 active:scale-95 transition-transform cursor-pointer"
            title="Zoom in"
          >
            <ZoomIn className="size-4" />
          </button>
          <button
            type="button"
            onClick={() => ctrlRef.current?.map.zoomOut({ duration: 220 })}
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
