import { isUtcTime } from './utc.ts';

/** A day that exists, written as `2027-06-30`. */
export const isDay = (text: string): boolean => text.length === 10 && isUtcTime(`${text}T00:00:00.000Z`);

/** Days since 1970-01-01. Counted from March on, the leap day is the last of its year, and 400 years are always as long. */
function numberOf(day: string): number {
  const [year = 0, month = 0, date = 0] = day.split('-').map(Number);
  const fromMarch = month > 2 ? year : year - 1;
  const inYear = Math.floor((153 * (month > 2 ? month - 3 : month + 9) + 2) / 5) + date - 1;
  return 365 * fromMarch + Math.floor(fromMarch / 4) - Math.floor(fromMarch / 100) + Math.floor(fromMarch / 400) + inYear - TO_1970;
}

/** From March of the year 0. */
const TO_1970 = 719_468;

/** How many days lie between them. Negative when `to` comes first. */
export const daysBetween = (from: string, to: string): number => numberOf(to) - numberOf(from);

/** Null after the year 9999: that can't be written in this way any more. */
export function dayAfter(day: string, days: number): string | null {
  const number = numberOf(day) + days + TO_1970;
  const era = Math.floor(number / 146_097);
  const inEra = number - era * 146_097;
  const year = Math.floor((inEra - Math.floor(inEra / 1_460) + Math.floor(inEra / 36_524) - Math.floor(inEra / 146_096)) / 365);
  const inYear = inEra - (365 * year + Math.floor(year / 4) - Math.floor(year / 100));
  const fromMarch = Math.floor((5 * inYear + 2) / 153);
  const month = fromMarch < 10 ? fromMarch + 3 : fromMarch - 9;
  const text = [[year + era * 400 + (month <= 2 ? 1 : 0), 4], [month, 2], [inYear - Math.floor((153 * fromMarch + 2) / 5) + 1, 2]].map(([value = 0, length = 0]) => String(value).padStart(length, '0')).join('-');
  return isDay(text) ? text : null;
}
