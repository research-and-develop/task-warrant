/** Servers of several Linux systems that are thrown away: containers in which the system really starts, with its own sshd and a user for us. */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';

import { newUserBlock } from '../../src/cli/server-login.ts';
import type { ArgumentValues } from '../../src/core/scripts/arguments.ts';
import type { ScriptRun } from '../../src/core/scripts/ended.ts';
import type { Login } from '../../src/core/servers/login.ts';
import { RUN_LIMITS, runScript } from '../../src/runner/index.ts';
import { findScripts } from '../../src/script-files/index.ts';
import { keyOf, lineOf, newKey } from '../../src/ssh/index.ts';

const SYSTEMD = 'CMD ["/bin/sh", "-c", "mount -o remount,rw /sys/fs/cgroup; exec /sbin/init"]';
const apt = (image: string): string => `FROM ${image}\nRUN apt-get update -q && DEBIAN_FRONTEND=noninteractive apt-get install -qy systemd systemd-sysv openssh-server sudo cron iproute2\n${SYSTEMD}`;
const dnf = (image: string): string => `FROM ${image}\nRUN dnf install -qy systemd openssh-server sudo cronie iproute && systemctl enable sshd\n${SYSTEMD}`;
/** As `setup-alpine` leaves it, and without sudo. */
const alpine = `FROM alpine:3.22
RUN apk add -q openrc busybox-openrc openssh-server && rc-update add sshd default && rc-update add crond default && sed -i 's/^tty/#tty/' /etc/inittab && echo 'rc_sys="docker"' >> /etc/rc.conf
CMD ["/sbin/init"]`;

/** A file for Docker for each system. */
export const SYSTEMS = {
  'ubuntu-22': apt('ubuntu:22.04'),
  'ubuntu-24': apt('ubuntu:24.04'),
  // Its sudo and its small programs are other ones, written in Rust.
  'ubuntu-26': apt('ubuntu:26.04'),
  'debian-12': apt('debian:12-slim'),
  'debian-13': apt('debian:13-slim'),
  'alpine-3': alpine,
  'fedora-43': dnf('fedora:43'),
  // Its policy for encryption switches the hybrid exchange off. This is the command that `servers add` names.
  'rocky-9': `${dnf('rockylinux/rockylinux:9')}\nRUN dnf install -qy crypto-policies-scripts && update-crypto-policies --set DEFAULT:PQ`,
  'alma-10': dnf('almalinux:10'),
} as const;
export type System = keyof typeof SYSTEMS;
export const isSystem = (name: string): name is System => Object.hasOwn(SYSTEMS, name);

export const USER = 'twarrant';
const NAME = 'twarrant-library';
const BUILD_MS = 400_000;
const CALL_MS = 120_000;
const START_MS = 40_000;

export interface Done {
  readonly code: number | null;
  readonly output: string;
}

/** Without the logins of whoever runs this: all images are public. */
function docker(args: readonly string[], input = '', ms = CALL_MS): Promise<Done> {
  return new Promise((resolve, reject) => {
    const child = spawn('docker', args, { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true, timeout: ms });
    let output = '';
    for (const stream of [child.stdout, child.stderr]) stream.setEncoding('utf8').on('data', (text: string) => { output += text; });
    child.once('error', reject).once('close', (code) => resolve({ code, output: output.trim() }));
    child.stdin.on('error', () => {});
    child.stdin.end(input);
  });
}

async function must(args: readonly string[], input = '', ms = CALL_MS): Promise<string> {
  const { code, output } = await docker(args, input, ms);
  assert.equal(code, 0, `docker ${args.join(' ')}\n${output.slice(-2_000)}`);
  return output;
}

export class TestServer {
  readonly #id: string;
  readonly login: Login;
  readonly #base = mkdtempSync(path.join(tmpdir(), 'tw-library-'));

  private constructor(id: string, login: Login) {
    this.#id = id;
    this.login = login;
  }

