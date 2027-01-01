import { daysBetween } from '../kit/time/index.ts';
import { counted } from './count-text.ts';

/** `today` and `ends` are days such as `2027-06-30`. */
export function endText(ends: string, today: string): string {
  const days = daysBetween(today, ends);
  if (days === 0) return 'ends TODAY';
  return days < 0 ? `ENDED on ${ends}` : `ends in ${counted(days, 'day')}, on ${ends}`;
}
