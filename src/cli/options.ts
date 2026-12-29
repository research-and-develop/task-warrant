import { MAX_MINUTES } from '../core/operator/desk.ts';
import { isUtcTime } from '../kit/time/index.ts';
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

/** True when an option without a value is given. */
export const flag = (options: Options, name: string): boolean => options[name] === true;

/** A whole number, written with digits only. */
export function numberOption(options: Options, name: string, { min, max }: { readonly min: number; readonly max: number }): number | undefined {
  const text = textOption(options, name);
  if (text === undefined) return undefined;
  const value = /^\d{1,9}$/.test(text) ? Number(text) : Number.NaN;
  if (!(value >= min && value <= max)) throw new UsageProblem(`--${name} must be a whole number from ${min} to ${max}`);
  return value;
}

/** Milliseconds since 1970, from a day or from a time as this program prints it. */
export function timeOption(options: Options, name: string): number | undefined {
  const text = textOption(options, name);
  if (text === undefined) return undefined;
  const full = text.length === 10 ? `${text}T00:00:00.000Z` : text;
  if (!isUtcTime(full)) throw new UsageProblem(`--${name} must be a day such as 2026-12-29, or a time such as 2026-12-29T14:30:00.000Z, both in UTC`);
  return Date.parse(full);
}

const MINUTES = { m: 1, h: 60, d: 24 * 60 } as const;

/** How long, in minutes, or null for `never`. That has to be written out. */
export function durationOption(options: Options, name: string): number | null | undefined {
  const text = textOption(options, name);
  if (text === undefined) return undefined;
  if (text === 'never') return null;
  const [, count = '', unit = ''] = /^(\d{1,7})([mhd])$/.exec(text) ?? [];
  const minutes = unit === 'm' || unit === 'h' || unit === 'd' ? Number(count) * MINUTES[unit] : 0;
  if (!(minutes >= 1 && minutes <= MAX_MINUTES)) throw new UsageProblem(`--${name} must be a time such as 30m, 8h or 90d, at most ten years, or "never"`);
  return minutes;
}
