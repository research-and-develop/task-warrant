import { widthOf } from '../kit/text/index.ts';

/** One line as rows of a window, broken between words. Later rows begin below the text, not below its label. */
export function wrapped(line: string, width: number): readonly string[] {
  if (widthOf(line) <= width) return [line];
  const label = /^(?:\S+ )*\S* {2,}/.exec(line)?.[0].length ?? 0;
  const indent = ' '.repeat(label * 2 > width ? 0 : label);
  const rows: string[] = [];
  let row = '';
  for (const word of line.slice(indent.length).split(' ')) {
    const longer = row === '' ? word : `${row} ${word}`;
    if (row === '' || indent.length + widthOf(longer) <= width) row = longer;
    else {
      rows.push(row);
      row = word;
    }
  }
  return [...rows, row].map((text, at) => (at === 0 ? line.slice(0, indent.length) : indent) + text.trimEnd());
}
