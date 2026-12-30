import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { finished, granted, MINUTE, PASSWORD, ready } from './support.ts';

const YEAR = 365 * 24 * 60 * MINUTE;

describe('a code', () => {
  it('opens once, also when two use it at the same moment', async () => {
    const { attempt, phone } = await ready();
    const code = await phone.nextCode();
    const both = await Promise.all([attempt(code), attempt(code)]);
    assert.deepEqual(both.map(({ status }) => status).sort(), ['signed_in', 'wrong']);
    assert.equal((await attempt(code)).status, 'wrong');
  });

  it('that a setup used counts no more, nor one that began a change', async () => {
    const { attempt, phone } = await ready();
    assert.equal((await attempt(phone.code())).status, 'wrong');
    const code = await phone.nextCode();
    assert.equal((await attempt(code, { purpose: 'password' })).status, 'signed_in');
    assert.equal((await attempt(code)).status, 'wrong');
  });

  it('that was used is still used after a restart, and so are those before it', async () => {
    const { attempt, phone, again } = await ready();
    const before = await phone.nextCode();
    const code = phone.code(1);
    assert.equal((await attempt(code)).status, 'signed_in');
    const { signIn, wrong } = again();
    for (const old of [code, before]) assert.equal((await attempt(old, { by: signIn })).status, 'wrong');
    assert.deepEqual(wrong, [], 'a right code that comes too late is no guess');
  });

  it('counts only with the right password, and nothing says which one was wrong', async () => {
    const { attempt, phone, wrong, runtime } = await ready();
    const code = await phone.nextCode();
    const answers = [];
    for (const [password, typed] of [['wrong horse battery staple', code], [PASSWORD, '000000'], [PASSWORD, ''], ['', '']] as const) {
      const began = runtime.elapsed();
      answers.push({ ...(await attempt(typed, { password })), after: runtime.elapsed() - began });
    }
    assert.deepEqual(answers, Array(4).fill({ status: 'wrong', after: 1_000 }));
    assert.deepEqual(wrong, ['wrong-password', 'wrong-code', 'wrong-code', 'wrong-password']);
    const right = await attempt(code);
    assert.deepEqual(right.status === 'signed_in' && right.wrong, { passwords: 2, codes: 2, passkeys: 0 });
    const next = await attempt(await phone.nextCode());
    assert.deepEqual(next.status === 'signed_in' && next.wrong, { passwords: 0, codes: 0, passkeys: 0 });
  });

  it('works again after a clock that was a year ahead, with the help of a recovery code', async () => {
    const { attempt, phone, runtime } = await ready();
    runtime.time += YEAR;
    assert.equal((await attempt(phone.code())).status, 'signed_in');
    runtime.time -= YEAR;
    assert.equal((await attempt(await phone.nextCode())).status, 'wrong', 'it looks used');
    assert.equal((await attempt(phone.recovery[1] ?? '')).status, 'signed_in');
    await runtime.advance(MINUTE);
    assert.equal((await attempt(await phone.nextCode())).status, 'signed_in');
  });

  it('is not replayed by a clock that is set back', async () => {
    const { attempt, phone, runtime } = await ready();
    const code = await phone.nextCode();
    const at = runtime.time;
    assert.equal((await attempt(code)).status, 'signed_in');
    await runtime.advance(YEAR);
    assert.equal((await attempt(phone.code())).status, 'signed_in');
    runtime.time = at;
    assert.equal((await attempt(code)).status, 'wrong');
  });

  it('that can\'t be written down as used opens nothing', async () => {
    const { attempt, phone, disk } = await ready();
    disk.works = false;
    assert.equal((await attempt(await phone.nextCode())).status, 'not_saved');
    disk.works = true;
    assert.equal((await attempt(phone.code())).status, 'signed_in');
  });
});

describe('a recovery code', () => {
  it('works once instead of a code, also written in small letters, and says how many are left', async () => {
    const { attempt, phone, again } = await ready();
    const code = (phone.recovery[3] ?? '').toLowerCase().replace(/^(.{4})/, '$1-');
    const first = await attempt(code);
    assert.deepEqual(first.status === 'signed_in' && [first.factor, first.recoveryLeft], ['recovery_code', 7]);
    assert.equal((await attempt(code)).status, 'wrong');
    assert.equal((await attempt(code, { by: again().signIn })).status, 'wrong');
  });

  it('is not used up by a change that never came to its end', async () => {
    const { attempt, phone, signIn } = await ready();
    const code = phone.recovery[2] ?? '';
    const grant = granted(await attempt(code, { purpose: 'second-factor' }));
    assert.ok(signIn.beginFactor(grant));
    signIn.drop(grant);
    assert.equal((await attempt(code)).status, 'signed_in');
  });

  it('begins a change also when nothing can be written at that moment', async () => {
    const { attempt, phone, disk } = await ready();
    disk.works = false;
    assert.equal((await attempt(phone.recovery[2] ?? '', { purpose: 'password' })).status, 'signed_in');
  });

  it('is used up by a change that did', async () => {
    const { attempt, phone, signIn } = await ready();
    const code = phone.recovery[2] ?? '';
    const grant = granted(await attempt(code, { purpose: 'password' }));
    assert.equal(await signIn.changePassword(grant, 'another good password', () => true), 'done');
    assert.equal((await attempt(code, { password: 'another good password' })).status, 'wrong');
  });
});

