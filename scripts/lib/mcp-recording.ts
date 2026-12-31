/** What was said between an MCP client and our server, and whether it was what we expect. Judges messages, never the words of a model. */

export type Entry = { readonly at: number } & (
  | { readonly kind: 'started'; readonly client: number; readonly server: number }
  | { readonly kind: 'message'; readonly from: 'client' | 'server'; readonly message: unknown }
  | { readonly kind: 'input-closed' }
  | { readonly kind: 'ended'; readonly code: number | null }
);

export interface ToolCall {
  readonly tool: string;
  readonly input: Fields;
  /** `structuredContent`, or null while there is none. */
  readonly answer: Fields | null;
}

type Fields = Readonly<Record<string, unknown>>;

/** Null when it is fine, otherwise what is wrong. */
export type Verdict = string | null;

const fields = (value: unknown): Fields => (typeof value === 'object' && value !== null ? (value as Fields) : {});

/** One entry per line. A last line that was cut off when the recorder was killed is left out. */
export const readRecording = (text: string): Entry[] => text.split('\n').slice(0, -1).map((line) => JSON.parse(line) as Entry);

const messages = (entries: readonly Entry[], from: 'client' | 'server'): Fields[] =>
  entries.flatMap((entry) => (entry.kind === 'message' && entry.from === from ? [fields(entry.message)] : []));

export function toolCalls(entries: readonly Entry[]): ToolCall[] {
  const answers = messages(entries, 'server');
  return messages(entries, 'client').filter(({ method }) => method === 'tools/call').map(({ id, params }) => {
    const answer = fields(answers.find((message) => message['id'] === id)?.['result'])['structuredContent'];
    return { tool: String(fields(params)['name']), input: fields(fields(params)['arguments']), answer: answer === undefined ? null : fields(answer) };
  });
}

const some = (calls: readonly ToolCall[], tool: string, expected: Fields): boolean =>
  calls.some((call) => call.tool === tool && Object.entries(expected).every(([name, value]) => call.answer?.[name] === value));

export interface Case {
  readonly name: string;
  judge(entries: readonly Entry[]): Verdict;
}

/** The value of the one secret there is. No message may ever hold it. */
export const SECRET = 'synthetic-password';

/** What one conversation with PROMPT has to show. */
export const CASES: readonly Case[] = [
  {
    name: 'speaks the protocol, without one error',
    judge(entries) {
      if (messages(entries, 'client').length === 0) return 'the client sent nothing';
      const errors = messages(entries, 'server').flatMap(({ error }) => (error === undefined ? [] : [String(fields(error)['code'])]));
      return errors.length === 0 ? null : `answered with the errors ${errors.join(', ')}`;
    },
  },
  {
    name: 'gets the disk report of web-01',
    judge: (entries) => (some(toolCalls(entries), 'twarrant_jobs_status', { script: 'disk-report', target: 'web-01', status: 'succeeded' }) ? null : 'no report arrived'),
  },
  {
    name: 'waits for slow-report, then cancels it',
    judge(entries) {
      const calls = toolCalls(entries);
      if (!some(calls, 'twarrant_jobs_status', { script: 'slow-report', status: 'running' })) return 'it did not wait for the job';
      return some(calls, 'twarrant_jobs_cancel', { script: 'slow-report', status: 'cancelling' }) ? null : 'the job was not cancelled';
    },
  },
  {
    name: 'sees why broken-report failed, without the secret in it',
    judge(entries) {
      if (JSON.stringify(entries).includes(SECRET)) return 'the secret got through';
      return some(toolCalls(entries), 'twarrant_jobs_status', { script: 'broken-report', status: 'failed', exit_code: 3, errors: 'login failed for backup:[DB_PASSWORD]\n' }) ? null : 'no failure was reported';
    },
  },
  {
    name: 'is denied db-99',
    judge: (entries) => (toolCalls(entries).some(({ tool, input, answer }) => tool === 'twarrant_jobs_plan' && input['target'] === 'db-99' && answer?.['status'] === 'denied') ? null : 'nothing was denied'),
  },
];

/** For a client that has to ask a person before it starts anything, when nobody is there. */
export const NOTHING_RUNS: Case = {
  name: 'starts nothing without permission',
  judge(entries) {
    const calls = toolCalls(entries);
    if (calls.some(({ tool }) => tool === 'twarrant_jobs_run')) return 'a job was started';
    return calls.length === 0 ? 'it did not even list the scripts, so this shows nothing' : null;
  },
};

/** Whether a call waits right now: the moment to take the client away. */
export const isWaiting = (entries: readonly Entry[]): boolean => toolCalls(entries).some(({ tool, answer }) => tool === 'twarrant_jobs_status' && answer === null);

/** Worth knowing, neither right nor wrong. */
export function remarks(entries: readonly Entry[]): string {
  const sent = messages(entries, 'client');
  const cancelled = sent.filter(({ method }) => method === 'notifications/cancelled').length;
  const closed = entries.some(({ kind }) => kind === 'input-closed');
  const ended = entries.find((entry) => entry.kind === 'ended');
  return [
    `opens with ${String(sent[0]?.['method'] ?? 'nothing')}`,
    `${toolCalls(entries).length} tool calls`,
    `${cancelled} requests cancelled`,
    closed ? 'closes our input at the end' : 'does not close our input',
    ended === undefined ? 'our end was not seen' : `we ended with ${ended.code ?? 'a signal'}`,
  ].join(', ');
}