  /** `user`: whom we log in as. Anybody but root is made with the block that `servers add --new-user` shows. */
  static async start(system: System, user = USER): Promise<TestServer> {
    const image = `${NAME}:${system}`;
    await must(['build', '-q', '-t', image, '-'], SYSTEMS[system], BUILD_MS);
    const id = (await must(['run', '-d', '--rm', '--label', NAME, '--cap-add', 'SYS_ADMIN', '--security-opt', 'apparmor=unconfined', '--tmpfs', '/run', '--tmpfs', '/tmp:exec', '-p', '127.0.0.1::22', image])).split('\n').at(-1) ?? '';
    try {
      const key = keyOf(newKey()) ?? assert.fail('no key');
      const inside = (script: string): Promise<string> => must(['exec', '-i', id, 'sh', '-eu'], script);
      const identity = await answering(id);
      const line = lineOf(key);
      const block = newUserBlock(line, user).join('\n');
      const ready = user === 'root' ? await inside(`mkdir -p -m 700 /root/.ssh; echo '${line}' > /root/.ssh/authorized_keys; echo ready`) : [await inside(block), await inside(block)].join('\n');
      assert.match(ready, /ready/);
      const port = Number(/:(\d+)$/m.exec(await must(['port', id, '22']))?.[1]);
      return new TestServer(id, { user, address: '127.0.0.1', port, identity, isOld: false, key });
    } catch (error) {
      await docker(['rm', '-f', id]);
      throw error;
    }
  }

  /** As root, past SSH. */
  async sh(script: string): Promise<string> {
    return must(['exec', '-i', this.#id, 'sh', '-eu'], script);
  }

  /** One of ours from `library/`, the way the service runs it. */
  async run(name: string, args: ArgumentValues = {}, signal = new AbortController().signal): Promise<ScriptRun & { readonly ended: 'by_itself' | 'stopped' | 'timed_out' | 'too_much_output' }> {
    const read = findScripts(path.join(import.meta.dirname, '..', '..', 'library', `${name}.sh`)).found[0]?.read;
    assert.ok(read?.ok === true, `${name} is not right: ${JSON.stringify(read)}`);
    const ran = await runScript({ script: read.script, target: 'web-01', args, secretOf: () => null, loginTo: () => this.login }, { base: path.join(this.#base, 'runs'), host: process, limits: RUN_LIMITS }, signal);
    assert.ok(ran.ended !== 'not_started', JSON.stringify(ran));
    return ran;
  }

  /** Which ways of a login the server offers to whoever has no key. */
  async offers(): Promise<string> {
    const { output } = await new Promise<Done>((resolve, reject) => {
      const nowhere = process.platform === 'win32' ? 'NUL' : '/dev/null';
      const child = spawn('ssh', ['-F', 'none', '-o', 'StrictHostKeyChecking=no', '-o', `UserKnownHostsFile=${nowhere}`, '-o', 'PreferredAuthentications=none', '-o', 'BatchMode=yes', '-p', String(this.login.port), `${this.login.user}@127.0.0.1`, 'true'], { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true });
      let said = '';
      child.stderr.setEncoding('utf8').on('data', (text: string) => { said += text; });
      child.once('error', reject).once('close', (code) => resolve({ code, output: said }));
    });
    return /\(([a-z,-]+)\)\.?\s*$/.exec(output)?.[1] ?? output.trim();
  }

  async stop(): Promise<void> {
    rmSync(this.#base, { recursive: true, force: true });
    await docker(['rm', '-f', this.#id]);
  }
}

/** Waits until sshd answers there, and gives its identity. */
async function answering(id: string): Promise<string> {
  const giveUp = performance.now() + START_MS;
  let last = '';
  while (performance.now() < giveUp) {
    const { code, output } = await docker(['exec', id, 'sh', '-c', 'cut -d" " -f1,2 /etc/ssh/ssh_host_ed25519_key.pub && grep -q ":0016 " /proc/net/tcp /proc/net/tcp6']);
    last = output;
    if (code === 0) return output;
    await pause(300);
  }
  const { output } = await docker(['logs', id]);
  return assert.fail(`no sshd came up: ${last}\n${output.slice(-1_500)}`);
}
