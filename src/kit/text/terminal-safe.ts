/**
 * Makes untrusted text safe to print on a terminal.
 *
 * Escape sequences can recolour, overwrite or hide what an operator is about to
 * approve, and bidirectional controls can reorder it. Every control, format,
 * line-separator and lone surrogate character is shown as `\u{…}` instead, and so is
 * whatever a person can't see or takes for a usual space.
 * The result is for reading, not for parsing back: a literal `\u{1b}` in the
 * input looks the same.
 */
const UNSAFE = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\p{Cs}\p{Default_Ignorable_Code_Point}\u{2800}]|(?! )\p{Zs}/gu;

export function terminalSafe(text: string): string {
  return text.replace(UNSAFE, (char) => `\\u{${(char.codePointAt(0) ?? 0).toString(16)}}`);
}
