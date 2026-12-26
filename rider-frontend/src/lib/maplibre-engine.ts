/**
 * QuickPress Unified 3D Blinkit-Style MapLibre GL Engine
 *
 * - Custom Blinkit Daylight Minimal Vector Style (hides noisy third-party POI clutter,
 *   soft pastel land/parks, crisp white roads, subtle 3D buildings, bold street names)
 * - Directional chevron arrow sprite along active routes for zero-confusion navigation
 * - Progressive route splitting (muted completed trail vs bright active remaining route)
 * - Upcoming turn junction highlight ring
 * - Automatic style-change route persistence & OSM raster fallback
 */

export type RiderMapLayerType = "roadmap" | "satellite" | "traffic" | "night";

export type RouteLineOptions = {
  /** Remaining coordinates ahead as [lat, lng][] */
  coords: [number, number][];
  lineColor?: string | undefined;
  casingColor?: string | undefined;
  /** Completed portion behind rider as [lat, lng][] */
  completedCoords?: [number, number][] | undefined;
  completedColor?: string | undefined;
  /** Optional dashed preview leg [lat, lng][] (e.g. customer -> partner store) */
  secondaryDashedCoords?: [number, number][] | undefined;
  secondaryColor?: string | undefined;
  /** Upcoming junction / turn highlight coordinate */
  turnHighlight?: { lat: number; lng: number } | null | undefined;
  /** Render crisp white directional chevrons along the active route */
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

type MapLibreNamespace = typeof import("maplibre-gl");

const LIBERTY_STYLE_URL = "https://tiles.openfreemap.org/styles/liberty";
const ARROW_IMAGE_ID = "qp-route-arrow";

const COMPLETED_SOURCE_ID = "qp-route-completed-src";
const COMPLETED_LINE_LAYER_ID = "qp-route-completed-line";

const PRIMARY_SOURCE_ID = "qp-route-primary-src";
const PRIMARY_CASING_LAYER_ID = "qp-route-primary-casing";
const PRIMARY_LINE_LAYER_ID = "qp-route-primary-line";
const PRIMARY_ARROWS_LAYER_ID = "qp-route-primary-arrows";

const SECONDARY_SOURCE_ID = "qp-route-secondary-src";
const SECONDARY_LINE_LAYER_ID = "qp-route-secondary-line";

const TURN_HIGHLIGHT_SOURCE_ID = "qp-turn-highlight-src";
const TURN_HIGHLIGHT_OUTER_LAYER_ID = "qp-turn-highlight-outer";
const TURN_HIGHLIGHT_INNER_LAYER_ID = "qp-turn-highlight-inner";

let cachedBlinkitDayStyle: any | null = null;
let blinkitStyleFetchPromise: Promise<any> | null = null;

function ensureMaplibrePulseStyles(): void {
  if (typeof document === "undefined") return;
  if (document.getElementById("qp-maplibre-animations")) return;
  const style = document.createElement("style");
  style.id = "qp-maplibre-animations";
  style.textContent = `
    @keyframes qpRadarPulse {
      0% { transform: scale(0.75); opacity: 0.55; }
      75% { transform: scale(1.55); opacity: 0; }
      100% { transform: scale(1.55); opacity: 0; }
    }
    .qp-radar-ring {
      animation: qpRadarPulse 1.9s cubic-bezier(0.22, 1, 0.36, 1) infinite;
      will-change: transform, opacity;
    }
  `;
  document.head.appendChild(style);
}

function escapeHtml(value: string): string {
  return String(value).replace(/[&<>"']/g, (ch) => {
    switch (ch) {
      case "&":
        return "&amp;";
      case "<":
        return "&lt;";
      case ">":
        return "&gt;";
      case '"':
        return "&quot;";
      default:
        return "&#39;";
    }
  });
}

function customizeLibertyStyleForBlinkit(rawStyle: any): any {
  if (!rawStyle || !Array.isArray(rawStyle.layers)) return LIBERTY_STYLE_URL;
  const style = {
    ...rawStyle,
    layers: rawStyle.layers.map((layer: any) => {
      const id = String(layer.id || "").toLowerCase();
      const srcLayer = String(layer["source-layer"] || "").toLowerCase();
      const copy: any = { ...layer };
      const layout = layer.layout ? { ...layer.layout } : undefined;
      const paint = layer.paint ? { ...layer.paint } : undefined;

      // Remove noisy third-party POI icons (shops, hotels, ATMs) like Blinkit's clean canvas
      if (
        (srcLayer === "poi" || id.startsWith("poi")) &&
        !id.includes("park") &&
        !id.includes("transit")
      ) {
        copy.layout = { ...(layout || {}), visibility: "none" };
        return copy;
      }

      if (id === "background" && paint) {
        paint["background-color"] = "#F6F8FA";
        copy.paint = paint;
      } else if (srcLayer === "water" && layer.type === "fill" && paint) {
        paint["fill-color"] = "#D7ECFC";
        copy.paint = paint;
      } else if ((srcLayer === "park" || id.includes("park") || id.includes("grass")) && layer.type === "fill" && paint) {
        paint["fill-color"] = "#E6F4EA";
        copy.paint = paint;
      } else if (srcLayer === "building" && layer.type === "fill-extrusion" && paint) {
        paint["fill-extrusion-color"] = "#E8EDF2";
        paint["fill-extrusion-opacity"] = 0.72;
        copy.paint = paint;
      } else if (srcLayer === "building" && layer.type === "fill" && paint) {
        paint["fill-color"] = "#E8EDF2";
        copy.paint = paint;
      } else if (srcLayer === "transportation_name" && layer.type === "symbol") {
        copy.paint = {
          ...(paint || {}),
          "text-color": "#1E293B",
          "text-halo-color": "#FFFFFF",
          "text-halo-width": 1.8,
        };
      } else if (srcLayer === "place" && layer.type === "symbol") {
        copy.paint = {
          ...(paint || {}),
          "text-color": "#334155",
          "text-halo-color": "#FFFFFF",
          "text-halo-width": 2,
        };
      }

      return copy;
    }),
  };
  return style;
}

export async function getBlinkitDayStyle(): Promise<any> {
  if (cachedBlinkitDayStyle) return cachedBlinkitDayStyle;
  if (!blinkitStyleFetchPromise) {
    blinkitStyleFetchPromise = (async () => {
      try {
        const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
        const timer = controller ? window.setTimeout(() => controller.abort(), 3500) : null;
        const resp = await fetch(LIBERTY_STYLE_URL, {
          ...(controller ? { signal: controller.signal } : {}),
        });
        if (timer) window.clearTimeout(timer);
        if (resp.ok) {
          const json = await resp.json();
          cachedBlinkitDayStyle = customizeLibertyStyleForBlinkit(json);
          return cachedBlinkitDayStyle;
        }
      } catch {
        // Fallback directly to hosted style URL if style customization fetch is blocked
      }
      return LIBERTY_STYLE_URL;
    })();
  }
  return blinkitStyleFetchPromise;
}

export function getMapStyleForLayer(layer: RiderMapLayerType): string | any {
  if (layer === "night") {
    return "https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json";
  }
  if (layer === "satellite") {
    return {
      version: 8,
      sources: {
        esri: {
          type: "raster",
          tiles: [
            "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
          ],
          tileSize: 256,
          maxzoom: 19,
        },
      },
      layers: [
        {
          id: "esri-satellite",
          type: "raster",
          source: "esri",
        },
      ],
    };
  }
  return cachedBlinkitDayStyle || LIBERTY_STYLE_URL;
}

export function getRasterFallbackStyle(): any {
  return {
    version: 8,
    sources: {
      osm: {
        type: "raster",
        tiles: ["https://tile.openstreetmap.org/{z}/{x}/{y}.png"],
        tileSize: 256,
        maxzoom: 19,
      },
    },
    layers: [
      {
        id: "osm-raster",
        type: "raster",
        source: "osm",
      },
    ],
  };
}

let mapLibreLoader: Promise<MapLibreNamespace> | null = null;

export async function loadMapLibre(): Promise<MapLibreNamespace> {
  if (!mapLibreLoader) {
    mapLibreLoader = (async () => {
      ensureMaplibrePulseStyles();
      const [mod] = await Promise.all([
        import("maplibre-gl"),
        import("maplibre-gl/dist/maplibre-gl.css"),
      ]);
      return ((mod as any).default || mod) as MapLibreNamespace;
    })();
  }
  return mapLibreLoader;
}

/** Convert [lat, lng][] -> GeoJSON [lng, lat][] */
export function toLngLatLine(coords: [number, number][]): [number, number][] {
  return coords
    .filter((pt) => Number.isFinite(pt[0]) && Number.isFinite(pt[1]))
    .map(([lat, lng]) => [lng, lat]);
}

function registerRouteArrowImage(map: any): void {
  if (typeof document === "undefined" || !map) return;
  try {
    if (map.hasImage?.(ARROW_IMAGE_ID)) return;
    const size = 28;
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    // Chevron pointing right (MapLibre aligns icon rightwards along line tangent)
    ctx.strokeStyle = "#FFFFFF";
    ctx.lineWidth = 4;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(9, 7);
    ctx.lineTo(19, 14);
    ctx.lineTo(9, 21);
    ctx.stroke();

    const imgData = ctx.getImageData(0, 0, size, size);
    map.addImage(ARROW_IMAGE_ID, imgData);
  } catch {
    // Non-fatal; line route still renders crisply
  }
}

export type MapLibreController = {
  map: any;
  ml: MapLibreNamespace;
  setLayer: (layer: RiderMapLayerType) => void;
  setRoutes: (opts: RouteLineOptions | null) => void;
  clearRoutes: () => void;
  destroy: () => void;
};

export async function createBlinkitMap(
  container: HTMLElement,
  opts: {
    center: { lat: number; lng: number };
    zoom?: number;
    pitch?: number;
    bearing?: number;
    layer?: RiderMapLayerType;
    interactive?: boolean;
    onUserDrag?: () => void;
    onDragStateChange?: (isDragging: boolean) => void;
    onCenterChange?: (pt: { lat: number; lng: number }) => void;
    onClickPoint?: (pt: { lat: number; lng: number }) => void;
  }
): Promise<MapLibreController> {
  const activeLayerInit: RiderMapLayerType = opts.layer ?? "roadmap";
  const [ml, resolvedDayStyle] = await Promise.all([
    loadMapLibre(),
    activeLayerInit === "roadmap" || activeLayerInit === "traffic"
      ? getBlinkitDayStyle()
      : Promise.resolve(getMapStyleForLayer(activeLayerInit)),
  ]);

  let activeLayer: RiderMapLayerType = activeLayerInit;
  let lastRouteOpts: RouteLineOptions | null = null;
  let lastLineColor: string | null = null;
  let lastCasingColor: string | null = null;
  let styleLoadedAtLeastOnce = false;
  let usedFallback = false;
  let destroyed = false;

  const initialStyle =
    activeLayer === "roadmap" || activeLayer === "traffic"
      ? resolvedDayStyle
      : getMapStyleForLayer(activeLayer);

  const map = new (ml as any).Map({
    container,
    style: initialStyle,
    center: [opts.center.lng, opts.center.lat],
    zoom: opts.zoom ?? 16,
    pitch: opts.pitch ?? 0,
    bearing: opts.bearing ?? 0,
    maxPitch: 65,
    antialias: true,
    preserveDrawingBuffer: true,
    fadeDuration: 0,
    attributionControl: false,
    interactive: opts.interactive !== false,
    dragRotate: true,
    pitchWithRotate: true,
    touchZoomRotate: true,
  });

  const removeIfExists = (layerId: string, sourceId?: string) => {
    try {
      if (map.getLayer(layerId)) map.removeLayer(layerId);
    } catch { }
    if (sourceId) {
      try {
        if (map.getSource(sourceId)) map.removeSource(sourceId);
      } catch { }
    }
  };

  const applyRoutesInternal = (routeOpts: RouteLineOptions | null) => {
    if (destroyed || !map || !map.isStyleLoaded()) return;

    registerRouteArrowImage(map);

    if (!routeOpts || routeOpts.coords.length < 2) {
      removeIfExists(PRIMARY_ARROWS_LAYER_ID);
      removeIfExists(PRIMARY_LINE_LAYER_ID);
      removeIfExists(PRIMARY_CASING_LAYER_ID, PRIMARY_SOURCE_ID);
      removeIfExists(COMPLETED_LINE_LAYER_ID, COMPLETED_SOURCE_ID);
      removeIfExists(SECONDARY_LINE_LAYER_ID, SECONDARY_SOURCE_ID);
      removeIfExists(TURN_HIGHLIGHT_INNER_LAYER_ID);
      removeIfExists(TURN_HIGHLIGHT_OUTER_LAYER_ID, TURN_HIGHLIGHT_SOURCE_ID);
      return;
    }

    // 1. Secondary Dashed Preview Leg (e.g., Pickup -> Store)
    if (routeOpts.secondaryDashedCoords && routeOpts.secondaryDashedCoords.length >= 2) {
      const secGeoJson = {
        type: "Feature",
        geometry: {
          type: "LineString",
          coordinates: toLngLatLine(routeOpts.secondaryDashedCoords),
        },
        properties: {},
      };
      const existingSec = map.getSource(SECONDARY_SOURCE_ID);
      if (existingSec && typeof existingSec.setData === "function") {
        existingSec.setData(secGeoJson);
      } else {
        map.addSource(SECONDARY_SOURCE_ID, { type: "geojson", data: secGeoJson });
        map.addLayer({
          id: SECONDARY_LINE_LAYER_ID,
          type: "line",
          source: SECONDARY_SOURCE_ID,
          layout: { "line-cap": "round", "line-join": "round" },
          paint: {
            "line-color": routeOpts.secondaryColor || "#2563EB",
            "line-width": 4,
            "line-opacity": 0.72,
            "line-dasharray": [2, 2],
          },
        });
      }
    } else {
      removeIfExists(SECONDARY_LINE_LAYER_ID, SECONDARY_SOURCE_ID);
    }

    // 2. Completed Trail Behind Rider (muted neutral path)
    if (routeOpts.completedCoords && routeOpts.completedCoords.length >= 2) {
      const compGeoJson = {
        type: "Feature",
        geometry: {
          type: "LineString",
          coordinates: toLngLatLine(routeOpts.completedCoords),
        },
        properties: {},
      };
      const existingComp = map.getSource(COMPLETED_SOURCE_ID);
      if (existingComp && typeof existingComp.setData === "function") {
        existingComp.setData(compGeoJson);
      } else {
        map.addSource(COMPLETED_SOURCE_ID, { type: "geojson", data: compGeoJson });
        map.addLayer({
          id: COMPLETED_LINE_LAYER_ID,
          type: "line",
          source: COMPLETED_SOURCE_ID,
          layout: { "line-cap": "round", "line-join": "round" },
          paint: {
            "line-color": routeOpts.completedColor || "#CBD5E1",
            "line-width": 5,
            "line-opacity": 0.9,
          },
        });
      }
    } else {
      removeIfExists(COMPLETED_LINE_LAYER_ID, COMPLETED_SOURCE_ID);
    }

    // 3. Active Remaining Route Ribbon (Blinkit Emerald / Delivery Blue + Casing + Directional Chevrons)
    const lineColor = routeOpts.lineColor || "#05AC5F";
    const casingColor = routeOpts.casingColor || "#FFFFFF";
    const primaryGeoJson = {
      type: "Feature",
      geometry: {
        type: "LineString",
        coordinates: toLngLatLine(routeOpts.coords),
      },
      properties: {},
    };

    const existingPrimary = map.getSource(PRIMARY_SOURCE_ID);
    if (existingPrimary && typeof existingPrimary.setData === "function") {
      existingPrimary.setData(primaryGeoJson);
      if (casingColor !== lastCasingColor && map.getLayer(PRIMARY_CASING_LAYER_ID)) {
        lastCasingColor = casingColor;
        map.setPaintProperty(PRIMARY_CASING_LAYER_ID, "line-color", casingColor);
      }
      if (lineColor !== lastLineColor && map.getLayer(PRIMARY_LINE_LAYER_ID)) {
        lastLineColor = lineColor;
        map.setPaintProperty(PRIMARY_LINE_LAYER_ID, "line-color", lineColor);
      }
    } else {
      lastLineColor = lineColor;
      lastCasingColor = casingColor;
      map.addSource(PRIMARY_SOURCE_ID, { type: "geojson", data: primaryGeoJson });
      map.addLayer({
        id: PRIMARY_CASING_LAYER_ID,
        type: "line",
        source: PRIMARY_SOURCE_ID,
        layout: { "line-cap": "round", "line-join": "round" },
        paint: {
          "line-color": casingColor,
          "line-width": 10,
          "line-opacity": 0.95,
        },
      });
      map.addLayer({
        id: PRIMARY_LINE_LAYER_ID,
        type: "line",
        source: PRIMARY_SOURCE_ID,
        layout: { "line-cap": "round", "line-join": "round" },
        paint: {
          "line-color": lineColor,
          "line-width": 6,
          "line-opacity": 1,
        },
      });
      if (routeOpts.showDirectionArrows !== false && map.hasImage?.(ARROW_IMAGE_ID)) {
        map.addLayer({
          id: PRIMARY_ARROWS_LAYER_ID,
          type: "symbol",
          source: PRIMARY_SOURCE_ID,
          layout: {
            "symbol-placement": "line",
            "symbol-spacing": 64,
            "icon-image": ARROW_IMAGE_ID,
            "icon-size": 0.56,
            "icon-allow-overlap": true,
            "icon-ignore-placement": true,
            "icon-rotation-alignment": "map",
          },
          paint: {
            "icon-opacity": 0.95,
          },
        });
      }
    }

    // 4. Upcoming Turn Junction Highlight Ring (zero confusion at corners)
    if (routeOpts.turnHighlight && Number.isFinite(routeOpts.turnHighlight.lat) && Number.isFinite(routeOpts.turnHighlight.lng)) {
      const turnGeoJson = {
        type: "Feature",
        geometry: {
          type: "Point",
          coordinates: [routeOpts.turnHighlight.lng, routeOpts.turnHighlight.lat],
        },
        properties: {},
      };
      const existingTurn = map.getSource(TURN_HIGHLIGHT_SOURCE_ID);
      if (existingTurn && typeof existingTurn.setData === "function") {
        existingTurn.setData(turnGeoJson);
      } else {
        map.addSource(TURN_HIGHLIGHT_SOURCE_ID, { type: "geojson", data: turnGeoJson });
        map.addLayer({
          id: TURN_HIGHLIGHT_OUTER_LAYER_ID,
          type: "circle",
          source: TURN_HIGHLIGHT_SOURCE_ID,
          paint: {
            "circle-radius": 11,
            "circle-color": "#FFFFFF",
            "circle-stroke-color": lineColor,
            "circle-stroke-width": 3,
            "circle-opacity": 0.96,
          },
        });
        map.addLayer({
          id: TURN_HIGHLIGHT_INNER_LAYER_ID,
          type: "circle",
          source: TURN_HIGHLIGHT_SOURCE_ID,
          paint: {
            "circle-radius": 4.5,
            "circle-color": "#0C0C0C",
          },
        });
      }
    } else {
      removeIfExists(TURN_HIGHLIGHT_INNER_LAYER_ID);
      removeIfExists(TURN_HIGHLIGHT_OUTER_LAYER_ID, TURN_HIGHLIGHT_SOURCE_ID);
    }
  };

  map.on("style.load", () => {
    if (!destroyed) {
      styleLoadedAtLeastOnce = true;
      registerRouteArrowImage(map);
      if (lastRouteOpts) {
        applyRoutesInternal(lastRouteOpts);
      }
    }
  });

  map.on("error", (ev: any) => {
    if (destroyed || usedFallback || styleLoadedAtLeastOnce || map.isStyleLoaded()) return;
    const msg = String(ev?.error?.message || ev?.message || "").toLowerCase();
    // Only fall back to raster if the initial vector style JSON itself failed to boot
    if (msg.includes("style") || msg.includes("openfreemap")) {
      usedFallback = true;
      try {
        map.setStyle(getRasterFallbackStyle());
      } catch { }
    }
  });

  if (opts.onUserDrag || opts.onDragStateChange) {
    map.on("dragstart", () => {
      opts.onUserDrag?.();
      opts.onDragStateChange?.(true);
    });
  }
  if (opts.onDragStateChange || opts.onCenterChange) {
    map.on("dragend", () => {
      opts.onDragStateChange?.(false);
      if (opts.onCenterChange) {
        const c = map.getCenter();
        if (c) opts.onCenterChange({ lat: c.lat, lng: c.lng });
      }
    });
  }
  if (opts.onClickPoint) {
    map.on("click", (e: any) => {
      if (e?.lngLat) {
        opts.onClickPoint?.({ lat: e.lngLat.lat, lng: e.lngLat.lng });
      }
    });
  }

  let ro: ResizeObserver | null = null;
  let resizeRafId: number | null = null;
  let lastObservedWidth = container.clientWidth;
  let lastObservedHeight = container.clientHeight;
  if (typeof ResizeObserver !== "undefined") {
    ro = new ResizeObserver(() => {
      if (destroyed) return;
      const w = container.clientWidth;
      const h = container.clientHeight;
      if (Math.abs(w - lastObservedWidth) < 2 && Math.abs(h - lastObservedHeight) < 2) {
        return;
      }
      lastObservedWidth = w;
      lastObservedHeight = h;
      if (resizeRafId !== null) {
        window.cancelAnimationFrame(resizeRafId);
      }
      resizeRafId = window.requestAnimationFrame(() => {
        resizeRafId = null;
        if (!destroyed) {
          try {
            map.resize();
          } catch { }
        }
      });
    });
    ro.observe(container);
  }

  const resizeTimer = window.setTimeout(() => {
    if (!destroyed) {
      try {
        map.resize();
      } catch { }
    }
  }, 150);

  return {
    map,
    ml,
    setLayer(nextLayer: RiderMapLayerType) {
      if (destroyed || nextLayer === activeLayer) return;
      activeLayer = nextLayer;
      usedFallback = false;
      if (nextLayer === "roadmap" || nextLayer === "traffic") {
        void getBlinkitDayStyle().then((styleObj) => {
          if (!destroyed && (activeLayer === "roadmap" || activeLayer === "traffic")) {
            try {
              map.setStyle(styleObj);
            } catch { }
          }
        });
      } else {
        try {
          map.setStyle(getMapStyleForLayer(nextLayer));
        } catch { }
      }
    },
    setRoutes(routeOpts: RouteLineOptions | null) {
      lastRouteOpts = routeOpts;
      if (map.isStyleLoaded()) {
        applyRoutesInternal(routeOpts);
      }
    },
    clearRoutes() {
      lastRouteOpts = null;
      applyRoutesInternal(null);
    },
    destroy() {
      destroyed = true;
      window.clearTimeout(resizeTimer);
      if (resizeRafId !== null) {
        window.cancelAnimationFrame(resizeRafId);
        resizeRafId = null;
      }
      try {
        ro?.disconnect();
      } catch { }
      try {
        map.remove();
      } catch { }
    },
  };
}

/**
 * Snap GPS position onto route polyline & split into completed vs remaining path.
 * Uses segment hint for monotonic tracking so close crossing streets never steal focus.
 */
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
  const firstPt = polyline[0]!;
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
    let bestDist = Infinity;
    let bestSeg = startIdx;
    let bestT = 0;
    let bestCoord = { lat: polyline[startIdx]![0], lng: polyline[startIdx]![1] };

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
        bestT = t;
        bestCoord = {
          lat: pA[0] + (pB[0] - pA[0]) * t,
          lng: pA[1] + (pB[1] - pA[1]) * t,
        };
      }
    }
    return { bestDist, bestSeg, bestT, bestCoord };
  };

  const maxSeg = polyline.length - 1;
  const localStart = Math.max(0, Math.min(maxSeg - 1, minSegmentHint - 2));
  let res = searchWindow(localStart, maxSeg);
  // If local monotonic search looks off-route (> 45m) while earlier route might match (e.g. initial lock), scan globally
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
    const c1 = remainingCoords[i]!;
    const c2 = remainingCoords[i + 1]!;
    remainingMeters += haversineMeters(c1[0], c1[1], c2[0], c2[1]);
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

