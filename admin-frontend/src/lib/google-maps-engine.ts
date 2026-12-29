/**
 * Unified QuickPress Google Maps Engine (100% Google Maps Platform JS SDK)
 *
 * Replaces all third-party Leaflet / MapLibre / OpenFreeMap / CartoDB / Esri
 * layers across QuickPress with an ultra-clean Blinkit-style Google Maps surface:
 *   • Custom QuickPress Daylight & Night Google `MapTypeStyle[]` themes
 *   • Automatic optional `VITE_GOOGLE_MAPS_MAP_ID` support for 3D Vector tilt/heading
 *   • 60FPS `OverlayView` markers with rotation (Top-Down Scooter, Nav Puck, Store & Customer Pins)
 *   • Progressive route ribbon (`completedCoords` faded + active casing/emerald + directional arrows)
 *   • Monotonic road-snapping (`snapAndSplitPolyline`) & shortest-path `lerpAngle`
 */

import {
  getGoogleMapsAuthError,
  googleMapsMapId,
  loadGoogleMaps,
} from "@/shared/lib/google-maps-loader";

export type GoogleMapLayerType = "roadmap" | "night" | "satellite" | "traffic";

export type RouteLineOptions = {
  coords: [number, number][];
  completedCoords?: [number, number][] | undefined;
  lineColor?: string | undefined;
  completedColor?: string | undefined;
  casingColor?: string | undefined;
  secondaryDashedCoords?: [number, number][] | undefined;
  secondaryColor?: string | undefined;
  turnHighlight?: { lat: number; lng: number } | null | undefined;
  showDirectionArrows?: boolean | undefined;
};

export type RouteSplitResult = {
  snapped: { lat: number; lng: number };
  segmentIndex: number;
  offRouteMeters: number;
  remainingMeters: number;
  completedCoords: [number, number][];
  remainingCoords: [number, number][];
};

export type GoogleHtmlMarkerHandle = {
  setPosition: (pos: { lat: number; lng: number }, rotationDeg?: number) => void;
  setRotation: (deg: number) => void;
  setVisible: (visible: boolean) => void;
  getElement: () => HTMLElement;
  remove: () => void;
};

export type GoogleMapController = {
  map: any;
  gm: any;
  setLayer: (layer: GoogleMapLayerType) => void;
  setRoutes: (opts: RouteLineOptions | null) => void;
  clearRoutes: () => void;
  fitLatLngBounds: (
    points: { lat: number; lng: number }[],
    padding?: number
  ) => void;
  destroy: () => void;
};

/** Blinkit-inspired clean daylight Google Maps styling (muted clutter, crisp streets) */
export const QUICKPRESS_GOOGLE_DAY_STYLE: any[] = [
  { elementType: "geometry", stylers: [{ color: "#F6F8FA" }] },
  { elementType: "labels.icon", stylers: [{ visibility: "off" }] },
  { elementType: "labels.text.fill", stylers: [{ color: "#475569" }] },
  { elementType: "labels.text.stroke", stylers: [{ color: "#FFFFFF" }, { weight: 3 }] },
  { featureType: "administrative", elementType: "geometry.stroke", stylers: [{ color: "#CBD5E1" }] },
  { featureType: "administrative.land_parcel", stylers: [{ visibility: "off" }] },
  { featureType: "landscape.man_made", elementType: "geometry.fill", stylers: [{ color: "#EEF2F6" }] },
  { featureType: "landscape.man_made", elementType: "geometry.stroke", stylers: [{ color: "#E2E8F0" }] },
  { featureType: "landscape.natural", elementType: "geometry.fill", stylers: [{ color: "#F1F5F9" }] },
  { featureType: "poi.business", stylers: [{ visibility: "off" }] },
  { featureType: "poi.government", stylers: [{ visibility: "off" }] },
  { featureType: "poi.medical", stylers: [{ visibility: "off" }] },
  { featureType: "poi.school", stylers: [{ visibility: "off" }] },
  { featureType: "poi.place_of_worship", stylers: [{ visibility: "off" }] },
  { featureType: "poi.park", elementType: "geometry.fill", stylers: [{ color: "#E6F4EA" }] },
  { featureType: "poi.park", elementType: "labels.text.fill", stylers: [{ color: "#15803D" }] },
  { featureType: "road", elementType: "geometry.fill", stylers: [{ color: "#FFFFFF" }] },
  { featureType: "road", elementType: "geometry.stroke", stylers: [{ color: "#DCE4EE" }] },
  { featureType: "road.local", elementType: "labels.text.fill", stylers: [{ color: "#64748B" }] },
  { featureType: "road.arterial", elementType: "labels.text.fill", stylers: [{ color: "#334155" }] },
  { featureType: "road.highway", elementType: "geometry.fill", stylers: [{ color: "#FEF3C7" }] },
  { featureType: "road.highway", elementType: "geometry.stroke", stylers: [{ color: "#F59E0B" }, { weight: 1 }] },
  { featureType: "road.highway", elementType: "labels.text.fill", stylers: [{ color: "#78350F" }] },
  { featureType: "transit", stylers: [{ visibility: "off" }] },
  { featureType: "water", elementType: "geometry.fill", stylers: [{ color: "#D7ECFC" }] },
  { featureType: "water", elementType: "labels.text.fill", stylers: [{ color: "#0369A1" }] },
];

