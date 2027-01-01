import type { TestServer } from '../test-servers.ts';

/** One thing that has to be true of a script in `library/`, on each system. All cases of a script share one server, one after another. */
export interface Case {
  readonly name: string;
  check(server: TestServer): Promise<void>;
}
