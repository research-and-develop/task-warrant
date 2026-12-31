/** Setting up, and every change: the old state holds until the very end. */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { FakeRuntime } from '../service/fakes.ts';
import { Disk, finished, granted, MINUTE, PASSWORD, Phone, ready, signInOf, yes } from './support.ts';

const NEW = 'a password that is new';

describe('the setup', () => {
  const begin = () => {
    const [disk, runtime] = [new Disk(), new FakeRuntime()];
    const { signIn } = signInOf(disk, runtime);
    const phone = new Phone(runtime);
    const begun = signIn.beginSetUp(PASSWORD) ?? assert.fail('no setup');
    phone.secret = begun.secret;
    return { disk, runtime, signIn, phone, grant: begun.grant };
  };

  it('writes nothing before both parts have arrived, and wrong ones can be tried again', async () => {
    const { disk, signIn, phone, grant } = begin();
    assert.equal(await signIn.confirmRecovery(grant, 'ABCDEFGHIJKLMN22', yes), 'wrong', 'the recovery codes were not even shown');
    assert.equal(signIn.confirmApp(grant, '000000'), 'wrong');
    const codes = signIn.confirmApp(grant, phone.code());
    assert.ok(Array.isArray(codes) && codes.length === 8);
    assert.equal(await signIn.confirmRecovery(grant, 'ABCDEFGHIJKLMN22', yes), 'wrong');
    assert.deepEqual([disk.writes, signIn.state.is], [0, 'none']);
    assert.equal(await signIn.confirmRecovery(grant, String(codes[7]), yes), 'done');
    assert.deepEqual([disk.writes, signIn.state], [1, { is: 'ready', app: true, passkeys: [], scripts: null, vault: null }]);
    assert.equal(await signIn.confirmRecovery(grant, String(codes[7]), yes), 'over', 'once');
  });

  it('happens once: not over one that is there, not over a damaged one, and not with a short password', async () => {
    const { signIn, disk, runtime } = await ready();
    assert.equal(signIn.beginSetUp(PASSWORD), null);
    disk.bytes = Buffer.from('half a file');
    const { signIn: damaged } = signInOf(disk, runtime);
    assert.deepEqual([damaged.state.is, damaged.beginSetUp(PASSWORD)], ['damaged', null]);
    assert.equal(signInOf(new Disk(), runtime).signIn.beginSetUp('too short'), null);
  });

  it('of two at once only the later one counts', async () => {
    const { signIn, phone, grant, runtime } = begin();
    const first = signIn.confirmApp(grant, phone.code());
    const other = signIn.beginSetUp(NEW) ?? assert.fail('no setup');
    const second = new Phone(runtime);
    second.secret = other.secret;
    const codes = signIn.confirmApp(other.grant, second.code());
    assert.equal(await signIn.confirmRecovery(grant, String(first[0]), yes), 'over');
    assert.equal(await signIn.confirmRecovery(other.grant, String(codes[0]), yes), 'done');
  });

  it('that can\'t be recorded or written leaves nothing behind, and can begin again', async () => {
    for (const [record, works, outcome] of [[() => false, true, 'not_recorded'], [yes, false, 'not_saved']] as const) {
      const { disk, signIn, phone, grant } = begin();
      disk.works = works;
      const codes = signIn.confirmApp(grant, phone.code());
      assert.equal(await signIn.confirmRecovery(grant, String(codes[0]), record), outcome);
      assert.deepEqual([disk.bytes, signIn.state.is], [null, 'none']);
      assert.ok(signIn.beginSetUp(PASSWORD));
    }
  });
});