/** Clean Night Mode Google Maps styling */
export const QUICKPRESS_GOOGLE_NIGHT_STYLE: any[] = [
  { elementType: "geometry", stylers: [{ color: "#0F172A" }] },
  { elementType: "labels.icon", stylers: [{ visibility: "off" }] },
  { elementType: "labels.text.fill", stylers: [{ color: "#94A3B8" }] },
  { elementType: "labels.text.stroke", stylers: [{ color: "#0F172A" }, { weight: 3 }] },
  { featureType: "landscape.man_made", elementType: "geometry.fill", stylers: [{ color: "#162033" }] },
  { featureType: "poi.business", stylers: [{ visibility: "off" }] },
  { featureType: "poi.government", stylers: [{ visibility: "off" }] },
  { featureType: "poi.park", elementType: "geometry.fill", stylers: [{ color: "#132A24" }] },
  { featureType: "road", elementType: "geometry.fill", stylers: [{ color: "#1E293B" }] },
  { featureType: "road", elementType: "geometry.stroke", stylers: [{ color: "#334155" }] },
  { featureType: "road.highway", elementType: "geometry.fill", stylers: [{ color: "#3B2F1E" }] },
  { featureType: "road.highway", elementType: "geometry.stroke", stylers: [{ color: "#92400E" }] },
  { featureType: "transit", stylers: [{ visibility: "off" }] },
  { featureType: "water", elementType: "geometry.fill", stylers: [{ color: "#0B2447" }] },
];

export function escapeHtml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

let pulseStylesInjected = false;
export function ensureGoogleMapPulseStyles(): void {
  if (pulseStylesInjected || typeof document === "undefined") return;
  pulseStylesInjected = true;
  const style = document.createElement("style");
  style.id = "qp-google-map-pulse-styles";
  style.textContent = `
    @keyframes qpGoogleRadarPulse {
      0% { transform: scale(0.72); opacity: 0.55; }
      70% { transform: scale(1.65); opacity: 0; }
      100% { transform: scale(1.65); opacity: 0; }
    }
    .qp-radar-ring {
      animation: qpGoogleRadarPulse 2.1s cubic-bezier(0.2, 0.8, 0.4, 1) infinite;
      pointer-events: none;
    }
  `;
  document.head.appendChild(style);
}

