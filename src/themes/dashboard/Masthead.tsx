import compactArt from '@assets/miku/daybreak-compact.webp';
import daybreakArt from '@assets/miku/daybreak-masthead.webp';
import { useLocale } from '@/hooks/useLocale';

export function Masthead() {
  const { locale } = useLocale();

  return (
    <div className="diary-masthead">
      <h1 className="diary-masthead-title">
        <span>MikuSugar</span> {locale === 'zh' ? '运动日记' : 'in Motion'}
      </h1>
      <picture className="diary-masthead-art">
        <source
          media="(max-width: 1023px)"
          srcSet={compactArt}
          width={1000}
          height={180}
        />
        <img
          src={daybreakArt}
          alt={
            locale === 'zh'
              ? '七位穿着不同运动服的初音未来沿河晨跑'
              : 'Seven versions of Hatsune Miku running by the river at dawn'
          }
          width={2172}
          height={300}
          fetchPriority="high"
        />
      </picture>
    </div>
  );
}
