import { useState, useMemo } from 'react';
import {
  activityDisplayName,
  isTreadmillRun,
  sports,
  sportTypeForActivity,
} from '../core/sports';
import type { SportCategory } from '../core/sports';
import type { Activity, SportFilter } from '../types';
import { formatDuration, formatPace } from '../hooks/useActivities';
import { useLocale } from '../hooks/useLocale';

interface ActivityLogProps {
  activities: Activity[];
  years: number[];
  year: number | null;
  setYear: (y: number | null) => void;
  selectedActivity?: Activity | null;
  onSelectActivity?: (a: Activity | null) => void;
  filter?: SportFilter;
}

const PAGE_SIZE = 16;

type LogSport = SportCategory | 'Treadmill';
type TypeFilter = 'all' | LogSport;

const logDistances = [0, 10, 20, 40] as const;
const logCalories = [0, 100, 300, 500] as const;
const logSports: LogSport[] = [
  'Run',
  'Treadmill',
  'Ride',
  'Walk',
  'Hike',
  'Training',
];

function filterButtonClass(active: boolean): string {
  return `rounded-full px-3 py-1 text-xs font-medium whitespace-nowrap ${
    active
      ? 'bg-[var(--color-accent)] text-[var(--color-on-accent)]'
      : 'bg-[var(--color-bg)] text-[var(--color-muted)] hover:text-[var(--color-text)]'
  }`;
}

function LogFilter<T extends string | number>({
  label,
  options,
  value,
  format,
  onChange,
}: {
  label: string;
  options: readonly T[];
  value: T;
  format: (option: T) => string;
  onChange: (option: T) => void;
}) {
  return (
    <div className="log-filter">
      <select
        aria-label={label}
        value={value}
        onChange={(event) =>
          onChange(options[event.currentTarget.selectedIndex])
        }
      >
        {options.map((option) => (
          <option key={option} value={option}>
            {format(option)}
          </option>
        ))}
      </select>
      <div
        role="group"
        aria-label={label}
        className="flex flex-wrap items-center gap-2"
      >
        {options.map((option) => (
          <button
            key={option}
            type="button"
            aria-pressed={option === value}
            onClick={() => onChange(option)}
            className={filterButtonClass(option === value)}
          >
            {format(option)}
          </button>
        ))}
      </div>
    </div>
  );
}

function logSportForActivity(activity: Activity): LogSport {
  return isTreadmillRun(activity)
    ? 'Treadmill'
    : sportTypeForActivity(activity);
}

