import * as mapboxPolyline from '@mapbox/polyline';
import gcoord from 'gcoord';
import { WebMercatorViewport } from 'viewport-mercator-project';
import { chinaGeojson, RPGeometry } from '@/static/run_countries';
import worldGeoJson from '@surbowl/world-geo-json-zh/world.zh.json';
import { chinaCities } from '@/static/city';
import {
  MAIN_COLOR,
  MUNICIPALITY_CITIES_ARR,
  NEED_FIX_MAP,
  RUN_TITLES,
} from './const';
import {
  Feature,
  FeatureCollection,
  LineString,
  MultiLineString,
} from 'geojson';

export type Coordinate = [number, number];

export type RunPath = Coordinate[][];

export interface RunPathInfo {
  segments: RunPath;
  abnormal: boolean;
}

export type RunIds = Array<number> | [];

export interface Activity {
  run_id: number;
  name: string;
  distance: number;
  moving_time: string;
  type: string;
  start_date: string;
  start_date_local: string;
  location_country?: string | null;
  summary_polyline?: string | null;
  average_heartrate?: number | null;
  average_speed: number;
  streak: number;
  // precomputed by run_page/route_processor.py when activities.json is written
  segments?: number[][];
  abnormal?: boolean;
}

// Keep maps indoor runs to Strava's VirtualRun type, so VirtualRun means treadmill.
const isTreadmillRun = (run: Activity): boolean => run.type === 'VirtualRun';

const titleForShow = (run: Activity): string => {
  const date = run.start_date_local.slice(0, 11);
  const distance = (run.distance / 1000.0).toFixed(2);
  let name = 'Run';
  if (run.name.slice(0, 7) === 'Running') {
    name = 'run';
  }
  if (run.name) {
    name = run.name;
  }
  return `${name} ${date} ${distance} KM ${
    !run.summary_polyline || isTreadmillRun(run)
      ? '(No map data for this run)'
      : ''
  }`;
};

const formatPace = (d: number): string => {
  if (Number.isNaN(d)) return '0';
  const pace = (1000.0 / 60.0) * (1.0 / d);
  const minutes = Math.floor(pace);
  const seconds = Math.floor((pace - minutes) * 60.0);
  return `${minutes}'${seconds.toFixed(0).toString().padStart(2, '0')}"`;
};

const convertMovingTime2Sec = (moving_time: string): number => {
  if (!moving_time) {
    return 0;
  }
  // moving_time : '2 days, 12:34:56' or '12:34:56';
  const splits = moving_time.split(', ');
  const days = splits.length == 2 ? parseInt(splits[0]) : 0;
  const time = splits.splice(-1)[0];
  const [hours, minutes, seconds] = time.split(':').map(Number);
  const totalSeconds = ((days * 24 + hours) * 60 + minutes) * 60 + seconds;
  return totalSeconds;
};

const formatRunTime = (moving_time: string): string => {
  const totalSeconds = convertMovingTime2Sec(moving_time);
  const seconds = totalSeconds % 60;
  const minutes = (totalSeconds - seconds) / 60;
  if (minutes === 0) {
    return seconds + 's';
  }
  return minutes + 'min';
};

// for scroll to the map
const scrollToMap = () => {
  const el = document.querySelector('.fl.w-100.w-70-l');
  const rect = el?.getBoundingClientRect();
  if (rect) {
    window.scroll(rect.left + window.scrollX, rect.top + window.scrollY);
  }
};

const pattern = /([\u4e00-\u9fa5]{2,}(市|自治州|特别行政区))/g;
const extractLocations = (str: string): string[] => {
  const locations = [];
  let match;

  while ((match = pattern.exec(str)) !== null) {
    locations.push(match[0]);
  }

  return locations;
};

const extractCoordinate = (str: string): [number, number] | null => {
  const pattern = /'latitude': ([-]?\d+\.\d+).*?'longitude': ([-]?\d+\.\d+)/;
  const match = str.match(pattern);

  if (match) {
    const latitude = parseFloat(match[1]);
    const longitude = parseFloat(match[2]);
    return [longitude, latitude];
  }

  return null;
};

const cities = chinaCities.map((c) => c.name);
const locationCache = new Map<number, ReturnType<typeof locationForRun>>();
// what about oversea?
const locationForRun = (
  run: Activity
): {
  country: string;
  province: string;
  city: string;
  coordinate: [number, number] | null;
} => {
  if (locationCache.has(run.run_id)) {
    return locationCache.get(run.run_id)!;
  }
  let location = run.location_country;
  let [city, province, country] = ['', '', ''];
  let coordinate = null;
  if (location) {
    // Only for Chinese now
    // should filter 臺灣
    const cityMatch = extractLocations(location);
    const provinceMatch = location.match(/[\u4e00-\u9fa5]{2,}(省|自治区)/);

    if (cityMatch) {
      city = cities.find((value) => cityMatch.includes(value)) as string;

      if (!city) {
        city = '';
      }
    }
    if (provinceMatch) {
      [province] = provinceMatch;
      // try to extract city coord from location_country info
      coordinate = extractCoordinate(location);
    }
    const l = location.split(',');
    // or to handle keep location format
    let countryMatch = l[l.length - 1].match(
      /[\u4e00-\u9fa5].*[\u4e00-\u9fa5]/
    );
    if (!countryMatch && l.length >= 3) {
      countryMatch = l[2].match(/[\u4e00-\u9fa5].*[\u4e00-\u9fa5]/);
    }
    if (countryMatch) {
      [country] = countryMatch;
    }
  }
  if (MUNICIPALITY_CITIES_ARR.includes(city)) {
    province = city;
  }

  const r = { country, province, city, coordinate };
  locationCache.set(run.run_id, r);
  return r;
};

