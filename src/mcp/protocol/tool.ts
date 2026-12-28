import type { JsonSchema, UnknownRecord } from '../../kit/schema/index.ts';

export interface Tool {
  readonly name: string;
  readonly title: string;
  readonly description: string;
  readonly inputSchema: JsonSchema;
  /**
   * Checks its arguments itself. A refusal is an answer, never an exception. When
   * `signal` aborts, nobody waits for the answer any more: return soon.
   */
  call(args: UnknownRecord, signal: AbortSignal): Promise<ToolAnswer>;
}

export interface ToolAnswer {
  readonly answer: object;
  /** Something the agent can correct in its next call. */
  readonly isError: boolean;
}

/** Clients of either revision read `structuredContent` or, if they don't know it, the same as text. */
export const toolResult = ({ answer, isError }: ToolAnswer): object => ({
  content: [{ type: 'text', text: JSON.stringify(answer) }],
  structuredContent: answer,
  ...(isError ? { isError } : {}),
});

export const TOO_MANY_CALLS: object = {
  content: [{ type: 'text', text: 'Too many calls. Nothing was done. Wait a few seconds, then make this call again.' }],
  isError: true,
};
