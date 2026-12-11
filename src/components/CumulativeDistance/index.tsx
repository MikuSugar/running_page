import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent, MouseEvent } from 'react';
import { useLocale } from '@/hooks/useLocale';
import { drawDistance, plotPosition } from './plot';
import type { Series } from './plot';
import { distanceActivityType, distanceSeries } from './series';
import styles from './style.module.css';

const sportNames: Record<string, { zh: string; en: string }> = {
  Run: { zh: '跑步', en: 'Running' },
  Ride: { zh: '骑行', en: 'Cycling' },
  Walk: { zh: '步行', en: 'Walking' },
  Hike: { zh: '徒步', en: 'Hiking' },
};

const formatMonth = (time: number) => new Date(time).toISOString().slice(0, 7);
const formatDay = (time: number) => new Date(time).toISOString().slice(0, 10);

const timeTicks = (series: Series, width: number) => {
  const monthsPerTick = Math.ceil(
    series.months.length / Math.max(1, width / 94)
  );
  const step =
    [1, 2, 3, 4, 6, 12].find((value) => value >= monthsPerTick) ??
    12 * Math.ceil(monthsPerTick / 12);

  return series.months.filter((month, index) => {
    if (index === 0) return true;

    const date = new Date(month);
    const calendarMonth = date.getUTCFullYear() * 12 + date.getUTCMonth();
    const position = plotPosition(month, series);
    return (
      calendarMonth % step === 0 &&
      position * width >= 60 &&
      (1 - position) * width >= 25
    );
  });
};

const DistanceChart = ({
  series,
  titleId,
  distanceFormat,
}: {
  series: Series;
  titleId: string;
  distanceFormat: Intl.NumberFormat;
}) => {
  const { locale } = useLocale();
  const IS_CHINESE = locale === 'zh';
  const axisFormat = new Intl.NumberFormat(locale);
  const id = useId();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [width, setWidth] = useState(0);
  const [selected, setSelected] = useState<number | null>(null);
  const points = series.days;
  const active = selected === null ? undefined : points[selected];
  const marker = active ?? series.latest;
  const markerX = plotPosition(marker.time, series) * 100;
  const markerY = (1 - marker.km / series.ticks[0]) * 100;
  const activeDate = active && formatDay(active.time);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      setWidth(width);
      drawDistance(canvas, width, height, series);
    });
    observer.observe(canvas);
    return () => observer.disconnect();
  }, [series]);

  const selectAtPointer = (event: MouseEvent<HTMLDivElement>) => {
    const bounds = event.currentTarget.getBoundingClientRect();
    const fraction = (event.clientX - bounds.left) / bounds.width;
    const time = series.start + fraction * (series.end - series.start);
    const index = points.findIndex((day) => day.time >= time);
    if (index === -1) {
      setSelected(points.length - 1);
    } else if (
      index > 0 &&
      time - points[index - 1].time < points[index].time - time
    ) {
      setSelected(index - 1);
    } else {
      setSelected(index);
    }
  };

  const selectAtKey = (event: KeyboardEvent<HTMLDivElement>) => {
    const last = points.length - 1;
    const current = selected ?? last;
    const nextByKey: Record<string, number | null> = {
      ArrowLeft: Math.max(0, current - 1),
      ArrowRight: Math.min(last, current + 1),
      Home: 0,
      End: last,
      Escape: null,
    };
    if (!Object.hasOwn(nextByKey, event.key)) return;
    event.preventDefault();
    setSelected(nextByKey[event.key]);
  };

  return (
    <>
      <p id={`${id}-help`} className="sr-only">
        {IS_CHINESE
          ? '横轴为日期，纵轴为累计距离。可用左右方向键查看数据。'
          : 'The horizontal axis shows dates, and the vertical axis shows cumulative distance. Use the left and right arrow keys to explore.'}
      </p>
      <div className={styles.chart}>
        <div className={styles.yAxis} aria-hidden="true">
          {series.ticks.map((tick, index) => (
            <span
              key={tick}
              style={{ top: `${(index / (series.ticks.length - 1)) * 100}%` }}
            >
              {axisFormat.format(tick)}
            </span>
          ))}
        </div>
        <div
          className={styles.plot}
          role="group"
          tabIndex={0}
          aria-labelledby={titleId}
          aria-describedby={`${id}-help`}
          onKeyDown={selectAtKey}
          onFocus={() => setSelected(points.length - 1)}
          onBlur={() => setSelected(null)}
          onPointerMove={(event) => {
            if (event.pointerType !== 'touch') selectAtPointer(event);
          }}
          onClick={selectAtPointer}
          onPointerLeave={(event) => {
            if (event.pointerType !== 'touch') setSelected(null);
          }}
        >
          <div className={styles.grid} aria-hidden="true">
            {series.ticks.map((tick) => (
              <i key={tick} />
            ))}
          </div>
          <canvas
            ref={canvasRef}
            className={styles.canvas}
            aria-hidden="true"
          />
          {active && (
            <i
              className={styles.guide}
              style={{ left: `${markerX}%` }}
              aria-hidden="true"
            />
          )}
          <i
            className={styles.dot}
            style={{ left: `${markerX}%`, top: `${markerY}%` }}
            aria-hidden="true"
          />
          {active && (
            <div
              className={styles.tooltip}
              style={{ left: `clamp(3.3rem, ${markerX}%, 100% - 3.3rem)` }}
              aria-hidden="true"
            >
              <span>{activeDate}</span>
              <strong>{distanceFormat.format(active.km)} km</strong>
            </div>
          )}
        </div>
        <div className={styles.xAxis} aria-hidden="true">
          {timeTicks(series, width).map((month) => (
            <span
              key={month}
              style={{ left: `${plotPosition(month, series) * 100}%` }}
            >
              {formatMonth(month).replace('-', '.')}
            </span>
          ))}
        </div>
      </div>
      <p className="sr-only" role="status">
        {active && `${activeDate} ${distanceFormat.format(active.km)} km`}
      </p>
    </>
  );
};

