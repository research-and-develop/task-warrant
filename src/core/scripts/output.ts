/** What of the output of a script is passed on. Call it only once the secrets are hidden: a cut could leave half of one. */

/** The beginning and the end, and between them how much is missing. */
export function shortened(text: string, most: number): string {
  if (text.length <= most) return text;
  const half = Math.floor(most / 2);
  // No character is cut in two.
  const first = text.slice(0, half).replace(/[\ud800-\udbff]$/, '');
  const last = text.slice(-half).replace(/^[\udc00-\udfff]/, '');
  return `${first}\n[... ${text.length - first.length - last.length} characters left out ...]\n${last}`;
}
