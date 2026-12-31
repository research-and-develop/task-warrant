/**
 * On Linux a group holds a program and what it starts, but each of those can leave
 * it. What they can't leave without effort is their environment. So everything carries a
 * mark there, and a guard beside the script ends all that has it: when it is told to, and
 * when the service is gone, because then its input ends too.
 */
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';

import type { Host, Start } from './host.ts';
import type { Running } from './running.ts';
import { within } from './within.ts';

/**
 * Proves first that it can find a mark. Its input is the group of the script, and then nothing until it ends.
 * It looks until there is twice nothing, because a new process may begin while it looks. Last, it
 * looks for one of ours whose environment Linux shows to nobody, such as ssh-agent: that may be of
 * this script or of the operator, so it is told (3) and not ended. One that is just starting or ending looks
 * the same for a moment. After the name of a process, the first field is its state, and the 20th when it began.
 */
const GUARD = `
TWARRANT_RUN="$1-check" sh -c 'grep -qszxF "TWARRANT_RUN=$TWARRANT_RUN" "/proc/$$/environ"' || exit 1
user="$(id -u)" || exit 1
began() { began=0; { read -r line < "$1/stat"; } 2>/dev/null || return 1; set -- \${line##*) }; state="$1"; began="\${20}"; }
hides() {
  [ -r "$1/environ" ] && return 1
  began "$1" && [ "$began" -ge "$since" ] && [ "$state" != Z ] && [ "$state" != X ] || return 1
  while read -r key value _; do
    if [ "$key" = Uid: ]; then [ "$value" = "$user" ]; return; fi
  done 2>/dev/null < "$1/status"
  return 1
}
began /proc/self || exit 1
since="$began"
echo ready
read -r group
while read -r _; do :; done
[ -n "$group" ] && kill -9 "-$group" 2>/dev/null
clean=0; round=0
while [ "$clean" -lt 2 ] && [ "$round" -lt 200 ]; do
  round=$((round + 1))
  found="$(grep -lszxF "TWARRANT_RUN=$1" /proc/[0-9]*/environ)"
  if [ -z "$found" ]; then clean=$((clean + 1)); continue; fi
  clean=0
  for one in $found; do one="\${one#/proc/}"; kill -9 "\${one%/environ}" 2>/dev/null; done
done
[ "$clean" -ge 2 ] || exit 2
for one in /proc/[0-9]*; do
  if hides "$one"; then sleep 0.1; hides "$one" && exit 3; fi
done
exit 0
`;
const GUARD_MS = 4_000;

/** Null: there is no guard, or somebody stopped it meanwhile. */
export async function startOnLinux({ program, file, folder, env }: Start, host: Host, signal: AbortSignal): Promise<Running | null> {
  const mark = randomBytes(16).toString('hex');
  // First the guard: if the service ended in between, nobody would stop the script.
  const guard = spawn('/bin/sh', ['-c', GUARD, 'guard', mark], { cwd: '/', detached: true, stdio: ['pipe', 'pipe', 'ignore'], env: { PATH: '/usr/bin:/bin' } });
  const gone = new Promise<boolean>((resolve) => {
    guard.once('error', () => {
      resolve(false);
    });
    guard.once('exit', (code) => {
      resolve(code === 0);
    });
  });
  guard.stdin.on('error', () => {});
  const said = Promise.race([once(guard.stdout, 'data').then(() => true, () => false), gone.then(() => false)]);
  if ((await within(said, GUARD_MS)) !== true || signal.aborted) {
    guard.kill('SIGKILL');
    return null;
  }
  const child = spawn(program, [file], { cwd: folder, detached: true, stdio: ['ignore', 'pipe', 'pipe'], env: { ...env, TWARRANT_RUN: mark } });
  // If the service ends now, the guard ends the whole group too, whatever is left in the environment.
  if (child.pid !== undefined) guard.stdin.write(`${child.pid}\n`);
  let isStarted = false;
  child.once('spawn', () => {
    isStarted = true;
  });
  const stop = (): void => {
    try {
      // At once, for almost all of them. The guard takes a moment.
      if (child.pid !== undefined) host.kill(-child.pid, 'SIGKILL');
    } catch {
      // The group is empty already.
    }
    guard.stdin.end();
  };
  return {
    child,
    stop,
    async isAllGone() {
      stop();
      return (await within(gone, GUARD_MS)) === true;
    },
    hasBegun: () => isStarted,
  };
}