export function haversineMeters(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const R = 6371000;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function calculateBearingDeg(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const toDeg = (r: number) => (r * 180) / Math.PI;
  const y = Math.sin(toRad(lng2 - lng1)) * Math.cos(toRad(lat2));
  const x =
    Math.cos(toRad(lat1)) * Math.sin(toRad(lat2)) -
    Math.sin(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.cos(toRad(lng2 - lng1));
  return (toDeg(Math.atan2(y, x)) + 360) % 360;
}

/** Shortest-path angle interpolation (degrees 0-360) */
export function lerpAngle(fromDeg: number, toDeg: number, t: number): number {
  const diff = (((toDeg - fromDeg) % 360) + 540) % 360 - 180;
  return (fromDeg + diff * t + 360) % 360;
}

/** Snap GPS position onto route polyline & split into completed vs remaining path */
export function snapAndSplitPolyline(
  point: { lat: number; lng: number },
  polyline: [number, number][],
  minSegmentHint: number = 0
): RouteSplitResult {
  if (!polyline || polyline.length === 0) {
    return {
      snapped: { ...point },
      segmentIndex: 0,
      offRouteMeters: 0,
      remainingMeters: 0,
      completedCoords: [],
      remainingCoords: [],
    };
  }
  const firstPt = polyline[0];
  if (!firstPt) {
    return {
      snapped: { ...point },
      segmentIndex: 0,
      offRouteMeters: 0,
      remainingMeters: 0,
      completedCoords: [],
      remainingCoords: [],
    };
  }
  if (polyline.length === 1) {
    return {
      snapped: { lat: firstPt[0], lng: firstPt[1] },
      segmentIndex: 0,
      offRouteMeters: Math.round(haversineMeters(point.lat, point.lng, firstPt[0], firstPt[1])),
      remainingMeters: 0,
      completedCoords: [[firstPt[0], firstPt[1]]],
      remainingCoords: [[firstPt[0], firstPt[1]]],
    };
  }

  const cosLat = Math.cos((point.lat * Math.PI) / 180);
  const toXY = (lat: number, lng: number) => ({
    x: lng * 111320 * cosLat,
    y: lat * 110540,
  });
  const p = toXY(point.lat, point.lng);

  const searchWindow = (startIdx: number, endIdx: number) => {
    const startPt = polyline[startIdx] ?? firstPt;
    let bestDist = Infinity;
    let bestSeg = startIdx;
    let bestCoord = { lat: startPt[0], lng: startPt[1] };

    for (let i = startIdx; i < endIdx; i++) {
      const pA = polyline[i];
      const pB = polyline[i + 1];
      if (!pA || !pB) continue;
      const a = toXY(pA[0], pA[1]);
      const b = toXY(pB[0], pB[1]);
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const lenSq = dx * dx + dy * dy;
      const t = lenSq === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq));
      const projX = a.x + t * dx;
      const projY = a.y + t * dy;
      const dist = Math.hypot(p.x - projX, p.y - projY);
      if (dist < bestDist) {
        bestDist = dist;
        bestSeg = i;
        bestCoord = {
          lat: pA[0] + (pB[0] - pA[0]) * t,
          lng: pA[1] + (pB[1] - pA[1]) * t,
        };
      }
    }
    return { bestDist, bestSeg, bestCoord };
  };

  const maxSeg = polyline.length - 1;
  const localStart = Math.max(0, Math.min(maxSeg - 1, minSegmentHint - 2));
  let res = searchWindow(localStart, maxSeg);
  if (res.bestDist > 45 && localStart > 0) {
    const globalRes = searchWindow(0, maxSeg);
    if (globalRes.bestDist + 10 < res.bestDist) {
      res = globalRes;
    }
  }

  const snapPt: [number, number] = [res.bestCoord.lat, res.bestCoord.lng];
  const completedCoords: [number, number][] = [
    ...polyline.slice(0, res.bestSeg + 1),
    snapPt,
  ];
  const remainingCoords: [number, number][] = [
    snapPt,
    ...polyline.slice(res.bestSeg + 1),
  ];

  let remainingMeters = 0;
  for (let i = 0; i < remainingCoords.length - 1; i++) {
    const c1 = remainingCoords[i];
    const c2 = remainingCoords[i + 1];
    if (c1 && c2) {
      remainingMeters += haversineMeters(c1[0], c1[1], c2[0], c2[1]);
    }
  }

  return {
    snapped: res.bestCoord,
    segmentIndex: res.bestSeg,
    offRouteMeters: Math.round(res.bestDist),
    remainingMeters: Math.round(remainingMeters),
    completedCoords,
    remainingCoords,
  };
}

