/**
 * `<GoogleMapView />` — Unified Google Maps JS SDK surface for Admin Console.
 *
 * Uses `createQuickPressGoogleMap` (`styles[]` Blinkit daylight theme or optional
 * Cloud Vector Map ID), custom HTML markers, Google Polylines, and service radius Circles.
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
  onCenterChange?: ((point: { latitude: number; longitude: number }) => void) | undefined;
  onDragStateChange?: ((isDragging: boolean) => void) | undefined;
  fallback?: ReactNode | undefined;
};

const DEFAULT_CENTER: MapPoint = { latitude: 27.813, longitude: 78.647 };

export function GoogleMapView({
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
}: GoogleMapViewProps) {
  const container = useRef<HTMLDivElement | null>(null);
  const ctrlRef = useRef<GoogleMapController | null>(null);
  const markerHandlesRef = useRef<GoogleHtmlMarkerHandle[]>([]);
  const radiusCircleRef = useRef<any>(null);
  const callbacksRef = useRef({ onPick, onCenterChange, onDragStateChange });
  callbacksRef.current = { onPick, onCenterChange, onDragStateChange };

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
    if (typeof window === "undefined" || !container.current) return;

    const start = center ?? markers[0] ?? DEFAULT_CENTER;
    void createQuickPressGoogleMap(container.current, {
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
      .catch((err: unknown) => {
        if (active) {
          setErrorMsg(err instanceof Error ? err.message : "Google Maps could not be initialized.");
        }
      });

    return () => {
      active = false;
      markerHandlesRef.current.forEach((m) => m.remove());
      markerHandlesRef.current = [];
      radiusCircleRef.current?.setMap(null);
      radiusCircleRef.current = null;
      ctrlRef.current?.destroy();
      ctrlRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const ctrl = ctrlRef.current;
    if (!ready || !ctrl || !center) return;
    const cur = ctrl.map.getCenter();
    const curZoom = ctrl.map.getZoom();
    const latDiff = cur ? Math.abs(cur.lat() - center.latitude) : 1;
    const lngDiff = cur ? Math.abs(cur.lng() - center.longitude) : 1;
    const zoomDiff = Math.abs((curZoom ?? zoom) - zoom);
    if (latDiff > 0.0001 || lngDiff > 0.0001) {
      ctrl.map.panTo({ lat: center.latitude, lng: center.longitude });
    }
    if (zoomDiff > 0.4) {
      ctrl.map.setZoom(zoom);
    }
  }, [ready, center?.latitude, center?.longitude, zoom]);

  useEffect(() => {
    const ctrl = ctrlRef.current;
    if (!ready || !ctrl) return;
    const { map, gm } = ctrl;

    markerHandlesRef.current.forEach((m) => m.remove());
    markerHandlesRef.current = [];

    const bounds = new gm.maps.LatLngBounds();
    let bounded = false;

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
      bounds.extend({ lat: marker.latitude, lng: marker.longitude });
      bounded = true;
    }

    if (path && path.length > 1) {
      ctrl.setRoutes({
        coords: path.map((p) => [p.latitude, p.longitude]),
        lineColor: "#05AC5F",
        casingColor: "#FFFFFF",
        showDirectionArrows: true,
      });
      for (const p of path) {
        bounds.extend({ lat: p.latitude, lng: p.longitude });
        bounded = true;
      }
    } else {
      ctrl.clearRoutes();
    }

    const focus = center ?? markers[0];
    if (radiusKm && radiusKm > 0 && focus) {
      if (!radiusCircleRef.current) {
        radiusCircleRef.current = new gm.maps.Circle({
          map,
          center: { lat: focus.latitude, lng: focus.longitude },
          radius: radiusKm * 1000,
          strokeColor: "#05AC5F",
          strokeOpacity: 0.75,
          strokeWeight: 2,
          fillColor: "#05AC5F",
          fillOpacity: 0.1,
          zIndex: 5,
        });
      } else {
        radiusCircleRef.current.setCenter({ lat: focus.latitude, lng: focus.longitude });
        radiusCircleRef.current.setRadius(radiusKm * 1000);
      }
      const cBounds = radiusCircleRef.current.getBounds();
      if (cBounds) {
        bounds.union(cBounds);
        bounded = true;
      }
    } else if (radiusCircleRef.current) {
      radiusCircleRef.current.setMap(null);
      radiusCircleRef.current = null;
    }

    if (bounded && (markers.length > 1 || (path?.length ?? 0) > 1 || radiusKm)) {
      try {
        map.fitBounds(bounds, 48);
      } catch {
        /* ignore */
      }
    }
  }, [ready, markers, path, radiusKm, center]);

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
      <div ref={container} className="absolute inset-0 size-full z-0" />
      {!ready ? (
        <div className="absolute inset-0 flex items-center justify-center bg-muted/60 animate-pulse z-10">
          <div className="size-8 rounded-full border-2 border-[#05AC5F] border-t-transparent animate-spin" />
        </div>
      ) : null}
    </div>
  );
}
