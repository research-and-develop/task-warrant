/** What the runner needs of the process that uses it. */
export interface Host {
  readonly platform: string;
  readonly pid: number;
  /** The full path of Node. */
  readonly execPath: string;
  readonly env: Readonly<Record<string, string | undefined>>;
  kill(pid: number, signal: 'SIGKILL' | 0): boolean;
}

/** One program with one file, and all that it gets. */
export interface Start {
  readonly program: string;
  readonly file: string;
  readonly folder: string;
  readonly env: Readonly<Record<string, string>>;
  /** A folder that the program isn't told of. */
  readonly control: string;
  /** A file that needs the attribute "system" on Windows, or null. */
  readonly marked: string | null;
}
