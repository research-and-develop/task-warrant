/** Which lines came and which went between two texts, for a person to read. */

export interface Change {
  readonly kind: 'same' | 'gone' | 'new';
  readonly text: string;
}

/** A piece with a change in it, and some lines around. */
export interface Part {
  /** Where it begins, from 1. */
  readonly before: number;
  readonly now: number;
  readonly changes: readonly Change[];
}

/** Two pieces of 3,000 lines. A larger pair is shown as gone and new as a whole: more to read, and never wrong. */
const MOST_PAIRS = 9_000_000;

export function changesBetween(before: string, now: string): readonly Change[] {
  const [old, young] = [before.split('\n'), now.split('\n')];
  let start = 0;
  while (start < old.length && start < young.length && old[start] === young[start]) start++;
  let end = 0;
  while (end < old.length - start && end < young.length - start && old.at(-1 - end) === young.at(-1 - end)) end++;
  const as = (kind: Change['kind']) => (text: string): Change => ({ kind, text });
  const [oldMiddle, youngMiddle] = [old.slice(start, old.length - end), young.slice(start, young.length - end)];
  const middle = oldMiddle.length * youngMiddle.length > MOST_PAIRS ? [...oldMiddle.map(as('gone')), ...youngMiddle.map(as('new'))] : compared(oldMiddle, youngMiddle);
  return [...old.slice(0, start).map(as('same')), ...middle, ...old.slice(old.length - end).map(as('same'))];
}

/** The most lines that both have in the same order, found with one number for each pair. */
function compared(old: readonly string[], young: readonly string[]): readonly Change[] {
  const width = young.length + 1;
  // How many lines two rests have in common: at most 3,000 fit, or one of the texts is that short.
  const common = new Uint32Array((old.length + 1) * width);
  const at = (o: number, y: number): number => common[o * width + y] ?? 0;
  for (let o = old.length - 1; o >= 0; o--) {
    for (let y = young.length - 1; y >= 0; y--) common[o * width + y] = old[o] === young[y] ? at(o + 1, y + 1) + 1 : Math.max(at(o + 1, y), at(o, y + 1));
  }
  const changes: Change[] = [];
  let [o, y] = [0, 0];
  while (o < old.length || y < young.length) {
    const [oldLine, youngLine] = [old[o], young[y]];
    if (oldLine !== undefined && oldLine === youngLine) {
      changes.push({ kind: 'same', text: oldLine });
      o++;
      y++;
    } else if (oldLine !== undefined && (youngLine === undefined || at(o + 1, y) >= at(o, y + 1))) {
      changes.push({ kind: 'gone', text: oldLine });
      o++;
    } else {
      changes.push({ kind: 'new', text: youngLine ?? '' });
      y++;
    }
  }
  return changes;
}

/** Only where something changed, with `around` lines before and after it. */
export function partsOf(changes: readonly Change[], around = 3): readonly Part[] {
  const isNear = new Array<boolean>(changes.length).fill(false);
  for (const [at, { kind }] of changes.entries()) if (kind !== 'same') isNear.fill(true, Math.max(0, at - around), at + around + 1);
  const parts: { before: number; now: number; changes: Change[] }[] = [];
  let [before, now] = [1, 1];
  for (const [at, change] of changes.entries()) {
    if (isNear[at] === true) {
      if (isNear[at - 1] !== true) parts.push({ before, now, changes: [] });
      parts.at(-1)?.changes.push(change);
    }
    if (change.kind !== 'new') before++;
    if (change.kind !== 'gone') now++;
  }
  return parts;
}
