/**
 * Unified QuickPress Ola Maps Engine (100% Ola Maps Vector Tiles via MapLibre GL)
 *
 * Renders Ola Maps vector tiles served through QuickPress's cached OAuth2 gateway
 * (`/api/maps/ola/style.json`) with Blinkit Daylight & Night styling:
 *   • SSR-safe lazy dynamic import of `maplibre-gl` (never touches `window` in SSR)
 *   • 60FPS HTML Markers with isolated `.qp-rotatable` bearing & anchor support
 *   • Progressive route ribbon (secondary dashed + completed muted + white casing +
 *     Emerald `#05AC5F` + directional vector arrows + turn-point ring)
 *   • GeoJSON geofence circle overlay (`setCircle`) for Live GPS accuracy / radius
 *   • Monotonic road-snapping (`snapAndSplitPolyline`) & shortest-path `lerpAngle`
 */

import {
  clearOlaMapsError,
  notifyOlaMapsError,
  olaStyleUrl,
} from "@/shared/lib/ola-maps-loader";

export type OlaMapLayerType = "roadmap" | "night" | "satellite" | "traffic";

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

export type OlaHtmlMarkerHandle = {
  setPosition: (pos: { lat: number; lng: number }, rotationDeg?: number) => void;
  setRotation: (deg: number) => void;
  setVisible: (visible: boolean) => void;
  getElement: () => HTMLElement;
  remove: () => void;
};

export type OlaCameraPadding = {
  top?: number | undefined;
  bottom?: number | undefined;
  left?: number | undefined;
  right?: number | undefined;
};

export type OlaInterpolationWalk = {
  points: [number, number][];
  cumDistances: number[];
  totalMeters: number;
};

export type OlaMapController = {
  map: any;
  maplibregl: any;
  panTo: (pos: { lat: number; lng: number }) => void;
  setZoom: (zoom: number) => void;
  getZoom: () => number;
  getCenter: () => { lat: number; lng: number } | null;
  jumpCamera: (opts: {
    center: { lat: number; lng: number };
    zoom?: number | undefined;
    tilt?: number | undefined;
    heading?: number | undefined;
    padding?: OlaCameraPadding | undefined;
  }) => void;
  moveCamera: (opts: {
    center: { lat: number; lng: number };
    zoom?: number | undefined;
    tilt?: number | undefined;
    heading?: number | undefined;
    durationMs?: number | undefined;
    padding?: OlaCameraPadding | undefined;
  }) => void;
  setLayer: (layer: OlaMapLayerType) => void;
  setRoutes: (opts: RouteLineOptions | null) => void;
  clearRoutes: () => void;
  setCircle: (
    center: { lat: number; lng: number } | null,
    radiusMeters: number,
    opts?: {
      strokeColor?: string | undefined;
      fillColor?: string | undefined;
      fillOpacity?: number | undefined;
    }
  ) => void;
  fitLatLngBounds: (
    points: { lat: number; lng: number }[],
    padding?: number
  ) => void;
  destroy: () => void;
};

export function escapeHtml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

