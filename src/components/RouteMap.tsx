import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import { Crosshair, MapPin, WifiOff } from 'lucide-react';

interface RouteMapProps {
  route: Array<[number, number]>;
  currentPosition?: { lat: number; lng: number; accuracy?: number } | null;
  mode: 'calibration' | 'live' | 'summary';
  className?: string;
}

interface TileProviderConfig {
  id: string;
  label: string;
  url: string;
  options: L.TileLayerOptions;
}

const TRANSPARENT_TILE_DATA_URL =
  'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

const TILE_PROVIDERS: TileProviderConfig[] = [
  {
    id: 'osm-cors',
    label: 'OpenStreetMap',
    url: 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
    options: {
      subdomains: 'abc',
      maxZoom: 19,
      crossOrigin: 'anonymous',
      errorTileUrl: TRANSPARENT_TILE_DATA_URL,
      attribution: '&copy; OpenStreetMap',
    },
  },
  {
    id: 'carto-voyager',
    label: 'CARTO Voyager',
    url: 'https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png',
    options: {
      subdomains: 'abcd',
      maxZoom: 19,
      crossOrigin: 'anonymous',
      errorTileUrl: TRANSPARENT_TILE_DATA_URL,
      attribution: '&copy; OpenStreetMap &copy; CARTO',
    },
  },
  {
    id: 'osm-fr-hot',
    label: 'OSM Humanitarian',
    url: 'https://{s}.tile.openstreetmap.fr/hot/{z}/{x}/{y}.png',
    options: {
      subdomains: 'abc',
      maxZoom: 19,
      crossOrigin: 'anonymous',
      errorTileUrl: TRANSPARENT_TILE_DATA_URL,
      attribution: '&copy; OpenStreetMap France',
    },
  },
  {
    id: 'osm-direct',
    label: 'OpenStreetMap Direct',
    url: 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
    options: {
      subdomains: 'abc',
      maxZoom: 19,
      crossOrigin: false,
      errorTileUrl: TRANSPARENT_TILE_DATA_URL,
      attribution: '&copy; OpenStreetMap',
    },
  },
];

type TileStatus = 'loading' | 'ready' | 'fallback' | 'offline';

