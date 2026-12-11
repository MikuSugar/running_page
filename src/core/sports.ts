import type { Locale } from './i18n';
import type { Activity } from './types';

export const sports = {
  Run: { zh: '跑步', en: 'Running', icon: '🏃' },
  Ride: { zh: '骑行', en: 'Cycling', icon: '🚴' },
  Walk: { zh: '散步', en: 'Walking', icon: '🚶' },
  Hike: { zh: '徒步', en: 'Hiking', icon: '🥾' },
  Training: { zh: '训练', en: 'Training', icon: '💪' },
};

export type SportCategory = keyof typeof sports;

type ActivityType = Pick<Activity, 'type' | 'subtype'>;
type NamedActivity = ActivityType & Pick<Activity, 'name'>;

const keepTrainingNames: Record<string, Record<Locale, string>> = {
  equipmentFunctionalTraining: {
    zh: '功能性力量训练',
    en: 'Functional Strength Training',
  },
  boxing: { zh: '拳击', en: 'Boxing' },
};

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

export function sportTypeForActivity({ type }: ActivityType): SportCategory {
  switch (type) {
    case 'Run':
    case 'TrailRun':
    case 'VirtualRun':
      return 'Run';
    case 'Ride':
    case 'MountainBikeRide':
    case 'VirtualRide':
      return 'Ride';
    case 'Walk':
    case 'IndoorWalk':
    case 'indoorWalking':
      return 'Walk';
    case 'Hike':
    case 'Hiking':
      return 'Hike';
    default:
      return 'Training';
  }
}

export function activityDisplayName(
  activity: NamedActivity,
  locale: Locale,
  label = sports[sportTypeForActivity(activity)][locale]
): string {
  const name = activity.name?.trim();
  if (name?.toLowerCase() === `${activity.type.toLowerCase()} from keep`) {
    const trainingName =
      activity.type === 'Training' && activity.subtype
        ? keepTrainingNames[activity.subtype]?.[locale]
        : undefined;
    return trainingName ?? label;
  }
  return name?.replace(/^keep(?:\s+|$)|\s+from keep$/gi, '').trim() || label;
}
