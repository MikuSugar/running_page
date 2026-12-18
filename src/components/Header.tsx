import journalMiku from '@assets/miku/journal-miku.webp';
import { AVATAR } from '../config';
import { useLocale } from '../hooks/useLocale';
import { AboutDialog } from './AboutDialog';

export type Page = 'home' | 'tracks' | 'summary';

interface HeaderProps {
  dark: boolean;
  toggleTheme: () => void;
  page: Page;
  onNavigate: (p: Page) => void;
}

export function Header({ dark, toggleTheme, page, onNavigate }: HeaderProps) {
  const { locale, setLocale, t } = useLocale();

  const paths = {
    home: 'M3 10l9-7 9 7v9a2 2 0 0 1-2 2h-4v-8H9v8H5a2 2 0 0 1-2-2Z',
    tracks: 'M3 5l6-2 6 2 6-2v16l-6 2-6-2-6 2ZM9 3v16m6-14v16',
    summary: 'M4 20v-7m8 7V4m8 16V9',
    about: 'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0ZM12 11v6m0-10v.3',
  };
  const icon = (key: keyof typeof paths) => (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={key === 'summary' ? 3 : 1.9}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={paths[key]} />
    </svg>
  );
  return (
    <header className="diary-header sticky top-0 z-50">
      <div className="diary-toolbar mx-auto max-w-[1400px] px-4 sm:px-6">
        <button
          type="button"
          onClick={() => onNavigate('home')}
          aria-label={locale === 'zh' ? '回到首页' : 'Go to home'}
          className="diary-brand"
        >
          <img
            src={AVATAR}
            alt=""
            width={40}
            height={40}
            className="size-10 rounded-full object-cover"
          />
          MikuSugar
        </button>
        <nav
          aria-label={t('navigation')}
          className="diary-nav"
          data-page={page}
        >
          {(['home', 'tracks', 'summary'] as const).map((key) => (
            <button
              aria-current={key === page ? 'page' : undefined}
              type="button"
              key={key}
              onClick={() => onNavigate(key)}
            >
              {icon(key)}
              {t(key)}
            </button>
          ))}
          <AboutDialog illustration={journalMiku} icon={icon('about')} />
        </nav>
        <div className="diary-tools">
          <button
            type="button"
            aria-label={
              locale === 'zh'
                ? dark
                  ? '切换浅色模式'
                  : '切换深色模式'
                : dark
                  ? 'Switch to light mode'
                  : 'Switch to dark mode'
            }
            title={
              locale === 'zh'
                ? dark
                  ? '切换浅色模式'
                  : '切换深色模式'
                : dark
                  ? 'Switch to light mode'
                  : 'Switch to dark mode'
            }
            onClick={toggleTheme}
          >
            {dark ? (
              <svg
                aria-hidden="true"
                className="h-4 w-4"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
                strokeWidth={2}
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M12 3v1m0 16v1m9-9h-1M4 12H3m15.364 6.364l-.707-.707M6.343 6.343l-.707-.707m12.728 0l-.707.707M6.343 17.657l-.707.707M16 12a4 4 0 11-8 0 4 4 0 018 0z"
                />
              </svg>
            ) : (
              <svg
                aria-hidden="true"
                className="h-4 w-4"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
                strokeWidth={2}
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M20.354 15.354A9 9 0 018.646 3.646 9.003 9.003 0 0012 21a9.003 9.003 0 008.354-5.646z"
                />
              </svg>
            )}
          </button>
          <button
            type="button"
            onClick={() => setLocale(locale === 'zh' ? 'en' : 'zh')}
            aria-label={locale === 'zh' ? 'Switch to English' : '切换中文'}
            title={locale === 'zh' ? 'Switch to English' : '切换中文'}
          >
            {locale === 'zh' ? 'EN' : '中'}
          </button>
        </div>
      </div>
    </header>
  );
}