export function RouteMap({
  route,
  currentPosition,
  mode,
  className = 'h-72 w-full',
}: RouteMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const tileLayerRef = useRef<L.TileLayer | null>(null);
  const polylineRef = useRef<L.Polyline | null>(null);
  const glowPolylineRef = useRef<L.Polyline | null>(null);
  const startMarkerRef = useRef<L.CircleMarker | null>(null);
  const currentMarkerRef = useRef<L.CircleMarker | null>(null);
  const accuracyCircleRef = useRef<L.Circle | null>(null);
  const [autoFollow, setAutoFollow] = useState(true);
  const [tileStatus, setTileStatus] = useState<TileStatus>(() =>
    typeof navigator !== 'undefined' && navigator.onLine === false ? 'offline' : 'loading'
  );
  const autoFollowRef = useRef(true);

  useEffect(() => {
    autoFollowRef.current = autoFollow;
  }, [autoFollow]);

  // Initialize Leaflet map once with multi-provider CORS/timeout tile resilience
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    let disposed = false;
    let activeProviderIdx = 0;
    let providerTimeoutId: number | null = null;

    const initialCenter: [number, number] = currentPosition
      ? [currentPosition.lat, currentPosition.lng]
      : route.length > 0
      ? route[0]
      : [37.7749, -122.4194];

    const map = L.map(containerRef.current, {
      center: initialCenter,
      zoom: 16,
      zoomControl: false,
      attributionControl: true,
    });

    const clearProviderTimeout = () => {
      if (providerTimeoutId !== null) {
        window.clearTimeout(providerTimeoutId);
        providerTimeoutId = null;
      }
    };

    const attachTileProvider = (providerIndex: number) => {
      if (disposed) return;
      clearProviderTimeout();

      if (tileLayerRef.current) {
        tileLayerRef.current.off();
        map.removeLayer(tileLayerRef.current);
        tileLayerRef.current = null;
      }

      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        setTileStatus('offline');
        return;
      }

      activeProviderIdx = providerIndex;
      const provider = TILE_PROVIDERS[providerIndex];
      if (!provider) {
        setTileStatus('offline');
        return;
      }

      let loadedTiles = 0;
      let erroredTiles = 0;
      let switched = false;

      const tryAdvanceProvider = () => {
        if (disposed || switched) return;
        switched = true;
        clearProviderTimeout();

        if (providerIndex + 1 < TILE_PROVIDERS.length) {
          attachTileProvider(providerIndex + 1);
        } else {
          setTileStatus('offline');
        }
      };

      const layer = L.tileLayer(provider.url, provider.options);

      layer.on('tileload', () => {
        if (disposed || switched) return;
        loadedTiles += 1;
        clearProviderTimeout();
        setTileStatus(providerIndex === 0 ? 'ready' : 'fallback');
      });

      layer.on('tileerror', () => {
        if (disposed || switched) return;
        erroredTiles += 1;
        // Switch swiftly if primary tiles fail before anything renders, or if tiles break later
        if (
          (loadedTiles === 0 && erroredTiles >= 2) ||
          (loadedTiles > 0 && erroredTiles >= 6 && erroredTiles > loadedTiles)
        ) {
          tryAdvanceProvider();
        }
      });

      // Guard against silent hangs / blocked requests where tileerror doesn't fire promptly
      providerTimeoutId = window.setTimeout(() => {
        if (disposed || switched) return;
        if (loadedTiles === 0) {
          tryAdvanceProvider();
        }
      }, 5000);

      layer.addTo(map);
      tileLayerRef.current = layer;
    };

    attachTileProvider(0);

    const handleOnline = () => {
      if (disposed) return;
      setTileStatus('loading');
      attachTileProvider(0);
    };

    const handleOffline = () => {
      if (disposed) return;
      clearProviderTimeout();
      if (activeProviderIdx >= TILE_PROVIDERS.length || tileStatus !== 'ready') {
        setTileStatus('offline');
      }
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    map.on('dragstart', () => {
      if (mode === 'live') {
        autoFollowRef.current = false;
        setAutoFollow(false);
      }
    });

    const glowLine = L.polyline([], {
      color: '#14b8a6',
      weight: 10,
      opacity: 0.28,
      lineCap: 'round',
      lineJoin: 'round',
    }).addTo(map);

    const mainLine = L.polyline([], {
      color: '#059669',
      weight: 4.5,
      opacity: 0.96,
      lineCap: 'round',
      lineJoin: 'round',
    }).addTo(map);

    mapRef.current = map;
    glowPolylineRef.current = glowLine;
    polylineRef.current = mainLine;

    const resizeObserver = new ResizeObserver(() => {
      map.invalidateSize({ animate: false });
    });
    resizeObserver.observe(containerRef.current);

    return () => {
      disposed = true;
      clearProviderTimeout();
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      resizeObserver.disconnect();
      if (tileLayerRef.current) {
        tileLayerRef.current.off();
      }
      map.remove();
      mapRef.current = null;
      tileLayerRef.current = null;
      polylineRef.current = null;
      glowPolylineRef.current = null;
      startMarkerRef.current = null;
      currentMarkerRef.current = null;
      accuracyCircleRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Update route polyline and markers whenever coordinates change
  useEffect(() => {
    const map = mapRef.current;
    const mainLine = polylineRef.current;
    const glowLine = glowPolylineRef.current;
    if (!map || !mainLine || !glowLine) return;

    mainLine.setLatLngs(route);
    glowLine.setLatLngs(route);

    // Start marker
    if (route.length > 0) {
      const startPt = route[0];
      if (!startMarkerRef.current) {
        startMarkerRef.current = L.circleMarker(startPt, {
          radius: 6,
          color: '#0f172a',
          weight: 2.5,
          fillColor: '#ffffff',
          fillOpacity: 1,
        }).addTo(map);
      } else {
        startMarkerRef.current.setLatLng(startPt);
      }
    } else if (startMarkerRef.current) {
      startMarkerRef.current.remove();
      startMarkerRef.current = null;
    }

    // Current position marker + accuracy halo
    const activePos: [number, number] | null = currentPosition
      ? [currentPosition.lat, currentPosition.lng]
      : route.length > 0 && mode === 'summary'
      ? route[route.length - 1]
      : null;

    if (activePos) {
      if (!currentMarkerRef.current) {
        currentMarkerRef.current = L.circleMarker(activePos, {
          radius: 7,
          color: '#ffffff',
          weight: 2.5,
          fillColor: '#059669',
          fillOpacity: 1,
        }).addTo(map);
      } else {
        currentMarkerRef.current.setLatLng(activePos);
      }

      if (mode !== 'summary' && currentPosition?.accuracy) {
        const radius = Math.min(80, Math.max(4, currentPosition.accuracy));
        if (!accuracyCircleRef.current) {
          accuracyCircleRef.current = L.circle(activePos, {
            radius,
            color: currentPosition.accuracy > 15 ? '#d97706' : '#059669',
            weight: 1.5,
            opacity: 0.55,
            fillColor: currentPosition.accuracy > 15 ? '#f59e0b' : '#10b981',
            fillOpacity: 0.14,
          }).addTo(map);
        } else {
          accuracyCircleRef.current.setLatLng(activePos);
          accuracyCircleRef.current.setRadius(radius);
          accuracyCircleRef.current.setStyle({
            color: currentPosition.accuracy > 15 ? '#d97706' : '#059669',
            fillColor: currentPosition.accuracy > 15 ? '#f59e0b' : '#10b981',
          });
        }
      } else if (accuracyCircleRef.current) {
        accuracyCircleRef.current.remove();
        accuracyCircleRef.current = null;
      }
    }

    if (mode === 'summary' && route.length >= 2) {
      const bounds = mainLine.getBounds();
      if (bounds.isValid()) {
        map.fitBounds(bounds, { padding: [36, 36], maxZoom: 17, animate: false });
      }
    } else if (mode === 'summary' && route.length === 1) {
      map.setView(route[0], 16, { animate: false });
    } else if (mode === 'calibration' && activePos) {
      map.setView(activePos, Math.max(map.getZoom(), 16), { animate: true });
    } else if (mode === 'live' && activePos && autoFollowRef.current) {
      map.panTo(activePos, { animate: true, duration: 0.4 });
    }
  }, [route, currentPosition, mode]);

  const handleRecenter = () => {
    const map = mapRef.current;
    if (!map) return;
    setAutoFollow(true);
    autoFollowRef.current = true;
    if (currentPosition) {
      map.setView([currentPosition.lat, currentPosition.lng], 17, { animate: true });
    } else if (route.length > 0) {
      map.setView(route[route.length - 1], 17, { animate: true });
    }
  };

  const hasSignal = Boolean(currentPosition) || route.length > 0;

  return (
    <div
      data-no-swipe="true"
      className={`exactrun-map relative z-[1] isolate overflow-hidden rounded-2xl border border-slate-200 bg-slate-100 shadow-xs dark:border-slate-800 dark:bg-slate-900 ${className}`}
    >
      <div ref={containerRef} className="h-full w-full" />

      {tileStatus === 'offline' && hasSignal && (
        <div
          className="pointer-events-none absolute top-3 left-3 z-[420] inline-flex items-center gap-1.5 rounded-lg border border-slate-200/90 bg-white/90 px-2.5 py-1 text-[11px] font-medium text-slate-600 shadow-xs backdrop-blur-xs dark:border-slate-700 dark:bg-slate-900/90 dark:text-slate-300"
          role="status"
        >
          <WifiOff className="h-3 w-3 shrink-0 text-amber-500" />
          <span>Map tiles offline · GPS route active</span>
        </div>
      )}

      {!hasSignal && (
        <div className="pointer-events-none absolute inset-0 z-[400] flex flex-col items-center justify-center bg-slate-50/85 px-6 text-center backdrop-blur-xs dark:bg-slate-950/85">
          <MapPin className="mb-2 h-6 w-6 text-emerald-600 dark:text-emerald-400" />
          <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Waiting for GPS lock
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Centers automatically when accuracy reaches 15 m
          </p>
        </div>
      )}

      {mode === 'live' && hasSignal && !autoFollow && (
        <button
          type="button"
          onClick={handleRecenter}
          className="absolute right-3 bottom-3 z-[450] flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-200 bg-white/95 px-3.5 py-2 text-xs font-semibold text-emerald-700 shadow-md transition-colors hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-emerald-600 whitespace-nowrap shrink-0 dark:border-slate-700 dark:bg-slate-900/95 dark:text-emerald-400 dark:hover:bg-slate-800"
        >
          <Crosshair className="h-4 w-4" />
          <span>Recenter</span>
        </button>
      )}
    </div>
  );
}
