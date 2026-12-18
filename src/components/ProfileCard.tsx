import { memo } from 'react';
import type { Activity } from '../types';
import { useLocale } from '../hooks/useLocale';
import { parseMovingTime, extractProvince } from '../hooks/useActivities';
interface ProfileCardProps {
  activities: Activity[];
}

export const ProfileCard = memo(function ProfileCard({
  activities,
}: ProfileCardProps) {
  const { locale } = useLocale();
  const zh = locale === 'zh';
  const totalDistance = activities.reduce((s, a) => s + a.distance, 0);
  const totalCount = activities.length;
  const totalSeconds = activities.reduce(
    (s, a) => s + parseMovingTime(a.moving_time),
    0
  );

  const allDates = activities.map((a) =>
    new Date(a.start_date_local).getFullYear()
  );
  const yearsActive =
    allDates.length > 0 ? Math.max(...allDates) - Math.min(...allDates) + 1 : 0;

  // Countries and provinces — use shared extractProvince for consistency with ChinaMap
  const countries = new Set<string>();
  const provinces = new Set<string>();
  for (const a of activities) {
    const loc = a.location_country;
    if (!loc || loc === 'None') continue;
    // Detect country
    if (loc.startsWith('{')) {
      try {
        const d = JSON.parse(loc.replace(/'/g, '"').replace(/None/g, 'null'));
        if (d.country) countries.add(d.country);
      } catch {
        /* ignore */
      }
    } else if (loc.includes('泰国')) {
      countries.add('泰国');
    } else if (loc.includes('日本')) {
      countries.add('日本');
    } else {
      countries.add('中国');
    }
    // Province — use shared logic (China-only)
    const p = extractProvince(loc);
    if (p) provinces.add(p);
  }

  const metrics = [
    {
      label: zh ? '累计里程' : 'Distance',
      value: (totalDistance / 1000).toLocaleString(locale, {
        minimumFractionDigits: 1,
        maximumFractionDigits: 1,
      }),
      unit: 'km',
    },
    {
      label: zh ? '运动次数' : 'Activities',
      value: totalCount.toLocaleString(locale),
      unit: zh ? '次' : '',
    },
    {
      label: zh ? '运动时长' : 'Time',
      value: (totalSeconds / 3600).toFixed(1),
      unit: 'h',
    },
  ];
  return (
    <>
      <div className="diary-meta">
        <span>
          <svg aria-hidden="true" viewBox="0 0 24 24">
            <rect x="3" y="5" width="18" height="16" rx="4" />
            <path d="M7 3v4m10-4v4M3 10h18" />
          </svg>
          {zh
            ? `已记录 ${yearsActive} 年`
            : `${yearsActive} ${yearsActive === 1 ? 'year' : 'years'}`}
        </span>
        <span>
          <svg aria-hidden="true" viewBox="0 0 24 24">
            <path d="M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0Z" />
            <circle cx="12" cy="10" r="3" />
          </svg>
          {zh
            ? `${countries.size} 个国家 · ${provinces.size} 个省份`
            : `${countries.size} ${countries.size === 1 ? 'country' : 'countries'} · ${provinces.size} provinces`}
        </span>
      </div>
      <dl className="diary-totals">
        {metrics.map(({ label, value, unit }) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>
              {value}
              <span>{unit}</span>
            </dd>
          </div>
        ))}
      </dl>
    </>
  );
});