export function ActivityLog({
  activities,
  years,
  year,
  setYear,
  selectedActivity,
  onSelectActivity,
}: ActivityLogProps) {
  const { t, locale } = useLocale();
  const calorieFormat = new Intl.NumberFormat(locale, {
    maximumFractionDigits: 0,
  });
  const [page, setPage] = useState(0);
  const [distFilter, setDistFilter] =
    useState<(typeof logDistances)[number]>(0);
  const [typeFilter, setTypeFilter] = useState<TypeFilter>('all');
  const [calorieFilter, setCalorieFilter] =
    useState<(typeof logCalories)[number]>(0);
  const minimumDistance = distFilter * 1000;

  const sportLabel = (sport: LogSport) => {
    if (sport === 'Treadmill') return t('treadmill');
    if (sport === 'Run') return t('outdoorRun');
    return sports[sport][locale];
  };

  const sorted = useMemo(() => {
    const filtered = activities.filter(
      (a) =>
        (typeFilter === 'all' || logSportForActivity(a) === typeFilter) &&
        (minimumDistance === 0 || a.distance >= minimumDistance) &&
        (calorieFilter === 0 || (a.calories ?? 0) >= calorieFilter)
    );
    return filtered.sort(
      (a, b) =>
        new Date(b.start_date_local).getTime() -
        new Date(a.start_date_local).getTime()
    );
  }, [activities, typeFilter, minimumDistance, calorieFilter]);
  const selectedId = selectedActivity?.run_id;
  const [previousSelection, setPreviousSelection] = useState(selectedId);
  const [previousSorted, setPreviousSorted] = useState(sorted);
  if (previousSelection !== selectedId || previousSorted !== sorted) {
    setPreviousSelection(selectedId);
    setPreviousSorted(sorted);
    const idx = sorted.findIndex((a) => a.run_id === selectedId);
    if (idx >= 0) {
      setPage(Math.floor(idx / PAGE_SIZE));
    } else {
      if (selectedActivity) {
        if (
          typeFilter !== 'all' &&
          logSportForActivity(selectedActivity) !== typeFilter
        ) {
          setTypeFilter('all');
        }
        if (
          minimumDistance > 0 &&
          selectedActivity.distance < minimumDistance
        ) {
          setDistFilter(0);
        }
        if (
          calorieFilter > 0 &&
          (selectedActivity.calories ?? 0) < calorieFilter
        ) {
          setCalorieFilter(0);
        }
      }
      setPage(
        Math.min(page, Math.max(0, Math.ceil(sorted.length / PAGE_SIZE) - 1))
      );
    }
  }

  const totalPages = Math.ceil(sorted.length / PAGE_SIZE);
  const pageData = sorted
    .slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE)
    .map((activity) => {
      const sport = logSportForActivity(activity);
      return {
        activity,
        name: activityDisplayName(activity, locale, sportLabel(sport)),
        icon: sports[sport === 'Treadmill' ? 'Run' : sport].icon,
      };
    });

  return (
    <div
      aria-label={t('activityLog')}
      role="region"
      className="activity-log-card diary-panel p-4 sm:p-6"
    >
      {/* Header */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-bold">{t('activityLog')}</h2>
        <span className="text-sm text-[var(--color-muted)]">
          {t('showing')} {sorted.length ? page * PAGE_SIZE + 1 : 0}-
          {Math.min((page + 1) * PAGE_SIZE, sorted.length)} {t('of')}{' '}
          {sorted.length}
        </span>
      </div>

      {/* Year tabs */}
      <div
        role="group"
        aria-label={locale === 'zh' ? '活动年份' : 'Activity year'}
        className="mb-3 flex flex-wrap items-center gap-2"
      >
        <button
          aria-pressed={year === null}
          onClick={() => {
            onSelectActivity?.(null);
            setYear(null);
            setPage(0);
          }}
          className={filterButtonClass(year === null)}
        >
          {t('all')}
        </button>
        {years.map((y) => (
          <button
            key={y}
            aria-pressed={year === y}
            onClick={() => {
              onSelectActivity?.(null);
              setYear(y);
              setPage(0);
            }}
            className={filterButtonClass(year === y)}
          >
            {y}
          </button>
        ))}
      </div>

      <div className="log-filters mb-5 flex flex-wrap gap-x-5 gap-y-3">
        <LogFilter
          label={locale === 'zh' ? '距离筛选' : 'Distance filter'}
          options={logDistances}
          value={distFilter}
          format={(km) =>
            km === 0
              ? locale === 'zh'
                ? '全部距离'
                : 'All distances'
              : `${km} km+`
          }
          onChange={(value) => {
            onSelectActivity?.(null);
            setDistFilter(value);
            setPage(0);
          }}
        />
        <LogFilter
          label={t('calorieFilter')}
          options={logCalories}
          value={calorieFilter}
          format={(kcal) =>
            kcal === 0 ? t('allCalories') : `≥${kcal} ${t('calorieUnit')}`
          }
          onChange={(value) => {
            onSelectActivity?.(null);
            setCalorieFilter(value);
            setPage(0);
          }}
        />
        <LogFilter
          label={locale === 'zh' ? '类型筛选' : 'Activity type filter'}
          options={['all', ...logSports] as const}
          value={typeFilter}
          format={(sport) =>
            sport === 'all' ? t('allActivityTypes') : sportLabel(sport)
          }
          onChange={(value) => {
            onSelectActivity?.(null);
            setTypeFilter(value);
            setPage(0);
          }}
        />
      </div>

      <p className="table-scroll-hint mb-2 text-xs text-[var(--color-muted)]">
        {locale === 'zh'
          ? '左右滑动查看更多数据，点击记录查看路线'
          : 'Swipe for more details; select a run to view its route'}
      </p>
      {/* Table */}
      <div className="overflow-x-auto">
        <table className="w-full min-w-[720px] text-sm">
          <thead>
            <tr className="border-b border-[var(--color-border)] text-left text-[var(--color-muted)]">
              <th className="pb-3 font-medium">{t('date')}</th>
              <th className="pb-3 font-medium">{t('name')}</th>
              <th className="pb-3 font-medium">{t('distance')}</th>
              <th className="pb-3 font-medium">{t('duration')}</th>
              <th className="pb-3 font-medium whitespace-nowrap">
                {t('calories')}
              </th>
              <th className="pb-3 font-medium">{t('pace')}</th>
              <th className="pb-3 font-medium">{t('hr')}</th>
            </tr>
          </thead>
          <tbody>
            {!pageData.length && (
              <tr>
                <td
                  colSpan={7}
                  className="py-10 text-center text-[var(--color-muted)]"
                >
                  {locale === 'zh'
                    ? '没有符合筛选条件的活动'
                    : 'No activities match these filters'}
                </td>
              </tr>
            )}
            {pageData.map(({ activity: a, name, icon }) => (
              <tr
                key={a.run_id}
                tabIndex={onSelectActivity ? 0 : undefined}
                aria-selected={selectedActivity?.run_id === a.run_id}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault();
                    onSelectActivity?.(
                      selectedActivity?.run_id === a.run_id ? null : a
                    );
                  }
                }}
                onClick={() =>
                  onSelectActivity?.(
                    selectedActivity?.run_id === a.run_id ? null : a
                  )
                }
                className={`cursor-pointer border-b border-[var(--color-border)]/30 transition-colors ${
                  selectedActivity?.run_id === a.run_id
                    ? 'border-l-2 border-l-[var(--color-accent)] bg-[var(--color-accent)]/10'
                    : 'hover:bg-[var(--color-bg)]'
                }`}
              >
                <td className="py-3 text-[var(--color-muted)]">
                  {a.start_date_local.slice(0, 10)}{' '}
                  <span className="log-time">
                    {a.start_date_local.slice(11, 16)}
                  </span>
                </td>
                <td className="py-3">
                  <span className="flex items-center gap-1.5">
                    <span aria-hidden="true">{icon}</span>
                    <span className="wrap-anywhere">{name}</span>
                  </span>
                </td>
                <td className="py-3 font-mono font-medium">
                  {(a.distance / 1000).toFixed(1)}
                  <span className="ml-1 text-xs font-normal text-[var(--color-muted)]">
                    km
                  </span>
                </td>
                <td className="py-3 text-[var(--color-muted)]">
                  {formatDuration(a.moving_time)}
                </td>
                <td className="py-3 text-[var(--color-muted)] tabular-nums">
                  {a.calories == null ? (
                    '—'
                  ) : (
                    <>
                      {calorieFormat.format(a.calories)}
                      <span className="ml-1 text-xs font-normal text-[var(--color-muted)]">
                        {t('calorieUnit')}
                      </span>
                    </>
                  )}
                </td>
                <td className="py-3 text-[var(--color-muted)]">
                  {formatPace(a.average_speed)}
                </td>
                <td className="py-3 text-[var(--color-muted)]">
                  {a.average_heartrate ? Math.round(a.average_heartrate) : '--'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Pagination */}
      <div className="mt-4 flex items-center justify-between border-t border-[var(--color-border)] pt-4">
        <button
          aria-label={
            locale === 'zh' ? '上一页活动' : 'Previous activities page'
          }
          onClick={() => setPage((p) => Math.max(0, p - 1))}
          disabled={page === 0}
          className="text-[var(--color-muted)] transition-colors hover:text-[var(--color-text)] disabled:opacity-30"
        >
          ←
        </button>
        <span className="text-sm text-[var(--color-muted)]">
          {t('page')} {totalPages ? page + 1 : 0} {t('pageOf')} {totalPages}{' '}
          {t('pages')}
        </span>
        <button
          aria-label={locale === 'zh' ? '下一页活动' : 'Next activities page'}
          onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
          disabled={page >= totalPages - 1}
          className="text-[var(--color-muted)] transition-colors hover:text-[var(--color-text)] disabled:opacity-30"
        >
          →
        </button>
      </div>
    </div>
  );
}
