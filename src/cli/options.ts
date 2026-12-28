import { isFullPath } from '../local/index.ts';

type Options = Readonly<Record<string, unknown>>;

/** The command line is wrong. Nothing was done, and the exit code says so. */
export class UsageProblem extends Error {}

/** For every command that needs the service or its keys. */
export const dataOption = { data: { type: 'string' } } as const;

/** The text of an option, or undefined when it isn't there. An empty one is a mistake, such as a variable that isn't set. */
export function textOption(options: Options, name: string): string | undefined {
  const value = options[name];
  if (value === '') throw new UsageProblem(`--${name} is empty`);
  return typeof value === 'string' ? value : undefined;
}

/** A full path, because an agent's client starts our program in any folder. Undefined: the usual one. */
export function dataFolder(options: Options): string | undefined {
  const folder = textOption(options, 'data');
  if (folder !== undefined && !isFullPath(folder)) throw new UsageProblem('--data must be a full path');
  return folder;
}
