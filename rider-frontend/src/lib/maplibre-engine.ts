/**
 * QuickPress Unified 3D MapLibre GL Engine
 *
 * Replaces fragile WebView Google Maps JS SDK scripts with hardware-accelerated
 * WebGL MapLibre GL maps + free OpenFreeMap/Carto/Esri vector & raster tiles.
 * - Zero API key popups ("This page can't load Google Maps correctly" never occurs)
 * - True 3D tilted heading-up navigation camera (Blinkit / Zomato style)
 * - Automatic style-change route persistence & raster tile fallback
 */

export type RiderMapLayerType = "roadmap" | "satellite" | "traffic" | "night";

export type RouteLineOptions = {
  /** Coordinates as [lat, lng][] (matching voice-navigation-engine output) */
  coords: [number, number][];
  lineColor?: string | undefined;
  casingColor?: string | undefined;
  /** Optional dashed preview leg [lat, lng][] (e.g. customer -> partner store) */
  secondaryDashedCoords?: [number, number][] | undefined;
  secondaryColor?: string | undefined;
};

type MapLibreNamespace = typeof import("maplibre-gl");

const PRIMARY_SOURCE_ID = "qp-route-primary-src";
const PRIMARY_CASING_LAYER_ID = "qp-route-primary-casing";
const PRIMARY_LINE_LAYER_ID = "qp-route-primary-line";

const SECONDARY_SOURCE_ID = "qp-route-secondary-src";
const SECONDARY_LINE_LAYER_ID = "qp-route-secondary-line";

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
  // Default Day Vector Map (crisp roads, 3D buildings, local labels in India)
  return "https://tiles.openfreemap.org/styles/liberty";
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
    onClickPoint?: (pt: { lat: number; lng: number }) => void;
  }
): Promise<MapLibreController> {
  const ml = await loadMapLibre();
  let activeLayer: RiderMapLayerType = opts.layer ?? "roadmap";
  let lastRouteOpts: RouteLineOptions | null = null;
  let usedFallback = false;
  let destroyed = false;

  const map = new (ml as any).Map({
    container,
    style: getMapStyleForLayer(activeLayer),
    center: [opts.center.lng, opts.center.lat],
    zoom: opts.zoom ?? 16,
    pitch: opts.pitch ?? 0,
    bearing: opts.bearing ?? 0,
    maxPitch: 65,
    antialias: true,
    attributionControl: false,
    interactive: opts.interactive !== false,
    dragRotate: true,
    pitchWithRotate: true,
    touchZoomRotate: true,
  });

  const applyRoutesInternal = (routeOpts: RouteLineOptions | null) => {
    if (destroyed || !map || !map.isStyleLoaded()) return;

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

    if (!routeOpts || routeOpts.coords.length < 2) {
      removeIfExists(PRIMARY_LINE_LAYER_ID);
      removeIfExists(PRIMARY_CASING_LAYER_ID, PRIMARY_SOURCE_ID);
      removeIfExists(SECONDARY_LINE_LAYER_ID, SECONDARY_SOURCE_ID);
      return;
    }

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
      if (map.getLayer(PRIMARY_CASING_LAYER_ID)) {
        map.setPaintProperty(PRIMARY_CASING_LAYER_ID, "line-color", routeOpts.casingColor || "#064E3B");
      }
      if (map.getLayer(PRIMARY_LINE_LAYER_ID)) {
        map.setPaintProperty(PRIMARY_LINE_LAYER_ID, "line-color", routeOpts.lineColor || "#10B981");
      }
    } else {
      map.addSource(PRIMARY_SOURCE_ID, { type: "geojson", data: primaryGeoJson });
      map.addLayer({
        id: PRIMARY_CASING_LAYER_ID,
        type: "line",
        source: PRIMARY_SOURCE_ID,
        layout: { "line-cap": "round", "line-join": "round" },
        paint: {
          "line-color": routeOpts.casingColor || "#064E3B",
          "line-width": 9,
          "line-opacity": 0.92,
        },
      });
      map.addLayer({
        id: PRIMARY_LINE_LAYER_ID,
        type: "line",
        source: PRIMARY_SOURCE_ID,
        layout: { "line-cap": "round", "line-join": "round" },
        paint: {
          "line-color": routeOpts.lineColor || "#10B981",
          "line-width": 5.5,
          "line-opacity": 1,
        },
      });
    }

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
            "line-opacity": 0.78,
            "line-dasharray": [2, 2],
          },
        });
      }
    } else {
      removeIfExists(SECONDARY_LINE_LAYER_ID, SECONDARY_SOURCE_ID);
    }
  };

  map.on("style.load", () => {
    if (!destroyed && lastRouteOpts) {
      applyRoutesInternal(lastRouteOpts);
    }
  });

  // Fallback to OSM raster style only if primary vector style fails to load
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

  if (opts.onUserDrag) {
    map.on("dragstart", opts.onUserDrag);
  }
  if (opts.onClickPoint) {
    map.on("click", (e: any) => {
      if (e?.lngLat) {
        opts.onClickPoint?.({ lat: e.lngLat.lat, lng: e.lngLat.lng });
      }
    });
  }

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
      try {
        map.setStyle(getMapStyleForLayer(nextLayer));
      } catch { }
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
      try {
        ro?.disconnect();
      } catch { }
      try {
        map.remove();
      } catch { }
    },
  };
}

