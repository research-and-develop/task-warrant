/** How the commands reach the service. */
import type { Connect, NotConnected } from '../link/index.ts';
import { connect, findFolder, OPERATOR } from '../local/index.ts';

/** Looks for the folder every time, because it may be made while an agent already runs. */
export const connectAs = (identity: string, data: string | undefined, limitMs?: number): Connect => (events) => connect(findFolder(data), identity, events, limitMs);

export const connectAsOperator = (data: string | undefined, limitMs?: number): Connect => connectAs(OPERATOR, data, limitMs);

export const WHY: Readonly<Record<NotConnected, string>> = {
  not_running: 'the service is not running',
  // Its first start makes the operator's key, so without one there never was a service here.
  not_accepted: 'no service that belongs to this folder answers. Was twarrantd started with the same --data?',
  no_answer: 'there is a service, but it gave no answer: it may be too busy or suspended, and its jobs may go on',
};
