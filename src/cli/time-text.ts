const two = (value: number): string => String(value).padStart(2, '0');

/** In the time of this computer, because a person reads it now. The log and every other output use UTC. */
export function localTime(utc: string): string {
  const time = new Date(utc);
  return `${time.getFullYear()}-${two(time.getMonth() + 1)}-${two(time.getDate())} ${two(time.getHours())}:${two(time.getMinutes())}`;
}

/** The same with seconds, for something that happened. */
export const localMoment = (utc: string): string => `${localTime(utc)}:${two(new Date(utc).getSeconds())}`;

const UNITS = [[24 * 60, 'day'], [60, 'hour'], [1, 'minute']] as const;

/** `480` is "8 hours", in the largest unit that gives a whole number. */
export function minutesText(minutes: number): string {
  const [size, name] = UNITS.find(([unit]) => minutes % unit === 0) ?? UNITS[2];
  return `${minutes / size} ${name}${minutes === size ? '' : 's'}`;
}

/** The day on the wall, such as `2027-06-30`: that is how somebody writes down when a secret ends. */
export const dayOf = (ms: number): string => localTime(new Date(ms).toISOString()).slice(0, 10);
