import { useLocale } from '../hooks/useLocale';

interface ExportButtonProps {
  onClick: () => void;
  exporting: boolean;
  disabled?: boolean;
}

export function ExportButton({
  onClick,
  exporting,
  disabled,
}: ExportButtonProps) {
  const { locale } = useLocale();
  const label = locale === 'zh' ? '导出图片' : 'Export as image';
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled || exporting}
      data-export-hidden
      className="flex h-6 w-6 items-center justify-center rounded text-[var(--color-muted)] transition-all hover:text-[var(--color-text)] disabled:opacity-50"
      title={label}
      aria-label={label}
    >
      {exporting ? (
        <svg
          className="h-3.5 w-3.5 animate-spin"
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
          strokeWidth={2}
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"
          />
        </svg>
      ) : (
        <svg
          className="h-3.5 w-3.5"
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
          strokeWidth={2}
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4"
          />
        </svg>
      )}
    </button>
  );
}
