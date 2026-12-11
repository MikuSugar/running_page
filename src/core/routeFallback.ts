import polyline from '@mapbox/polyline';

export type Coordinate = [longitude: number, latitude: number];

export interface RouteFields {
  type: string;
  subtype?: string;
  distance: number;
  summary_polyline?: string | null;
  segments?: number[][];
  abnormal?: boolean;
}

type MappedActivity = RouteFields & { start_date_local: string };

export const isTreadmillRun = ({
  type,
  subtype,
}: Pick<RouteFields, 'type' | 'subtype'>) =>
  type === 'VirtualRun' ||
  (type === 'Run' && (subtype === 'treadmill' || subtype === 'indoor'));

export const RUN_ROUTE_COLOR = '#b51e73';
export const SELECTED_ROUTE_COLOR = '#941052';

const emptyRoute = { segments: [] as Coordinate[][], abnormal: false };
const routeCache = new WeakMap<RouteFields, typeof emptyRoute>();

function distanceInMeters([lon1, lat1]: Coordinate, [lon2, lat2]: Coordinate) {
  const radians = Math.PI / 180;
  const h =
    Math.sin(((lat2 - lat1) * radians) / 2) ** 2 +
    Math.cos(lat1 * radians) *
      Math.cos(lat2 * radians) *
      Math.sin(((lon2 - lon1) * radians) / 2) ** 2;
  return 12742000 * Math.asin(Math.sqrt(Math.min(h, 1)));
}

function routeForStoredActivity(activity: RouteFields): typeof emptyRoute {
  if (isTreadmillRun(activity) || !activity.summary_polyline) return emptyRoute;

  let points: Coordinate[];
  try {
    points = polyline
      .decode(activity.summary_polyline)
      .map(([lat, lon]) => [lon, lat]);
  } catch {
    return emptyRoute;
  }
  if (
    points.length < 2 ||
    points.some(
      ([lon, lat]) =>
        !Number.isFinite(lat) ||
        !Number.isFinite(lon) ||
        Math.abs(lat) > 90 ||
        Math.abs(lon) > 180
    )
  )
    return emptyRoute;

  if (activity.segments && typeof activity.abnormal === 'boolean') {
    const segments = activity.segments
      .map(([start, end]) => points.slice(start, end + 1))
      .filter((segment) => segment.length > 1);
    return { segments, abnormal: activity.abnormal };
  }

  // Older exports lack precomputed segment ranges. Use the generator's thresholds.
  const steps = points
    .slice(1)
    .map((point, index) => distanceInMeters(points[index], point));
  const sorted = [...steps].sort((a, b) => a - b);
  const gap = Math.max(100, 20 * sorted[Math.floor(sorted.length / 2)]);
  const segments: Coordinate[][] = [];
  let start = 0;
  let rawLength = 0;
  let drawnLength = 0;
  let maxStep = 0;
  steps.forEach((step, index) => {
    rawLength += step;
    maxStep = Math.max(maxStep, step);
    if (step > gap) {
      if (index > start) segments.push(points.slice(start, index + 1));
      start = index + 1;
    } else {
      drawnLength += step;
    }
  });
  if (start < points.length - 1) segments.push(points.slice(start));
  return {
    segments,
    abnormal:
      activity.abnormal ??
      (activity.distance > 0 &&
        (rawLength > activity.distance * 1.5 ||
          drawnLength > activity.distance * 3 ||
          maxStep > 1000)),
  };
}

export function getRoute(activity: RouteFields) {
  const cached = routeCache.get(activity);
  if (cached) return cached;
  const route = routeForStoredActivity(activity);
  routeCache.set(activity, route);
  return route;
}

export const hasRoute = (activity: RouteFields) =>
  getRoute(activity).segments.length > 0;

export const hasOverviewRoute = (activity: RouteFields) => {
  const { segments, abnormal } = getRoute(activity);
  return !abnormal && segments.length > 0;
};

/** Find the earlier mapped activity when an outdoor selection lacks a route. */
export function routeForActivity<T extends MappedActivity>(
  selected: T,
  activities: readonly T[]
): T | null {
  if (isTreadmillRun(selected)) return null;
  if (hasRoute(selected)) return selected;
  if (selected.abnormal) return null;
  let latest: T | null = null;
  let latestLocal = '';
  for (const activity of activities) {
    const local = activity.start_date_local;
    if (
      local < selected.start_date_local &&
      local > latestLocal &&
      hasOverviewRoute(activity)
    ) {
      latest = activity;
      latestLocal = local;
    }
  }
  return latest;
}
