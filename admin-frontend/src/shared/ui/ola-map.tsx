/**
 * `<OlaMapView />` — Unified MapLibre + Ola Maps surface for Admin Console.
 */

import { useEffect, useRef, useState, type ReactNode } from "react";

import {
  createDestinationPinElement,
  createOlaHtmlMarker,
  createQuickPressOlaMap,
  type OlaHtmlMarkerHandle,
  type OlaMapController,
} from "@/lib/ola-maps-engine";
import { subscribeOlaMapsError } from "@/shared/lib/ola-maps-loader";

export type MapPoint = {
  id?: string;
  latitude: number;
  longitude: number;
  label?: string;
  tone?: "primary" | "secondary" | "muted";
};

export type OlaMapViewProps = {
  center?: MapPoint | undefined;
  markers?: MapPoint[] | undefined;
  path?: { latitude: number; longitude: number }[] | undefined;
  radiusKm?: number | undefined;
  zoom?: number | undefined;
  className?: string | undefined;
  interactive?: boolean | undefined;
  onPick?: ((point: { latitude: number; longitude: number }) => void) | undefined;
  onCenterChange?: ((point: { latitude: number; longitude: number }) => void) | undefined;
  onDragStateChange?: ((isDragging: boolean) => void) | undefined;
  fallback?: ReactNode | undefined;
};

const DEFAULT_CENTER: MapPoint = { latitude: 27.813, longitude: 78.647 };

export function OlaMapView({
  center,
  markers = [],
  path,
  radiusKm,
  zoom = 15,
  className = "h-64",
  interactive = true,
  onPick,
  onCenterChange,
  onDragStateChange,
  fallback = null,
}: OlaMapViewProps) {
  const container = useRef<HTMLDivElement | null>(null);
  const ctrlRef = useRef<OlaMapController | null>(null);
  const markerHandlesRef = useRef<OlaHtmlMarkerHandle[]>([]);
  const callbacksRef = useRef({ onPick, onCenterChange, onDragStateChange });
  callbacksRef.current = { onPick, onCenterChange, onDragStateChange };

  const [ready, setReady] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    return subscribeOlaMapsError((reason) => {
      setErrorMsg(reason);
    });
  }, []);

  useEffect(() => {
    let active = true;
    if (typeof window === "undefined" || !container.current) return;

    const start = center ?? markers[0] ?? DEFAULT_CENTER;
    void createQuickPressOlaMap(container.current, {
      center: { lat: start.latitude, lng: start.longitude },
      zoom,
      layer: "roadmap",
      interactive,
      onClickPoint: (pt) => callbacksRef.current.onPick?.({ latitude: pt.lat, longitude: pt.lng }),
      onDragStateChange: (d) => callbacksRef.current.onDragStateChange?.(d),
      onCenterChange: (pt) => callbacksRef.current.onCenterChange?.({ latitude: pt.lat, longitude: pt.lng }),
    })
      .then((ctrl) => {
        if (!active) {
          ctrl.destroy();
          return;
        }
        ctrlRef.current = ctrl;
        setReady(true);
      })
      .catch(() => {
        if (active) {
          setErrorMsg("Unable to load map right now. Please try again.");
        }
      });

    return () => {
      active = false;
      markerHandlesRef.current.forEach((m) => m.remove());
      markerHandlesRef.current = [];
      ctrlRef.current?.destroy();
      ctrlRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const ctrl = ctrlRef.current;
    if (!ready || !ctrl || !center) return;
    const cur = ctrl.getCenter();
    const curZoom = ctrl.getZoom();
    const latDiff = cur ? Math.abs(cur.lat - center.latitude) : 1;
    const lngDiff = cur ? Math.abs(cur.lng - center.longitude) : 1;
    const zoomDiff = Math.abs(curZoom - zoom);
    if (latDiff > 0.0001 || lngDiff > 0.0001) {
      ctrl.panTo({ lat: center.latitude, lng: center.longitude });
    }
    if (zoomDiff > 0.4) {
      ctrl.setZoom(zoom);
    }
  }, [ready, center?.latitude, center?.longitude, zoom]);

  useEffect(() => {
    const ctrl = ctrlRef.current;
    if (!ready || !ctrl) return;
    const { map, maplibregl } = ctrl;

    markerHandlesRef.current.forEach((m) => m.remove());
    markerHandlesRef.current = [];

    for (const marker of markers) {
      const kind = marker.tone === "secondary" ? "store" : "customer";
      const el = createDestinationPinElement(kind, marker.label || undefined);
      const handle = createOlaHtmlMarker({
        map,
        maplibregl,
        position: { lat: marker.latitude, lng: marker.longitude },
        element: el,
        anchor: "bottom",
        zIndex: 90,
      });
      markerHandlesRef.current.push(handle);
    }

    if (path && path.length > 1) {
      ctrl.setRoutes({
        coords: path.map((p) => [p.latitude, p.longitude]),
        lineColor: "#05AC5F",
        casingColor: "#FFFFFF",
        showDirectionArrows: true,
      });
    } else {
      ctrl.clearRoutes();
    }

    const focus = center ?? markers[0];
    if (radiusKm && radiusKm > 0 && focus) {
      ctrl.setCircle({ lat: focus.latitude, lng: focus.longitude }, radiusKm * 1000);
    } else {
      ctrl.setCircle(null, 0);
    }
  }, [ready, markers, path, radiusKm, center]);

  if (errorMsg) {
    if (fallback) return <>{fallback}</>;
    return (
      <div className={`relative flex w-full items-center justify-center rounded-2xl border border-[#DDE5ED] bg-[#F9FAFC] px-4 text-center text-xs font-semibold text-[#4A5568] ${className}`}>
        {errorMsg}
      </div>
    );
  }

  return (
    <div className={`relative w-full overflow-hidden bg-[#F6F8FA] ${className}`}>
      <div ref={container} className="absolute inset-0 size-full z-0" />
      {!ready ? (
        <div className="absolute inset-0 flex items-center justify-center bg-muted/60 animate-pulse z-10">
          <div className="size-8 rounded-full border-2 border-[#05AC5F] border-t-transparent animate-spin" />
        </div>
      ) : null}
    </div>
  );
}