describe('after five wrong codes', () => {
  const paused = async () => {
    const all = await ready();
    for (let count = 0; count < 5; count++) assert.equal((await all.attempt('000000')).status, 'wrong');
    return all;
  };

  it('codes of the app wait, whatever the password is, and a recovery code doesn\'t', async () => {
    const { attempt, phone, runtime } = await paused();
    for (const password of [PASSWORD, 'wrong horse battery staple']) {
      const answer = await attempt(phone.code(1), { password });
      assert.ok(answer.status === 'paused' && answer.until > runtime.time && answer.until <= runtime.time + MINUTE);
    }
    assert.equal((await attempt(phone.recovery[1] ?? '')).status, 'signed_in');
    assert.equal((await attempt(await phone.nextCode())).status, 'signed_in', 'and with that the pause is over');
  });

  it('a recovery code for a change ends the pause for good too, also when nothing was changed', async () => {
    const { attempt, phone, signIn, again } = await paused();
    const code = phone.recovery[1] ?? '';
    const signed = await attempt(code, { purpose: 'second-factor' });
    assert.equal(signed.status === 'signed_in' && signed.wrong.codes, 5);
    signIn.drop(granted(signed));
    const { signIn: later } = again();
    assert.equal((await attempt('000000', { by: later })).status, 'wrong');
    const next = await attempt(await phone.nextCode(), { by: later });
    assert.deepEqual(next.status === 'signed_in' && next.wrong.codes, 1, 'told once, and no pause after a single one');
    assert.equal((await attempt(code, { by: later })).status, 'signed_in', 'and that code still counts');
  });

  it('the pause ends, the next wrong one doubles it, and a right one clears the count', async () => {
    const { attempt, phone, runtime } = await paused();
    await runtime.advance(MINUTE);
    assert.equal((await attempt('000000')).status, 'wrong');
    await runtime.advance(MINUTE);
    assert.equal((await attempt(phone.code())).status, 'paused');
    await runtime.advance(MINUTE);
    assert.equal((await attempt(phone.code())).status, 'signed_in');
    assert.equal((await attempt('000000')).status, 'wrong');
    assert.equal((await attempt(await phone.nextCode())).status, 'signed_in');
  });

  it('a restart doesn\'t end the pause, and neither a clock set ahead nor one set back changes much', async () => {
    const { attempt, phone, again, runtime } = await paused();
    assert.equal((await attempt(phone.code(1), { by: again().signIn })).status, 'paused');
    runtime.time += YEAR;
    assert.equal((await attempt(phone.code())).status, 'paused', 'while it runs, the clock has no say');
    runtime.time -= 2 * YEAR;
    const { signIn } = again();
    await runtime.advance(MINUTE);
    assert.notEqual((await attempt('000000', { by: signIn })).status, 'paused', 'never longer than the pause was');
  });

  it('wrong passwords never cause one, and right codes that were used don\'t either', async () => {
    const { attempt, phone } = await ready();
    const code = await phone.nextCode();
    for (let count = 0; count < 7; count++) assert.equal((await attempt(code, { password: 'wrong horse battery staple' })).status, 'wrong');
    assert.equal((await attempt(code)).status, 'signed_in');
    for (let count = 0; count < 7; count++) assert.equal((await attempt(code)).status, 'wrong');
    assert.equal((await attempt(await phone.nextCode())).status, 'signed_in');
  });

  it('a restart does not hide that somebody knows the password', async () => {
    const { attempt, phone, again } = await ready();
    for (let count = 0; count < 3; count++) await attempt('000000');
    const { signIn } = again();
    const signed = await attempt(await phone.nextCode(), { by: signIn });
    assert.deepEqual(signed.status === 'signed_in' && signed.wrong, { passwords: 0, codes: 3, passkeys: 0 });
  });

  it('they count also when they can\'t be written down', async () => {
    const { attempt, disk, phone } = await ready();
    disk.works = false;
    for (let count = 0; count < 5; count++) await attempt('000000');
    disk.works = true;
    assert.equal((await attempt(phone.code(1))).status, 'paused');
  });
});

