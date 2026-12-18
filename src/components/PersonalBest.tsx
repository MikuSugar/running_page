import { memo } from 'react';
import type { Activity } from '../types';
import { isTreadmillRun, sportTypeForActivity } from '../core/sports';
import { useLocale } from '../hooks/useLocale';
import { parseMovingTime } from '../hooks/useActivities';

interface PersonalBestProps {
  activities: Activity[];
  onSelectActivity?: (a: Activity | null) => void;
}

function formatTime(seconds: number): string {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  if (h > 0)
    return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  return `${m}:${String(s).padStart(2, '0')}`;
}

const DISTANCES = [
  { zh: '5 公里', en: '5K', min: 4.8, max: 5.5 },
  { zh: '10 公里', en: '10K', min: 9.5, max: 11 },
  { zh: '半程马拉松', en: 'Half Marathon', min: 20, max: 22.5 },
  { zh: '全程马拉松', en: 'Marathon', min: 41, max: 44 },
];

function longestDistance(activities: Activity[], sport: 'Hike' | 'Ride') {
  return activities.reduce<Activity | null>((best, activity) => {
    if (sportTypeForActivity(activity) !== sport) return best;
    return activity.distance > (best?.distance ?? 0) ? activity : best;
  }, null);
}

export const PersonalBest = memo(function PersonalBest({
  activities,
  onSelectActivity,
}: PersonalBestProps) {
  const { locale, t } = useLocale();

  // Only outdoor runs with valid GPS tracks (polyline must be substantial, not just a point)
  const runs = activities.filter(
    (a) =>
      a.type === 'Run' &&
      !isTreadmillRun(a) &&
      a.summary_polyline &&
      a.summary_polyline.length > 20
  );

  const runBests = DISTANCES.map((distance) => {
    const { min, max } = distance;
    const label = `${t('run')} · ${distance[locale]}`;
    const matching = runs.filter((a) => {
      const km = a.distance / 1000;
      if (km < min || km > max) return false;
      // Filter out GPS drift: pace must be reasonable (3:00/km ~ 8:00/km)
      const time = parseMovingTime(a.moving_time);
      const pacePerKm = time / km; // seconds per km
      return pacePerKm >= 180 && pacePerKm <= 480; // 3min/km to 8min/km
    });
    if (matching.length === 0) return { label, activity: null, value: '--' };
    const best = matching.reduce((b, a) => {
      return parseMovingTime(a.moving_time) < parseMovingTime(b.moving_time)
        ? a
        : b;
    });
    return {
      label,
      activity: best,
      value: formatTime(parseMovingTime(best.moving_time)),
    };
  });

  const hike = longestDistance(activities, 'Hike');
  const ride = longestDistance(activities, 'Ride');
  const mostCalories = activities.reduce<Activity | null>(
    (best, activity) =>
      (activity.calories ?? 0) > (best?.calories ?? 0) ? activity : best,
    null
  );

  const bests = [
    ...runBests,
    {
      label: locale === 'zh' ? '单次徒步最长' : 'Longest Hike',
      activity: hike,
      value: hike ? `${(hike.distance / 1000).toFixed(2)} km` : '--',
    },
    {
      label: locale === 'zh' ? '单次骑行最长' : 'Longest Ride',
      activity: ride,
      value: ride ? `${(ride.distance / 1000).toFixed(2)} km` : '--',
    },
    {
      label: locale === 'zh' ? '单次消耗最大' : 'Most Calories Burned',
      activity: mostCalories,
      value:
        mostCalories?.calories != null
          ? `${Math.round(mostCalories.calories).toLocaleString(locale)} ${t('calorieUnit')}`
          : '--',
    },
  ];

  const hasBests = bests.some((b) => b.activity !== null);
  if (!hasBests) return null;

  return (
    <div className="diary-panel px-4 py-3">
      <h3 className="mb-2 flex items-center gap-1.5 text-sm font-semibold">
        <svg
          className="h-4 w-4 text-[var(--color-accent)]"
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
          strokeWidth={2}
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M5 3v4M3 5h4M6 17v4m-2-2h4m5-16l2.286 6.857L21 12l-5.714 2.143L13 21l-2.286-6.857L5 12l5.714-2.143L13 3z"
          />
        </svg>
        {locale === 'zh' ? '个人最佳' : 'Personal Best'}
      </h3>

      <div className="divide-y divide-[var(--color-border)]">
        {bests.map(({ label, activity, value }) => (
          <button
            type="button"
            disabled={!activity || !onSelectActivity}
            key={label}
            className={`flex w-full items-center justify-between gap-3 rounded-lg py-2 text-left ${
              activity
                ? 'cursor-pointer transition-colors hover:bg-[var(--color-bg)]'
                : ''
            }`}
            onClick={() => activity && onSelectActivity?.(activity)}
          >
            <span className="text-xs text-[var(--color-text)]">{label}</span>
            <span
              className={`font-mono text-xs font-bold whitespace-nowrap ${activity ? 'text-[var(--color-accent)]' : 'text-[var(--color-muted)]'}`}
            >
              {value}
            </span>
          </button>
        ))}
      </div>
    </div>
  );
});
