/** A script for a person to read: its lines, or only those that changed, and what it may do. */
import type { Argument } from '../core/scripts/header.ts';
import type { Problem } from '../core/scripts/script.ts';
import { whatChanged } from '../core/scripts/what-changed.ts';
import { type Change, changesBetween, partsOf } from '../kit/diff/index.ts';
import { piecesOf, terminalSafe } from '../kit/text/index.ts';
import { counted } from './count-text.ts';
import type { Reviewed } from './reviewed.ts';
import { localTime } from './time-text.ts';

/** Its lines first and what it may do last, because that is where the question stands. */
export function scriptRows(it: Reviewed, width: number): readonly string[] {
  const { script, before } = it;
  const files = [{ path: null, text: script.text }, ...script.files];
  const rows = files.flatMap(({ path, text }) => {
    const old = before === null ? null : path === null ? before.text : (before.files.find((file) => file.path === path)?.text ?? null);
    const title = path === null ? [] : ['', `File ${path}${before !== null && old === null ? ' (NEW)' : ''}`, ''];
    return [...title, ...(old === null ? whole(text, width) : changed(old, text, width))];
  });
  const gone = before?.files.filter(({ path }) => !script.files.some((file) => file.path === path)) ?? [];
  return [...rows, ...gone.flatMap(({ path }) => ['', `File ${path} is GONE`]), '', ...factRows(it)];
}

function titleOf({ state, checksum, was }: Reviewed): string {
  if (state === 'unreadable') return `${checksum === was?.checksum ? 'the version that you trusted' : 'NOT THE VERSION THAT YOU TRUSTED'}. Our copy of that is gone, so all of it is shown`;
  return state === 'trusted' ? 'trusted' : state.toUpperCase();
}

/** What matters most stands last. Only these few rows are certain to be seen. */
function factRows(it: Reviewed): readonly string[] {
  const { script: { header }, before, place, modified } = it;
  const more = before === null ? null : whatChanged(before.header, header);
  const row = (label: string, text: string): string => `${label.padEnd(15)}${text}`;
  const mark = (isMore: boolean | undefined, text: string): string => (isMore === true ? `${text} (NEW)` : text);
  const list = (label: string, texts: readonly string[]): readonly string[] => texts.map((text, at) => row(at === 0 ? label : '', text));
  return [
    row('File', place),
    row('Last changed', localTime(modified.toISOString())),
    ...list('Agents choose', header.args.map((argument) => mark(more?.args.includes(argument), argumentText(argument)))),
    row('Time', mark(more?.isLonger, `at most ${counted(header.minutes, 'minute')}`)),
    row('Script', `${header.name}, ${titleOf(it)}`),
    row('For', header.about),
    ...(header.login === null ? [] : [row('Logs in', mark(more?.login, 'to the server, over SSH. It may do there what that user may'))]),
    ...list('Gets secrets', header.secrets.length === 0 ? ['none'] : header.secrets.map((name) => mark(more?.secrets.includes(name), name))),
    row('Changes', header.changes === null ? 'nothing, it says' : mark(more !== null && more.changes !== null, `YES: ${header.changes}`)),
  ];
}

export function argumentText(argument: Argument): string {
  switch (argument.kind) {
    case 'number':
      return `${argument.name}, a number from ${argument.min} to ${argument.max}`;
    case 'one-of':
      return `${argument.name}, one of ${argument.words.join(', ')}`;
    case 'name':
      return `${argument.name}, a name`;
  }
}

export const problemText = ({ path, line, expected }: Problem): string => `${path === null ? '' : `${path}: `}${line === null ? '' : `line ${line}: `}expected ${expected}`;

/** For whoever has written none yet, or one that doesn't count. */
export function beginningOf(place: string | undefined): readonly string[] {
  const [program, mark] = place !== undefined && /\.[cm]?js$/i.test(place) ? ['node', '//'] : place?.toLowerCase().endsWith('.py') === true ? ['python3', '#'] : ['bash', '#'];
  return ['A script begins like this:', '', `  #!/usr/bin/env ${program}`, `  ${mark} twarrant: disk-report`, `  ${mark} about: Which disks are nearly full`, `  ${mark} changes: nothing`];
}

interface Line {
  readonly sign: string;
  readonly number: number;
  readonly text: string;
}

const whole = (text: string, width: number): readonly string[] => rowsOf((text.endsWith('\n') ? text.slice(0, -1) : text).split('\n').map((line, at) => ({ sign: ' ', number: at + 1, text: line })), width);

function changed(before: string, now: string, width: number): readonly string[] {
  if (before === now) return ['  (unchanged)'];
  // Without the empty line after the last line end, unless that is what changed.
  const both = before.endsWith('\n') && now.endsWith('\n') ? [before.slice(0, -1), now.slice(0, -1)] as const : [before, now] as const;
  return partsOf(changesBetween(...both)).flatMap((part, at) => {
    let [old, young] = [part.before, part.now];
    const lines = part.changes.map(({ kind, text }) => {
      const line = { sign: SIGN[kind], number: kind === 'gone' ? old : young, text };
      if (kind !== 'new') old++;
      if (kind !== 'gone') young++;
      return line;
    });
    return at === 0 ? rowsOf(lines, width) : ['  ...', ...rowsOf(lines, width)];
  });
}

const SIGN: Readonly<Record<Change['kind'], string>> = { same: ' ', gone: '-', new: '+' };

const NUMBER_WIDTH = 5;
/** More of them in a row become one line, or they could push out what stands before them. */
const EMPTY_SHOWN = 3;

function rowsOf(lines: readonly Line[], width: number): readonly string[] {
  const rows: string[] = [];
  for (let at = 0; at < lines.length;) {
    const { sign = ' ', number = 0, text = '' } = lines[at] ?? {};
    let end = at + 1;
    if (text === '') while (lines[end]?.text === '' && lines[end]?.sign === sign) end++;
    if (end - at > EMPTY_SHOWN) rows.push(`${sign} ${String(number).padStart(NUMBER_WIDTH)}  (${end - at} empty lines)`);
    else for (const line of lines.slice(at, end)) rows.push(...codeRows(line, width));
    at = end;
  }
  return rows;
}

/** Broken where the window ends, never cut, and `>` marks what goes on. Tabs and spaces at the end can be seen, because they can matter. */
function codeRows({ sign, number, text }: Line, width: number): readonly string[] {
  let end = text.length;
  while (text[end - 1] === ' ') end--;
  const seen = terminalSafe(`${text.slice(0, end)}${'·'.repeat(text.length - end)}`.replaceAll('\t', '→   '));
  return piecesOf(seen, Math.max(20, width - NUMBER_WIDTH - 4)).map((piece, at) => `${sign} ${(at === 0 ? String(number) : '>').padStart(NUMBER_WIDTH)}  ${piece}`.trimEnd());
}
