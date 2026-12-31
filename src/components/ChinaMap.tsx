import mapPeek from '@assets/miku/map-peek.webp';
import { ExportButton } from './ExportButton';
import { exportCard } from '../utils/exportCard';
import { memo, useEffect, useMemo, useRef, useState } from 'react';
import type { Activity, SportFilter } from '../types';
import type { Locale } from '../core/i18n';
import { useLocale } from '../hooks/useLocale';
import { extractProvince } from '../hooks/useActivities';

interface ChinaMapProps {
  activities: Activity[];
  filter: SportFilter;
  onSelectProvince?: (province: string | null) => void;
  selectedProvince?: string | null;
}

type GeoFeature = {
  type: 'Feature';
  properties: { name: string; adcode: number };
  geometry: {
    type: 'Polygon' | 'MultiPolygon';
    coordinates: number[][][][];
  };
};

const englishProvinceNames: Record<string, string> = {
  北京市: 'Beijing',
  天津市: 'Tianjin',
  河北省: 'Hebei',
  山西省: 'Shanxi',
  内蒙古自治区: 'Inner Mongolia',
  辽宁省: 'Liaoning',
  吉林省: 'Jilin',
  黑龙江省: 'Heilongjiang',
  上海市: 'Shanghai',
  江苏省: 'Jiangsu',
  浙江省: 'Zhejiang',
  安徽省: 'Anhui',
  福建省: 'Fujian',
  江西省: 'Jiangxi',
  山东省: 'Shandong',
  河南省: 'Henan',
  湖北省: 'Hubei',
  湖南省: 'Hunan',
  广东省: 'Guangdong',
  广西壮族自治区: 'Guangxi',
  海南省: 'Hainan',
  重庆市: 'Chongqing',
  四川省: 'Sichuan',
  贵州省: 'Guizhou',
  云南省: 'Yunnan',
  西藏自治区: 'Xizang',
  陕西省: 'Shaanxi',
  甘肃省: 'Gansu',
  青海省: 'Qinghai',
  宁夏回族自治区: 'Ningxia',
  新疆维吾尔自治区: 'Xinjiang',
  台湾省: 'Taiwan',
  香港特别行政区: 'Hong Kong',
  澳门特别行政区: 'Macao',
};

const provinceLabel = (name: string, locale: Locale) =>
  locale === 'zh' ? name : (englishProvinceNames[name] ?? name);

// Simple equirectangular projection bounded to China
const BOUNDS = { minLng: 73, maxLng: 136, minLat: 15, maxLat: 54 };

function project(
  lng: number,
  lat: number,
  w: number,
  h: number
): [number, number] {
  const x = ((lng - BOUNDS.minLng) / (BOUNDS.maxLng - BOUNDS.minLng)) * w;
  const y = h - ((lat - BOUNDS.minLat) / (BOUNDS.maxLat - BOUNDS.minLat)) * h;
  return [x, y];
}

