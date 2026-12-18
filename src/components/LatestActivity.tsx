import { useId, useRef } from 'react';
import journalMiku from '@assets/miku/journal-miku.webp';
import { getRoute } from '../core/routeFallback';
import { activityDisplayName, sportTypeForActivity } from '../core/sports';
import { formatPace, parseMovingTime } from '../hooks/useActivities';
import { useLocale } from '../hooks/useLocale';
import type { Activity } from '../types';

interface LatestActivityProps {
  latest: Activity;
  onSelectActivity: (activity: Activity) => void;
}

export function LatestActivity({
  latest,
  onSelectActivity,
}: LatestActivityProps) {
  const { locale, t } = useLocale();
  const zh = locale === 'zh';
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const distance = Number((latest.distance / 1000).toFixed(2));
  const name = activityDisplayName(latest, locale);
  const metrics = [
    [zh ? '距离' : 'Distance', `${distance} km`],
    [zh ? '运动时长' : 'Moving time', latest.moving_time],
    [
      zh ? '平均配速' : 'Average pace',
      latest.average_speed > 0
        ? `${formatPace(latest.average_speed)} /km`
        : '—',
    ],
    [
      zh ? '平均心率' : 'Average heart rate',
      latest.average_heartrate
        ? `${Math.round(latest.average_heartrate)} bpm`
        : '—',
    ],
    [
      zh ? '消耗' : 'Energy',
      latest.calories != null
        ? `${Math.round(latest.calories)} ${t('calorieUnit')}`
        : '—',
    ],
    [
      zh ? '爬升' : 'Elevation gain',
      latest.elevation_gain != null
        ? `${Math.round(latest.elevation_gain)} m`
        : '—',
    ],
  ];
  return (
    <>
      <section className="diary-panel stat-card latest">
        <header>
          <h2>
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinejoin="round"
              strokeLinecap="round"
            >
              <path d="M2 12h5l3-9 4 18 3-9h5" />
            </svg>
            {zh ? '最近活动' : 'Latest activity'}
          </h2>
          <time dateTime={latest.start_date_local}>
            {latest.start_date_local.slice(0, 10).replaceAll('-', ' / ')}
          </time>
        </header>
        <p className="stat-number">
          {sportTypeForActivity(latest) === 'Training' ? (
            <>
              {Math.round(parseMovingTime(latest.moving_time) / 60)}
              <span>{zh ? '分钟' : 'min'}</span>
            </>
          ) : (
            <>
              {distance}
              <span>km</span>
            </>
          )}
        </p>
        <p className="stat-detail">
          {name}
          {latest.calories != null &&
            ` · ${Math.round(latest.calories)} ${t('calorieUnit')}`}
        </p>
        <img src={journalMiku} width={112} height={112} alt="" />
        <button
          type="button"
          aria-haspopup="dialog"
          onClick={() => dialogRef.current?.showModal()}
        >
          {zh ? '查看详情' : 'Details'}
          <svg
            aria-hidden="true"
            viewBox="0 0 20 20"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="m8 5 5 5-5 5" />
          </svg>
        </button>
      </section>
      <dialog
        ref={dialogRef}
        aria-labelledby={titleId}
        className="diary-panel m-auto w-[calc(100%-2rem)] max-w-sm text-[var(--color-text)] backdrop:bg-black/45"
        onClick={(event) => {
          if (event.target === event.currentTarget) event.currentTarget.close();
        }}
      >
        <div className="p-6">
          <header className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <h2 id={titleId} className="text-xl font-bold wrap-anywhere">
                {name}
              </h2>
              <p className="text-sm text-[var(--color-muted)]">
                {latest.start_date_local.slice(0, 16).replace('T', ' ')}
              </p>
            </div>
            <form method="dialog">
              <button
                className="size-11 rounded-full bg-[var(--color-bg)] text-xl"
                aria-label={t('close')}
              >
                ×
              </button>
            </form>
          </header>
          <dl className="my-6 grid grid-cols-2 gap-4">
            {metrics.map(([label, value]) => (
              <div key={label}>
                <dt className="text-sm text-[var(--color-muted)]">{label}</dt>
                <dd className="mt-1 text-lg font-semibold">{value}</dd>
              </div>
            ))}
          </dl>
          {getRoute(latest).segments.length ? (
            <button
              type="button"
              className="w-full rounded-full bg-[var(--color-accent)] py-3 font-semibold text-[var(--color-on-accent)]"
              onClick={() => {
                dialogRef.current?.close();
                onSelectActivity(latest);
              }}
            >
              {zh ? '查看路线' : 'View route'}
            </button>
          ) : (
            <p className="border-t border-[var(--color-border)] pt-4 text-sm text-[var(--color-muted)]">
              {t('activityNoGpsRoute')}
            </p>
          )}
        </div>
      </dialog>
    </>
  );
}
