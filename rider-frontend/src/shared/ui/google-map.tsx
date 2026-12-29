/**
 * `<GoogleMapView />` — Unified Google Maps JS SDK surface for Rider App.
 */

import { useEffect, useRef, useState, type ReactNode } from "react";

import {
  createDestinationPinElement,
  createGoogleHtmlMarker,
  createQuickPressGoogleMap,
  type GoogleHtmlMarkerHandle,
  type GoogleMapController,
} from "@/lib/google-maps-engine";
import { subscribeGoogleMapsAuthError } from "@/shared/lib/google-maps-loader";

export type MapPoint = {
  id?: string;
  latitude: number;
  longitude: number;
  label?: string;
  tone?: "primary" | "secondary" | "muted";
};

export type GoogleMapViewProps = {
  center?: MapPoint | undefined;
  markers?: MapPoint[] | undefined;
  path?: { latitude: number; longitude: number }[] | undefined;
  radiusKm?: number | undefined;
  zoom?: number | undefined;
  className?: string | undefined;
  interactive?: boolean | undefined;
  onPick?: ((point: { latitude: number; longitude: number }) => void) | undefined;
  fallback?: ReactNode | undefined;
};

const DEFAULT_CENTER: MapPoint = { latitude: 27.813, longitude: 78.647 };

export function GoogleMapView({
  center,
  markers = [],
  path,
  zoom = 14,
  className = "h-64",
  interactive = true,
  onPick,
  fallback = null,
}: GoogleMapViewProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const ctrlRef = useRef<GoogleMapController | null>(null);
  const markerHandlesRef = useRef<GoogleHtmlMarkerHandle[]>([]);
  const onPickRef = useRef(onPick);
  onPickRef.current = onPick;

  const [ready, setReady] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    const unsub = subscribeGoogleMapsAuthError((reason) => {
      setErrorMsg(reason);
    });
    return unsub;
  }, []);

  useEffect(() => {
    let active = true;
    if (!containerRef.current) return;
    const start = center ?? markers[0] ?? DEFAULT_CENTER;

    void createQuickPressGoogleMap(containerRef.current, {
      center: { lat: start.latitude, lng: start.longitude },
      zoom,
      interactive,
      onClickPoint: (pt) => onPickRef.current?.({ latitude: pt.lat, longitude: pt.lng }),
    })
      .then((ctrl) => {
        if (!active) {
          ctrl.destroy();
          return;
        }
        ctrlRef.current = ctrl;
        setReady(true);
      })
      .catch((err: unknown) => {
        if (active) {
          setErrorMsg(err instanceof Error ? err.message : "Google Maps could not be initialized.");
        }
      });

    return () => {
      active = false;
      for (const m of markerHandlesRef.current) m.remove();
      markerHandlesRef.current = [];
      ctrlRef.current?.destroy();
      ctrlRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const ctrl = ctrlRef.current;
    if (!ready || !ctrl) return;
    const { map, gm } = ctrl;

    for (const m of markerHandlesRef.current) m.remove();
    markerHandlesRef.current = [];

    const pointsToFit: { lat: number; lng: number }[] = [];

    for (const marker of markers) {
      const kind = marker.tone === "secondary" ? "store" : "customer";
      const el = createDestinationPinElement(kind, marker.label || undefined);
      const handle = createGoogleHtmlMarker({
        map,
        gm,
        position: { lat: marker.latitude, lng: marker.longitude },
        element: el,
        anchor: "bottom",
        zIndex: 90,
      });
      markerHandlesRef.current.push(handle);
      pointsToFit.push({ lat: marker.latitude, lng: marker.longitude });
    }

    if (path && path.length > 1) {
      ctrl.setRoutes({
        coords: path.map((pt) => [pt.latitude, pt.longitude] as [number, number]),
        lineColor: "#05AC5F",
        casingColor: "#FFFFFF",
        showDirectionArrows: true,
      });
      for (const pt of path) {
        pointsToFit.push({ lat: pt.latitude, lng: pt.longitude });
      }
    } else {
      ctrl.clearRoutes();
    }

    if (pointsToFit.length > 0) {
      try {
        ctrl.fitLatLngBounds(pointsToFit, 48);
      } catch {
        /* ignore */
      }
    } else if (center) {
      map.panTo({ lat: center.latitude, lng: center.longitude });
      map.setZoom(zoom);
    }
  }, [ready, center, markers, path, zoom]);

  if (errorMsg) {
    if (fallback) return <>{fallback}</>;
    return (
      <div className={`relative flex w-full items-center justify-center rounded-2xl border border-rose-200 bg-rose-50 px-4 text-center text-xs font-semibold text-rose-700 ${className}`}>
        {errorMsg}
      </div>
    );
  }

  return (
    <div className={`relative w-full overflow-hidden rounded-2xl bg-[#F6F8FA] ${className}`}>
      <div ref={containerRef} className="absolute inset-0 size-full z-0" />
      {!ready ? (
        <div className="absolute inset-0 flex items-center justify-center bg-muted/60 animate-pulse z-10">
          <div className="size-8 rounded-full border-2 border-[#05AC5F] border-t-transparent animate-spin" />
        </div>
      ) : null}
    </div>
  );
}
