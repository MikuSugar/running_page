import {
  startTransition,
  use,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type maplibregl from 'maplibre-gl';
import type { Activity } from '../types';
import {
  type Coordinate,
  getRoute,
  RUN_ROUTE_COLOR,
  SELECTED_ROUTE_COLOR,
} from '../core/routeFallback';
import { MAPBOX_TOKEN } from '../config';
import { useLocale } from '../hooks/useLocale';
import { localizeCartoLabels } from './cartoLabels';
import {
  basemapStyle,
  fromAMap,
  toAMap,
  type MapProvider,
} from './routeBasemaps';
import './RouteMap.css';

export interface RouteMapProps {
  activities: Activity[];
  selectedActivity?: Activity | null;
  dark?: boolean;
  onClearSelection?: () => void;
}

type MapEngine = 'mapbox' | 'maplibre';
const defaultProvider: MapProvider = MAPBOX_TOKEN ? 'mapbox' : 'carto';
const mapEngines = new Map<MapEngine, Promise<typeof maplibregl>>();

function loadMapEngine(provider: MapEngine) {
  const cached = mapEngines.get(provider);
  if (cached) return cached;

  // Both engines implement the same map, control and GeoJSON APIs used here.
  const engine =
    provider === 'mapbox'
      ? Promise.all([
          import('mapbox-gl'),
          import('mapbox-gl/dist/mapbox-gl.css'),
        ]).then(([module]) => module.default as unknown as typeof maplibregl)
      : Promise.all([
          import('maplibre-gl'),
          import('maplibre-gl/dist/maplibre-gl.css'),
        ]).then(([module]) => module.default);
  mapEngines.set(provider, engine);
  return engine;
}

export function RouteMapCanvas({
  activities,
  selectedActivity,
  dark,
  onClearSelection,
}: RouteMapProps) {
  const { locale, t } = useLocale();
  const zh = locale === 'zh';
  const calorieFormat = useMemo(
    () => new Intl.NumberFormat(locale, { maximumFractionDigits: 0 }),
    [locale]
  );
  const selectedCalories =
    selectedActivity?.calories != null
      ? `${calorieFormat.format(selectedActivity.calories)} ${t('calorieUnit')}`
      : null;
  const panelRef = useRef<HTMLElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const styleReadyRef = useRef(false);
  const cameraRef = useRef({
    center: [121.4, 31.2] as Coordinate,
    zoom: 10,
    bearing: 0,
    pitch: 0,
  });
  const fittedRef = useRef<unknown>(null);
  const [provider, setProvider] = useState(defaultProvider);
  const engine = use(
    loadMapEngine(provider === 'mapbox' ? 'mapbox' : 'maplibre')
  );
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>(
    'loading'
  );
  const [retry, setRetry] = useState(0);
  const style = useMemo(
    () => basemapStyle(provider, dark !== false),
    [provider, dark]
  );
  const providers: { id: MapProvider; label: string }[] = [
    { id: defaultProvider, label: MAPBOX_TOKEN ? 'Mapbox' : 'CARTO' },
    { id: 'amap', label: zh ? '高德地图' : 'AMap' },
    { id: 'satellite', label: zh ? '卫星地图' : 'Satellite' },
  ];

  const routes = useMemo(() => {
    const items = selectedActivity ? [selectedActivity] : activities;
    return items.flatMap((activity) => {
      const { segments, abnormal } = getRoute(activity);
      if (!segments.length || (abnormal && !selectedActivity)) return [];
      return [
        {
          type: 'Feature' as const,
          properties: { type: activity.type },
          geometry: { type: 'MultiLineString' as const, coordinates: segments },
        },
      ];
    });
  }, [activities, selectedActivity]);

  // Keep the original routes as the fit key so switching basemaps preserves
  // the user's zoom and pan, even when the displayed coordinates change.
  const displayRoutes = useMemo(() => {
    if (provider !== 'amap') return routes;
    return routes.map((route) => ({
      ...route,
      geometry: {
        ...route.geometry,
        coordinates: route.geometry.coordinates.map((segment) =>
          segment.map(toAMap)
        ),
      },
    }));
  }, [routes, provider]);

  const routeBounds = useMemo(() => {
    const bounds = new engine.LngLatBounds();
    for (const route of displayRoutes) {
      for (const segment of route.geometry.coordinates) {
        for (const coord of segment) bounds.extend(coord);
      }
    }
    return bounds;
  }, [engine, displayRoutes]);

  const satellite = provider === 'satellite';
  const raster = satellite || provider === 'amap';
  const fitRoutes = useCallback(() => {
    const map = mapRef.current;
    if (!map || routeBounds.isEmpty()) return;
    map.fitBounds(routeBounds, {
      padding: { top: 35, bottom: 65, left: 35, right: 65 },
      maxZoom: selectedActivity ? 16 : 13,
      duration: window.matchMedia('(prefers-reduced-motion: reduce)').matches
        ? 0
        : 500,
    });
  }, [routeBounds, selectedActivity]);

  const drawRoutes = useCallback(() => {
    const map = mapRef.current;
    if (!map || !styleReadyRef.current) return;
    const data = {
      type: 'FeatureCollection' as const,
      features: displayRoutes,
    };
    const source = map.getSource('routes') as
      maplibregl.GeoJSONSource | undefined;
    if (source) source.setData(data);
    else {
      map.addSource('routes', { type: 'geojson', data });
      if (raster) {
        map.addLayer({
          id: 'route-outline',
          type: 'line',
          source: 'routes',
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: {
            'line-color': satellite ? '#162335' : '#ffffff',
            'line-width': 6,
            'line-opacity': 0.85,
          },
        });
      }
      map.addLayer({
        id: 'routes',
        type: 'line',
        source: 'routes',
        layout: { 'line-cap': 'round', 'line-join': 'round' },
      });
    }
    if (raster) {
      map.setLayoutProperty(
        'route-outline',
        'visibility',
        selectedActivity ? 'visible' : 'none'
      );
    }
    map.setPaintProperty(
      'routes',
      'line-color',
      satellite
        ? '#ffdf38'
        : raster && selectedActivity
          ? '#e82360'
          : [
              'match',
              ['get', 'type'],
              'Run',
              selectedActivity ? SELECTED_ROUTE_COLOR : RUN_ROUTE_COLOR,
              'Ride',
              '#3b82f6',
              '#4dd2ff',
            ]
    );
    map.setPaintProperty('routes', 'line-width', selectedActivity ? 3.5 : 2);
    map.setPaintProperty('routes', 'line-opacity', selectedActivity ? 1 : 0.7);
    if (fittedRef.current !== routes) {
      fittedRef.current = routes;
      fitRoutes();
    }
  }, [routes, displayRoutes, raster, satellite, selectedActivity, fitRoutes]);

  useEffect(() => {
    if (!containerRef.current || !panelRef.current) return;
    const map = new engine.Map({
      container: containerRef.current,
      ...(provider === 'mapbox' && {
        accessToken: MAPBOX_TOKEN,
        language: zh ? 'zh-Hans' : 'en',
      }),
      style: { version: 8, sources: {}, layers: [] },
      ...cameraRef.current,
      center:
        provider === 'amap'
          ? toAMap(cameraRef.current.center)
          : cameraRef.current.center,
      locale: zh
        ? {
            'Map.Title': '跑步路线地图',
            'NavigationControl.ZoomIn': '放大',
            'NavigationControl.ZoomOut': '缩小',
            'NavigationControl.ResetBearing': '恢复朝北',
            'FullscreenControl.Enter': '全屏查看',
            'FullscreenControl.Exit': '退出全屏',
            'AttributionControl.ToggleAttribution': '地图来源',
          }
        : {},
    });
    mapRef.current = map;
    map.addControl(new engine.NavigationControl(), 'top-right');
    map.addControl(
      new engine.FullscreenControl({ container: panelRef.current }),
      'top-right'
    );
    map.addControl(
      new engine.ScaleControl({ unit: 'metric', maxWidth: 90 }),
      satellite ? 'top-left' : 'bottom-left'
    );
    const observer = new ResizeObserver(() => map.resize());
    observer.observe(containerRef.current);
    return () => {
      const center = map.getCenter().toArray();
      cameraRef.current = {
        center: provider === 'amap' ? fromAMap(center) : center,
        zoom: map.getZoom(),
        bearing: map.getBearing(),
        pitch: map.getPitch(),
      };
      observer.disconnect();
      map.remove();
      mapRef.current = null;
    };
  }, [engine, provider, satellite, zh]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    let failed = false;
    const onError = (event: maplibregl.ErrorEvent) => {
      const code = (event.error as Error & { status?: number }).status;
      if (
        provider === 'mapbox' &&
        (code === 401 ||
          code === 403 ||
          event.error.message.includes('Mapbox access token'))
      ) {
        startTransition(() => setProvider('carto'));
      } else {
        failed = true;
        setStatus('error');
      }
    };
    const onIdle = () => {
      if (!failed) setStatus('ready');
    };
    const onLoading = () => setStatus('loading');
    map.on('error', onError);
    map.on('idle', onIdle);
    map.once('styledataloading', onLoading);
    styleReadyRef.current = false;
    map.setStyle(style, {
      diff: false,
      localIdeographFontFamily: 'sans-serif',
      transformStyle:
        provider === 'carto'
          ? (_previousStyle, nextStyle) =>
              localizeCartoLabels(nextStyle, locale)
          : undefined,
    });
    const timer = window.setTimeout(() => {
      if (!map.isStyleLoaded()) setStatus('error');
    }, 15000);
    return () => {
      window.clearTimeout(timer);
      map.off('error', onError);
      map.off('idle', onIdle);
      map.off('styledataloading', onLoading);
    };
  }, [style, provider, retry, locale]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const onStyleLoad = () => {
      styleReadyRef.current = true;
      drawRoutes();
    };
    map.on('style.load', onStyleLoad);
    drawRoutes();
    return () => {
      map.off('style.load', onStyleLoad);
    };
  }, [drawRoutes, style, retry, zh]);

  useEffect(() => {
    let wasFullscreen = document.fullscreenElement === panelRef.current;
    let frame = 0;
    const onFullscreen = () => {
      const isFullscreen = document.fullscreenElement === panelRef.current;
      if (isFullscreen || wasFullscreen) {
        cancelAnimationFrame(frame);
        frame = requestAnimationFrame(() => {
          mapRef.current?.resize();
          fitRoutes();
        });
      }
      wasFullscreen = isFullscreen;
    };
    document.addEventListener('fullscreenchange', onFullscreen);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener('fullscreenchange', onFullscreen);
    };
  }, [fitRoutes]);

  return (
    <section
      ref={panelRef}
      className="route-map"
      aria-label={zh ? '路线地图' : 'Route map'}
    >
      <div className="route-map-header">
        <div className="min-w-0">
          <h2 className="text-base font-semibold">
            {zh ? '路线地图' : 'Route map'}
          </h2>
          <p
            className="truncate text-xs text-[var(--color-muted)]"
            title={selectedActivity?.name}
          >
            {selectedActivity
              ? `${selectedActivity.name} · ${(selectedActivity.distance / 1000).toFixed(1)} km${
                  selectedCalories ? ` · ${selectedCalories}` : ''
                }`
              : `${routes.length.toLocaleString()} ${zh ? '条轨迹' : 'routes'}`}
          </p>
        </div>
        <div className="flex shrink-0 gap-2">
          {/* The engine's fullscreen control is recreated on basemap changes. */}
          <button
            type="button"
            className="route-map-action route-map-exit"
            onClick={() => document.exitFullscreen()}
          >
            {zh ? '退出全屏' : 'Exit fullscreen'}
          </button>
          {selectedActivity && onClearSelection && (
            <button className="route-map-action" onClick={onClearSelection}>
              {zh ? '返回总览' : 'Overview'}
            </button>
          )}
          <button
            className="route-map-action"
            disabled={!routes.length}
            onClick={fitRoutes}
            title={zh ? '将所有当前轨迹完整放入视野' : 'Fit all current routes'}
          >
            {zh ? '定位轨迹' : 'Fit routes'}
          </button>
        </div>
      </div>
      <div className="route-map-body">
        <div ref={containerRef} className="h-full w-full" />
        {!routes.length && (
          <div className="route-map-empty" role="status">
            {selectedActivity
              ? t('activityNoGpsRoute')
              : zh
                ? '当前筛选没有 GPS 轨迹'
                : 'No GPS route available'}
          </div>
        )}
      </div>
      <div className="route-map-footer">
        <div
          className="route-map-providers"
          role="group"
          aria-label={zh ? '切换底图' : 'Basemap'}
        >
          {providers.map(({ id, label }) => (
            <button
              key={id}
              type="button"
              aria-pressed={provider === id}
              aria-busy={provider === id && status === 'loading'}
              onClick={() => startTransition(() => setProvider(id))}
            >
              {label}
            </button>
          ))}
        </div>
        <span
          role="status"
          aria-live="polite"
          className={status === 'loading' ? 'sr-only' : undefined}
        >
          {status === 'error'
            ? zh
              ? '底图加载失败'
              : 'Basemap failed to load'
            : status === 'loading'
              ? zh
                ? '正在加载地图…'
                : 'Loading map…'
              : provider === 'carto' && MAPBOX_TOKEN
                ? zh
                  ? '备用底图 · CARTO'
                  : 'Alternative basemap · CARTO'
                : null}
        </span>
        {status === 'error' && (
          <button
            type="button"
            className="route-map-action"
            onClick={() => setRetry((value) => value + 1)}
          >
            {zh ? '重试' : 'Retry'}
          </button>
        )}
      </div>
    </section>
  );
}
