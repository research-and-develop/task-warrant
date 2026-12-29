/** Text to a QR code: up to 106 bytes, with the lowest level of correction, which a screen doesn't need more of. */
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

/** Null when the text is too long, or has characters that not every reader understands the same way. */
export function qrCode(text: string): Squares | null {
  if (!/^[\x20-\x7e]*$/.test(text)) return null;
  const version = SIZES.findIndex(([room]) => text.length + 2 <= room) + 1;
  const [room, correction] = SIZES[version - 1] ?? [0, 0];
  if (room === 0) return null;
  const data = messageOf(text, room);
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

/** Four bits say "bytes", eight how many, then the bytes, four zeros, and two bytes in turn to fill it up. */
function messageOf(text: string, room: number): readonly number[] {
  const bytes = [...text].map((character) => character.charCodeAt(0));
  const halves = [4, bytes.length >> 4, bytes.length & 15, ...bytes.flatMap((byte) => [byte >> 4, byte & 15]), 0];
  const message = Array.from({ length: halves.length / 2 }, (_, index) => ((halves[2 * index] ?? 0) << 4) | (halves[2 * index + 1] ?? 0));
  const filling = Array.from({ length: room - message.length }, (_, index) => (index % 2 === 0 ? 0xec : 0x11));
  return [...message, ...filling];
}