describe('a change', () => {
  it('of the password: the new one counts at once and after a restart, the old one never again', async () => {
    const { signIn, attempt, phone, again } = await ready();
    const grant = granted(await attempt(await phone.nextCode(), { purpose: 'password' }));
    assert.equal(await signIn.changePassword(grant, 'too short', yes), 'over');
    assert.equal(await signIn.changePassword(grant, NEW, yes), 'done');
    assert.equal(await signIn.changePassword(grant, PASSWORD, yes), 'over', 'one sign-in is for one change');
    assert.equal((await attempt(await phone.nextCode())).status, 'wrong');
    assert.equal((await attempt(phone.code(), { password: NEW })).status, 'signed_in');
    assert.equal((await attempt(await phone.nextCode(), { password: NEW, by: again().signIn })).status, 'signed_in');
  });

  it('of the phone: until its end the old one counts, then only the new one', async () => {
    const { signIn, attempt, phone, runtime } = await ready();
    const old = { secret: phone.secret, recovery: phone.recovery };
    const grant = granted(await attempt(await phone.nextCode(), { purpose: 'second-factor' }));
    const next = new Phone(runtime);
    next.secret = signIn.beginFactor(grant) ?? assert.fail('no secret');
    next.recovery = signIn.confirmApp(grant, next.code()) as readonly string[];
    assert.equal(await signIn.confirmRecovery(grant, next.recovery[4] ?? '', yes), 'done');
    assert.equal((await attempt(await phone.nextCode())).status, 'wrong');
    assert.equal((await attempt(old.recovery[5] ?? '')).status, 'wrong');
    assert.equal((await attempt(await next.nextCode())).status, 'signed_in');
    assert.equal((await attempt(next.recovery[4] ?? '')).status, 'signed_in', 'showing it did not use it up');
  });

  it('that turns the second factor off: then the password is enough, and turning it on again works', async () => {
    const { signIn, attempt, phone, again, runtime } = await ready();
    assert.equal(await signIn.turnFactorOff(granted(await attempt(await phone.nextCode(), { purpose: 'second-factor' })), yes), 'done');
    assert.deepEqual(again().signIn.state, { is: 'ready', app: false, passkeys: [], scripts: null, vault: null });
    assert.equal((await attempt('', { password: NEW })).status, 'wrong');
    const signed = await attempt('', { purpose: 'second-factor' });
    assert.equal(signed.status === 'signed_in' && signed.factor, 'none');
    const next = new Phone(runtime);
    next.secret = signIn.beginFactor(granted(signed)) ?? assert.fail('no secret');
    next.recovery = signIn.confirmApp(granted(signed), next.code()) as readonly string[];
    assert.equal(await signIn.confirmRecovery(granted(signed), next.recovery[0] ?? '', yes), 'done');
    assert.equal((await attempt('')).status, 'wrong');
  });

  it('that turns it off leaves no pause behind, although nobody could give a code any more', async () => {
    const { signIn, attempt, phone } = await ready();
    const grant = granted(await attempt(await phone.nextCode(), { purpose: 'second-factor' }));
    for (let count = 0; count < 5; count++) assert.equal((await attempt('000000')).status, 'wrong');
    assert.equal(await signIn.turnFactorOff(grant, yes), 'done');
    assert.equal((await attempt('')).status, 'signed_in');
  });

  it('takes a sign-in for exactly that', async () => {
    const { signIn, attempt, phone } = await ready();
    const forUnlock = granted(await attempt(await phone.nextCode()));
    assert.deepEqual([signIn.beginFactor(forUnlock), await signIn.changePassword(forUnlock, NEW, yes), await signIn.turnFactorOff(forUnlock, yes)], [null, 'over', 'over']);
    const forPassword = granted(await attempt(await phone.nextCode(), { purpose: 'password' }));
    assert.deepEqual([signIn.beginFactor(forPassword), await signIn.turnFactorOff(forPassword, yes)], [null, 'over']);
    const forFactor = granted(await attempt(await phone.nextCode(), { purpose: 'second-factor' }));
    assert.equal(await signIn.changePassword(forFactor, NEW, yes), 'over');
  });

  it('doesn\'t bring back a recovery code that somebody else used meanwhile, not even when that one left at once', async () => {
    const { signIn, attempt, phone, disk, runtime } = await ready();
    const grant = granted(await attempt(await phone.nextCode(), { purpose: 'password' }));
    let isThere = true;
    disk.during = () => { isThere = false; };
    const code = phone.recovery[1] ?? '';
    assert.equal((await finished(signIn.attempt('unlock', PASSWORD, code, () => isThere), runtime)).status, 'interrupted');
    disk.during = () => {};
    assert.equal(await signIn.changePassword(grant, NEW, yes), 'over');
    assert.equal((await attempt(code)).status, 'wrong');
  });

  it('is over after a lock, and nothing was recorded or written', async () => {
    const { signIn, attempt, phone, disk } = await ready();
    const grant = granted(await attempt(await phone.nextCode(), { purpose: 'password' }));
    const { writes } = disk;
    const change = signIn.changePassword(grant, NEW, () => assert.fail('recorded'));
    signIn.interrupt();
    assert.equal(await change, 'over');
    assert.equal(disk.writes, writes);
  });

  it('that can\'t be recorded or written leaves the old one', async () => {
    for (const [record, works, outcome] of [[() => false, true, 'not_recorded'], [yes, false, 'not_saved']] as const) {
      const { signIn, attempt, phone, disk } = await ready();
      const grant = granted(await attempt(await phone.nextCode(), { purpose: 'password' }));
      disk.works = works;
      assert.equal(await signIn.changePassword(grant, NEW, record), outcome);
      disk.works = true;
      assert.equal((await attempt(await phone.nextCode())).status, 'signed_in');
    }
  });
});

describe('who was unlocked', () => {
  it('is proposed the next time, also after a restart, and those of earlier stay known', async () => {
    const { signIn, attempt, phone, again } = await ready();
    const first = granted(await attempt(await phone.nextCode()));
    assert.deepEqual(signIn.contentFor(first)?.agents, []);
    await signIn.remember(first, ['claude', 'codex']);
    assert.equal(signIn.isValid(first), false, 'one sign-in is for one unlock');
    await signIn.remember(granted(await attempt(await phone.nextCode())), ['claude']);
    const { signIn: later } = again();
    const { agents, known } = later.contentFor(granted(await attempt(await phone.nextCode(), { by: later }))) ?? assert.fail('nothing');
    assert.deepEqual([agents, [...known].sort()], [['claude'], ['claude', 'codex']]);
  });

  it('is not written over a sign-in that came in between: that would bring back its code', async () => {
    const { signIn, attempt, phone, runtime } = await ready();
    const first = granted(await attempt(await phone.nextCode()));
    const code = phone.recovery[1] ?? '';
    const second = attempt(code);
    await signIn.remember(first, ['claude']);
    assert.equal((await second).status, 'signed_in');
    await runtime.advance(MINUTE);
    assert.equal((await attempt(code)).status, 'wrong');
  });
});
