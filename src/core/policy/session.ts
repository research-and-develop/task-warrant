import { type End, isRunning } from './end.ts';

export interface OpenSession {
  readonly state: 'open';
  readonly end: End;
}

/** The operator's permission for agents to work now. It says nothing about the vault. */
export type Session = { readonly state: 'locked' } | OpenSession;

export const isOpen = (session: Session, now: number): session is OpenSession => session.state === 'open' && isRunning(session.end, now);
