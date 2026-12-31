/** The only place that asks a person something. A command that has nobody in front of it gets no terminal, and asks nothing. */
import { terminalSafe } from '../kit/text/index.ts';
import { systemClock } from './clock.ts';
import { TypedLine } from './typed-line.ts';
import { wrapped } from './wrapped.ts';

export interface Terminal {
  readonly rows: number;
  readonly columns: number;
  say(line: string): void;
  /** In one piece, however long it is: a break would be copied too. */
  exactly(line: string): void;
  /** What was typed, or null when somebody wants to stop. Anything typed before the question is dropped. Hidden is a `*` for each character. */
  ask(question: string, how?: 'hidden'): Promise<string | null>;
  /** Whether more came after the last answer, as when several lines are pasted. Waits a moment for it. */
  hadMore(): Promise<boolean>;
  /** Somebody wants out while nothing is asked: Ctrl+C, or the system ends this program. During a question that is its answer. */
  readonly interrupted: Promise<void>;
  /** Shows a picture, black on white in every theme: phones can't read all codes the other way round. The text is for its right side. */
  draw(picture: readonly string[], beside?: readonly string[]): void;
  /** Another screen, empty each time, for what must not stay in the text that can be scrolled back to. */
  aside(): void;
  back(): void;
  /** Gives the terminal back as it was. Always. */
  close(): void;
}

type Host = Pick<NodeJS.Process, 'stdin' | 'stdout' | 'stderr' | 'on' | 'off'>;

/** Handled here, or the terminal would keep the second screen with the secret on it. Ctrl+Break is the last one. */
const SIGNALS = ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGBREAK'] as const;

/** Longer rows are hard to read, however wide the window is. */
const MAX_WIDTH = 100;

const ASIDE = '\u{1b}[?1049h\u{1b}[2J\u{1b}[H';
/** A terminal may hand over what is pasted in parts. */
const PASTE_MS = 100;
const CTRL_C = '\u{3}';
const BACK = '\u{1b}[?1049l';
/** Of the 256 colours, because a theme may change the first sixteen. */
const BLACK_ON_WHITE = '\u{1b}[38;5;16;48;5;231m';
const PLAIN = '\u{1b}[0m';

/** Null unless all three are a terminal: secrets are shown here, and `> file` would keep them. */
export const openTerminal = (host: Host): Terminal | null => (host.stdin.isTTY && host.stdout.isTTY && host.stderr.isTTY ? new HostTerminal(host) : null);

class HostTerminal implements Terminal {
  readonly #host: Host;
  readonly #decoder = new TextDecoder();
  #question: { readonly onText: (text: string) => void; readonly onEnd: () => void } | null = null;
  #isAside = false;
  #isGone = false;
  #hadMore = false;
  readonly #interrupt = Promise.withResolvers<void>();

  constructor(host: Host) {
    this.#host = host;
    // Before the first question: what is typed in between would be seen, or lost (tried on Linux).
    host.stdin.setRawMode(true);
    host.stdin.on('data', this.#receive).on('end', this.#end).on('error', this.#end);
    for (const signal of SIGNALS) host.on(signal, this.#end);
  }

  get interrupted(): Promise<void> {
    return this.#interrupt.promise;
  }

  get rows(): number {
    return this.#host.stdout.rows;
  }

  get columns(): number {
    return this.#host.stdout.columns;
  }

  say(line: string): void {
    for (const row of wrapped(terminalSafe(line), Math.min(this.columns || 80, MAX_WIDTH))) this.#write(`${row}\n`);
  }

  exactly(line: string): void {
    this.#write(`${terminalSafe(line)}\n`);
  }

  async hadMore(): Promise<boolean> {
    await new Promise<void>((resolve) => void systemClock.after(PASTE_MS, resolve));
    return this.#hadMore;
  }

  ask(question: string, how?: 'hidden'): Promise<string | null> {
    this.#hadMore = false;
    if (this.#isGone) return Promise.resolve(null);
    const { promise, resolve } = Promise.withResolvers<string | null>();
    const line = new TypedLine();
    const finish = (answer: string | null) => {
      this.#question = null;
      this.#write('\n');
      resolve(answer);
    };
    let shown = '';
    const show = (text: string) => {
      this.#echo(shown, text);
      shown = text;
    };
    // Not into the next row, from where no backspace leads back.
    const room = Math.max((this.columns || 80) - question.length - 1, 0);
    this.#question = {
      onEnd: () => {
        finish(null);
      },
      onText: (text) => {
        const typed = line.push(text);
        show(how === 'hidden' ? '*'.repeat(Math.min(line.length, room)) : line.text);
        if (typed === 'more') return;
        // How long a password is, should not stay in what can be scrolled back to, or copied.
        if (how === 'hidden') show('');
        this.#hadMore = line.hasMore;
        finish(typed === 'done' ? line.text : null);
      },
    };
    this.#write(terminalSafe(question));
    return promise;
  }

  draw(picture: readonly string[], beside: readonly string[] = []): void {
    for (const [at, row] of picture.entries()) this.#write(`${BLACK_ON_WHITE}${terminalSafe(row)}${PLAIN}${beside[at] ? `  ${terminalSafe(beside[at])}` : ''}\n`);
  }

  aside(): void {
    this.#isAside = true;
    this.#write(ASIDE);
  }

  back(): void {
    if (this.#isAside) this.#write(BACK);
    this.#isAside = false;
  }

  close(): void {
    this.back();
    this.#isGone = true;
    const { stdin } = this.#host;
    for (const signal of SIGNALS) this.#host.off(signal, this.#end);
    stdin.off('data', this.#receive).off('end', this.#end).off('error', this.#end);
    stdin.setRawMode(false);
    stdin.pause();
  }

  /** Only what changed: a question may be longer than a row, so it can't be written again. */
  #echo(before: string, now: string): void {
    const kept = now.startsWith(before) ? before : '';
    this.#write(`${'\b \b'.repeat(before.length - kept.length)}${terminalSafe(now.slice(kept.length))}`);
  }

  #write(text: string): void {
    this.#host.stdout.write(text);
  }

  readonly #receive = (bytes: Uint8Array): void => {
    // Always decoded, and dropped when nobody asked: a character may come in two parts.
    const text = this.#decoder.decode(bytes, { stream: true });
    if (this.#question !== null) this.#question.onText(text);
    else if (text.includes(CTRL_C)) this.#end();
    // The second half of an end of line is nothing by itself.
    else if (text !== '\n') this.#hadMore = true;
  };

  readonly #end = (): void => {
    this.#isGone = true;
    if (this.#question === null) this.#interrupt.resolve();
    else this.#question.onEnd();
  };
}