/** Crisp top-down Blinkit-style QuickPress Scooter puck (North-aligned 0°) OR Nav arrow puck */
export function createCaptainPuckElement(
  variant: "nav" | "online" = "nav",
  styleMode: "arrow" | "scooter" = "scooter"
): HTMLDivElement {
  ensureGoogleMapPulseStyles();
  const el = document.createElement("div");
  el.style.pointerEvents = "none";
  const accent = styleMode === "scooter" ? "#05AC5F" : variant === "nav" ? "#2563EB" : "#05AC5F";

  if (styleMode === "scooter") {
    el.innerHTML = `
      <div style="position:relative;display:flex;align-items:center;justify-content:center;width:52px;height:52px;">
        <div class="qp-radar-ring" style="position:absolute;inset:3px;border-radius:9999px;background:${accent};"></div>
        <div class="qp-rotatable" style="position:relative;width:40px;height:40px;display:flex;align-items:center;justify-content:center;filter:drop-shadow(0 4px 8px rgba(5,172,95,0.42));will-change:transform;">
          <svg width="40" height="40" viewBox="0 0 40 40" fill="none" aria-hidden="true">
            <!-- White circular base halo -->
            <circle cx="20" cy="20" r="17.5" fill="#FFFFFF" stroke="#05AC5F" stroke-width="2"/>
            <!-- Headlight beam cone pointing North (front) -->
            <path d="M16 7.5L20 2L24 7.5Z" fill="#FEF08A" opacity="0.9"/>
            <!-- Front tyre & mudguard -->
            <rect x="18" y="4.5" width="4" height="7" rx="2" fill="#0F172A"/>
            <!-- Scooter front shield & handle bar -->
            <path d="M11.5 13C14 10.5 26 10.5 28.5 13" stroke="#0C0C0C" stroke-width="2.4" stroke-linecap="round"/>
            <path d="M14.5 10.8C14.5 8.8 25.5 8.8 25.5 10.8L24.5 18.5H15.5L14.5 10.8Z" fill="#05AC5F"/>
            <!-- Captain helmet (top-down) -->
            <circle cx="20" cy="17" r="4.8" fill="#0C0C0C" stroke="#FFFFFF" stroke-width="1.4"/>
            <path d="M16.5 15.2C17.8 13.8 22.2 13.8 23.5 15.2" stroke="#34D399" stroke-width="1.4" stroke-linecap="round"/>
            <!-- QuickPress Emerald Delivery Box on rear rack -->
            <rect x="14" y="22" width="12" height="9.5" rx="2.2" fill="#048A4C" stroke="#FFFFFF" stroke-width="1.4"/>
            <path d="M17.5 26.8H22.5" stroke="#FFFFFF" stroke-width="1.6" stroke-linecap="round"/>
            <!-- Rear tail light -->
            <rect x="18.2" y="32" width="3.6" height="2.4" rx="1" fill="#EF4444"/>
          </svg>
        </div>
      </div>
    `;
    return el;
  }

  el.innerHTML = `
    <div style="position:relative;display:flex;align-items:center;justify-content:center;width:46px;height:46px;">
      <div class="qp-radar-ring" style="position:absolute;inset:2px;border-radius:9999px;background:${accent};"></div>
      <div class="qp-rotatable" style="position:relative;width:34px;height:34px;border-radius:9999px;background:#FFFFFF;border:2.5px solid ${accent};box-shadow:0 4px 12px rgba(15,23,42,0.32);display:flex;align-items:center;justify-content:center;will-change:transform;">
        <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
          <polygon points="12,3 20,20 12,16 4,20" fill="${accent}" />
        </svg>
      </div>
    </div>
  `;
  return el;
}