let pulseStylesInjected = false;
export function ensureOlaMapPulseStyles(): void {
  if (pulseStylesInjected || typeof document === "undefined") return;
  pulseStylesInjected = true;
  const style = document.createElement("style");
  style.id = "qp-ola-map-pulse-styles";
  style.textContent = `
    @keyframes qpOlaRadarPulse {
      0% { transform: scale(0.72); opacity: 0.55; }
      70% { transform: scale(1.65); opacity: 0; }
      100% { transform: scale(1.65); opacity: 0; }
    }
    .qp-radar-ring {
      animation: qpOlaRadarPulse 2.1s cubic-bezier(0.2, 0.8, 0.4, 1) infinite;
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

export function lerpAngle(fromDeg: number, toDeg: number, t: number): number {
  const diff = (((toDeg - fromDeg) % 360) + 540) % 360 - 180;
  return (fromDeg + diff * t + 360) % 360;
}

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

export function buildInterpolationWalk(
  fromPos: { lat: number; lng: number },
  toPos: { lat: number; lng: number },
  routeCoords?: [number, number][] | null
): OlaInterpolationWalk {
  const linearFallback = (): OlaInterpolationWalk => {
    const d = haversineMeters(fromPos.lat, fromPos.lng, toPos.lat, toPos.lng);
    return {
      points: [
        [fromPos.lat, fromPos.lng],
        [toPos.lat, toPos.lng],
      ],
      cumDistances: [0, d],
      totalMeters: d,
    };
  };

  if (!routeCoords || routeCoords.length < 2) {
    return linearFallback();
  }

  const snapA = snapAndSplitPolyline(fromPos, routeCoords, 0);
  if (snapA.offRouteMeters > 40) return linearFallback();

  const snapB = snapAndSplitPolyline(toPos, routeCoords, snapA.segmentIndex);
  if (snapB.offRouteMeters > 40 || snapB.segmentIndex < snapA.segmentIndex) {
    return linearFallback();
  }

  const pts: [number, number][] = [[fromPos.lat, fromPos.lng]];
  if (snapB.segmentIndex > snapA.segmentIndex) {
    for (let i = snapA.segmentIndex + 1; i <= snapB.segmentIndex; i++) {
      const v = routeCoords[i];
      if (!v) continue;
      const last = pts[pts.length - 1]!;
      if (haversineMeters(last[0], last[1], v[0], v[1]) > 0.8) {
        pts.push([v[0], v[1]]);
      }
    }
  }
  const last = pts[pts.length - 1]!;
  if (haversineMeters(last[0], last[1], toPos.lat, toPos.lng) > 0.2) {
    pts.push([toPos.lat, toPos.lng]);
  }
  if (pts.length < 2) return linearFallback();

  const cumDistances: number[] = [0];
  let total = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i]!;
    const b = pts[i + 1]!;
    total += haversineMeters(a[0], a[1], b[0], b[1]);
    cumDistances.push(total);
  }
  return { points: pts, cumDistances, totalMeters: total };
}

export function sampleInterpolationWalk(
  walk: OlaInterpolationWalk,
  t: number
): { lat: number; lng: number; tangentBearing?: number } {
  const clamped = Math.max(0, Math.min(1, t));
  const pts = walk.points;
  const first = pts[0];
  const last = pts[pts.length - 1];
  if (!first || !last) return { lat: 0, lng: 0 };
  if (pts.length < 2 || walk.totalMeters < 0.05) {
    return { lat: last[0], lng: last[1] };
  }
  if (clamped >= 1) {
    const prev = pts[pts.length - 2]!;
    return {
      lat: last[0],
      lng: last[1],
      tangentBearing: calculateBearingDeg(prev[0], prev[1], last[0], last[1]),
    };
  }

  const targetDist = walk.totalMeters * clamped;
  for (let i = 0; i < pts.length - 1; i++) {
    const d0 = walk.cumDistances[i] ?? 0;
    const d1 = walk.cumDistances[i + 1] ?? d0;
    if (targetDist <= d1 || i === pts.length - 2) {
      const a = pts[i]!;
      const b = pts[i + 1]!;
      const span = d1 - d0;
      const segT = span > 0.01 ? Math.max(0, Math.min(1, (targetDist - d0) / span)) : 0;
      return {
        lat: a[0] + (b[0] - a[0]) * segT,
        lng: a[1] + (b[1] - a[1]) * segT,
        tangentBearing: calculateBearingDeg(a[0], a[1], b[0], b[1]),
      };
    }
  }
  return { lat: last[0], lng: last[1] };
}

export function createCaptainPuckElement(
  variant: "nav" | "online" = "nav",
  styleMode: "arrow" | "scooter" = "scooter"
): HTMLDivElement {
  ensureOlaMapPulseStyles();
  const el = document.createElement("div");
  el.style.pointerEvents = "none";
  const accent = styleMode === "scooter" ? "#05AC5F" : variant === "nav" ? "#2563EB" : "#05AC5F";

  if (styleMode === "scooter") {
    el.innerHTML = `
      <div style="position:relative;display:flex;align-items:center;justify-content:center;width:52px;height:52px;">
        <div class="qp-radar-ring" style="position:absolute;inset:3px;border-radius:9999px;background:${accent};"></div>
        <div class="qp-rotatable" style="position:relative;width:40px;height:40px;display:flex;align-items:center;justify-content:center;filter:drop-shadow(0 4px 8px rgba(5,172,95,0.42));will-change:transform;">
          <svg width="40" height="40" viewBox="0 0 40 40" fill="none" aria-hidden="true">
            <circle cx="20" cy="20" r="17.5" fill="#FFFFFF" stroke="#05AC5F" stroke-width="2"/>
            <path d="M16 7.5L20 2L24 7.5Z" fill="#FEF08A" opacity="0.9"/>
            <rect x="18" y="4.5" width="4" height="7" rx="2" fill="#0F172A"/>
            <path d="M11.5 13C14 10.5 26 10.5 28.5 13" stroke="#0C0C0C" stroke-width="2.4" stroke-linecap="round"/>
            <path d="M14.5 10.8C14.5 8.8 25.5 8.8 25.5 10.8L24.5 18.5H15.5L14.5 10.8Z" fill="#05AC5F"/>
            <circle cx="20" cy="17" r="4.8" fill="#0C0C0C" stroke="#FFFFFF" stroke-width="1.4"/>
            <path d="M16.5 15.2C17.8 13.8 22.2 13.8 23.5 15.2" stroke="#34D399" stroke-width="1.4" stroke-linecap="round"/>
            <rect x="14" y="22" width="12" height="9.5" rx="2.2" fill="#048A4C" stroke="#FFFFFF" stroke-width="1.4"/>
            <path d="M17.5 26.8H22.5" stroke="#FFFFFF" stroke-width="1.6" stroke-linecap="round"/>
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
  ensureOlaMapPulseStyles();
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

export function createOlaHtmlMarker(opts: {
  map: any;
  maplibregl: any;
  position: { lat: number; lng: number };
  element: HTMLElement;
  anchor?: "center" | "bottom" | undefined;
  rotation?: number | undefined;
  zIndex?: number | undefined;
  onClick?: (() => void) | undefined;
}): OlaHtmlMarkerHandle {
  const { map, maplibregl, element, anchor = "center", zIndex = 100, onClick } = opts;

  // MapLibre mutates transform on the root Marker DOM node for map projection.
  // Keeping `element` inside `wrapper` protects `.qp-rotatable` and child styles.
  const wrapper = document.createElement("div");
  wrapper.style.zIndex = String(zIndex);
  wrapper.style.display = "block";
  wrapper.appendChild(element);

  if (onClick) {
    wrapper.style.cursor = "pointer";
    element.style.pointerEvents = "auto";
    wrapper.addEventListener("click", (ev) => {
      ev.stopPropagation();
      onClick();
    });
  }

  const rotatableTarget = element.querySelector<HTMLElement>(".qp-rotatable") ?? element;
  rotatableTarget.style.willChange = "transform";
  const applyRotation = (deg: number) => {
    rotatableTarget.style.transform = `rotate(${deg.toFixed(2)}deg) translateZ(0)`;
  };

  if (typeof opts.rotation === "number" && Number.isFinite(opts.rotation)) {
    applyRotation(opts.rotation);
  }

  const marker = new maplibregl.Marker({
    element: wrapper,
    anchor,
  })
    .setLngLat([opts.position.lng, opts.position.lat])
    .addTo(map);

  return {
    setPosition(pos: { lat: number; lng: number }, rotationDeg?: number) {
      marker.setLngLat([pos.lng, pos.lat]);
      if (typeof rotationDeg === "number" && Number.isFinite(rotationDeg)) {
        applyRotation(rotationDeg);
      }
    },
    setRotation(deg: number) {
      if (Number.isFinite(deg)) {
        applyRotation(deg);
      }
    },
    setVisible(visible: boolean) {
      wrapper.style.display = visible ? "block" : "none";
    },
    getElement() {
      return element;
    },
    remove() {
      try {
        marker.remove();
      } catch {
        /* ignore */
      }
    },
  };
}

function emptyFeatureCollection() {
  return {
    type: "FeatureCollection" as const,
    features: [] as any[],
  };
}

function buildLineCollection(coords: [number, number][]) {
  if (!coords || coords.length < 2) return emptyFeatureCollection();
  return {
    type: "FeatureCollection" as const,
    features: [
      {
        type: "Feature" as const,
        properties: {},
        geometry: {
          type: "LineString" as const,
          coordinates: coords.map(([lat, lng]) => [lng, lat]),
        },
      },
    ],
  };
}

function buildCirclePolygonCollection(
  center: { lat: number; lng: number } | null,
  radiusMeters: number
) {
  if (!center || radiusMeters <= 0) return emptyFeatureCollection();
  const points = 64;
  const latRad = (center.lat * Math.PI) / 180;
  const dLat = (radiusMeters / 6371000) * (180 / Math.PI);
  const dLng = dLat / Math.max(0.01, Math.cos(latRad));
  const ring: [number, number][] = [];
  for (let i = 0; i <= points; i++) {
    const theta = (i / points) * Math.PI * 2;
    ring.push([
      center.lng + dLng * Math.cos(theta),
      center.lat + dLat * Math.sin(theta),
    ]);
  }
  return {
    type: "FeatureCollection" as const,
    features: [
      {
        type: "Feature" as const,
        properties: {},
        geometry: {
          type: "Polygon" as const,
          coordinates: [ring],
        },
      },
    ],
  };
}

function createRouteArrowImage(): ImageData | null {
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  canvas.width = 24;
  canvas.height = 24;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.clearRect(0, 0, 24, 24);
  ctx.strokeStyle = "#FFFFFF";
  ctx.lineWidth = 3.2;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.beginPath();
  ctx.moveTo(8, 5);
  ctx.lineTo(16, 12);
  ctx.lineTo(8, 19);
  ctx.stroke();
  return ctx.getImageData(0, 0, 24, 24);
}

export async function createQuickPressOlaMap(
  container: HTMLElement,
  opts: {
    center: { lat: number; lng: number };
    zoom?: number | undefined;
    tilt?: number | undefined;
    heading?: number | undefined;
    layer?: OlaMapLayerType | undefined;
    interactive?: boolean | undefined;
    zoomControl?: boolean | undefined;
    onUserDrag?: (() => void) | undefined;
    onDragStateChange?: ((isDragging: boolean) => void) | undefined;
    onCenterChange?: ((pt: { lat: number; lng: number }) => void) | undefined;
    onClickPoint?: ((pt: { lat: number; lng: number }) => void) | undefined;
  }
): Promise<OlaMapController> {
  const [maplibreMod] = await Promise.all([
    import("maplibre-gl"),
    import("maplibre-gl/dist/maplibre-gl.css"),
  ]);
  const maplibregl = (maplibreMod as { default?: any }).default ?? maplibreMod;

  let activeLayer: OlaMapLayerType = opts.layer ?? "roadmap";
  let activeTheme: "day" | "night" = activeLayer === "night" ? "night" : "day";
  let destroyed = false;

  const map = new maplibregl.Map({
    container,
    style: olaStyleUrl(activeTheme),
    center: [opts.center.lng, opts.center.lat],
    zoom: opts.zoom ?? 15.2,
    pitch: opts.tilt ?? 0,
    bearing: opts.heading ?? 0,
    interactive: opts.interactive !== false,
    attributionControl: false,
    fadeDuration: 0,
    dragRotate: opts.interactive !== false,
    pitchWithRotate: opts.interactive !== false,
  });

  if (opts.zoomControl) {
    map.addControl(
      new maplibregl.NavigationControl({ showCompass: false, visualizePitch: false }),
      "bottom-right"
    );
  }

  let currentRouteOpts: RouteLineOptions | null = null;
  let lastStyledSecondary: string | null = null;
  let lastStyledCompleted: string | null = null;
  let lastStyledActive: string | null = null;
  let lastStyledCasing: string | null = null;
  let lastStyledArrows: boolean | null = null;
  let currentCircleState: {
    center: { lat: number; lng: number } | null;
    radiusMeters: number;
    opts?: {
      strokeColor?: string | undefined;
      fillColor?: string | undefined;
      fillOpacity?: number | undefined;
    };
  } = { center: null, radiusMeters: 0 };

  const upsertGeoJsonSource = (id: string, data: any) => {
    const existing = map.getSource(id);
    if (existing && typeof existing.setData === "function") {
      existing.setData(data);
    } else if (!existing) {
      map.addSource(id, { type: "geojson", data });
    }
  };

  const ensureArrowImage = () => {
    try {
      if (typeof map.hasImage === "function" && map.hasImage("qp-route-arrow")) return;
      const img = createRouteArrowImage();
      if (img) {
        map.addImage("qp-route-arrow", img, { pixelRatio: 2 });
      }
    } catch {
      /* ignore image registration race */
    }
  };

  const syncRouteSources = () => {
    if (destroyed || !map.isStyleLoaded()) return;

    const r = currentRouteOpts;
    const secondaryData = buildLineCollection(r?.secondaryDashedCoords ?? []);
    const completedData = buildLineCollection(r?.completedCoords ?? []);
    const activeData = buildLineCollection(r?.coords ?? []);
    const turnData =
      r?.turnHighlight
        ? {
            type: "FeatureCollection" as const,
            features: [
              {
                type: "Feature" as const,
                properties: {},
                geometry: {
                  type: "Point" as const,
                  coordinates: [r.turnHighlight.lng, r.turnHighlight.lat],
                },
              },
            ],
          }
        : emptyFeatureCollection();

    const secColor = r?.secondaryColor || "#94A3B8";
    upsertGeoJsonSource("qp-route-secondary", secondaryData);
    if (!map.getLayer("qp-route-secondary-line")) {
      map.addLayer({
        id: "qp-route-secondary-line",
        type: "line",
        source: "qp-route-secondary",
        layout: { "line-join": "round", "line-cap": "round" },
        paint: {
          "line-color": secColor,
          "line-width": 3.5,
          "line-dasharray": [2, 2],
          "line-opacity": 0.85,
        },
      });
      lastStyledSecondary = secColor;
    } else if (lastStyledSecondary !== secColor) {
      map.setPaintProperty("qp-route-secondary-line", "line-color", secColor);
      lastStyledSecondary = secColor;
    }

    const compColor = r?.completedColor || "#CBD5E1";
    upsertGeoJsonSource("qp-route-completed", completedData);
    if (!map.getLayer("qp-route-completed-line")) {
      map.addLayer({
        id: "qp-route-completed-line",
        type: "line",
        source: "qp-route-completed",
        layout: { "line-join": "round", "line-cap": "round" },
        paint: {
          "line-color": compColor,
          "line-width": 5,
          "line-opacity": 0.9,
        },
      });
      lastStyledCompleted = compColor;
    } else if (lastStyledCompleted !== compColor) {
      map.setPaintProperty("qp-route-completed-line", "line-color", compColor);
      lastStyledCompleted = compColor;
    }

    upsertGeoJsonSource("qp-route-active", activeData);
    const activeColor = r?.lineColor || "#05AC5F";
    const casingColor = r?.casingColor || "#FFFFFF";

    if (!map.getLayer("qp-route-casing-line")) {
      map.addLayer({
        id: "qp-route-casing-line",
        type: "line",
        source: "qp-route-active",
        layout: { "line-join": "round", "line-cap": "round" },
        paint: {
          "line-color": casingColor,
          "line-width": 9.5,
          "line-opacity": 0.96,
        },
      });
      lastStyledCasing = casingColor;
    } else if (lastStyledCasing !== casingColor) {
      map.setPaintProperty("qp-route-casing-line", "line-color", casingColor);
      lastStyledCasing = casingColor;
    }

    if (!map.getLayer("qp-route-active-line")) {
      map.addLayer({
        id: "qp-route-active-line",
        type: "line",
        source: "qp-route-active",
        layout: { "line-join": "round", "line-cap": "round" },
        paint: {
          "line-color": activeColor,
          "line-width": 6,
          "line-opacity": 0.98,
        },
      });
      lastStyledActive = activeColor;
    } else if (lastStyledActive !== activeColor) {
      map.setPaintProperty("qp-route-active-line", "line-color", activeColor);
      lastStyledActive = activeColor;
    }

    ensureArrowImage();
    const showArrows = Boolean(r?.showDirectionArrows && r?.coords && r.coords.length >= 2);
    if (!map.getLayer("qp-route-arrows") && map.hasImage("qp-route-arrow")) {
      map.addLayer({
        id: "qp-route-arrows",
        type: "symbol",
        source: "qp-route-active",
        layout: {
          "symbol-placement": "line",
          "symbol-spacing": 55,
          "icon-image": "qp-route-arrow",
          "icon-size": 0.72,
          "icon-allow-overlap": true,
          "icon-ignore-placement": true,
          "icon-rotation-alignment": "map",
          visibility: showArrows ? "visible" : "none",
        },
      });
      lastStyledArrows = showArrows;
    } else if (map.getLayer("qp-route-arrows") && lastStyledArrows !== showArrows) {
      map.setLayoutProperty(
        "qp-route-arrows",
        "visibility",
        showArrows ? "visible" : "none"
      );
      lastStyledArrows = showArrows;
    }

    upsertGeoJsonSource("qp-route-turn-ring", turnData);
    if (!map.getLayer("qp-route-turn-ring-circle")) {
      map.addLayer({
        id: "qp-route-turn-ring-circle",
        type: "circle",
        source: "qp-route-turn-ring",
        paint: {
          "circle-radius": 6.5,
          "circle-color": "#FFFFFF",
          "circle-stroke-color": activeColor,
          "circle-stroke-width": 3,
        },
      });
    }
  };

  const syncCircleSource = () => {
    if (destroyed || !map.isStyleLoaded()) return;
    const { center, radiusMeters, opts: cOpts } = currentCircleState;
    upsertGeoJsonSource("qp-circle", buildCirclePolygonCollection(center, radiusMeters));
    const strokeColor = cOpts?.strokeColor || "#05AC5F";
    const fillColor = cOpts?.fillColor || "#05AC5F";
    const fillOpacity = cOpts?.fillOpacity ?? 0.14;

    if (!map.getLayer("qp-circle-fill")) {
      map.addLayer({
        id: "qp-circle-fill",
        type: "fill",
        source: "qp-circle",
        paint: {
          "fill-color": fillColor,
          "fill-opacity": fillOpacity,
        },
      });
    } else {
      map.setPaintProperty("qp-circle-fill", "fill-color", fillColor);
      map.setPaintProperty("qp-circle-fill", "fill-opacity", fillOpacity);
    }

    if (!map.getLayer("qp-circle-stroke")) {
      map.addLayer({
        id: "qp-circle-stroke",
        type: "line",
        source: "qp-circle",
        paint: {
          "line-color": strokeColor,
          "line-width": 1.8,
          "line-opacity": 0.65,
        },
      });
    } else {
      map.setPaintProperty("qp-circle-stroke", "line-color", strokeColor);
    }
  };

  map.on("style.load", () => {
    lastStyledSecondary = null;
    lastStyledCompleted = null;
    lastStyledActive = null;
    lastStyledCasing = null;
    lastStyledArrows = null;
    ensureArrowImage();
    syncRouteSources();
    syncCircleSource();
  });

  if (opts.onClickPoint) {
    map.on("click", (ev: any) => {
      if (!ev?.lngLat) return;
      opts.onClickPoint?.({ lat: ev.lngLat.lat, lng: ev.lngLat.lng });
    });
  }

  let isUserDragging = false;
  map.on("dragstart", () => {
    isUserDragging = true;
    opts.onUserDrag?.();
    opts.onDragStateChange?.(true);
  });

  map.on("moveend", () => {
    if (isUserDragging) {
      isUserDragging = false;
      opts.onDragStateChange?.(false);
    }
    const c = map.getCenter();
    if (c) {
      opts.onCenterChange?.({ lat: c.lat, lng: c.lng });
    }
  });

  let ro: ResizeObserver | null = null;
  if (typeof ResizeObserver !== "undefined") {
    ro = new ResizeObserver(() => {
      try {
        if (!destroyed) map.resize();
      } catch {
        /* ignore */
      }
    });
    ro.observe(container);
  }

  await new Promise<void>((resolve, reject) => {
    let settled = false;
    const timeoutId = setTimeout(() => {
      if (!settled) {
        settled = true;
        resolve();
      }
    }, 6000);

    map.once("load", () => {
      if (settled) return;
      settled = true;
      clearTimeout(timeoutId);
      clearOlaMapsError();
      resolve();
    });

    map.on("error", (ev: any) => {
      // Only treat initial style failure (no sourceId) as fatal; transient tile retries are ignored
      if (!settled && !ev?.sourceId && ev?.error) {
        settled = true;
        clearTimeout(timeoutId);
        const msg = "Unable to load map right now. Please try again.";
        notifyOlaMapsError(msg);
        reject(new Error(msg));
      }
    });
  });

  return {
    map,
    maplibregl,
    panTo(pos: { lat: number; lng: number }) {
      if (destroyed) return;
      map.easeTo({ center: [pos.lng, pos.lat], duration: 350 });
    },
    setZoom(zoom: number) {
      if (destroyed) return;
      map.easeTo({ zoom, duration: 250 });
    },
    getZoom() {
      return typeof map.getZoom === "function" ? Number(map.getZoom()) : 15;
    },
    getCenter() {
      const c = typeof map.getCenter === "function" ? map.getCenter() : null;
      return c ? { lat: Number(c.lat), lng: Number(c.lng) } : null;
    },
    jumpCamera(camOpts) {
      if (destroyed) return;
      const next: Record<string, unknown> = {
        center: [camOpts.center.lng, camOpts.center.lat],
      };
      if (typeof camOpts.zoom === "number") next["zoom"] = camOpts.zoom;
      if (typeof camOpts.tilt === "number") next["pitch"] = camOpts.tilt;
      if (typeof camOpts.heading === "number") next["bearing"] = camOpts.heading;
      if (camOpts.padding) next["padding"] = camOpts.padding;
      map.jumpTo(next);
    },
    moveCamera(camOpts) {
      if (destroyed) return;
      const next: Record<string, unknown> = {
        center: [camOpts.center.lng, camOpts.center.lat],
        duration: camOpts.durationMs ?? 500,
        easing: (k: number) => 1 - Math.pow(1 - k, 3),
      };
      if (typeof camOpts.zoom === "number") next["zoom"] = camOpts.zoom;
      if (typeof camOpts.tilt === "number") next["pitch"] = camOpts.tilt;
      if (typeof camOpts.heading === "number") next["bearing"] = camOpts.heading;
      if (camOpts.padding) next["padding"] = camOpts.padding;
      map.easeTo(next);
    },
    setLayer(layer: OlaMapLayerType) {
      if (destroyed) return;
      activeLayer = layer;
      const nextTheme: "day" | "night" = layer === "night" ? "night" : "day";
      if (nextTheme !== activeTheme) {
        activeTheme = nextTheme;
        map.setStyle(olaStyleUrl(nextTheme));
      }
    },
    setRoutes(routeOpts: RouteLineOptions | null) {
      currentRouteOpts = routeOpts;
      syncRouteSources();
    },
    clearRoutes() {
      currentRouteOpts = null;
      syncRouteSources();
    },
    setCircle(center, radiusMeters, circleOpts) {
      currentCircleState = {
        center,
        radiusMeters,
        ...(circleOpts ? { opts: circleOpts } : {}),
      };
      syncCircleSource();
    },
    fitLatLngBounds(points: { lat: number; lng: number }[], padding = 48) {
      if (destroyed || !points || points.length === 0) return;
      if (points.length === 1) {
        const pt = points[0];
        if (pt) {
          map.easeTo({ center: [pt.lng, pt.lat], zoom: 16, duration: 350 });
        }
        return;
      }
      const first = points[0];
      if (!first) return;
      const bounds = new maplibregl.LngLatBounds([first.lng, first.lat], [first.lng, first.lat]);
      for (const p of points) {
        bounds.extend([p.lng, p.lat]);
      }
      const sw = bounds.getSouthWest();
      const ne = bounds.getNorthEast();
      if (Math.abs(sw.lat - ne.lat) < 0.0002 && Math.abs(sw.lng - ne.lng) < 0.0002) {
        map.easeTo({ center: [first.lng, first.lat], zoom: 16, duration: 350 });
        return;
      }
      map.fitBounds(bounds, { padding, maxZoom: 17, duration: 450 });
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      ro?.disconnect();
      ro = null;
      try {
        map.remove();
      } catch {
        /* ignore */
      }
    },
  };
}

