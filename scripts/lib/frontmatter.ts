/** `key: value` and `key: [a, b]` lines at the top of a document, or null without them (docs/wiki-conventions.md). */
export function frontmatter(text: string): Map<string, string | string[]> | null {
  const block = /^---\n([\s\S]*?)\n---\n/.exec(text)?.[1];
  if (block === undefined) return null;
  return new Map(
    block.split('\n').map((line) => {
      const [, key = line, value = ''] = /^([a-z]+): (.*)$/.exec(line) ?? [];
      const list = /^\[(.*)\]$/.exec(value)?.[1];
      return [key, list === undefined ? value : list.split(',').map((item) => item.trim()).filter((item) => item !== '')];
    }),
  );
}
