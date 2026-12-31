import historyPeek from '@assets/miku/history-peek.webp';
import { memo, useId, useMemo, useRef, useState } from 'react';
import {
  sports,
  sportTypeForActivity,
  type SportCategory,
} from '../core/sports';
import { useLocale } from '../hooks/useLocale';
import { parseMovingTime } from '../hooks/useActivities';
import type { Activity } from '../types';
import { exportCard } from '../utils/exportCard';
import logo from '@assets/miku/logo.webp';

const colors = {
  Run: '#ff81aa',
  Ride: '#70baff',
  Training: '#bd99ff',
  Walk: '#ffb66f',
  Hike: '#49e4c9',
};
const metrics = {
  time: { zh: '时长', en: 'Time' },
  count: { zh: '次数', en: 'Count' },
  calories: { zh: '千卡', en: 'kcal' },
};
type Metric = keyof typeof metrics;

function summarizeYears(activities: Activity[], metric: Metric) {
  const years = new Map<string, Map<SportCategory, number[]>>();
  for (const activity of activities) {
    const year = activity.start_date_local.slice(0, 4);
    const type = sportTypeForActivity(activity);
    const value =
      metric === 'time'
        ? parseMovingTime(activity.moving_time)
        : metric === 'count'
          ? 1
          : (activity.calories ?? 0);
    if (!(value > 0)) continue;
    const groups = years.get(year) ?? new Map<SportCategory, number[]>();
    const values = groups.get(type) ?? [];
    values.push(value);
    groups.set(type, values);
    years.set(year, groups);
  }
  const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);
  return [...years]
    .sort(([a], [b]) => b.localeCompare(a))
    .slice(0, 10)
    .map(([year, groups]) => {
      const parts = [...groups]
        .map(([type, values]) => ({ type, values, value: sum(values) }))
        .sort((a, b) => b.value - a.value);
      const total = sum(parts.map((p) => p.value));
      let start = 0;
      const segments = parts.map((part) => {
        const share = part.value / total;
        const segment = { ...part, share, start };
        start += share;
        return segment;
      });
      return { year, total, segments };
    });
}

const sportPaths: Record<SportCategory, string> = {
  Run: 'M16 3.5a1.5 1.5 0 1 1 -3 0 1.5 1.5 0 1 1 3 0 M5 10l3-4 5 1-4 7 6 2 1 6 M13 7l3 5h5 M9 14l-3 4H2',
  Walk: 'M15 3.5a1.5 1.5 0 1 1 -3 0 1.5 1.5 0 1 1 3 0 M5 13l2-4 6-2-2 7 5 3 1 5 M13 7l3 5 4 1 M11 14l-2 5-4 3',
  Ride: 'M9 17a4 4 0 1 1 -8 0 4 4 0 1 1 8 0 M23 17a4 4 0 1 1 -8 0 4 4 0 1 1 8 0 M17 3.5a1.5 1.5 0 1 1 -3 0 1.5 1.5 0 1 1 3 0 M12 18v-5L8 10l5-4 3 4h4',
  Training: 'M7 6v12H4V6z M17 6v12h3V6z M1 10v4 M23 10v4 M7 12h10',
  Hike: 'M1 20 9 5l5 9 3-5 6 11z M6 11l3 2 3-2 M14 14l-3 6',
};

const startAngle = 0;
const sweep = (285 * Math.PI) / 180;

function point(radius: number, fraction: number) {
  const angle = startAngle + fraction * sweep;
  return [200 + radius * Math.sin(angle), 200 - radius * Math.cos(angle)].join(
    ' '
  );
}

function arc(radius: number, start: number, end: number) {
  return `M${point(radius, start)} A${radius} ${radius} 0 ${Math.abs(end - start) * sweep > Math.PI ? 1 : 0} ${end > start ? 1 : 0} ${point(radius, end)}`;
}

const percent = (share: number) =>
  share < 0.005 ? '<1%' : Math.round(share * 100) + '%';

