import { isTreadmillRun } from '@/core/routeFallback';
import type { Activity } from '@/types';

type ActivityDistance = Pick<
  Activity,
  'type' | 'subtype' | 'start_date_local' | 'distance'
>;

export const distanceActivityType = (activity: ActivityDistance): string => {
  if (isTreadmillRun(activity)) return 'Run';
  if (activity.type === 'Hiking') return 'Hike';
  return activity.type;
};

const monthStart = (time: number, offset = 0) => {
  const date = new Date(time);
  date.setUTCMonth(date.getUTCMonth() + offset, 1);
  return date.getTime();
};

export const distanceSeries = (
  activities: readonly ActivityDistance[],
  year?: string,
  type = 'Run'
) => {
  const yearStart = year ? Date.parse(`${year}-01-01`) : -Infinity;
  const yearEnd = year ? monthStart(yearStart, 12) : Infinity;
  const metersByDay = new Map<number, number>();
  for (const activity of activities) {
    if (type !== 'all' && distanceActivityType(activity) !== type) continue;
    const { start_date_local, distance } = activity;
    const day = Date.parse(start_date_local?.slice(0, 10));
    if (
      day >= yearStart &&
      day < yearEnd &&
      Number.isFinite(distance) &&
      distance >= 0
    ) {
      metersByDay.set(day, (metersByDay.get(day) ?? 0) + distance);
    }
  }

  let meters = 0;
  const days = [...metersByDay.entries()]
    .sort(([first], [second]) => first - second)
    .map(([time, distance]) => {
      meters += distance;
      return { time, km: meters / 1000 };
    });
  if (!days.length) return null;

  const latest = days[days.length - 1];
  const start = year ? yearStart : monthStart(days[0].time);
  const end = year ? yearEnd : monthStart(latest.time, 1);
  const months: number[] = [];
  for (let month = start; month < end; month = monthStart(month, 1)) {
    months.push(month);
  }

  const targetStep = Math.max(latest.km / 4, 0.25);
  const unit = 10 ** Math.floor(Math.log10(targetStep));
  const step =
    [1, 2, 2.5, 5, 10].find((value) => value * unit >= targetStep)! * unit;
  const tickCount = Math.max(1, Math.ceil(latest.km / step));
  const ticks = Array.from(
    { length: tickCount + 1 },
    (_, index) => (tickCount - index) * step
  );

  return { days, months, latest, start, end, ticks };
};