export function createDestinationPinElement(
  kind: "store" | "customer" | "target",
  customLabel?: string
): HTMLDivElement {
  const el = document.createElement("div");
  el.style.pointerEvents = "auto";
  const color = kind === "store" ? "#05AC5F" : kind === "customer" ? "#0C0C0C" : "#09090B";
  const label = escapeHtml(
    customLabel || (kind === "store" ? "Store" : kind === "customer" ? "Home" : "Dest")
  );
  const iconSvg =
    kind === "store"
      ? `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M6 2L3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4Z"/><path d="M3 6h18"/></svg>`
      : `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M3 10l9-7 9 7v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>`;

  el.innerHTML = `
    <div style="display:flex;flex-direction:column;align-items:center;transform:translateY(-4px);">
      <div style="padding:3px 9px;border-radius:9999px;background:#0C0C0C;color:#FFFFFF;font-size:10.5px;font-weight:700;letter-spacing:0.01em;margin-bottom:4px;box-shadow:0 3px 8px rgba(0,0,0,0.22);border:1px solid rgba(255,255,255,0.2);white-space:nowrap;max-width:145px;overflow:hidden;text-overflow:ellipsis;">${label}</div>
      <div style="width:28px;height:28px;border-radius:9999px;background:${color};border:2.5px solid #FFFFFF;box-shadow:0 4px 12px rgba(0,0,0,0.28);display:flex;align-items:center;justify-content:center;">
        ${iconSvg}
      </div>
    </div>
  `;
  return el;
}

export function createSurgeHotspotElement(label: string): HTMLDivElement {
  ensureGoogleMapPulseStyles();
  const el = document.createElement("div");
  el.style.cursor = "pointer";
  el.innerHTML = `
    <div style="position:relative;display:flex;align-items:center;justify-content:center;width:44px;height:44px;">
      <div class="qp-radar-ring" style="position:absolute;inset:0;border-radius:9999px;background:#F59E0B;"></div>
      <div style="padding:3px 7px;border-radius:9999px;background:#09090B;color:#FACC15;border:1.5px solid #FACC15;font-size:10px;font-weight:900;box-shadow:0 3px 8px rgba(0,0,0,0.28);white-space:nowrap;">${escapeHtml(label)}</div>
    </div>
  `;
  return el;
}

/**
 * Custom OverlayView marker with smooth 60FPS position & rotation updates.
 * Works identically on styled classic Google Maps and Cloud Vector Map IDs.
 */
