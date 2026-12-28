import { type End, isRunning } from './end.ts';

/** The operator's permission for agents to work now. It says nothing about the vault. */
export type Session = { readonly state: 'locked' } | { readonly state: 'open'; readonly end: End };

export const isOpen = (session: Session, now: number): boolean => session.state === 'open' && isRunning(session.end, now);