function haversineMeters(lat1: number, lon1: number, lat2: number, lon2: number): number {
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

/** Crisp directional navigation arrow puck or Blinkit-style scooter puck */
export function createCaptainPuckElement(
  variant: "nav" | "online" = "nav",
  styleMode: "arrow" | "scooter" = "arrow"
): HTMLDivElement {
  ensureMaplibrePulseStyles();
  const el = document.createElement("div");
  el.style.width = "48px";
  el.style.height = "48px";
  el.style.display = "flex";
  el.style.alignItems = "center";
  el.style.justifyContent = "center";
  el.style.pointerEvents = "none";

  const accent = styleMode === "scooter" ? "#05AC5F" : variant === "nav" ? "#2563EB" : "#05AC5F";

  if (styleMode === "scooter") {
    el.innerHTML = `
      <div style="position:relative;display:flex;align-items:center;justify-content:center;width:46px;height:46px;">
        <div class="qp-radar-ring" style="position:absolute;inset:2px;border-radius:9999px;background:${accent};"></div>
        <div style="position:relative;width:34px;height:34px;border-radius:9999px;background:#05AC5F;border:2.5px solid #FFFFFF;box-shadow:0 5px 14px rgba(5,172,95,0.45);display:flex;align-items:center;justify-content:center;">
          <svg width="17" height="17" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <circle cx="6.5" cy="17.5" r="3" fill="#047857" stroke="#FFFFFF" stroke-width="1.8"/>
            <circle cx="17.5" cy="17.5" r="3" fill="#047857" stroke="#FFFFFF" stroke-width="1.8"/>
            <path d="M6.5 17.5H10.5L14 8.5H17.5" stroke="#FFFFFF" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
            <rect x="4" y="8" width="6" height="5.5" rx="1.4" fill="#FFFFFF" stroke="#047857" stroke-width="1.2"/>
            <path d="M14 8.5L16 5.5H18.5" stroke="#FFFFFF" stroke-width="2" stroke-linecap="round"/>
          </svg>
        </div>
      </div>
    `;
    return el;
  }

  el.innerHTML = `
    <div style="position:relative;display:flex;align-items:center;justify-content:center;width:46px;height:46px;">
      <div class="qp-radar-ring" style="position:absolute;inset:2px;border-radius:9999px;background:${accent};"></div>
      <div style="position:relative;width:32px;height:32px;border-radius:9999px;background:#FFFFFF;border:2px solid #E2E8F0;box-shadow:0 4px 12px rgba(15,23,42,0.28);display:flex;align-items:center;justify-content:center;">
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
      <div style="padding:3px 9px;border-radius:9999px;background:#0C0C0C;color:#FFFFFF;font-size:10.5px;font-weight:700;letter-spacing:0.01em;margin-bottom:4px;box-shadow:0 3px 8px rgba(0,0,0,0.22);border:1px solid rgba(255,255,255,0.2);white-space:nowrap;max-width:140px;overflow:hidden;text-overflow:ellipsis;">${label}</div>
      <div style="width:28px;height:28px;border-radius:9999px;background:${color};border:2.5px solid #FFFFFF;box-shadow:0 4px 12px rgba(0,0,0,0.28);display:flex;align-items:center;justify-content:center;">
        ${iconSvg}
      </div>
    </div>
  `;
  return el;
}

export function createSurgeHotspotElement(label: string): HTMLDivElement {
  ensureMaplibrePulseStyles();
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

/** Shortest-path angle interpolation (degrees 0-360) */
export function lerpAngle(fromDeg: number, toDeg: number, t: number): number {
  const diff = (((toDeg - fromDeg) % 360) + 540) % 360 - 180;
  return (fromDeg + diff * t + 360) % 360;
}
