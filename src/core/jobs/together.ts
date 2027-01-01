/**
 * What many servers printed, as one text that an agent can read: each line once, with the servers that
 * printed it. Measured on 2027-01-01: two servers hardly ever print exactly the same, but most of their lines are.
 * Who said something comes from the caller, never from the text.
 */

/** Of all that were asked. `all_but` when that is shorter. */
export type On = 'all' | { readonly all_but: readonly string[] } | readonly string[];

export interface Said {
  readonly on: On;
  readonly text: string;
}

export interface Together {
  readonly said: readonly Said[];
  /** Something is missing here. */
  readonly shortened: boolean;
  /** Of the room, as it is counted here. */
  readonly used: number;
}

/** Of each server. Millions of very short lines would hold up everything else, a lock too. */
const MOST_LINES = 500;
/** The words around each block, and around each name. */
const FRAME = 24;
const NAME_FRAME = 3;
/** The beginning of a line has to be this long to say something. */
const SHORTEST_PIECE = 80;
const CUT = '…';

/** The same pieces of text of the same servers. */
interface Block {
  readonly who: readonly number[];
  readonly on: On;
  readonly pieces: readonly string[];
  readonly shown: string[];
}

export const onOf = (names: readonly string[], all: readonly string[]): On => {
  if (names.length === all.length) return 'all';
  if (names.length <= all.length / 2) return names;
  const these = new Set(names);
  return { all_but: all.filter((name) => !these.has(name)) };
};

/** `room`: for all of it in characters, the names included. What most servers said comes first. */
export function together(texts: ReadonlyMap<string, string>, room: number): Together {
  const all = [...texts.keys()];
  const cut = [...texts.values()].map(piecesOf);
  const blocks = blocksOf(cut.map(({ pieces }) => pieces), all);
  const { left, isAllShown } = share(blocks, all.length, room);
  return {
    said: blocks.filter(({ shown }) => shown.length > 0).map(({ on, shown }) => ({ on, text: shown.join('\n') })),
    shortened: !isAllShown || cut.some(({ isCut }) => isCut),
    used: room - left,
  };
}

/** An indented line belongs to the one above it, such as the advice to a problem. Empty lines mean nothing once the rest is sorted. */
function piecesOf(text: string): { readonly pieces: readonly string[]; readonly isCut: boolean } {
  let end = text.length;
  while (text[end - 1] === '\n') end -= text[end - 2] === '\r' ? 2 : 1;
  const lines = text.slice(0, end).split(/\r?\n/, MOST_LINES + 1);
  const pieces: string[] = [];
  for (const line of lines.slice(0, MOST_LINES)) {
    if (line.trim() === '') continue;
    const above = pieces.at(-1);
    if (above !== undefined && /^\s/.test(line)) pieces[pieces.length - 1] = `${above}\n${line}`;
    else pieces.push(line);
  }
  return { pieces, isCut: lines.length > MOST_LINES };
}

/** A line that a server printed three times is three lines: the second one is the same as the second one of the others. */
function blocksOf(found: readonly (readonly string[])[], all: readonly string[]): readonly Block[] {
  const saidBy = new Map<string, { readonly piece: string; readonly who: number[] }>();
  for (const [index, pieces] of found.entries()) {
    const times = new Map<string, number>();
    for (const piece of pieces) {
      const time = (times.get(piece) ?? 0) + 1;
      times.set(piece, time);
      const key = `${time} ${piece}`;
      const same = saidBy.get(key);
      if (same === undefined) saidBy.set(key, { piece, who: [index] });
      else same.who.push(index);
    }
  }
  const blocks = new Map<string, { readonly who: readonly number[]; readonly pieces: string[] }>();
  for (const { piece, who } of saidBy.values()) {
    const key = who.join();
    const same = blocks.get(key);
    if (same === undefined) blocks.set(key, { who, pieces: [piece] });
    else same.pieces.push(piece);
  }
  return [...blocks.values()]
    .sort((one, other) => other.who.length - one.who.length)
    .map(({ who, pieces }) => ({ who, pieces, shown: [], on: onOf(who.map((index) => all[index] ?? ''), all) }));
}

/**
 * Every server gets the same, and those that said something together pay for it together. What is left goes to
 * those that have more to say. So one that prints a lot takes nothing from the others.
 */
function share(blocks: readonly Block[], servers: number, room: number): { readonly left: number; readonly isAllShown: boolean } {
  let left = room;
  let spent = Infinity;
  let waiting = blocks;
  while (waiting.length > 0) {
    const talking = new Set(waiting.flatMap(({ who }) => who));
    const purse = Array.from({ length: servers }, (_, index) => (talking.has(index) ? left / talking.size : 0));
    if (spent === 0) {
      // No whole piece fits into a share any more. Who said nothing yet gets the beginning of one, if that says something.
      for (const block of waiting) if (block.shown.length === 0) left -= showBeginning(block, purse);
      return { left: left - fill(waiting, left), isAllShown: false };
    }
    spent = waiting.reduce((sum, block) => sum + showMore(block, purse), 0);
    left -= spent;
    waiting = waiting.filter(({ pieces, shown }) => shown.length < pieces.length);
  }
  return { left, isAllShown: true };
}

/** The rest of the room, a piece for each in turn and the cheapest first: to hear some of them is better than none. */
function fill(blocks: readonly Block[], room: number): number {
  let left = room;
  let fitting = blocks;
  while (fitting.length > 0) {
    const next = fitting.map((block) => ({ block, piece: block.pieces[block.shown.length] })).flatMap(({ block, piece }) => (piece === undefined ? [] : [{ block, piece, price: piece.length + 1 + frameOf(block) }])).sort((one, other) => one.price - other.price);
    const shown = next.filter(({ block, piece, price }) => {
      if (price > left) return false;
      block.shown.push(piece);
      left -= price;
      return true;
    });
    fitting = shown.map(({ block }) => block);
  }
  return room - left;
}

function showMore(block: Block, purse: number[]): number {
  let spent = 0;
  for (const piece of block.pieces.slice(block.shown.length)) {
    const price = piece.length + 1 + frameOf(block);
    if (price > inPurses(block, purse)) break;
    pay(block, purse, price);
    block.shown.push(piece);
    spent += price;
  }
  return spent;
}

function showBeginning(block: Block, purse: number[]): number {
  const [piece = ''] = block.pieces;
  const fits = Math.floor(inPurses(block, purse)) - frameOf(block) - CUT.length - 1;
  if (fits < SHORTEST_PIECE) return 0;
  // Not in the middle of a character.
  const beginning = piece.slice(0, fits).replace(/[\ud800-\udbff]$/, '');
  const price = frameOf(block) + fits + CUT.length + 1;
  pay(block, purse, price);
  block.shown.push(`${beginning}${CUT}`);
  return price;
}

/** Only for its first piece. */
const frameOf = ({ on, shown }: Block): number => (shown.length > 0 ? 0 : FRAME + namesIn(on).reduce((sum, name) => sum + name.length + NAME_FRAME, 0));
const namesIn = (on: On): readonly string[] => (on === 'all' ? [] : 'all_but' in on ? on.all_but : on);

const inPurses = ({ who }: Block, purse: readonly number[]): number => who.reduce((sum, index) => sum + (purse[index] ?? 0), 0);

function pay(block: Block, purse: number[], price: number): void {
  const part = price / inPurses(block, purse);
  for (const index of block.who) purse[index] = (purse[index] ?? 0) * (1 - part);
}
