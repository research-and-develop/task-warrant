import type { Header } from '../scripts/header.ts';
import { type End, isRunning } from './end.ts';

/** A grant for one client in one environment, until its end. */
export interface Warrant {
  readonly id: string;
  readonly client: string;
  readonly environment: string;
  readonly end: End;
  readonly allows: readonly Allowance[];
}

/**
 * Which scripts on which targets. Each stands alone: a request is never covered by two together. It is
 * compared with what is trusted at each call, so a new version of a script counts at once.
 */
export interface Allowance {
  /** `all`: every script that is trusted, also one that is trusted later. */
  readonly scripts: 'all' | readonly string[];
  /** False: only those that say that they only read. */
  readonly mayChange: boolean;
  /** `all`: every server that there is, also one that is added later. */
  readonly targets: 'all' | readonly string[];
}

/** What an unlock opens, the same for every agent that it is for. */
export type Choice = Allowance;

export interface Grant {
  readonly warrant: Warrant;
  readonly allowance: Allowance;
}

/** Everything one client may do in one environment right now. */
export const currentGrants = (warrants: readonly Warrant[], client: string, environment: string, now: number): readonly Grant[] =>
  warrants
    .filter((warrant) => warrant.client === client && warrant.environment === environment && isRunning(warrant.end, now))
    .flatMap((warrant) => warrant.allows.map((allowance) => ({ warrant, allowance })));

export const coversName = ({ scripts }: Allowance, name: string): boolean => scripts === 'all' || scripts.some((one) => one === name);

export const coversTarget = ({ targets }: Allowance, name: string): boolean => targets === 'all' || targets.some((one) => one === name);

export const coversChange = ({ mayChange }: Allowance, { changes }: Pick<Header, 'changes'>): boolean => changes === null || mayChange === true;

export const coversScript = (allowance: Allowance, header: Header): boolean => coversName(allowance, header.name) && coversChange(allowance, header);