export function createGoogleHtmlMarker(opts: {
  map: any;
  gm: any;
  position: { lat: number; lng: number };
  element: HTMLElement;
  anchor?: "center" | "bottom";
  rotation?: number;
  zIndex?: number;
  onClick?: () => void;
}): GoogleHtmlMarkerHandle {
  const { map, gm, element, anchor = "center", zIndex = 100, onClick } = opts;
  let currentPos = new gm.maps.LatLng(opts.position.lat, opts.position.lng);
  let currentRotation = opts.rotation ?? 0;
  let isVisible = true;
  const applyRotation = (deg: number) => {
    const target = element.querySelector<HTMLElement>(".qp-rotatable") ?? element;
    target.style.transform = `rotate(${Math.round(deg)}deg)`;
  };

  let overlayInstance: any = new gm.maps.OverlayView();
  overlayInstance.onAdd = () => {
    element.style.position = "absolute";
    element.style.zIndex = String(zIndex);
    if (onClick) {
      element.style.cursor = "pointer";
      element.style.pointerEvents = "auto";
      element.addEventListener("click", (ev) => {
        ev.stopPropagation();
        onClick();
      });
    }
    applyRotation(currentRotation);
    const panes = overlayInstance.getPanes?.();
    const targetPane = onClick ? panes?.overlayMouseTarget : panes?.floatPane ?? panes?.overlayLayer;
    targetPane?.appendChild(element);
  };

  overlayInstance.draw = () => {
    if (!isVisible) {
      element.style.display = "none";
      return;
    }
    element.style.display = "";
    const projection = overlayInstance.getProjection?.();
    if (!projection) return;
    const point = projection.fromLatLngToDivPixel(currentPos);
    if (!point) return;
    const xTransform = "-50%";
    const yTransform = anchor === "bottom" ? "-100%" : "-50%";
    element.style.left = `${point.x}px`;
    element.style.top = `${point.y}px`;
    element.style.transform = `translate(${xTransform}, ${yTransform})`;
  };

  overlayInstance.onRemove = () => {
    if (element.parentElement) {
      element.parentElement.removeChild(element);
    }
  };

  overlayInstance.setMap(map);

  return {
    setPosition(pos: { lat: number; lng: number }, rotationDeg?: number) {
      currentPos = new gm.maps.LatLng(pos.lat, pos.lng);
      if (typeof rotationDeg === "number" && Number.isFinite(rotationDeg)) {
        currentRotation = rotationDeg;
        applyRotation(currentRotation);
      }
      try {
        overlayInstance?.draw();
      } catch {
        /* wait for projection */
      }
    },
    setRotation(deg: number) {
      if (Number.isFinite(deg)) {
        currentRotation = deg;
        applyRotation(currentRotation);
      }
    },
    setVisible(visible: boolean) {
      isVisible = visible;
      try {
        overlayInstance?.draw();
      } catch {
        /* ignore */
      }
    },
    getElement() {
      return element;
    },
    remove() {
      try {
        overlayInstance?.setMap(null);
      } catch {
        /* ignore */
      }
      overlayInstance = null;
    },
  };
}