const intComma = (x = '') => {
  if (x.toString().length <= 5) {
    return x;
  }
  return x.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
};

// A jump larger than this means missing GPS data, not a straight running line.
const GAP_SPLIT_MIN_METERS = 100;
const GAP_SPLIT_STEP_FACTOR = 20;
// Hide tracks whose total geometry is clearly not a real run from the heatmap.
const ABNORMAL_PATH_RATIO = 1.5;
// Also hide a drawn geometry that is wildly longer than the recorded run.
const MAX_PATH_DISTANCE_RATIO = 3;
// A single jump of this size is a teleport in the data, not a run.
const ABNORMAL_TELEPORT_METERS = 1000;

const distanceInMeters = (a: Coordinate, b: Coordinate): number => {
  const radius = 6371000;
  const toRadians = (degree: number) => (degree * Math.PI) / 180;
  const dLat = toRadians(b[1] - a[1]);
  const dLng = toRadians(b[0] - a[0]);
  const lat1 = toRadians(a[1]);
  const lat2 = toRadians(b[1]);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * radius * Math.asin(Math.sqrt(h));
};

const splitPathAtGaps = (points: Coordinate[]): RunPath => {
  if (points.length < 2) {
    return [];
  }
  const steps = points
    .slice(1)
    .map((point, index) => distanceInMeters(points[index], point));
  const sortedSteps = [...steps].sort((a, b) => a - b);
  const medianStep = sortedSteps[Math.floor(sortedSteps.length / 2)];
  const gapThreshold = Math.max(
    GAP_SPLIT_MIN_METERS,
    GAP_SPLIT_STEP_FACTOR * medianStep
  );

  const segments: RunPath = [];
  let current: Coordinate[] = [points[0]];
  steps.forEach((step, index) => {
    const point = points[index + 1];
    if (step > gapThreshold) {
      segments.push(current);
      current = [point];
    } else {
      current.push(point);
    }
  });
  segments.push(current);
  // a LineString needs at least two positions; isolated points draw nothing
  return segments.filter((segment) => segment.length > 1);
};

const pathForRun = (run: Activity): RunPathInfo => {
  try {
    // Treadmill runs have no real GPS track; never draw their placeholder point.
    if (isTreadmillRun(run) || !run.summary_polyline) {
      return { segments: [], abnormal: false };
    }
    const c = mapboxPolyline.decode(run.summary_polyline);
    // reverse lat long for mapbox
    c.forEach((arr) => {
      [arr[0], arr[1]] = !NEED_FIX_MAP
        ? [arr[1], arr[0]]
        : gcoord.transform([arr[1], arr[0]], gcoord.GCJ02, gcoord.WGS84);
    });
    const points = c as Coordinate[];
    // try to use location city coordinate instead , if runpath is incomplete
    if (c.length === 2 && String(c[0]) === String(c[1])) {
      const { coordinate } = locationForRun(run);
      if (coordinate?.[0] && coordinate?.[1]) {
        return { segments: [[coordinate, coordinate]], abnormal: false };
      }
    }
    // segments/abnormal are precomputed when activities.json is generated
    if (run.segments && typeof run.abnormal === 'boolean') {
      return {
        segments: run.segments
          .map(([start, end]) => points.slice(start, end + 1))
          .filter((segment) => segment.length > 1),
        abnormal: run.abnormal,
      };
    }

    // fallback for older activities.json without precomputed fields
    const rawLength = points
      .slice(1)
      .reduce(
        (total, point, index) => total + distanceInMeters(points[index], point),
        0
      );
    const maxStep = points
      .slice(1)
      .reduce(
        (max, point, index) =>
          Math.max(max, distanceInMeters(points[index], point)),
        0
      );
    const segments = splitPathAtGaps(points);
    const drawnLength = segments.reduce(
      (total, segment) =>
        total +
        segment
          .slice(1)
          .reduce(
            (sum, point, index) =>
              sum + distanceInMeters(segment[index], point),
            0
          ),
      0
    );
    return {
      segments,
      abnormal:
        run.distance > 0 &&
        (rawLength > run.distance * ABNORMAL_PATH_RATIO ||
          drawnLength > run.distance * MAX_PATH_DISTANCE_RATIO ||
          maxStep > ABNORMAL_TELEPORT_METERS),
    };
  } catch (err) {
    return { segments: [], abnormal: false };
  }
};

