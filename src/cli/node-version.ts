/** The oldest Node major that can run TaskWarrant: `engines` in package.json (test: tests/unit/cli/node-version.test.ts). */
export const MIN_NODE_MAJOR = 26;

/** One line for a person on a Node that is too old, or null when it is new enough. */
export function oldNodeLine(version: string): string | null {
  if (Number.parseInt(version, 10) >= MIN_NODE_MAJOR) return null;
  return `twarrant needs Node ${MIN_NODE_MAJOR} or later, but this is Node ${version}.`;
}
