/**
 * QuickPress Unified 3D Blinkit-Style MapLibre GL Engine for Partner Portal
 */
export type RiderMapLayerType = "roadmap" | "satellite" | "traffic" | "night";

export type RouteLineOptions = {
  coords: [number, number][];
  lineColor?: string | undefined;
  casingColor?: string | undefined;
  completedCoords?: [number, number][] | undefined;
  completedColor?: string | undefined;
  secondaryDashedCoords?: [number, number][] | undefined;
  secondaryColor?: string | undefined;
  showDirectionArrows?: boolean | undefined;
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
  return {
    ...rawStyle,
    layers: rawStyle.layers.map((layer: any) => {
      const id = String(layer.id || "").toLowerCase();
      const srcLayer = String(layer["source-layer"] || "").toLowerCase();
      const copy: any = { ...layer };
      const layout = layer.layout ? { ...layer.layout } : undefined;
      const paint = layer.paint ? { ...layer.paint } : undefined;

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
      }
      return copy;
    }),
  };
}

export async function getBlinkitDayStyle(): Promise<any> {
  if (cachedBlinkitDayStyle) return cachedBlinkitDayStyle;
  if (!blinkitStyleFetchPromise) {
    blinkitStyleFetchPromise = (async () => {
      try {
        const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
        const timer = controller ? window.setTimeout(() => controller.abort(), 3500) : null;
        const resp = await fetch(LIBERTY_STYLE_URL, controller ? { signal: controller.signal } : undefined);
        if (timer) window.clearTimeout(timer);
        if (resp.ok) {
          const json = await resp.json();
          cachedBlinkitDayStyle = customizeLibertyStyleForBlinkit(json);
          return cachedBlinkitDayStyle;
        }
      } catch { }
      return LIBERTY_STYLE_URL;
    })();
  }
  return blinkitStyleFetchPromise;
}

export function getMapStyleForLayer(layer: RiderMapLayerType): string | any {
  if (layer === "night") {
    return "https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json";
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
    layers: [{ id: "osm-raster", type: "raster", source: "osm" }],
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
    ctx.strokeStyle = "#FFFFFF";
    ctx.lineWidth = 4;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(9, 7);
    ctx.lineTo(19, 14);
    ctx.lineTo(9, 21);
    ctx.stroke();
    map.addImage(ARROW_IMAGE_ID, ctx.getImageData(0, 0, size, size));
  } catch { }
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
  let usedFallback = false;
  let destroyed = false;

  const map = new (ml as any).Map({
    container,
    style:
      activeLayer === "roadmap" || activeLayer === "traffic"
        ? resolvedDayStyle
        : getMapStyleForLayer(activeLayer),
    center: [opts.center.lng, opts.center.lat],
    zoom: opts.zoom ?? 15,
    pitch: opts.pitch ?? 0,
    bearing: opts.bearing ?? 0,
    maxPitch: 65,
    antialias: true,
    attributionControl: false,
    interactive: opts.interactive !== false,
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
      return;
    }

    const lineColor = routeOpts.lineColor || "#05AC5F";
    const casingColor = routeOpts.casingColor || "#FFFFFF";
    const primaryGeoJson = {
      type: "Feature",
      geometry: { type: "LineString", coordinates: toLngLatLine(routeOpts.coords) },
      properties: {},
    };
    const existingPrimary = map.getSource(PRIMARY_SOURCE_ID);
    if (existingPrimary && typeof existingPrimary.setData === "function") {
      existingPrimary.setData(primaryGeoJson);
    } else {
      map.addSource(PRIMARY_SOURCE_ID, { type: "geojson", data: primaryGeoJson });
      map.addLayer({
        id: PRIMARY_CASING_LAYER_ID,
        type: "line",
        source: PRIMARY_SOURCE_ID,
        layout: { "line-cap": "round", "line-join": "round" },
        paint: { "line-color": casingColor, "line-width": 10, "line-opacity": 0.95 },
      });
      map.addLayer({
        id: PRIMARY_LINE_LAYER_ID,
        type: "line",
        source: PRIMARY_SOURCE_ID,
        layout: { "line-cap": "round", "line-join": "round" },
        paint: { "line-color": lineColor, "line-width": 6, "line-opacity": 1 },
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
          paint: { "icon-opacity": 0.95 },
        });
      }
    }
  };

  map.on("style.load", () => {
    if (!destroyed) {
      registerRouteArrowImage(map);
      if (lastRouteOpts) applyRoutesInternal(lastRouteOpts);
    }
  });

  map.on("error", (ev: any) => {
    if (destroyed || usedFallback) return;
    const msg = String(ev?.error?.message || ev?.message || "");
    if (!map.isStyleLoaded() || msg.toLowerCase().includes("style") || msg.toLowerCase().includes("failed to fetch")) {
      usedFallback = true;
      try {
        map.setStyle(getRasterFallbackStyle());
      } catch { }
    }
  });

  let ro: ResizeObserver | null = null;
  if (typeof ResizeObserver !== "undefined") {
    ro = new ResizeObserver(() => {
      if (!destroyed) {
        try {
          map.resize();
        } catch { }
      }
    });
    ro.observe(container);
  }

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
      if (map.isStyleLoaded()) applyRoutesInternal(routeOpts);
    },
    clearRoutes() {
      lastRouteOpts = null;
      applyRoutesInternal(null);
    },
    destroy() {
      destroyed = true;
      try {
        ro?.disconnect();
      } catch { }
      try {
        map.remove();
      } catch { }
    },
  };
}

export function createCaptainPuckElement(): HTMLDivElement {
  ensureMaplibrePulseStyles();
  const el = document.createElement("div");
  el.style.width = "46px";
  el.style.height = "46px";
  el.style.display = "flex";
  el.style.alignItems = "center";
  el.style.justifyContent = "center";
  el.style.pointerEvents = "none";
  el.innerHTML = `
    <div style="position:relative;display:flex;align-items:center;justify-content:center;width:44px;height:44px;">
      <div class="qp-radar-ring" style="position:absolute;inset:2px;border-radius:9999px;background:#05AC5F;"></div>
      <div style="position:relative;width:34px;height:34px;border-radius:9999px;background:#05AC5F;border:2.5px solid #FFFFFF;box-shadow:0 5px 14px rgba(5,172,95,0.42);display:flex;align-items:center;justify-content:center;">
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

export function createDestinationPinElement(
  kind: "store" | "customer" | "target",
  customLabel?: string
): HTMLDivElement {
  const el = document.createElement("div");
  const color = kind === "store" ? "#05AC5F" : "#0C0C0C";
  const label = escapeHtml(customLabel || (kind === "store" ? "Store" : "Customer"));
  const iconSvg =
    kind === "store"
      ? `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M6 2L3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4Z"/><path d="M3 6h18"/></svg>`
      : `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M3 10l9-7 9 7v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>`;
  el.innerHTML = `
    <div style="display:flex;flex-direction:column;align-items:center;transform:translateY(-4px);">
      <div style="padding:3px 9px;border-radius:9999px;background:#0C0C0C;color:#FFFFFF;font-size:10.5px;font-weight:700;margin-bottom:4px;box-shadow:0 3px 8px rgba(0,0,0,0.22);white-space:nowrap;max-width:140px;overflow:hidden;text-overflow:ellipsis;">${label}</div>
      <div style="width:28px;height:28px;border-radius:9999px;background:${color};border:2.5px solid #FFFFFF;box-shadow:0 4px 12px rgba(0,0,0,0.28);display:flex;align-items:center;justify-content:center;">${iconSvg}</div>
    </div>
  `;
  return el;
}

