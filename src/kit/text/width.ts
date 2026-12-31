/** East Asian letters and emoji take two columns of a terminal. */
const WIDE = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Emoji_Presentation}\u{3000}-\u{303f}\u{ff01}-\u{ff60}\u{ffe0}-\u{ffe6}]/u;

/** How many columns it takes at most. Rather too many: then a row is short, and never broken by the terminal itself. */
export function widthOf(text: string): number {
  let width = 0;
  for (const char of text) width += WIDE.test(char) ? 2 : char.length;
  return width;
}

/** Pieces that fit into so many columns. No character is cut in two. */
export function piecesOf(text: string, columns: number): readonly string[] {
  const pieces: string[] = [];
  let [piece, width] = ['', 0];
  for (const char of text) {
    const more = widthOf(char);
    if (width + more > columns && piece !== '') {
      pieces.push(piece);
      [piece, width] = ['', 0];
    }
    piece += char;
    width += more;
  }
  return [...pieces, piece];
}
