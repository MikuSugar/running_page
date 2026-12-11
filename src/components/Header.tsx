import siteMetadata from '../static/site-metadata';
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

  const navItems: { label: string; page: Page }[] = [
    { label: t('home'), page: 'home' },
    { label: t('tracks'), page: 'tracks' },
    { label: t('summary'), page: 'summary' },
  ];

  return (
    <header className="miku-header sticky top-0 z-50 border-b border-[var(--color-border)]">
      <div className="mx-auto flex max-w-[1400px] flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
        {/* Logo → home */}
        <button
          type="button"
          onClick={() => onNavigate('home')}
          aria-label={locale === 'zh' ? '回到首页' : 'Go to home'}
          title={locale === 'zh' ? '回到首页' : 'Go to home'}
          className="flex items-center gap-2.5 border-0 bg-transparent p-0 text-base font-bold tracking-tight text-[var(--color-text)] sm:text-lg"
        >
          <img
            src={siteMetadata.logo}
            alt=""
            width={38}
            height={38}
            className="rounded-full"
          />
          {t('siteTitle')}
        </button>

        {/* Right nav */}
        <nav
          aria-label={t('navigation')}
          className="flex flex-wrap items-center gap-3 sm:gap-5"
        >
          {navItems.map((item) => (
            <button
              aria-current={item.page === page ? 'page' : undefined}
              type="button"
              key={item.page}
              onClick={() => onNavigate(item.page)}
              className={`cursor-pointer border-0 bg-transparent p-0 text-sm transition-colors ${
                item.page === page
                  ? 'font-medium text-[var(--color-accent)]'
                  : 'text-[var(--color-muted)] hover:text-[var(--color-text)]'
              }`}
            >
              {item.label}
            </button>
          ))}
          <AboutDialog className="cursor-pointer border-0 bg-transparent p-0 text-sm text-[var(--color-muted)] transition-colors hover:text-[var(--color-text)]" />
          <button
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
            className="flex h-8 w-8 items-center justify-center rounded-lg transition-colors hover:bg-[var(--color-card)]"
          >
            {dark ? (
              <svg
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
            onClick={() => setLocale(locale === 'zh' ? 'en' : 'zh')}
            className="flex h-8 w-8 items-center justify-center rounded-lg text-xs font-bold text-[var(--color-muted)] transition-colors hover:bg-[var(--color-card)] hover:text-[var(--color-text)]"
            title={locale === 'zh' ? 'Switch to English' : '切换中文'}
          >
            {locale === 'zh' ? 'EN' : '中'}
          </button>
        </nav>
      </div>
    </header>
  );
}
