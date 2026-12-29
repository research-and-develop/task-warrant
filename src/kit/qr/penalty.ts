/** How hard a masked code is to read. Every mask gives a right code; the one with the least of this is taken. */
type IsDark = (row: number, column: number) => boolean;

/** Looks like a finder where there is none: dark, light, three dark, light, dark, with four light ones on one side. */
const LIKE_A_FINDER = ['10111010000', '00001011101'];

export function penaltyOf(size: number, isDark: IsDark): number {
  const indexes = Array.from({ length: size }, (_, index) => index);
  const rows = indexes.map((row) => indexes.map((column) => (isDark(row, column) ? '1' : '0')).join(''));
  const columns = indexes.map((column) => indexes.map((row) => (isDark(row, column) ? '1' : '0')).join(''));
  const dark = rows.join('').replaceAll('0', '').length;
  const inLines = [...rows, ...columns].reduce((sum, line) => sum + runs(line) + finders(line), 0);
  return inLines + blocks(rows) + 10 * Math.floor(Math.abs((dark * 100) / (size * size) - 50) / 5);
}

/** Five or more of one colour in a line. */
const runs = (line: string): number => [...line.matchAll(/0{5,}|1{5,}/g)].reduce((sum, [run]) => sum + run.length - 2, 0);

const finders = (line: string): number =>
  LIKE_A_FINDER.reduce((sum, pattern) => sum + 40 * [...line].filter((_, index) => line.startsWith(pattern, index)).length, 0);

/** Every two by two of one colour. */
const blocks = (rows: readonly string[]): number =>
  rows.reduce((sum, row, index) => {
    const next = rows[index + 1] ?? '';
    return sum + 3 * [...next].filter((square, column) => column > 0 && row[column] === square && row[column - 1] === square && next[column - 1] === square).length;
  }, 0);
