import { isTreadmillRun } from './routeFallback';
import type { Activity } from './types';

export const sports: Record<string, { zh: string; en: string; icon: string }> =
  {
    Run: { zh: '跑步', en: 'Running', icon: '🏃' },
    Ride: { zh: '骑行', en: 'Cycling', icon: '🚴' },
    Walk: { zh: '散步', en: 'Walking', icon: '🚶' },
    Hike: { zh: '徒步', en: 'Hiking', icon: '🥾' },
  };

export function sportTypeForActivity(
  activity: Pick<Activity, 'type' | 'subtype'>
): string {
  if (isTreadmillRun(activity)) return 'Run';
  if (activity.type === 'Hiking') return 'Hike';
  return activity.type;
}
