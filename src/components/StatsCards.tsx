import { LatestActivity } from './LatestActivity';
import { memo, useState } from 'react';
import type { Activity, SportFilter } from '../types';
import { formatDistance, parseMovingTime } from '../hooks/useActivities';
import { useLocale } from '../hooks/useLocale';

interface StatsCardsProps {
  activities: Activity[];
  allActivities: Activity[];
  year: number | null;
  filter: SportFilter;
  onSelectActivity: (a: Activity) => void;
}

function PeriodStats({
  title,
  period,
  today,
  activities,
  unit,
  iconPath,
}: {
  title: string;
  period: string;
  today: string;
  activities: Activity[];
  unit: string;
  iconPath: string;
}) {
  const { t, locale } = useLocale();
  const yearly = period.length === 4;
  const bucketCount = yearly
    ? 12
    : new Date(
        Number(period.slice(0, 4)),
        Number(period.slice(5)),
        0
      ).getDate();
  const dateOffset = yearly ? 5 : 8;
  const bucketIndex = (date: string) =>
    Number(date.slice(dateOffset, dateOffset + 2)) - 1;
  const currentBucket = today.startsWith(period) ? bucketIndex(today) : -1;
  const values = Array<number>(bucketCount).fill(0);
  let seconds = 0;
  for (const activity of activities) {
    const duration = parseMovingTime(activity.moving_time);
    seconds += duration;
    const index = bucketIndex(activity.start_date_local);
    if (index >= 0 && index < bucketCount) {
      values[index] += yearly ? 1 : duration;
    }
  }
  const durationFormat = new Intl.NumberFormat(locale, {
    style: 'unit',
    unit: 'minute',
    maximumFractionDigits: 1,
  });
  const peak = Math.max(...values);
  const tickStep = yearly ? 3 : 7;
  const lastTickGap = yearly ? 2 : 4;
  const distance = activities.reduce(
    (total, activity) => total + activity.distance,
    0
  );

  return (
    <section
      aria-label={title}
      className={`diary-panel stat-card ${yearly ? 'annual' : 'monthly'}`}
    >
      <header>
        <h2>
          <svg
            aria-hidden="true"
            className="h-3.5 w-3.5"
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
            strokeWidth={2}
          >
            <path strokeLinecap="round" strokeLinejoin="round" d={iconPath} />
          </svg>
          {title}
        </h2>
        <time dateTime={period}>
          {yearly ? period : period.replace('-', ' / ')}
        </time>
      </header>
      <p className="stat-number">
        {formatDistance(distance)}
        <span>km</span>
      </p>
      <p className="stat-detail">
        {activities.length} {unit} · {(seconds / 3600).toFixed(1)} h
      </p>
      <figure className="mt-auto pt-3">
        <figcaption className="mb-1 flex flex-wrap justify-between gap-1 text-xs text-[var(--color-muted)]">
          {t(yearly ? 'activityCountByMonth' : 'activityDurationByDay')}
          {!yearly && (
            <span>
              {t('longest')} {durationFormat.format(peak / 60)}
            </span>
          )}
        </figcaption>
        <ol role="list" className={`flex ${yearly ? 'gap-1.5' : 'gap-[3px]'}`}>
          {values.map((value, index) => {
            const dayOrMonth = index + 1;
            const date = `${period}-${String(dayOrMonth).padStart(2, '0')}`;
            const label = `${date} · ${yearly ? `${value} ${unit}` : durationFormat.format(value / 60)}`;
            const showTick =
              index === bucketCount - 1 ||
              (index % tickStep === 0 && index + lastTickGap < bucketCount);
            return (
              <li key={date} title={label} className="min-w-0 flex-1">
                <span className="sr-only">{label}</span>
                <div aria-hidden="true" className="flex h-9 items-end">
                  <div
                    className="stat-bar"
                    data-current={index === currentBucket}
                    data-empty={!value}
                    style={{ height: `${peak ? (value / peak) * 100 : 0}%` }}
                  />
                </div>
                <div aria-hidden="true" className="relative mt-1 h-4">
                  {showTick && (
                    <span className="absolute left-1/2 -translate-x-1/2 text-[11px] text-[var(--color-muted)] tabular-nums">
                      {dayOrMonth}
                    </span>
                  )}
                </div>
              </li>
            );
          })}
        </ol>
      </figure>
    </section>
  );
}

