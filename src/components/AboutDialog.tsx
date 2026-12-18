import { useEffect, useId, useRef, type ReactNode } from 'react';
import { useLocale } from '../hooks/useLocale';

const upstreamProject = 'yihong0618/running_page';
const currentProject = 'MikuSugar/running_page';

export function AboutDialog({
  className,
  illustration,
  icon,
}: {
  className?: string;
  illustration?: string;
  icon?: ReactNode;
}) {
  const { t } = useLocale();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const descriptionId = useId();
  const [beforeProject, afterProject] =
    t('aboutAttribution').split('{project}');

  useEffect(() => {
    const openFromLegacyPath = () => {
      if (
        window.location.pathname.replace(/\/$/, '') ===
        `${import.meta.env.BASE_URL}about`
      ) {
        dialogRef.current?.showModal();
      }
    };

    openFromLegacyPath();
    window.addEventListener('popstate', openFromLegacyPath);
    return () => window.removeEventListener('popstate', openFromLegacyPath);
  }, []);

  const linkClassName =
    'font-medium text-[var(--color-all,var(--color-brand))] underline underline-offset-4';

  return (
    <>
      <button
        type="button"
        className={className}
        aria-haspopup="dialog"
        onClick={() => dialogRef.current?.showModal()}
      >
        {icon}
        {t('about')}
      </button>
      <dialog
        ref={dialogRef}
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
        className="m-auto w-[calc(100%-2rem)] max-w-sm rounded-xl border border-[var(--color-border,var(--color-activity-card))] bg-[var(--color-card,var(--color-bg))] text-left whitespace-normal text-[var(--color-text,var(--color-tx))] shadow-xl backdrop:bg-black/50"
        onClick={(event) => {
          if (event.target === event.currentTarget) event.currentTarget.close();
        }}
      >
        <div className="p-5 sm:p-6">
          <div
            className={`mb-3 flex items-center justify-between gap-4 ${illustration ? 'border-b border-[var(--color-border)] pb-3' : ''}`}
          >
            <div>
              <h2 id={titleId} className="text-lg font-semibold">
                {t('about')}
              </h2>
              {illustration && (
                <p className="text-sm text-[var(--color-muted)]">
                  {t('siteTitle')}
                </p>
              )}
            </div>
            <form method="dialog">
              <button
                aria-label={t('close')}
                className={`flex cursor-pointer items-center justify-center rounded-md text-2xl leading-none hover:bg-black/10 dark:hover:bg-white/10 ${illustration ? 'size-11' : 'size-9'}`}
              >
                ×
              </button>
            </form>
          </div>
          <div
            className={
              illustration
                ? 'flex flex-col items-center gap-3 min-[400px]:flex-row-reverse min-[400px]:gap-4'
                : undefined
            }
          >
            {illustration && (
              <img
                src={illustration}
                alt=""
                width={112}
                height={112}
                className="size-24 shrink-0 min-[400px]:size-28"
              />
            )}
            <div
              className={
                illustration
                  ? 'min-w-0 self-stretch wrap-anywhere min-[400px]:flex-1'
                  : undefined
              }
            >
              <p id={descriptionId} className="text-sm leading-6">
                {beforeProject}
                <a
                  href={`https://github.com/${upstreamProject}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={linkClassName}
                >
                  {upstreamProject}
                </a>
                {afterProject}
              </p>
              <a
                href={`https://github.com/${currentProject}`}
                target="_blank"
                rel="noopener noreferrer"
                className={`mt-4 inline-block text-sm ${linkClassName}`}
              >
                {t('viewRepository')}
              </a>
            </div>
          </div>
        </div>
      </dialog>
    </>
  );
}
