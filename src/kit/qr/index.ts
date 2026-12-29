/** Text to a QR code: up to 106 bytes, or more with a tail of capitals and digits, with the lowest level of correction, which a screen doesn't need more of. */
import { correctionOf } from './correction.ts';
import { Grid, type Squares } from './grid.ts';
import { penaltyOf } from './penalty.ts';

export type { Squares } from './grid.ts';

/** Versions 1 to 5: bytes for the message and for the correction. Larger ones are split into blocks, which nobody needed yet. */
const SIZES = [[19, 7], [34, 10], [55, 15], [80, 20], [108, 26]] as const;

const MASKS: readonly ((row: number, column: number) => boolean)[] = [
  (row, column) => (row + column) % 2 === 0,
  (row) => row % 2 === 0,
  (_, column) => column % 3 === 0,
  (row, column) => (row + column) % 3 === 0,
  (row, column) => (Math.floor(row / 2) + Math.floor(column / 3)) % 2 === 0,
  (row, column) => ((row * column) % 2) + ((row * column) % 3) === 0,
  (row, column) => (((row * column) % 2) + ((row * column) % 3)) % 2 === 0,
  (row, column) => (((row + column) % 2) + ((row * column) % 3)) % 2 === 0,
];

/** The other way to write: two of these take eleven bits instead of sixteen. */
const CAPITALS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ $%*+-./:';

/**
 * Null when the text is too long, or has characters that not every reader understands the
 * same way. The tail follows the text and makes the code smaller, but only has CAPITALS.
 */
export function qrCode(text: string, tail = ''): Squares | null {
  if (!/^[\x20-\x7e]*$/.test(text) || [...tail].some((character) => !CAPITALS.includes(character))) return null;
  const bits = bitsOf(text, tail);
  const version = SIZES.findIndex(([room]) => bits.length <= 8 * room) + 1;
  const [room, correction] = SIZES[version - 1] ?? [0, 0];
  if (room === 0) return null;
  const data = messageOf(bits, room);
  const bytes = [...data, ...correctionOf(data, correction)];
  const drawn = MASKS.map((turns, mask) => {
    const grid = new Grid(version);
    grid.writeMessage(bytes);
    grid.mask(turns);
    grid.writeFormat(mask);
    return { squares: grid.squares(), penalty: penaltyOf(grid.size, grid.isDark) };
  });
  return drawn.reduce((best, next) => (next.penalty < best.penalty ? next : best)).squares;
}

const binary = (value: number, width: number): string => value.toString(2).padStart(width, '0');

/** Four bits say how it is written, eight or nine how many characters there are, then they follow. */
function bitsOf(text: string, tail: string): string {
  const bytes = [...text].map((character) => binary(character.charCodeAt(0), 8));
  const head = `${binary(4, 4)}${binary(bytes.length, 8)}${bytes.join('')}`;
  if (tail === '') return head;
  const pairs = (tail.match(/..?/g) ?? []).map((pair) => {
    const value = [...pair].reduce((sum, character) => 45 * sum + CAPITALS.indexOf(character), 0);
    return binary(value, pair.length === 2 ? 11 : 6);
  });
  return `${head}${binary(2, 4)}${binary(tail.length, 9)}${pairs.join('')}`;
}

/** Up to four zeros as the end, more up to a whole byte, and two bytes in turn to fill it up. */
function messageOf(bits: string, room: number): readonly number[] {
  const ended = bits.padEnd(Math.min(bits.length + 4, 8 * room), '0');
  const message = (ended.match(/.{1,8}/g) ?? []).map((byte) => Number.parseInt(byte.padEnd(8, '0'), 2));
  const filling = Array.from({ length: room - message.length }, (_, index) => (index % 2 === 0 ? 0xec : 0x11));
  return [...message, ...filling];
}