export const SportHistory = memo(function SportHistory({
  activities,
}: {
  activities: Activity[];
}) {
  const { locale } = useLocale();
  const zh = locale === 'zh';
  const id = useId();
  const ringsRef = useRef<SVGGElement>(null);
  const cardRef = useRef<HTMLElement>(null);
  const [exporting, setExporting] = useState(false);
  const [exportFailed, setExportFailed] = useState(false);
  const [metric, setMetric] = useState<Metric>('time');
  const [selected, setSelected] = useState<string>();
  const years = useMemo(
    () => summarizeYears(activities, metric),
    [activities, metric]
  );
  const current = years.find((y) => y.year === selected) ?? years[0];
  if (!activities.length) return null;
  const exportLabel = zh ? '导出图片' : 'Export as image';
  const handleExport = async () => {
    const rings = ringsRef.current;
    if (!cardRef.current || !rings || exporting || !current) return;
    setExporting(true);
    setExportFailed(false);
    // html-to-image clones SVG children without resolving inherited theme variables.
    const variables = [
      '--color-text',
      '--color-card',
      '--color-accent',
      '--history-tick',
    ];
    try {
      const style = getComputedStyle(cardRef.current);
      for (const name of variables)
        rings.style.setProperty(name, style.getPropertyValue(name));
      await exportCard(
        cardRef.current,
        `sport-history-${current.year}-${metric}.png`
      );
    } catch (error) {
      console.error('Export failed:', error);
      setExportFailed(true);
    } finally {
      for (const name of variables) rings.style.removeProperty(name);
      setExporting(false);
    }
  };
  const width = Math.min(32, 140 / years.length);
  const format = (value: number) =>
    metric === 'time'
      ? value < 3600
        ? Math.max(1, Math.round(value / 60)) + (zh ? ' 分钟' : ' min')
        : (value / 3600).toFixed(1) + (zh ? ' 小时' : ' h')
      : value.toLocaleString(locale, { maximumFractionDigits: 0 }) +
        (metric === 'count' ? (zh ? ' 次' : '') : ' kcal');

  return (
    <section ref={cardRef} className="sport-history diary-panel">
      <div className="history-detail">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="flex flex-1 items-center gap-2 text-lg font-semibold whitespace-nowrap">
            {zh ? '年轮运动志' : 'Sports by year'}
            <img
              src={historyPeek}
              width={360}
              height={157}
              alt=""
              draggable={false}
              className="w-24 min-w-12"
            />
          </h2>
          <div className="flex rounded-full bg-[var(--color-bg)] p-1 text-xs">
            {(Object.keys(metrics) as Metric[]).map((key) => (
              <button
                key={key}
                aria-pressed={metric === key}
                className="cursor-pointer rounded-full px-3 py-1.5 text-[var(--color-muted)] hover:text-[var(--color-text)] aria-pressed:bg-[var(--color-accent)] aria-pressed:text-[var(--color-on-accent)]"
                onClick={() => setMetric(key)}
              >
                {metrics[key][locale]}
              </button>
            ))}
          </div>
        </div>
        {current ? (
          <>
            <div className="mt-5 flex flex-wrap gap-2">
              {years.map(({ year, total, segments }) => (
                <button
                  key={year}
                  aria-label={`${year} · ${format(total)} · ${sports[segments[0].type][locale]}`}
                  className="cursor-pointer border-b-2 border-transparent px-1 pb-1 text-sm text-[var(--color-muted)] hover:text-[var(--color-text)] aria-pressed:border-[var(--color-accent)] aria-pressed:text-[var(--color-accent)]"
                  aria-pressed={current.year === year}
                  onClick={() => setSelected(year)}
                >
                  {year}
                </button>
              ))}
              <button
                type="button"
                data-export-hidden
                title={exportLabel}
                aria-label={exportLabel}
                aria-busy={exporting}
                disabled={exporting}
                onClick={handleExport}
                className="ml-auto grid size-7 cursor-pointer place-items-center rounded-full text-[var(--color-muted)] hover:bg-[var(--color-bg)] hover:text-[var(--color-text)] disabled:cursor-wait disabled:opacity-50"
              >
                <svg
                  className={exporting ? 'size-4 animate-spin' : 'size-4'}
                  aria-hidden="true"
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                  strokeWidth={2}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path
                    d={
                      exporting
                        ? 'M21 12a9 9 0 1 1-9-9'
                        : 'M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4'
                    }
                  />
                </svg>
              </button>
            </div>
            {exportFailed && (
              <p
                data-export-hidden
                role="alert"
                className="mt-2 text-xs text-[var(--color-run)]"
              >
                {zh ? '导出失败，请重试' : 'Export failed. Please retry.'}
              </p>
            )}
            <p className="my-4 text-2xl font-semibold">
              {format(current.total)}{' '}
              <span className="text-sm font-normal text-[var(--color-muted)]">
                {current.year}
                {zh ? ' 年合计' : ' total'}
              </span>
            </p>
            <ul className="grid gap-3 text-sm">
              {current.segments.map(({ type, value, share }) => (
                <li key={type} className="flex items-center gap-2">
                  <span
                    className="size-2.5 rounded-full"
                    style={{ background: colors[type] }}
                  />
                  {sports[type][locale]}
                  <span className="ml-auto text-[var(--color-muted)]">
                    {format(value)}
                  </span>
                  <strong
                    className="w-12 text-right"
                    style={{
                      color: `color-mix(in srgb, ${colors[type]} var(--history-ink), black)`,
                    }}
                  >
                    {percent(share)}
                  </strong>
                </li>
              ))}
            </ul>
            {metric === 'calories' && (
              <p className="mt-3 text-xs text-[var(--color-muted)]">
                {zh
                  ? '仅统计有热量记录的运动'
                  : 'Only activities with recorded calories'}
              </p>
            )}
          </>
        ) : (
          <p>{zh ? '暂无数据' : 'No data'}</p>
        )}
      </div>
      {current && (
        <svg viewBox="0 0 400 400" className="history-rings" aria-hidden="true">
          <g ref={ringsRef}>
            {years.map(({ year, total, segments }, index) => {
              const radius = 190 - width * (index + 0.5);
              const active = current.year === year;
              const leading = segments[0].type;
              const iconSize = Math.min(width - 2, 20);
              return (
                <g
                  key={year}
                  onClick={() => setSelected(year)}
                  className="cursor-pointer hover:opacity-100"
                  opacity={active ? 1 : 0.76}
                >
                  <g transform={`translate(134 ${200 - radius})`}>
                    <title>
                      {year} · {sports[leading][locale]}{' '}
                      {percent(segments[0].share)} · {format(total)}
                    </title>
                    <g
                      transform={`translate(-21 0) scale(${iconSize / 24}) translate(-12 -12)`}
                    >
                      <path
                        d={sportPaths[leading]}
                        fill="none"
                        stroke={`color-mix(in srgb, ${colors[leading]} 78%, var(--color-text))`}
                        strokeWidth={2.4}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </g>
                    <text
                      x="31"
                      y="5"
                      textAnchor="end"
                      fontWeight="600"
                      fontSize={Math.min(14, width - 1)}
                      fill={
                        active ? 'var(--color-accent)' : 'var(--color-text)'
                      }
                    >
                      {year}
                    </text>
                  </g>
                  {segments.map(({ type, start, share, values }) => {
                    const key = id + year + type;
                    const label = sports[type][locale] + ' ' + percent(share);
                    const length = radius * share * sweep;
                    // Keep the label upright at the approximate midpoint of its text.
                    const labelAngle =
                      startAngle +
                      start * sweep +
                      (7 + label.length * 5) / radius;
                    const reverse = Math.cos(labelAngle) < 0;
                    let pos = start;
                    const ticks = values
                      .slice(0, -1)
                      .map((v) => {
                        pos += v / total;
                        return (
                          'M' +
                          point(radius - width / 2 + 1, pos) +
                          ' L' +
                          point(radius + width / 2 - 1, pos)
                        );
                      })
                      .join('');
                    return (
                      <g key={type}>
                        <defs>
                          <radialGradient
                            id={key}
                            gradientUnits="userSpaceOnUse"
                            cx="200"
                            cy="200"
                            r={radius + width / 2}
                          >
                            <stop
                              offset={
                                (radius - width / 2) / (radius + width / 2)
                              }
                              stopColor={colors[type]}
                              stopOpacity=".42"
                            />
                            <stop
                              offset={radius / (radius + width / 2)}
                              stopColor={colors[type]}
                            />
                            <stop
                              offset="1"
                              stopColor={colors[type]}
                              stopOpacity=".82"
                            />
                          </radialGradient>
                        </defs>
                        <path
                          id={key + '-line'}
                          d={
                            reverse
                              ? arc(radius, start + share, start)
                              : arc(radius, start, start + share)
                          }
                          stroke={`url(#${key})`}
                          strokeWidth={width - 1.5}
                          fill="none"
                        />
                        <path
                          d={ticks}
                          stroke="var(--history-tick)"
                          strokeOpacity=".38"
                          strokeWidth=".85"
                        />
                        {width >= 20 && length > label.length * 10 + 10 && (
                          <text
                            fill="var(--color-text)"
                            paintOrder="stroke"
                            stroke="var(--color-card)"
                            strokeWidth={2}
                            strokeOpacity={0.75}
                            strokeLinejoin="round"
                            fontSize="12"
                            fontWeight="700"
                            dy="4"
                          >
                            <textPath
                              href={'#' + key + '-line'}
                              textAnchor={reverse ? 'end' : 'start'}
                              startOffset={reverse ? length - 7 : 7}
                            >
                              {label}
                            </textPath>
                          </text>
                        )}
                      </g>
                    );
                  })}
                </g>
              );
            })}
          </g>
          <image
            style={{ clipPath: 'circle(48%)' }}
            href={logo}
            x="162"
            y="162"
            width="76"
            height="76"
          />
        </svg>
      )}
    </section>
  );
});