export const StatsCards = memo(function StatsCards({
  activities,
  allActivities,
  year,
  filter,
  onSelectActivity,
}: StatsCardsProps) {
  const { t, locale } = useLocale();
  const [now] = useState(() => new Date());
  const currentYear = year ?? now.getFullYear();
  const today = toLocalDateStr(now);
  const month = today.slice(0, 7);
  const yearActivities = activities.filter(
    (activity) => activity.start_date_local.slice(0, 4) === String(currentYear)
  );
  const monthActivities = allActivities.filter(
    (activity) =>
      activity.start_date_local.slice(0, 7) === month &&
      (filter === 'all' || activity.type === filter)
  );

  // Use local date string to avoid UTC offset issues
  function toLocalDateStr(d: Date): string {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  // Streak calculation (consecutive days with activity)
  const sortedDates = [
    ...new Set(activities.map((a) => a.start_date_local.slice(0, 10))),
  ]
    .sort()
    .reverse();

  let currentStreak = 0;
  if (sortedDates.length > 0) {
    const yesterday = toLocalDateStr(new Date(now.getTime() - 86400000));
    if (sortedDates[0] === today || sortedDates[0] === yesterday) {
      let expected = sortedDates[0];
      for (const dateStr of sortedDates) {
        if (dateStr === expected) {
          currentStreak++;
          const prev = new Date(expected + 'T12:00:00');
          prev.setDate(prev.getDate() - 1);
          expected = toLocalDateStr(prev);
        } else {
          break;
        }
      }
    }
  }

  // Week streak (consecutive weeks with activity) using simple week number
  function getWeekNumber(d: Date): number {
    const start = new Date(d.getFullYear(), 0, 1);
    return Math.floor(
      ((d.getTime() - start.getTime()) / 86400000 + start.getDay()) / 7
    );
  }

  const weekSet = new Set(
    activities.map((a) => {
      const d = new Date(a.start_date_local);
      return `${d.getFullYear()}-${getWeekNumber(d)}`;
    })
  );

  let currentWeekStreak = 0;
  {
    let d = new Date(now);
    // Check current week first
    const currKey = `${d.getFullYear()}-${getWeekNumber(d)}`;
    if (weekSet.has(currKey)) {
      // Count backwards from current week
      const seen = new Set<string>();
      while (true) {
        const key = `${d.getFullYear()}-${getWeekNumber(d)}`;
        if (weekSet.has(key) && !seen.has(key)) {
          seen.add(key);
          currentWeekStreak++;
          d = new Date(d.getTime() - 7 * 86400000);
        } else {
          break;
        }
      }
    } else {
      // Try last week
      d = new Date(now.getTime() - 7 * 86400000);
      if (weekSet.has(`${d.getFullYear()}-${getWeekNumber(d)}`)) {
        const seen = new Set<string>();
        while (true) {
          const key = `${d.getFullYear()}-${getWeekNumber(d)}`;
          if (weekSet.has(key) && !seen.has(key)) {
            seen.add(key);
            currentWeekStreak++;
            d = new Date(d.getTime() - 7 * 86400000);
          } else {
            break;
          }
        }
      }
    }
  }

  // Longest streak ever
  let longestStreak = 0;
  if (sortedDates.length > 0) {
    const ascending = [...sortedDates].reverse();
    let streak = 1;
    for (let i = 1; i < ascending.length; i++) {
      const prev = new Date(ascending[i - 1] + 'T00:00:00');
      const curr = new Date(ascending[i] + 'T00:00:00');
      const diff = (curr.getTime() - prev.getTime()) / 86400000;
      if (diff === 1) {
        streak++;
      } else {
        longestStreak = Math.max(longestStreak, streak);
        streak = 1;
      }
    }
    longestStreak = Math.max(longestStreak, streak);
  }

  // Longest week streak - iterate all weeks from earliest to latest
  let longestWeekStreak = 0;
  {
    // Get all activity dates, find range, check each week
    if (activities.length > 0) {
      const earliest = new Date(
        Math.min(
          ...activities.map((a) => new Date(a.start_date_local).getTime())
        )
      );
      const latest = new Date(
        Math.max(
          ...activities.map((a) => new Date(a.start_date_local).getTime())
        )
      );
      let streak = 0;
      let d = new Date(earliest);
      while (d <= latest) {
        const key = `${d.getFullYear()}-${getWeekNumber(d)}`;
        if (weekSet.has(key)) {
          streak++;
          longestWeekStreak = Math.max(longestWeekStreak, streak);
        } else {
          streak = 0;
        }
        d = new Date(d.getTime() + 7 * 86400000);
      }
    }
  }

  const unit = filter === 'Run' ? t('runs') : t('activities');

  const todayIdx = (now.getDay() + 6) % 7; // Mon=0 … Sun=6
  const visualWeekStart = new Date(now.getTime() - todayIdx * 86400000);
  const weekLabels =
    locale === 'zh'
      ? ['一', '二', '三', '四', '五', '六', '日']
      : ['M', 'T', 'W', 'T', 'F', 'S', 'S'];

  const latest = allActivities.reduce<Activity | null>(
    (last, activity) =>
      !last || activity.start_date_local > last.start_date_local
        ? activity
        : last,
    null
  );

  const weekDays = Array.from({ length: 7 }, (_, i) => {
    const date = new Date(visualWeekStart.getTime() + i * 86400000);
    const key = toLocalDateStr(date);
    const dayActs = activities.filter(
      (a) => a.start_date_local.slice(0, 10) === key
    );
    return {
      key,
      day: date.getDate(),
      hasActivity: dayActs.length > 0,
      isToday: i === todayIdx,
      acts: dayActs,
    };
  });

  return (
    <div className="diary-stats">
      <PeriodStats
        title={t('yearlyStats')}
        period={String(currentYear)}
        today={today}
        activities={yearActivities}
        unit={unit}
        iconPath="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z"
      />
      <PeriodStats
        title={t('monthlyStats')}
        period={month}
        today={today}
        activities={monthActivities}
        unit={unit}
        iconPath="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z"
      />

      <section className="diary-panel stat-card streak">
        <header>
          <h2>
            <svg
              aria-hidden="true"
              className="h-3.5 w-3.5"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
              strokeWidth={2}
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M17.657 18.657A8 8 0 016.343 7.343S7 9 9 10c0-2 .5-5 2.986-7C14 5 16.09 5.777 17.656 7.343A7.975 7.975 0 0120 13a7.975 7.975 0 01-2.343 5.657z"
              />
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M9.879 16.121A3 3 0 1012.015 11L11 14H9c0 .768.293 1.536.879 2.121z"
              />
            </svg>
            {t('streak')}
          </h2>
        </header>
        <p className="stat-number">
          {currentStreak}
          <span>{t('days')}</span>
          <strong>
            {currentWeekStreak}
            <span>{t('weeks')}</span>
          </strong>
        </p>
        <p className="stat-detail">
          {t('longest')} {longestStreak} {t('days')} · {longestWeekStreak}{' '}
          {t('weeks')}
        </p>
        <div className="stat-week">
          {weekDays.map((wd, i) => (
            <button
              key={wd.key}
              type="button"
              aria-current={wd.isToday ? 'date' : undefined}
              disabled={!wd.hasActivity}
              aria-label={`${wd.key} · ${wd.acts.length} ${t('calendarActivities')}`}
              onClick={() => onSelectActivity(wd.acts[0])}
            >
              {weekLabels[i]}
              <span>{wd.day}</span>
            </button>
          ))}
        </div>
      </section>
      {latest && (
        <LatestActivity latest={latest} onSelectActivity={onSelectActivity} />
      )}
    </div>
  );
});
