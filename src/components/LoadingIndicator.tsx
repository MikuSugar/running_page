import { useLocale } from '../hooks/useLocale';

/** Match the seven bars of the masthead and the pre-React loader in index.html. */
export function LoadingIndicator({ label }: { label?: string }) {
  const { t } = useLocale();

  return (
    <div className="diary-loading" role="status">
      <span className="diary-pulse" aria-hidden="true">
        <i />
        <i />
        <i />
        <i />
        <i />
        <i />
        <i />
      </span>
      {label ?? t('loading')}
    </div>
  );
}
