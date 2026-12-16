/**
 * `<GoogleMapView />` — Unified MapLibre GL live-map surface (zero Google JS key popups).
 */

import { useEffect, useRef, type ReactNode } from "react";
import { createBlinkitMap, type MapLibreController } from "../../lib/maplibre-engine";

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

const TONE_COLOR: Record<NonNullable<MapPoint["tone"]>, string> = {
  primary: "#2563eb",
  secondary: "#16a34a",
  muted: "#64748b",
};

export function GoogleMapView({
  center,
  markers = [],
  path,
  zoom = 14,
  className = "h-64",
  interactive = true,
  onPick,
}: GoogleMapViewProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const ctrlRef = useRef<MapLibreController | null>(null);
  const markersRef = useRef<any[]>([]);
  const onPickRef = useRef(onPick);
  onPickRef.current = onPick;

  useEffect(() => {
    let active = true;
    if (!containerRef.current) return;
    const start = center ?? markers[0] ?? DEFAULT_CENTER;

    void createBlinkitMap(containerRef.current, {
      center: { lat: start.latitude, lng: start.longitude },
      zoom,
      interactive,
      onClickPoint: (pt) => onPickRef.current?.({ latitude: pt.lat, longitude: pt.lng }),
    }).then((ctrl) => {
      if (!active) {
        ctrl.destroy();
        return;
      }
      ctrlRef.current = ctrl;
    });

    return () => {
      active = false;
      for (const m of markersRef.current) m?.remove?.();
      markersRef.current = [];
      ctrlRef.current?.destroy();
      ctrlRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const ctrl = ctrlRef.current;
    if (!ctrl) return;
    const { map, ml } = ctrl;

    for (const m of markersRef.current) m?.remove?.();
    markersRef.current = [];

    const bounds = new (ml as any).LngLatBounds();
    let bounded = false;

    for (const marker of markers) {
      const el = document.createElement("div");
      el.style.width = "16px";
      el.style.height = "16px";
      el.style.borderRadius = "9999px";
      el.style.backgroundColor = TONE_COLOR[marker.tone ?? "primary"];
      el.style.border = "2.5px solid #ffffff";
      el.style.boxShadow = "0 2px 6px rgba(0,0,0,0.3)";

      const m = new (ml as any).Marker({ element: el })
        .setLngLat([marker.longitude, marker.latitude])
        .addTo(map);
      markersRef.current.push(m);
      bounds.extend([marker.longitude, marker.latitude]);
      bounded = true;
    }

    if (path && path.length > 1) {
      ctrl.setRoutes({
        coords: path.map((pt) => [pt.latitude, pt.longitude] as [number, number]),
        lineColor: TONE_COLOR.primary,
        casingColor: "#1E3A8A",
      });
      for (const pt of path) {
        bounds.extend([pt.longitude, pt.latitude]);
        bounded = true;
      }
    } else {
      ctrl.clearRoutes();
    }

    if (bounded) {
      try {
        map.fitBounds(bounds, { padding: 48, maxZoom: 16 });
      } catch {}
    } else if (center) {
      map.jumpTo({ center: [center.longitude, center.latitude], zoom });
    }
  }, [center, markers, path, zoom]);

  return <div ref={containerRef} className={`w-full overflow-hidden rounded-2xl ${className}`} />;
}
