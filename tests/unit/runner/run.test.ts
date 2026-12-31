/** What a script started must end with it, in every case. Seen from the outside: by a file that it writes to. */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { describe, it } from 'node:test';

import type { Script } from '../../../src/core/scripts/script.ts';
import { beating, beats, endsSoon, isBeating, ON_WINDOWS, type Options, place, scriptOf } from './support.ts';

/** One stays with the script, the other leaves it as far as it can. */
const LEAVING = ON_WINDOWS ? 'nohup' : 'setsid';
const FOREVER = 'while :; do sleep 0.1; done';

function twoBeats() {
  const at = place();
  const files = ['near', 'far'].map((name) => path.join(at.outer, name));
  const [near = '', far = ''] = files;
  const wait = `while [ ! -s "${near.replaceAll('\\', '/')}" ] || [ ! -s "${far.replaceAll('\\', '/')}" ]; do sleep 0.02; done`;
  return { ...at, start: [beating(near), beating(far, LEAVING), wait].join('\n'), begun: () => Promise.all(files.map(beats)), areBeating: (looks?: number) => Promise.all(files.map((file) => isBeating(file, looks))), endSoon: () => Promise.all(files.map(endsSoon)) };
}

const GONE = [false, false];

describe('nothing goes on', { concurrency: true }, () => {
  it('after the end of the script itself, also what it left in the background', async () => {
    const { run, start, areBeating, left } = twoBeats();
    const ran = await run(scriptOf(`${start}\necho done\nexit 7`));
    assert.deepEqual(ran, { ended: 'by_itself', exitCode: 7, output: 'done\n', errors: '', isAllGone: true, isRemoved: true });
    assert.deepEqual([await areBeating(), left()], [GONE, []]);
  });

  it('after a stop', async () => {
    const { run, start, begun, areBeating, left } = twoBeats();
    const stop = new AbortController();
    const running = run(scriptOf(`echo first\n${start}\n${FOREVER}`), { signal: stop.signal });
    await begun();
    const began = performance.now();
    stop.abort();
    assert.deepEqual(await running, { ended: 'stopped', exitCode: null, output: 'first\n', errors: '', isAllGone: true, isRemoved: true });
    assert.ok(performance.now() - began < 4_000, 'before a job gives up waiting');
    assert.deepEqual([await areBeating(), left()], [GONE, []]);
  });

  it('after its time, and after too much output', async () => {
    const [late, loud] = [twoBeats(), twoBeats()];
    const [slow, much] = await Promise.all([
      late.run(scriptOf(`${late.start}\n${FOREVER}`), { limits: { minuteMs: 6_000 } }),
      loud.run(scriptOf(`${loud.start}\nyes`)),
    ]);
    assert.deepEqual([slow.ended, much.ended], ['timed_out', 'too_much_output']);
    assert.ok(much.ended === 'too_much_output' && much.output.length < 50_000, 'and what is passed on stays short');
    assert.deepEqual([await late.areBeating(), await loud.areBeating()], [GONE, GONE]);
  });

  it('after the service was killed', async () => {
    const { base, run, start, begun, areBeating, endSoon, left } = twoBeats();
    const service = spawn(process.execPath, [path.join(import.meta.dirname, 'killed-service.ts'), base, `${start}\n${FOREVER}`], { stdio: 'ignore' });
    await begun();
    // It ends as soon as both were seen, so it may look for long.
    assert.deepEqual([await areBeating(300), left().length], [[true, true], 1], 'it runs, so that the rest means something');
    service.kill('SIGKILL');
    assert.deepEqual(await endSoon(), [true, true]);
    // Its folder stays until the next run.
    await run(scriptOf('echo'));
    assert.deepEqual(left(), []);
  });
});