export async function createQuickPressGoogleMap(
  container: HTMLElement,
  opts: {
    center: { lat: number; lng: number };
    zoom?: number;
    tilt?: number;
    heading?: number;
    layer?: GoogleMapLayerType;
    interactive?: boolean;
    zoomControl?: boolean;
    onUserDrag?: () => void;
    onDragStateChange?: (isDragging: boolean) => void;
    onCenterChange?: (pt: { lat: number; lng: number }) => void;
    onClickPoint?: (pt: { lat: number; lng: number }) => void;
  }
): Promise<GoogleMapController> {
  const ok = await loadGoogleMaps();
  const gm = (window as unknown as { google?: any }).google;
  if (!ok || !gm?.maps?.Map) {
    throw new Error(
      getGoogleMapsAuthError() || "Google Maps JavaScript API could not be initialized."
    );
  }

  let activeLayer: GoogleMapLayerType = opts.layer ?? "roadmap";
  const mapId = googleMapsMapId();

  const mapOptions: Record<string, unknown> = {
    center: { lat: opts.center.lat, lng: opts.center.lng },
    zoom: opts.zoom ?? 15.5,
    mapTypeId: activeLayer === "satellite" ? gm.maps.MapTypeId.HYBRID : gm.maps.MapTypeId.ROADMAP,
    disableDefaultUI: true,
    zoomControl: Boolean(opts.zoomControl),
    gestureHandling: opts.interactive === false ? "none" : "greedy",
    clickableIcons: false,
    streetViewControl: false,
    mapTypeControl: false,
    fullscreenControl: false,
    rotateControl: false,
    keyboardShortcuts: false,
    backgroundColor: activeLayer === "night" ? "#0F172A" : "#F6F8FA",
  };

  if (mapId) {
    mapOptions["mapId"] = mapId;
    if (typeof opts.tilt === "number") mapOptions["tilt"] = opts.tilt;
    if (typeof opts.heading === "number") mapOptions["heading"] = opts.heading;
  } else {
    mapOptions["styles"] =
      activeLayer === "night" ? QUICKPRESS_GOOGLE_NIGHT_STYLE : QUICKPRESS_GOOGLE_DAY_STYLE;
  }

  const map = new gm.maps.Map(container, mapOptions);
  let trafficLayer: any = null;

  const syncTrafficLayer = (layer: GoogleMapLayerType) => {
    if (layer === "traffic") {
      if (!trafficLayer) {
        trafficLayer = new gm.maps.TrafficLayer();
      }
      trafficLayer.setMap(map);
    } else if (trafficLayer) {
      trafficLayer.setMap(null);
    }
  };
  syncTrafficLayer(activeLayer);

  const listeners: any[] = [];
  let isUserDragging = false;

  if (opts.onClickPoint) {
    listeners.push(
      map.addListener("click", (ev: any) => {
        if (!ev?.latLng) return;
        opts.onClickPoint?.({ lat: ev.latLng.lat(), lng: ev.latLng.lng() });
      })
    );
  }

  listeners.push(
    map.addListener("dragstart", () => {
      isUserDragging = true;
      opts.onUserDrag?.();
      opts.onDragStateChange?.(true);
    })
  );

  listeners.push(
    map.addListener("idle", () => {
      if (isUserDragging) {
        isUserDragging = false;
        opts.onDragStateChange?.(false);
        const c = map.getCenter();
        if (c) {
          opts.onCenterChange?.({ lat: c.lat(), lng: c.lng() });
        }
      }
    })
  );

  // Polyline & Turn Highlight state (updated in-place for flicker-free animation)
  let secondaryLine: any = null;
  let completedLine: any = null;
  let casingLine: any = null;
  let activeLine: any = null;
  let turnCircle: any = null;

  const toPath = (coords: [number, number][]) =>
    coords.map(([lat, lng]) => ({ lat, lng }));

  const clearRouteOverlays = () => {
    secondaryLine?.setMap(null);
    secondaryLine = null;
    completedLine?.setMap(null);
    completedLine = null;
    casingLine?.setMap(null);
    casingLine = null;
    activeLine?.setMap(null);
    activeLine = null;
    turnCircle?.setMap(null);
    turnCircle = null;
  };

  let ro: ResizeObserver | null = null;
  if (typeof ResizeObserver !== "undefined") {
    ro = new ResizeObserver(() => {
      try {
        gm.maps.event.trigger(map, "resize");
      } catch {
        /* ignore */
      }
    });
    ro.observe(container);
  }

  return {
    map,
    gm,
    setLayer(nextLayer: GoogleMapLayerType) {
      if (nextLayer === activeLayer) return;
      activeLayer = nextLayer;
      map.setMapTypeId(
        nextLayer === "satellite" ? gm.maps.MapTypeId.HYBRID : gm.maps.MapTypeId.ROADMAP
      );
      if (!mapId) {
        map.setOptions({
          styles:
            nextLayer === "night"
              ? QUICKPRESS_GOOGLE_NIGHT_STYLE
              : QUICKPRESS_GOOGLE_DAY_STYLE,
        });
      }
      syncTrafficLayer(nextLayer);
    },
    setRoutes(routeOpts: RouteLineOptions | null) {
      if (!routeOpts || routeOpts.coords.length < 2) {
        clearRouteOverlays();
        return;
      }

      // 1. Secondary Dashed Preview Leg
      if (routeOpts.secondaryDashedCoords && routeOpts.secondaryDashedCoords.length >= 2) {
        const secPath = toPath(routeOpts.secondaryDashedCoords);
        const secColor = routeOpts.secondaryColor || "#2563EB";
        if (!secondaryLine) {
          secondaryLine = new gm.maps.Polyline({
            map,
            path: secPath,
            strokeOpacity: 0,
            zIndex: 9,
            icons: [
              {
                icon: { path: "M 0,-1 0,1", strokeOpacity: 0.78, strokeColor: secColor, scale: 3 },
                offset: "0",
                repeat: "14px",
              },
            ],
          });
        } else {
          secondaryLine.setPath(secPath);
        }
      } else if (secondaryLine) {
        secondaryLine.setMap(null);
        secondaryLine = null;
      }

      // 2. Completed Trail Behind Rider
      if (routeOpts.completedCoords && routeOpts.completedCoords.length >= 2) {
        const compPath = toPath(routeOpts.completedCoords);
        if (!completedLine) {
          completedLine = new gm.maps.Polyline({
            map,
            path: compPath,
            strokeColor: routeOpts.completedColor || "#CBD5E1",
            strokeOpacity: 0.9,
            strokeWeight: 5,
            zIndex: 10,
          });
        } else {
          completedLine.setPath(compPath);
        }
      } else if (completedLine) {
        completedLine.setMap(null);
        completedLine = null;
      }

      // 3. Active Route Casing + Primary Line + Directional Chevrons
      const activePath = toPath(routeOpts.coords);
      const lineColor = routeOpts.lineColor || "#05AC5F";
      const casingColor = routeOpts.casingColor || "#FFFFFF";

      if (!casingLine) {
        casingLine = new gm.maps.Polyline({
          map,
          path: activePath,
          strokeColor: casingColor,
          strokeOpacity: 0.96,
          strokeWeight: 10,
          zIndex: 11,
        });
      } else {
        casingLine.setOptions({ strokeColor: casingColor });
        casingLine.setPath(activePath);
      }

      const arrowIcons =
        routeOpts.showDirectionArrows !== false
          ? [
              {
                icon: {
                  path: gm.maps.SymbolPath.FORWARD_CLOSED_ARROW,
                  scale: 2.3,
                  strokeColor: "#FFFFFF",
                  strokeWeight: 1.4,
                  fillColor: "#FFFFFF",
                  fillOpacity: 1,
                },
                offset: "28px",
                repeat: "68px",
              },
            ]
          : [];

      if (!activeLine) {
        activeLine = new gm.maps.Polyline({
          map,
          path: activePath,
          strokeColor: lineColor,
          strokeOpacity: 1,
          strokeWeight: 6,
          icons: arrowIcons,
          zIndex: 12,
        });
      } else {
        activeLine.setOptions({ strokeColor: lineColor, icons: arrowIcons });
        activeLine.setPath(activePath);
      }

      // 4. Turn Highlight Junction Circle
      if (
        routeOpts.turnHighlight &&
        Number.isFinite(routeOpts.turnHighlight.lat) &&
        Number.isFinite(routeOpts.turnHighlight.lng)
      ) {
        const center = { lat: routeOpts.turnHighlight.lat, lng: routeOpts.turnHighlight.lng };
        if (!turnCircle) {
          turnCircle = new gm.maps.Circle({
            map,
            center,
            radius: 16,
            strokeColor: "#FFFFFF",
            strokeWeight: 2.5,
            strokeOpacity: 1,
            fillColor: "#2563EB",
            fillOpacity: 0.45,
            zIndex: 15,
          });
        } else {
          turnCircle.setCenter(center);
        }
      } else if (turnCircle) {
        turnCircle.setMap(null);
        turnCircle = null;
      }
    },
    clearRoutes() {
      clearRouteOverlays();
    },
    fitLatLngBounds(points: { lat: number; lng: number }[], padding = 48) {
      if (!points.length) return;
      if (points.length === 1) {
        const first = points[0];
        if (first) {
          map.panTo({ lat: first.lat, lng: first.lng });
          if ((map.getZoom() ?? 0) < 15) map.setZoom(15.5);
        }
        return;
      }
      const bounds = new gm.maps.LatLngBounds();
      for (const pt of points) {
        bounds.extend({ lat: pt.lat, lng: pt.lng });
      }
      map.fitBounds(bounds, padding);
    },
    destroy() {
      try {
        ro?.disconnect();
      } catch {
        /* ignore */
      }
      clearRouteOverlays();
      if (trafficLayer) {
        trafficLayer.setMap(null);
        trafficLayer = null;
      }
      for (const l of listeners) {
        try {
          gm.maps.event.removeListener(l);
        } catch {
          /* ignore */
        }
      }
    },
  };
}

