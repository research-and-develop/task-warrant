import type { JsonSchema, UnknownRecord } from '../../kit/schema/index.ts';

/**
 * What a client may believe about a tool, so it can decide when to ask a person.
 * A hint that isn't given means the worst: it changes and destroys something, and
 * reaches things nobody listed.
 */
export interface ToolAnnotations {
  readonly readOnlyHint?: boolean;
  readonly destructiveHint?: boolean;
  readonly openWorldHint?: boolean;
}

export interface Tool {
  readonly name: string;
  readonly title: string;
  readonly description: string;
  readonly inputSchema: JsonSchema;
  readonly annotations: ToolAnnotations;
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