const CumulativeDistance = ({
  activities,
  year,
}: {
  activities: Parameters<typeof distanceSeries>[0];
  year?: string;
}) => {
  const { locale } = useLocale();
  const zh = locale === 'zh';
  const titleId = useId();
  const [type, setType] = useState('Run');
  const options = useMemo(
    () => [...new Set(['Run', ...activities.map(distanceActivityType)])],
    [activities]
  );
  const series = useMemo(
    () => distanceSeries(activities, year, type),
    [activities, year, type]
  );
  const sportName = sportNames[type]?.[locale] ?? type;
  const title = zh
    ? `${year ? `${year} 年` : ''}累计${type === 'all' ? '运动' : sportName}距离`
    : `Cumulative ${type === 'all' ? 'activity' : sportName.toLowerCase()} distance${year ? ` in ${year}` : ''}`;
  const distanceFormat = new Intl.NumberFormat(locale, {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  });
  const latestDay = series ? formatDay(series.latest.time) : undefined;

  return (
    <section
      id="cumulative-distance"
      className={styles.card}
      aria-labelledby={titleId}
    >
      <header className={styles.header}>
        <div className={styles.controls}>
          <h2 id={titleId} className={styles.title}>
            {title}
          </h2>
          <select
            aria-label={
              zh
                ? '累计距离的运动类型'
                : 'Activity type for cumulative distance'
            }
            className={styles.sportSelect}
            value={type}
            onChange={(event) => setType(event.target.value)}
          >
            {options.map((option) => (
              <option key={option} value={option}>
                {sportNames[option]?.[locale] ?? option}
              </option>
            ))}
            <option value="all">{zh ? '全部运动' : 'All activities'}</option>
          </select>
        </div>
        {series && (
          <div className={styles.summary}>
            <p className={styles.total}>
              {distanceFormat.format(series.latest.km)} <span>km</span>
            </p>
            <time className={styles.latest} dateTime={latestDay}>
              {zh ? '截至' : 'Through'} {latestDay}
            </time>
          </div>
        )}
      </header>
      {series ? (
        <DistanceChart
          key={`${year ?? 'all'}:${type}`}
          series={series}
          titleId={titleId}
          distanceFormat={distanceFormat}
        />
      ) : (
        <p className={styles.empty} role="status">
          {zh
            ? '当前范围内暂无这类运动记录。'
            : 'No activities of this type in the selected period.'}
        </p>
      )}
    </section>
  );
};

export default CumulativeDistance;
