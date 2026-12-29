/** The squares of a QR code (ISO/IEC 18004), and which of them carry the message. */

/** Row by row; true is dark. */
export type Squares = readonly (readonly boolean[])[];

export class Grid {
  readonly size: number;
  readonly #dark: boolean[][];
  /** Finders, lines and format: never masked. */
  readonly #fixed: boolean[][];

  constructor(version: number) {
    this.size = 17 + 4 * version;
    const empty = () => Array.from({ length: this.size }, () => Array.from({ length: this.size }, () => false));
    [this.#dark, this.#fixed] = [empty(), empty()];
    for (let i = 0; i < this.size; i++) {
      this.fix(6, i, i % 2 === 0);
      this.fix(i, 6, i % 2 === 0);
    }
    for (const [row, column] of [[3, 3], [3, this.size - 4], [this.size - 4, 3]] as const) this.#finder(row, column);
    if (version > 1) this.#square(this.size - 7, this.size - 7, 2, (ring) => ring !== 1);
    this.writeFormat(0);
  }

  isDark = (row: number, column: number): boolean => this.#dark[row]?.[column] === true;

  fix(row: number, column: number, dark: boolean): void {
    const [colours, fixed] = [this.#dark[row], this.#fixed[row]];
    if (colours === undefined || fixed === undefined || column < 0 || column >= this.size) return;
    colours[column] = dark;
    fixed[column] = true;
  }

  /** Two columns at a time from the right, up and down in turn, around everything that is fixed. */
  writeMessage(bytes: readonly number[]): void {
    let bit = 0;
    for (let right = this.size - 1; right >= 1; right -= 2) {
      // The line in column 6 is no part of the pairs.
      const from = right <= 6 ? right - 1 : right;
      const isUp = ((this.size - 1 - right) / 2) % 2 === 0;
      for (let step = 0; step < this.size; step++) {
        const row = isUp ? this.size - 1 - step : step;
        for (const column of [from, from - 1]) {
          const colours = this.#dark[row];
          if (colours === undefined || this.#fixed[row]?.[column] !== false) continue;
          colours[column] = (((bytes[bit >> 3] ?? 0) >> (7 - (bit & 7))) & 1) === 1;
          bit += 1;
        }
      }
    }
  }

  /** Turns the squares that the mask names. The same again undoes it. */
  mask(turns: (row: number, column: number) => boolean): void {
    for (const [row, colours] of this.#dark.entries()) {
      for (const [column, dark] of colours.entries()) if (this.#fixed[row]?.[column] === false && turns(row, column)) colours[column] = !dark;
    }
  }

  /** Twice, so that one may be covered: the lowest level of correction, and the mask. */
  writeFormat(mask: number): void {
    const data = (1 << 3) | mask;
    let rest = data;
    for (let i = 0; i < 10; i++) rest = (rest << 1) ^ ((rest >> 9) * 0x537);
    const bits = ((data << 10) | rest) ^ 0x5412;
    for (let i = 0; i < 15; i++) {
      const dark = ((bits >> i) & 1) === 1;
      this.fix(...besideFirstFinder(i), dark);
      if (i < 8) this.fix(8, this.size - 1 - i, dark);
      else this.fix(this.size - 15 + i, 8, dark);
    }
    this.fix(this.size - 8, 8, true);
  }

  squares(): Squares {
    return this.#dark.map((colours) => [...colours]);
  }

  #finder(row: number, column: number): void {
    // With the light border around it.
    this.#square(row, column, 4, (ring) => ring !== 2 && ring !== 4);
  }

  #square(row: number, column: number, reach: number, isDark: (ring: number) => boolean): void {
    for (let down = -reach; down <= reach; down++) {
      for (let right = -reach; right <= reach; right++) this.fix(row + down, column + right, isDark(Math.max(Math.abs(down), Math.abs(right))));
    }
  }
}

/** Down along column 8 and then left along row 8, around the line at 6. */
function besideFirstFinder(bit: number): readonly [row: number, column: number] {
  if (bit < 6) return [bit, 8];
  if (bit < 8) return [bit + 1, 8];
  return [8, bit === 8 ? 7 : 14 - bit];
}