/** Crisp directional navigation arrow puck (rotates smoothly with bearing via MapLibre Marker rotation) */
export function createCaptainPuckElement(variant: "nav" | "online" = "nav"): HTMLDivElement {
  const el = document.createElement("div");
  el.style.width = "48px";
  el.style.height = "48px";
  el.style.display = "flex";
  el.style.alignItems = "center";
  el.style.justifyContent = "center";
  el.style.pointerEvents = "none";

  const accent = variant === "nav" ? "#2563EB" : "#0C831F";
  el.innerHTML = `
    <div style="position:relative;display:flex;align-items:center;justify-content:center;width:46px;height:46px;">
      <div class="radar-ring" style="position:absolute;inset:2px;border-radius:9999px;background:${accent};opacity:0.22;"></div>
      <div style="position:relative;width:32px;height:32px;border-radius:9999px;background:#FFFFFF;border:2px solid #E2E8F0;box-shadow:0 4px 12px rgba(15,23,42,0.28);display:flex;align-items:center;justify-content:center;">
        <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
          <polygon points="12,3 20,20 12,16 4,20" fill="${accent}" />
        </svg>
      </div>
    </div>
  `;
  return el;
}

export function createDestinationPinElement(kind: "store" | "customer" | "target"): HTMLDivElement {
  const el = document.createElement("div");
  el.style.pointerEvents = "auto";
  const color = kind === "store" ? "#0C831F" : kind === "customer" ? "#E11D48" : "#09090B";
  const label = kind === "store" ? "Store" : kind === "customer" ? "Drop" : "Dest";
  el.innerHTML = `
    <div style="display:flex;flex-direction:column;align-items:center;transform:translateY(-8px);">
      <div style="padding:2px 7px;border-radius:9999px;background:#09090B;color:#FFFFFF;font-size:10px;font-weight:800;letter-spacing:0.02em;margin-bottom:3px;box-shadow:0 2px 6px rgba(0,0,0,0.25);white-space:nowrap;">${label}</div>
      <div style="width:26px;height:26px;border-radius:9999px;background:${color};border:3px solid #FFFFFF;box-shadow:0 4px 10px rgba(0,0,0,0.3);display:flex;align-items:center;justify-content:center;">
        <div style="width:7px;height:7px;border-radius:9999px;background:#FFFFFF;"></div>
      </div>
    </div>
  `;
  return el;
}

export function createSurgeHotspotElement(label: string): HTMLDivElement {
  const el = document.createElement("div");
  el.style.cursor = "pointer";
  el.innerHTML = `
    <div style="position:relative;display:flex;align-items:center;justify-content:center;width:44px;height:44px;">
      <div class="radar-ring" style="position:absolute;inset:0;border-radius:9999px;background:#F59E0B;opacity:0.22;"></div>
      <div style="padding:3px 7px;border-radius:9999px;background:#09090B;color:#FACC15;border:1.5px solid #FACC15;font-size:10px;font-weight:900;box-shadow:0 3px 8px rgba(0,0,0,0.28);white-space:nowrap;">${label}</div>
    </div>
  `;
  return el;
}

/** Shortest-path angle interpolation (degrees 0-360) */
export function lerpAngle(fromDeg: number, toDeg: number, t: number): number {
  const diff = (((toDeg - fromDeg) % 360) + 540) % 360 - 180;
  return (fromDeg + diff * t + 360) % 360;
}
