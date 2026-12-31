import seaside from '@assets/miku/seaside.webp';
import night from '@assets/miku/seaside-night.webp';
import { ProfileCard } from '@/components/ProfileCard';
import { useLocale } from '@/hooks/useLocale';
import type { Activity } from '@/types';

export function Masthead({
  activities,
  dark,
}: {
  activities: Activity[];
  dark: boolean;
}) {
  const { locale } = useLocale();
  return (
    <section className="diary-masthead">
      <img
        className="diary-art"
        src={dark ? night : seaside}
        alt={
          locale === 'zh'
            ? '初音未来在海边跑步'
            : 'Hatsune Miku running by the sea'
        }
        width={2172}
        height={724}
        fetchPriority="high"
      />
      <h1>
        {locale === 'zh' ? '未来运动志' : 'In Motion'}
        <svg
          aria-hidden="true"
          viewBox="0 0 50 36"
          fill="none"
          strokeWidth="4.2"
          strokeLinecap="round"
        >
          <path
            stroke="currentColor"
            d="M4 16v5m7-11v16m7-22v28m7-19v10m7-15v20m7-15v10"
          />
          <path stroke="#ff719f" d="M46 17v2" />
        </svg>
      </h1>
      <ProfileCard activities={activities} />
    </section>
  );
}