function ringToPath(ring: number[][], w: number, h: number): string {
  return (
    ring
      .map(([lng, lat], i) => {
        const [x, y] = project(lng, lat, w, h);
        return `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ') + ' Z'
  );
}

function featureToPath(feature: GeoFeature, w: number, h: number): string {
  const { type, coordinates } = feature.geometry;
  if (type === 'Polygon') {
    return (coordinates as unknown as number[][][])
      .map((r) => ringToPath(r, w, h))
      .join(' ');
  }
  // MultiPolygon
  return (coordinates as unknown as number[][][][])
    .flatMap((poly) => poly.map((r) => ringToPath(r, w, h)))
    .join(' ');
}

export const ChinaMap = memo(function ChinaMap({
  activities,
  filter,
  onSelectProvince,
  selectedProvince,
}: ChinaMapProps) {
  const { locale } = useLocale();
  const title = locale === 'zh' ? '山河运动志' : 'Footprint Map';
  const captureRef = useRef<HTMLDivElement>(null);
  const [exporting, setExporting] = useState(false);
  const snapshot = useMemo(
    () => ({ activities, filter, selectedProvince, locale }),
    [activities, filter, selectedProvince, locale]
  );
  const [result, setResult] = useState<{
    snapshot: typeof snapshot;
    url: string | null;
  }>();
  const filename = `activity-map-${filter}.png`;
  const exportUrl = result?.snapshot === snapshot ? result.url : undefined;

  async function handleExport() {
    if (!captureRef.current || exporting) return;
    setExporting(true);
    setResult(undefined);
    try {
      const url = await exportCard(captureRef.current, filename);
      setResult({ snapshot, url });
    } catch (error) {
      console.error('Export failed:', error);
      setResult({ snapshot, url: null });
    } finally {
      setExporting(false);
    }
  }

  const [hoveredProvince, setHoveredProvince] = useState<string | null>(null);
  const [features, setFeatures] = useState<GeoFeature[]>([]);

  const SVG_W = 260;
  const SVG_H = 190;

  // Lazy-load GeoJSON to keep initial bundle small
  useEffect(() => {
    import('../assets/china-provinces.json').then((mod) => {
      const raw = (mod.default as { features: GeoFeature[] }).features;
      // Exclude non-province geometry (e.g. nine-dash line 100000_JD with empty name)
      setFeatures(raw.filter((f) => Boolean(f.properties.name)));
    });
  }, []);

  const paths = useMemo(
    () =>
      features.map((feature) => ({
        ...feature.properties,
        path: featureToPath(feature, SVG_W, SVG_H),
      })),
    [features]
  );

  // Build province → activity count map
  const provinceCount = useMemo(() => {
    const map = new Map<string, number>();
    for (const a of activities) {
      const p = extractProvince(a.location_country);
      if (p) map.set(p, (map.get(p) ?? 0) + 1);
    }
    return map;
  }, [activities]);

  const visitedCount = provinceCount.size;
  const displayProvince = hoveredProvince ?? selectedProvince;
  const displayCount = displayProvince
    ? (provinceCount.get(displayProvince) ?? 0)
    : 0;

  function handleClick(name: string) {
    if (!onSelectProvince) return;
    const visited = (provinceCount.get(name) ?? 0) > 0;
    if (!visited) return;
    onSelectProvince(selectedProvince === name ? null : name);
  }

  return (
    <div
      role="region"
      ref={captureRef}
      aria-label={title}
      className="diary-panel p-5"
    >
      {/* Header */}
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex flex-1 items-center gap-2 text-lg font-semibold whitespace-nowrap">
          {title}
          <img
            src={mapPeek}
            width={360}
            height={157}
            alt=""
            draggable={false}
            className="w-24 min-w-12"
          />
        </h2>
        <div className="flex items-center gap-2 text-xs text-[var(--color-muted)]">
          {selectedProvince ? (
            <button
              data-export-hidden
              onClick={() => onSelectProvince?.(null)}
              className="flex items-center gap-1 text-[var(--color-accent)] transition-opacity hover:opacity-70"
            >
              <svg
                className="h-3 w-3"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
                strokeWidth={2.5}
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M6 18L18 6M6 6l12 12"
                />
              </svg>
              {locale === 'zh' ? '清除筛选' : 'Clear'}
            </button>
          ) : (
            <>
              <span className="font-mono font-bold text-[var(--color-accent)]">
                {visitedCount}
              </span>
              <span>
                / {features.length || 34}{' '}
                {locale === 'zh' ? '省份' : 'provinces'}
              </span>
            </>
          )}
          <ExportButton
            onClick={handleExport}
            exporting={exporting}
            disabled={!paths.length}
          />
        </div>
      </div>

      {/* SVG Map — aspect-ratio wrapper prevents stretching */}
      <div
        className="relative mx-auto max-w-[330px]"
        style={{ aspectRatio: `${SVG_W} / ${SVG_H}` }}
      >
        <svg
          key={filter}
          role="group"
          aria-label={
            locale === 'zh' ? '按省份筛选路线' : 'Filter routes by province'
          }
          viewBox={`0 0 ${SVG_W} ${SVG_H}`}
          preserveAspectRatio="xMidYMid meet"
          width="100%"
          height="100%"
          style={{ display: 'block', position: 'absolute', inset: 0 }}
        >
          {paths.map((feature) => {
            const name = feature.name;
            const count = provinceCount.get(name) ?? 0;
            const visited = count > 0;
            const isHovered = hoveredProvince === name;
            const isSelected = selectedProvince === name;

            let fill: string;
            if (visited) {
              if (isSelected) {
                fill = 'var(--color-accent)';
              } else if (isHovered) {
                fill =
                  'color-mix(in srgb, var(--color-accent) 80%, transparent)';
              } else if (selectedProvince) {
                // dim other provinces when one is selected
                fill =
                  'color-mix(in srgb, var(--color-accent) 25%, transparent)';
              } else {
                // The exported SVG no longer inherits the dashboard palette.
                fill = 'var(--chart-teal, #16b8ab)';
              }
            } else {
              fill = 'var(--color-border)';
            }

            return (
              <path
                key={feature.adcode}
                d={feature.path}
                fill={fill}
                stroke="var(--color-card)"
                strokeWidth="0.5"
                className={`province-path transition-all duration-150 ${visited ? 'cursor-pointer' : 'cursor-default'}`}
                onMouseEnter={() => setHoveredProvince(name)}
                onMouseLeave={() => setHoveredProvince(null)}
                role={visited && onSelectProvince ? 'button' : undefined}
                tabIndex={visited && onSelectProvince ? 0 : undefined}
                aria-label={`${provinceLabel(name, locale)} · ${count} ${locale === 'zh' ? '次活动' : 'activities'}`}
                aria-pressed={
                  visited && onSelectProvince ? isSelected : undefined
                }
                onFocus={() => setHoveredProvince(name)}
                onBlur={() => setHoveredProvince(null)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault();
                    handleClick(name);
                  }
                }}
                onClick={() => handleClick(name)}
              />
            );
          })}
        </svg>
      </div>

      {/* Tooltip */}
      <div className="mt-1.5 flex min-h-4 flex-wrap items-center text-xs text-[var(--color-muted)]">
        {displayProvince && (
          <>
            <span className="font-medium text-[var(--color-text)]">
              {provinceLabel(displayProvince, locale)}
            </span>
            {displayCount > 0 && (
              <span className="ml-1.5">
                {displayCount} {locale === 'zh' ? '次' : 'activities'}
              </span>
            )}
            {selectedProvince === displayProvince && !hoveredProvince && (
              <span className="ml-1.5 text-[var(--color-accent)]">
                {locale === 'zh' ? '（已筛选）' : '(filtered)'}
              </span>
            )}
          </>
        )}
        {exportUrl !== undefined && (
          <span role="status" data-export-hidden className="ml-auto">
            {exportUrl === null ? (
              locale === 'zh' ? (
                '导出失败，请重试'
              ) : (
                'Export failed. Please retry.'
              )
            ) : (
              <a href={exportUrl} download={filename} className="underline">
                {locale === 'zh' ? '下载图片' : 'Download image'}
              </a>
            )}
          </span>
        )}
      </div>
    </div>
  );
});