export interface GeoJsonForRunsOptions {
  includeAbnormal?: boolean;
}

interface CachedRunFeature {
  polyline: string;
  distance: number;
  abnormal: boolean;
  feature: Feature<MultiLineString>;
}

const featureCache = new Map<number, CachedRunFeature>();

const geoJsonForRuns = (
  runs: Activity[],
  options: GeoJsonForRunsOptions = {}
): FeatureCollection<LineString | MultiLineString> => ({
  type: 'FeatureCollection',
  features: runs.flatMap((run) => {
    // Treadmill runs have no route to show on the map.
    if (isTreadmillRun(run)) {
      return [];
    }
    const polyline = run.summary_polyline || '';
    let cached = featureCache.get(run.run_id);
    if (
      !cached ||
      cached.polyline !== polyline ||
      cached.distance !== run.distance
    ) {
      const { segments, abnormal } = pathForRun(run);
      const feature: Feature<MultiLineString> = {
        type: 'Feature',
        properties: {
          color: MAIN_COLOR,
        },
        geometry: {
          type: 'MultiLineString',
          coordinates: segments,
        },
      };
      cached = { polyline, distance: run.distance, abnormal, feature };
      featureCache.set(run.run_id, cached);
    }
    // Runs without drawable coordinates never reach the map.
    if (!cached.feature.geometry.coordinates.length) {
      return [];
    }
    // Keep the run in the table and statistics, but keep clearly broken
    // tracks out of the heatmap. Selecting a run shows it anyway.
    if (!options.includeAbnormal && cached.abnormal) {
      return [];
    }
    return [cached.feature];
  }),
});

const geoJsonForMap = (): FeatureCollection<RPGeometry> => ({
  type: 'FeatureCollection',
  features: worldGeoJson.features.concat(chinaGeojson.features),
});

const titleForRun = (run: Activity): string => {
  const runDistance = run.distance / 1000;
  const runHour = +run.start_date_local.slice(11, 13);
  if (runDistance > 20 && runDistance < 40) {
    return RUN_TITLES.HALF_MARATHON_RUN_TITLE;
  }
  if (runDistance >= 40) {
    return RUN_TITLES.FULL_MARATHON_RUN_TITLE;
  }
  if (runHour >= 0 && runHour <= 10) {
    return RUN_TITLES.MORNING_RUN_TITLE;
  }
  if (runHour > 10 && runHour <= 14) {
    return RUN_TITLES.MIDDAY_RUN_TITLE;
  }
  if (runHour > 14 && runHour <= 18) {
    return RUN_TITLES.AFTERNOON_RUN_TITLE;
  }
  if (runHour > 18 && runHour <= 21) {
    return RUN_TITLES.EVENING_RUN_TITLE;
  }
  return RUN_TITLES.NIGHT_RUN_TITLE;
};

export interface IViewState {
  longitude?: number;
  latitude?: number;
  zoom?: number;
}

const getBoundsForGeoData = (
  geoData: FeatureCollection<LineString | MultiLineString>
): IViewState => {
  const { features } = geoData;
  let points: Coordinate[] = [];
  // find first have data
  for (const f of features) {
    const coordinates = f.geometry.coordinates;
    points =
      f.geometry.type === 'MultiLineString'
        ? (coordinates as Coordinate[][]).reduce(
            (all, segment) => all.concat(segment),
            [] as Coordinate[]
          )
        : (coordinates as Coordinate[]);
    if (points.length) {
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

const filterYearRuns = (run: Activity, year: string) => {
  if (run && run.start_date_local) {
    return run.start_date_local.slice(0, 4) === year;
  }
  return false;
};

const filterCityRuns = (run: Activity, city: string) => {
  if (run && run.location_country) {
    return run.location_country.includes(city);
  }
  return false;
};
const filterTitleRuns = (run: Activity, title: string) =>
  titleForRun(run) === title;

const filterAndSortRuns = (
  activities: Activity[],
  item: string,
  filterFunc: (_run: Activity, _bvalue: string) => boolean,
  sortFunc: (_a: Activity, _b: Activity) => number
) => {
  let s = activities;
  if (item !== 'Total') {
    s = activities.filter((run) => filterFunc(run, item));
  }
  return s.sort(sortFunc);
};

const sortDateFunc = (a: Activity, b: Activity) => {
  return (
    new Date(b.start_date_local.replace(' ', 'T')).getTime() -
    new Date(a.start_date_local.replace(' ', 'T')).getTime()
  );
};
const sortDateFuncReverse = (a: Activity, b: Activity) => sortDateFunc(b, a);

export {
  titleForShow,
  formatPace,
  scrollToMap,
  locationForRun,
  intComma,
  pathForRun,
  geoJsonForRuns,
  geoJsonForMap,
  titleForRun,
  isTreadmillRun,
  filterYearRuns,
  filterCityRuns,
  filterTitleRuns,
  filterAndSortRuns,
  sortDateFunc,
  sortDateFuncReverse,
  getBoundsForGeoData,
  formatRunTime,
  convertMovingTime2Sec,
};
