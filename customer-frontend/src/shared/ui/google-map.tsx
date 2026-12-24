/**
 * `<GoogleMapView />` — Unified Blinkit Vector MapLibre GL surface for QuickPress apps.
 *
 * Uses Blinkit-styled OpenFreeMap vector tiles cleanly across Address Pickers,
 * store previews, and live tracking cards with automatic OSM raster fallback
 * if WebGL or vector style fetching fails.
 */

import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  createBlinkitMap,
  createDestinationPinElement,
  type MapLibreController,
} from "../../lib/maplibre-engine";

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
  preferLeaflet?: boolean | undefined;
};

const DEFAULT_CENTER: MapPoint = { latitude: 28.6139, longitude: 77.209 };

const RADIUS_SOURCE_ID = "qp-radius-circle-src";
const RADIUS_FILL_LAYER_ID = "qp-radius-circle-fill";
const RADIUS_STROKE_LAYER_ID = "qp-radius-circle-stroke";

function buildCirclePolygonGeoJson(lat: number, lng: number, radiusKm: number, steps = 48) {
  const coords: [number, number][] = [];
  const dLat = radiusKm / 111.32;
  const dLng = radiusKm / (111.32 * Math.cos((lat * Math.PI) / 180));
  for (let i = 0; i <= steps; i++) {
    const theta = (i / steps) * 2 * Math.PI;
    coords.push([lng + dLng * Math.cos(theta), lat + dLat * Math.sin(theta)]);
  }
  return {
    type: "Feature",
    geometry: { type: "Polygon", coordinates: [coords] },
    properties: {},
  };
}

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
}: GoogleMapViewProps) {
  const container = useRef<HTMLDivElement | null>(null);
  const ctrlRef = useRef<MapLibreController | null>(null);
  const markerInstancesRef = useRef<any[]>([]);
  const callbacksRef = useRef({ onPick, onCenterChange, onDragStateChange });
  callbacksRef.current = { onPick, onCenterChange, onDragStateChange };

  const [ready, setReady] = useState(false);

  // 1. Initialize Blinkit Vector MapLibre surface
  useEffect(() => {
    let active = true;
    if (typeof window === "undefined" || !container.current) return;

    const start = center ?? markers[0] ?? DEFAULT_CENTER;
    void createBlinkitMap(container.current, {
      center: { lat: start.latitude, lng: start.longitude },
      zoom,
      pitch: 0,
      layer: "roadmap",
      interactive,
      onClickPoint: (pt) => callbacksRef.current.onPick?.({ latitude: pt.lat, longitude: pt.lng }),
      onDragStateChange: (d) => callbacksRef.current.onDragStateChange?.(d),
      onCenterChange: (pt) => callbacksRef.current.onCenterChange?.({ latitude: pt.lat, longitude: pt.lng }),
    }).then((ctrl) => {
      if (!active) {
        ctrl.destroy();
        return;
      }
      ctrlRef.current = ctrl;
      setReady(true);
    });

    return () => {
      active = false;
      markerInstancesRef.current.forEach((m) => m?.remove?.());
      markerInstancesRef.current = [];
      ctrlRef.current?.destroy();
      ctrlRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 2. Smooth Pan / Zoom when center prop updates from Search / GPS
  useEffect(() => {
    const ctrl = ctrlRef.current;
    if (!ready || !ctrl || !center) return;
    const cur = ctrl.map.getCenter();
    const curZoom = ctrl.map.getZoom();
    const latDiff = cur ? Math.abs(cur.lat - center.latitude) : 1;
    const lngDiff = cur ? Math.abs(cur.lng - center.longitude) : 1;
    const zoomDiff = Math.abs((curZoom ?? zoom) - zoom);
    if (latDiff > 0.0001 || lngDiff > 0.0001 || zoomDiff > 0.4) {
      ctrl.map.easeTo({
        center: [center.longitude, center.latitude],
        zoom,
        duration: 550,
      });
    }
  }, [ready, center?.latitude, center?.longitude, zoom]);

  // 3. Render markers, path, and service radius circle
  useEffect(() => {
    const ctrl = ctrlRef.current;
    if (!ready || !ctrl) return;
    const { map, ml } = ctrl;

    markerInstancesRef.current.forEach((m) => m?.remove?.());
    markerInstancesRef.current = [];

    for (const marker of markers) {
      const kind = marker.tone === "secondary" ? "store" : "customer";
      const el = createDestinationPinElement(kind, marker.label || undefined);
      const m = new (ml as any).Marker({ element: el, anchor: "bottom" })
        .setLngLat([marker.longitude, marker.latitude])
        .addTo(map);
      markerInstancesRef.current.push(m);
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

    const applyRadius = () => {
      if (!map.isStyleLoaded()) return;
      const focus = center ?? markers[0];
      if (radiusKm && radiusKm > 0 && focus) {
        const circleData = buildCirclePolygonGeoJson(focus.latitude, focus.longitude, radiusKm);
        const existing = map.getSource(RADIUS_SOURCE_ID);
        if (existing && typeof existing.setData === "function") {
          existing.setData(circleData);
        } else {
          map.addSource(RADIUS_SOURCE_ID, { type: "geojson", data: circleData });
          map.addLayer({
            id: RADIUS_FILL_LAYER_ID,
            type: "fill",
            source: RADIUS_SOURCE_ID,
            paint: { "fill-color": "#05AC5F", "fill-opacity": 0.1 },
          });
          map.addLayer({
            id: RADIUS_STROKE_LAYER_ID,
            type: "line",
            source: RADIUS_SOURCE_ID,
            paint: { "line-color": "#05AC5F", "line-width": 2, "line-opacity": 0.7 },
          });
        }
      } else {
        try {
          if (map.getLayer(RADIUS_FILL_LAYER_ID)) map.removeLayer(RADIUS_FILL_LAYER_ID);
          if (map.getLayer(RADIUS_STROKE_LAYER_ID)) map.removeLayer(RADIUS_STROKE_LAYER_ID);
          if (map.getSource(RADIUS_SOURCE_ID)) map.removeSource(RADIUS_SOURCE_ID);
        } catch { }
      }
    };

    if (map.isStyleLoaded()) {
      applyRadius();
    } else {
      map.once("style.load", applyRadius);
    }
  }, [ready, markers, path, radiusKm, center]);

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
