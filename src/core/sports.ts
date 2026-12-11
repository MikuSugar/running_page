import type { Locale } from './i18n';
import type { Activity } from './types';

export const sports: Record<string, { zh: string; en: string; icon: string }> =
  {
    Run: { zh: '跑步', en: 'Running', icon: '🏃' },
    Ride: { zh: '骑行', en: 'Cycling', icon: '🚴' },
    Walk: { zh: '散步', en: 'Walking', icon: '🚶' },
    Hike: { zh: '徒步', en: 'Hiking', icon: '🥾' },
  };

type ActivityType = Pick<Activity, 'type' | 'subtype'>;
type NamedActivity = ActivityType & Pick<Activity, 'name'>;

export function isTreadmillRun({ type, subtype }: ActivityType): boolean {
  return (
    type === 'VirtualRun' ||
    (type === 'Run' && (subtype === 'treadmill' || subtype === 'indoor'))
  );
}

export function normalizeActivity<T extends NamedActivity>(activity: T): T {
  if (activity.type !== 'VirtualRun') return activity;
  return {
    ...activity,
    type: 'Run',
    subtype: 'treadmill',
    name:
      activity.name === 'VirtualRun from keep'
        ? 'Run from keep'
        : activity.name,
  };
}

export function sportTypeForActivity(activity: ActivityType): string {
  if (isTreadmillRun(activity)) return 'Run';
  if (activity.type === 'Hiking') return 'Hike';
  return activity.type;
}

export function activityDisplayName(
  activity: NamedActivity,
  locale: Locale,
  label = sports[sportTypeForActivity(activity)]?.[locale] ?? activity.type
): string {
  return locale === 'zh' && activity.name === `${activity.type} from keep`
    ? `Keep ${label}`
    : activity.name || label;
}
