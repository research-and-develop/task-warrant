/** How the run of a script ended. Whoever runs one says this, and nothing of a secret is in it. */
export type ScriptRun =
  | { readonly ended: 'not_started'; readonly why: NotStarted }
  | {
      readonly ended: 'by_itself' | 'stopped' | 'timed_out' | 'too_much_output';
      /** Null when it was ended from outside. */
      readonly exitCode: number | null;
      readonly output: string;
      readonly errors: string;
      /** False: something that it started may still run. */
      readonly isAllGone: boolean;
      /** False: what it wrote may still lie in its folder. */
      readonly isRemoved: boolean;
    };

/** `no_login`: it wants to log in, and there is no way into this target. `copy_damaged`: ours isn't the one that was trusted any more. `no_stop`: this computer doesn't let us end everything that it starts. */
export type NotStarted = 'copy_damaged' | 'no_secret' | 'no_login' | 'no_program' | 'no_folder' | 'no_stop';
