const FREE = 5;
const MINUTE = 60_000;
const LONGEST = 24 * 60 * MINUTE;

/** After so many wrong codes in a row, each with the right password. Nobody else can cause it. */
export const pauseAfter = (wrongCodes: number): number => (wrongCodes < FREE ? 0 : Math.min(MINUTE * 2 ** Math.min(wrongCodes - FREE, 20), LONGEST));
