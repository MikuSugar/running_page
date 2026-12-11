import { getRoute, hasOverviewRoute } from '@core/routeFallback';
import gcoord from 'gcoord';
import { WebMercatorViewport } from '@math.gl/web-mercator';
import type { FeatureCollection, MultiLineString, Feature } from 'geojson';
import type { GeoJsonProperties } from 'geojson';
import type { RPGeometry } from '../static/run_countries';
import worldGeoJsonUrl from '../static/world.zh.json?url';
import { getMapThemeFromCurrentTheme } from '../hooks/useTheme';
import {
  CYCLING_COLOR,
  getMapTileVendorStyles,
  getRuntimeRunColor,
  HIKING_COLOR,
  INDOOR_COLOR,
  MAIN_COLOR,
  MAP_TILE_STYLE_DARK,
  MAP_TILE_STYLES,
  NEED_FIX_MAP,
  RUN_TRAIL_COLOR,
  SWIMMING_COLOR,
  WALKING_COLOR,
} from './const';
import type { Activity } from './utils';

export type Coordinate = [number, number];

export interface IViewState {
  longitude?: number;
  latitude?: number;
  zoom?: number;
}

export const pathForRun = (run: Activity): Coordinate[][] => {
  const { segments } = getRoute(run);
  return NEED_FIX_MAP
    ? segments.map((segment) =>
        segment.map((point) =>
          gcoord.transform(point, gcoord.GCJ02, gcoord.WGS84)
        )
      )
    : segments;
};

const colorForRun = (run: Activity): string => {
  const dynamicRunColor = getRuntimeRunColor();

  switch (run.type) {
    case 'Run': {
      if (run.subtype === 'indoor' || run.subtype === 'treadmill') {
        return INDOOR_COLOR;
      }
      if (run.subtype === 'trail') {
        return RUN_TRAIL_COLOR;
      } else if (run.subtype === 'generic') {
        return dynamicRunColor;
      }
      return dynamicRunColor;
    }
    case 'cycling':
    case 'Ride':
      return CYCLING_COLOR;
    case 'hiking':
    case 'Hike':
      return HIKING_COLOR;
    case 'walking':
    case 'Walk':
      return WALKING_COLOR;
    case 'swimming':
    case 'Swim':
      return SWIMMING_COLOR;
    default:
      return MAIN_COLOR;
  }
};

export const geoJsonForRuns = (
  runs: Activity[],
  includeAbnormal = false
): FeatureCollection<MultiLineString> => ({
  type: 'FeatureCollection',
  features: runs.flatMap((run) => {
    if (!includeAbnormal && !hasOverviewRoute(run)) return [];
    const segments = pathForRun(run);
    if (!segments.length) return [];
    const color = colorForRun(run);
    return [
      {
        type: 'Feature',
        properties: {
          color: color,
          indoor: run.subtype === 'indoor' || run.subtype === 'treadmill',
        },
        geometry: {
          type: 'MultiLineString',
          coordinates: segments,
        },
      },
    ];
  }),
});

let worldGeoJsonPromise: Promise<FeatureCollection<RPGeometry>> | undefined;

const loadWorldGeoJson = () => {
  worldGeoJsonPromise ??= fetch(worldGeoJsonUrl).then((response) => {
    if (!response.ok) {
      throw new Error(`Failed to load world GeoJSON: ${response.status}`);
    }
    return response.json() as Promise<FeatureCollection<RPGeometry>>;
  });
  return worldGeoJsonPromise;
};

export const geoJsonForMap = async (): Promise<
  FeatureCollection<RPGeometry>
> => {
  const [{ chinaGeojson }, worldGeoJson] = await Promise.all([
    import('../static/run_countries'),
    loadWorldGeoJson(),
  ]);

  return {
    type: 'FeatureCollection',
    features: [...worldGeoJson.features, ...chinaGeojson.features] as Feature<
      RPGeometry,
      GeoJsonProperties
    >[],
  };
};

export const getBoundsForGeoData = (
  geoData: FeatureCollection<MultiLineString>
): IViewState => {
  const { features } = geoData;
  let points: Coordinate[] = [];
  // find first have data
  for (const f of features) {
    if (f.geometry.coordinates.length) {
      points = f.geometry.coordinates.flat() as Coordinate[];
      break;
    }
  }
  if (points.length === 0) {
    return { longitude: 20, latitude: 20, zoom: 3 };
  }
  if (points.length === 2 && String(points[0]) === String(points[1])) {
    return { longitude: points[0][0], latitude: points[0][1], zoom: 9 };
  }
  // Calculate corner values of bounds
  const pointsLong = points.map((point) => point[0]) as number[];
  const pointsLat = points.map((point) => point[1]) as number[];
  const cornersLongLat: [Coordinate, Coordinate] = [
    [Math.min(...pointsLong), Math.min(...pointsLat)],
    [Math.max(...pointsLong), Math.max(...pointsLat)],
  ];
  const viewState = new WebMercatorViewport({
    width: 800,
    height: 600,
  }).fitBounds(cornersLongLat, { padding: 200 });
  let { longitude, latitude, zoom } = viewState;
  if (features.length > 1) {
    zoom = 11.5;
  }
  return { longitude, latitude, zoom };
};

export const getMapStyle = (
  vendor: string,
  styleName: string,
  token: string
) => {
  const style = getMapTileVendorStyles(vendor)?.[styleName];
  if (!style) {
    return MAP_TILE_STYLES.default;
  }
  if (vendor === 'maptiler' || vendor === 'stadiamaps') {
    return style + token;
  }
  return style;
};

export const isTouchDevice = () => {
  if (typeof window === 'undefined') return false;
  return (
    'ontouchstart' in window ||
    navigator.maxTouchPoints > 0 ||
    window.innerWidth <= 768
  );
};

export const getMapTheme = (): string => {
  if (typeof window === 'undefined') return MAP_TILE_STYLE_DARK;

  const dataTheme = document.documentElement.getAttribute('data-theme') as
    'light' | 'dark' | null;
  const savedTheme = localStorage.getItem('theme') as 'light' | 'dark' | null;

  if (dataTheme) {
    return getMapThemeFromCurrentTheme(dataTheme);
  }
  if (savedTheme) {
    return getMapThemeFromCurrentTheme(savedTheme);
  }
  return getMapThemeFromCurrentTheme('dark');
};