if (!ON_WINDOWS) {
  it('what only emptied its environment ends too, also after the service was killed', async () => {
    const { base, outer, run } = place();
    const file = path.join(outer, 'empty');
    const body = `env -i ${beating(file).trimStart()}\n${FOREVER}`;
    const service = spawn(process.execPath, [path.join(import.meta.dirname, 'killed-service.ts'), base, body], { stdio: 'ignore' });
    await beats(file);
    service.kill('SIGKILL');
    assert.equal(await endsSoon(file), true);
    await run(scriptOf('echo'));
  });

  it('what hides its environment from everybody isn\'t ended, and that is said', async () => {
    const ran = await place().run(scriptOf('eval "$(ssh-agent)" > /dev/null; echo "$SSH_AGENT_PID"'));
    assert.ok(ran.ended === 'by_itself');
    process.kill(Number(ran.output));
    assert.equal(ran.isAllGone, false);
  });

  it('what got away can\'t fill the memory after a stop', async () => {
    const { run, outer } = place();
    const stop = new AbortController();
    const file = path.join(outer, 'away');
    const running = run(scriptOf(`env -i setsid sh -c 'echo x > "${file}"; sleep 0.5; timeout 1 yes' &\n${FOREVER}`), { signal: stop.signal, limits: { maxOutput: 2 ** 30 } });
    await beats(file);
    stop.abort();
    const ran = await running;
    assert.ok(ran.ended === 'stopped' && ran.output.length > 1_000 && ran.output.length < 1.2 * 2 ** 20, `${ran.ended} ${'output' in ran ? ran.output.length : ''}`);
  });
}

if (ON_WINDOWS) {
  // Node ends its own children with itself. So here somebody else is the service, or that would hide whether our helper watches it.
  it('the helper ends when the service does, without the help of Node', async () => {
    const { run, start, begun, areBeating } = twoBeats();
    const service = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });
    const running = run(scriptOf(`${start}\n${FOREVER}`), { host: { pid: service.pid ?? assert.fail('it did not start') } });
    await begun();
    service.kill('SIGKILL');
    await running;
    assert.deepEqual(await areBeating(), GONE);
  });
}

it('has as many minutes as it says, and the beginning of a secret at the cut is hidden', async () => {
  const { run } = place();
  const [enough, cut] = await Promise.all([
    run(scriptOf('sleep 3; echo done', { more: ['# minutes: 10'] }), { limits: { minuteMs: 2_000 } }),
    run(scriptOf(`printf 'it is %s' "\${DB_PASSWORD:0:9}"; ${FOREVER}`, { more: ['# secret: DB_PASSWORD'] }), { limits: { minuteMs: 3_000 }, secretOf: () => 'geheim-geheim' }),
  ]);
  assert.ok(enough.ended === 'by_itself' && enough.output === 'done\n', JSON.stringify(enough));
  assert.ok(cut.ended === 'timed_out' && cut.output === 'it is [DB_PASSWORD]', JSON.stringify(cut));
});

describe('a script that can\'t be stopped in every case', () => {
  const cases: Readonly<Record<string, Options>> = {
    'without the helper of the system': { host: { platform: 'win32', env: { ...process.env, PATH: process.env['PATH'], SystemRoot: '/none' } } },
    ...(ON_WINDOWS ? { 'when nobody can watch the service': { host: { pid: 2 ** 31 - 5 } } } : {}),
  };
  for (const [name, options] of Object.entries(cases)) {
    it(`isn't started: ${name}`, async () => {
      const { outer, run, left } = place();
      const file = path.join(outer, 'ran').replaceAll('\\', '/');
      const ran = await run(scriptOf(`require('node:fs').writeFileSync(${JSON.stringify(file)}, 'x')`, { language: 'node' }), options);
      assert.deepEqual([ran, await isBeating(file), left()], [{ ended: 'not_started', why: 'no_stop' }, false, []]);
    });
  }

  it('or that was stopped before it began does nothing', async () => {
    const { run, left } = place();
    const ran = await run(scriptOf('sleep 5; echo no'), { signal: AbortSignal.abort() });
    assert.ok(ran.ended === 'stopped' && ran.output === '');
    assert.deepEqual(left(), []);
  });
});

it('several at once don\'t mix, and keep their exit codes', async () => {
  const { run, left } = place();
  const script = (at: number): Script => scriptOf(`for n in $(seq 50); do echo ${at}; done; echo e${at} >&2; exit ${at}`);
  const all = await Promise.all(Array.from({ length: 6 }, (_, at) => run(script(at))));
  for (const [at, ran] of all.entries()) assert.deepEqual(ran, { ended: 'by_itself', exitCode: at, output: `${at}\n`.repeat(50), errors: `e${at}\n`, isAllGone: true, isRemoved: true });
  assert.deepEqual(left(), []);
});