describe('who is signed in', () => {
  it('is so for two minutes, or ten for a change', async () => {
    for (const [purpose, minutes] of [['unlock', 2], ['password', 10], ['second-factor', 10]] as const) {
      const { attempt, phone, runtime, signIn } = await ready();
      const grant = granted(await attempt(await phone.nextCode(), { purpose }));
      await runtime.advance(minutes * MINUTE - 1);
      assert.equal(signIn.isValid(grant), true);
      await runtime.advance(1);
      assert.equal(signIn.isValid(grant), false);
    }
  });

  it('is nobody any more when the clock says so, although no time seemed to pass: a laptop that slept', async () => {
    const { attempt, phone, runtime, signIn } = await ready();
    const grant = granted(await attempt(await phone.nextCode()));
    runtime.time += 2 * MINUTE;
    assert.equal(signIn.isValid(grant), false);
  });

  it('is nobody, and will be nobody, once the service ends', async () => {
    const { attempt, phone, signIn } = await ready();
    const grant = granted(await attempt(await phone.nextCode()));
    signIn.stop();
    assert.equal(signIn.isValid(grant), false);
    assert.equal((await attempt(await phone.nextCode())).status, 'interrupted');
  });

  it('is forgotten after its time, and leaves no timer behind that would hold up the end of the service', async () => {
    const { attempt, phone, signIn, runtime } = await ready();
    const grant = granted(await attempt(await phone.nextCode()));
    assert.equal(runtime.waiting, 1);
    signIn.interrupt();
    assert.deepEqual([runtime.waiting, signIn.isValid(grant)], [0, false]);
  });

  it('is nobody once the connection has gone', async () => {
    const { attempt, phone, signIn } = await ready();
    const grant = granted(await attempt(await phone.nextCode()));
    signIn.drop(grant);
    assert.equal(signIn.isValid(grant), false);
  });

  it('is one at most: a newer sign-in ends the one before, and a look-alike is nobody', async () => {
    const { attempt, phone, signIn } = await ready();
    const first = granted(await attempt(await phone.nextCode()));
    const second = granted(await attempt(await phone.nextCode()));
    assert.deepEqual([first, second, { purpose: 'unlock' as const }].map((grant) => signIn.isValid(grant)), [false, true, false]);
    signIn.drop(first);
    assert.equal(signIn.isValid(second), true);
  });

  it('is nobody after a lock: not who was, not who is being looked at, not who waits, and not while it is written', async () => {
    const { attempt, phone, signIn, disk, runtime } = await ready();
    const grant = granted(await attempt(await phone.nextCode()));
    const code = await phone.nextCode();
    const [now, waiting] = [signIn.attempt('unlock', PASSWORD, code), signIn.attempt('unlock', PASSWORD, code)];
    signIn.interrupt();
    assert.equal(signIn.isValid(grant), false);
    assert.deepEqual([(await finished(now, runtime)).status, (await finished(waiting, runtime)).status], ['interrupted', 'interrupted']);
    const begins = signIn.attempt('password', PASSWORD, phone.recovery[1] ?? '');
    // Its turn has come, and the password is being looked at.
    for (let turn = 0; turn < 3; turn++) await Promise.resolve();
    signIn.interrupt();
    assert.equal((await finished(begins, runtime)).status, 'interrupted', 'also when nothing is written yet');
    disk.during = () => { signIn.interrupt(); };
    assert.equal((await attempt(code)).status, 'interrupted');
  });

  it('nobody looks at an attempt whose connection is gone', async () => {
    const { signIn, phone, disk, runtime, wrong } = await ready();
    const { writes } = disk;
    assert.equal((await finished(signIn.attempt('unlock', PASSWORD, await phone.nextCode(), () => false), runtime)).status, 'interrupted');
    const other = signIn.attempt('unlock', 'wrong horse battery staple', '', () => false);
    assert.equal((await finished(other, runtime)).status, 'interrupted');
    assert.deepEqual([disk.writes, wrong], [writes, []]);
  });

  it('one attempt that breaks doesn\'t end the others', async () => {
    const { attempt, phone, disk } = await ready();
    disk.during = () => { throw new Error('a disk that behaves like none'); };
    await assert.rejects(attempt(await phone.nextCode()));
    disk.during = () => {};
    assert.equal((await attempt(phone.code())).status, 'signed_in');
  });
});
