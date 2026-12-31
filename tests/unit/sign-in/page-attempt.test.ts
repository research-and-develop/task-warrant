import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { isSameWords } from '../../../src/sign-in/words.ts';
import { Authenticator } from './authenticator.ts';
import { atPage } from './page.support.ts';
import { finished, MINUTE, PASSWORD, yes } from './support.ts';

const wanted = (name: string, label = 'x') => ({ name, label, record: yes, ended: () => {} });
const OVER = { status: 'over' };
const TICKET = 'a'.repeat(43);
const KEY = 'a'.repeat(22);

describe('the key in the link', () => {
  it('gives a ticket, once, and everything else needs that', async () => {
    const { page, begin, phone } = await atPage();
    assert.deepEqual(page.open(KEY), { status: 'none' }, 'nobody asks');
    const { attempt } = begin();
    assert.match(attempt.key, /^[\w-]{22}$/);
    for (const ticket of ['', TICKET, attempt.key]) assert.deepEqual(await page.answer(ticket, PASSWORD, phone.code(), ''), OVER);
    const opened = page.open(attempt.key);
    assert.ok(opened.status === 'open');
    assert.deepEqual([opened.purpose, opened.app, opened.factor, opened.ids, opened.ticket.length], ['unlock', true, true, [], 43]);
    for (const ticket of ['', TICKET, opened.ticket.slice(1)]) {
      assert.deepEqual([await page.answer(ticket, PASSWORD, phone.code(), ''), await page.next(ticket), await page.made(ticket, new Authenticator().make('x')), await page.used(ticket, new Authenticator().use('x'))], Array(4).fill(OVER), 'another ticket');
    }
    assert.deepEqual(page.open(attempt.key), { status: 'taken' }, 'another page');
    assert.equal(attempt.isOver, false, 'that does not disturb the one who has the ticket');
  });

  it('that is another one learns nothing and disturbs nobody, before the right one and after it', async () => {
    const { page, begin, open, answer, phone } = await atPage();
    const [older, { attempt }] = [begin(), begin()];
    const others = ['', KEY, attempt.key.slice(1), older.attempt.key, attempt.words];
    for (const key of others) assert.deepEqual(page.open(key), { status: 'none' });
    const { ticket } = open(attempt.key);
    for (const key of others) assert.deepEqual(page.open(key), { status: 'none' });
    assert.deepEqual(await answer(ticket, await phone.nextCode()), { status: 'signed_in' });
  });

  it('comes with two words that the page shows too, and both are new each time', async () => {
    const { begin, open } = await atPage();
    const seen = Array.from({ length: 20 }, () => {
      const { attempt } = begin();
      assert.equal(open(attempt.key).words, attempt.words);
      assert.match(attempt.words, /^[a-z]{3,8} [a-z]{3,8}$/);
      return attempt;
    });
    assert.equal(new Set(seen.map(({ key }) => key)).size, 20);
    assert.ok(new Set(seen.map(({ words }) => words)).size > 10);
  });

  it('of an older attempt counts no more: its page and its terminal get nothing', async () => {
    const { page, begin, open, phone, answer } = await atPage();
    const mine = begin();
    const { ticket } = open(mine.attempt.key);
    const theirs = begin();
    assert.deepEqual(await answer(ticket, phone.code()), OVER);
    assert.deepEqual([await mine.attempt.signedIn(), mine.got.length, theirs.got.length], ['replaced', 0, 0]);
    assert.equal(page.open(theirs.attempt.key).status, 'open');
  });
});

describe('the two words', () => {
  it('are shown for an unlock, and have to be typed for whatever changes the sign-in', async () => {
    const { begin, open, answer, phone } = await atPage();
    const { attempt } = begin('unlock');
    const unlock = open(attempt.key);
    assert.equal(unlock.words, attempt.words);
    assert.deepEqual(await answer(unlock.ticket, await phone.nextCode(), PASSWORD, ''), { status: 'signed_in' });
    for (const purpose of ['password', 'second-factor', 'passkey'] as const) {
      const change = begin(purpose);
      const opened = open(change.attempt.key);
      assert.equal(opened.words, null);
      assert.ok(!JSON.stringify(opened).includes(change.attempt.words), 'whoever sees only the page can\'t know them');
      const code = await phone.nextCode();
      assert.deepEqual([await answer(opened.ticket, code, PASSWORD, ''), change.got.length], [{ status: 'other_words' }, 0], purpose);
      assert.deepEqual(await answer(opened.ticket, code), { status: 'signed_in' }, 'the same code still counts');
    }
  });

  it('that are wrong say nothing about the password, count as no attempt, and leave the question as it was', async () => {
    const { begin, open, page, answer, phone } = await atPage();
    const [mine, theirs] = [begin('password'), begin('password')];
    const { ticket, challenge } = open(theirs.attempt.key);
    for (const words of [mine.attempt.words, '', ' ', theirs.attempt.words.slice(1), `${theirs.attempt.words} ${theirs.attempt.words}`]) {
      for (const password of [PASSWORD, 'not the password']) {
        // Not simulated time: it comes at once.
        assert.deepEqual(await page.answer(ticket, password, phone.code(), words), { status: 'other_words' });
      }
    }
    assert.equal(theirs.attempt.asking.challenge, challenge);
    assert.deepEqual(await answer(ticket, await phone.nextCode()), { status: 'signed_in' });
    assert.deepEqual(theirs.got[0]?.wrong, { passwords: 0, codes: 0, passkeys: 0 });
  });

  it('may be typed as a person writes them', () => {
    for (const typed of ['amber river', ' Amber  River ', 'AMBER-RIVER', 'amber\triver']) assert.ok(isSameWords(typed, 'amber river'), typed);
    for (const typed of ['', 'amber', 'river amber', 'amberriver', 'amber river x']) assert.ok(!isSameWords(typed, 'amber river'), typed);
  });
});

describe('the answer', () => {
  it('signs in the one who asked, at once, and only once', async () => {
    const { begin, open, answer, phone, signIn, page } = await atPage();
    const { attempt, got } = begin();
    const { ticket } = open(attempt.key);
    const code = await phone.nextCode();
    assert.deepEqual(await answer(ticket, code), { status: 'signed_in' });
    assert.deepEqual([got.length, got[0]?.factor, got[0] !== undefined && signIn.isValid(got[0].grant)], [1, 'code', true]);
    assert.equal(await attempt.signedIn(), got[0]);
    assert.deepEqual([await answer(ticket, await phone.nextCode()), await page.next(ticket)], [OVER, OVER]);
  });

  it('may be wrong twice. It never says what was wrong, and each time there is a new question', async () => {
    const { begin, open, answer, phone, wrong } = await atPage();
    const { attempt } = begin();
    const { ticket, challenge } = open(attempt.key);
    const first = await answer(ticket, '000000');
    const second = await answer(ticket, await phone.nextCode(), 'not the right password');
    assert.ok(first.status === 'wrong' && second.status === 'wrong');
    assert.equal(new Set([challenge, first.challenge, second.challenge]).size, 3);
    assert.deepEqual(Object.keys(first), Object.keys(second));
    assert.deepEqual([await answer(ticket, '000000'), await attempt.signedIn(), wrong.length], [OVER, 'wrong', 3]);
  });

  it('is looked at one at a time', async () => {
    const { begin, open, page, phone, runtime } = await atPage();
    const { attempt } = begin();
    const { ticket } = open(attempt.key);
    const first = page.answer(ticket, PASSWORD, await phone.nextCode(), '');
    assert.deepEqual(await page.answer(ticket, PASSWORD, phone.code(), ''), { status: 'busy' });
    assert.deepEqual(await finished(first, runtime), { status: 'signed_in' });
  });

  it('counts once also where the page still has something to do', async () => {
    const { begin, open, answer, phone, signIn } = await atPage();
    const { attempt, got } = begin('passkey');
    const { ticket } = open(attempt.key);
    await answer(ticket, await phone.nextCode());
    assert.deepEqual([await answer(ticket, await phone.nextCode()), got.length], [OVER, 1]);
    assert.equal(got[0] !== undefined && signIn.isValid(got[0].grant), true);
  });

  it('that was right and can\'t be written ends it, and the terminal hears why', async () => {
    const { begin, open, answer, phone, disk } = await atPage();
    const { attempt } = begin();
    const { ticket } = open(attempt.key);
    disk.works = false;
    assert.deepEqual([await answer(ticket, await phone.nextCode()), await attempt.signedIn()], [OVER, 'not_saved']);
  });

  it('that comes during the pause doesn\'t end it: a recovery code still works', async () => {
    const { attempt: tried, begin, open, answer, phone } = await atPage();
    for (let count = 0; count < 5; count++) await tried('000000');
    const { attempt } = begin();
    const { ticket } = open(attempt.key);
    assert.equal((await answer(ticket, phone.code(1))).status, 'paused');
    assert.deepEqual(await answer(ticket, phone.recovery[1] ?? ''), { status: 'signed_in' });
  });
});

describe('an attempt ends', () => {
  it('with a lock, wherever it stands', async () => {
    const { signIn, begin, open, page, phone, runtime } = await atPage();
    const waiting = begin();
    signIn.interrupt();
    assert.deepEqual([page.open(waiting.attempt.key), await waiting.attempt.signedIn()], [{ status: 'none' }, 'interrupted']);
    const answering = begin();
    const { ticket } = open(answering.attempt.key);
    const answered = page.answer(ticket, PASSWORD, await phone.nextCode(), '');
    signIn.interrupt();
    assert.deepEqual([await finished(answered, runtime), await answering.attempt.signedIn(), answering.got], [OVER, 'interrupted', []]);
  });

  it('when whoever asked is gone while it is checked', async () => {
    const { signIn, begin, open, page, phone, runtime, disk } = await atPage();
    const { attempt, got } = begin();
    const { ticket } = open(attempt.key);
    disk.during = () => { attempt.end('over'); };
    assert.deepEqual(await finished(page.answer(ticket, PASSWORD, await phone.nextCode(), ''), runtime), OVER);
    assert.deepEqual([got, await attempt.signedIn()], [[], 'over']);
    disk.during = () => {};
    assert.equal((await finished(signIn.attempt('unlock', PASSWORD, await phone.nextCode()), runtime)).status, 'signed_in', 'the next one is not held up');
  });

  it('after two minutes, and leaves no timer', async () => {
    const { begin, page, runtime } = await atPage();
    const before = runtime.waiting;
    const { attempt } = begin();
    await runtime.advance(2 * MINUTE - 1);
    assert.equal(attempt.isOver, false);
    await runtime.advance(1);
    assert.deepEqual([page.open(attempt.key), await attempt.signedIn(), runtime.waiting], [{ status: 'none' }, 'too_late', before]);
  });

  it('in any way, and leaves neither a timer nor anything that waits for a lock', async () => {
    const { begin, open, answer, phone, runtime, signIn } = await atPage();
    const watching = { count: 0 };
    const whenLocked = signIn.whenLocked.bind(signIn);
    signIn.whenLocked = (run) => {
      const stop = whenLocked(run);
      watching.count += 1;
      return () => { watching.count -= 1; stop(); };
    };
    const before = runtime.waiting;
    begin().attempt.end('over');
    const { attempt, got } = begin();
    await answer(open(attempt.key).ticket, await phone.nextCode());
    if (got[0] !== undefined) signIn.drop(got[0].grant);
    assert.deepEqual([runtime.waiting, watching.count], [before, 0]);
  });

  it('and a page that waits for its next step hears it at once', async () => {
    const { begin, open, answer, phone, page } = await atPage();
    const { attempt } = begin('passkey');
    const { ticket } = open(attempt.key);
    await answer(ticket, await phone.nextCode());
    const waiting = page.next(ticket);
    attempt.end('replaced');
    assert.deepEqual(await waiting, OVER);
  });

  it('after two minutes by the clock too: a laptop that slept has no time that passed', async () => {
    const { begin, open, answer, phone, page, runtime } = await atPage();
    const first = begin();
    runtime.time += 2 * MINUTE;
    assert.deepEqual([page.open(first.attempt.key), await first.attempt.signedIn()], [{ status: 'none' }, 'too_late']);
    const { attempt } = begin();
    const { ticket } = open(attempt.key);
    runtime.time += 2 * MINUTE;
    assert.deepEqual(await answer(ticket, phone.code()), OVER);
  });

  it('while its answer is checked, and then no recovery code is used up', async () => {
    const { begin, open, page, answer, phone, runtime, disk } = await atPage();
    const mine = begin();
    const { ticket } = open(mine.attempt.key);
    const [writes, code] = [disk.writes, phone.recovery[1] ?? ''];
    const answered = page.answer(ticket, PASSWORD, code, '');
    const { attempt, got } = begin();
    assert.deepEqual([await finished(answered, runtime), mine.got, disk.writes], [OVER, [], writes]);
    assert.deepEqual([await answer(open(attempt.key).ticket, code), got.length], [{ status: 'signed_in' }, 1]);
  });

  it('and until then its terminal hears from time to time that there is nothing yet', async () => {
    const { begin, runtime } = await atPage();
    const { attempt } = begin();
    const asked = attempt.signedIn();
    await runtime.advance(20_000);
    assert.equal(await asked, 'waiting');
  });
});

describe('a new passkey', () => {
  it('counts once it has shown that it works, and signs in from then on', async () => {
    const { add, begin, open, answer, signIn } = await atPage();
    const key = await add('laptop');
    assert.deepEqual(signIn.state, { is: 'ready', app: true, passkeys: [key.id], scripts: null, vault: null });
    const { attempt, got } = begin();
    const { ticket, challenge, ids } = open(attempt.key);
    assert.deepEqual(ids, [key.id]);
    assert.deepEqual(await answer(ticket, key.use(challenge)), { status: 'signed_in' });
    assert.equal(got[0]?.factor, 'passkey');
  });

  it('can\'t be made before the terminal says so, nor after a sign-in for something else', async () => {
    const { begin, open, answer, phone, page, runtime } = await atPage();
    const { attempt } = begin('passkey');
    assert.equal(attempt.make(wanted('laptop', 'x')), false, 'nobody has signed in');
    const { ticket, challenge } = open(attempt.key);
    const key = new Authenticator();
    assert.deepEqual(await page.made(ticket, key.make(challenge)), OVER);
    await answer(ticket, await phone.nextCode());
    const waiting = page.next(ticket);
    await runtime.advance(20_000);
    assert.deepEqual([await waiting, await page.made(ticket, key.make(challenge)), await page.used(ticket, key.use(challenge))], [{ status: 'waiting' }, OVER, OVER]);
    const other = begin('second-factor');
    const second = open(other.attempt.key);
    await answer(second.ticket, await phone.nextCode());
    assert.equal(other.attempt.make(wanted('laptop', 'x')), false);
  });

  it('is asked for once, with a user and a question of its own, and with those that are there', async () => {
    const { add, begin, open, answer, phone, page } = await atPage();
    const first = await add('laptop');
    const seen = [];
    for (let count = 0; count < 2; count++) {
      const { attempt } = begin('passkey');
      const { ticket } = open(attempt.key);
      await answer(ticket, await phone.nextCode());
      assert.deepEqual([attempt.make(wanted('key', 'TaskWarrant on pc (key)')), attempt.make(wanted('other', 'x'))], [true, false]);
      const making = await page.next(ticket);
      assert.ok(making.status === 'make');
      assert.deepEqual([making.name, making.ids, making.algorithms], ['TaskWarrant on pc (key)', [first.id], [-8, -7, -257]]);
      seen.push(making.user, making.challenge);
    }
    assert.equal(new Set(seen).size, 4);
  });

  const making = async () => {
    const all = await atPage();
    const { attempt } = all.begin('passkey');
    const { ticket } = all.open(attempt.key);
    await all.answer(ticket, await all.phone.nextCode());
    const records = { count: 0, works: true };
    const ends: string[] = [];
    attempt.make({ ...wanted('laptop'), record: () => { records.count += 1; return records.works; }, ended: (changed) => void ends.push(changed) });
    const step = await all.page.next(ticket);
    assert.ok(step.status === 'make');
    return { ...all, attempt, ticket, records, ends, challenge: step.challenge, key: new Authenticator() };
  };

  it('is not kept when it can\'t be used, when it never verifies, or when another one is used for it', async () => {
    const { page, ticket, challenge, key, attempt, signIn, records, disk } = await making();
    const writes = disk.writes;
    const refused = await page.made(ticket, key.make(challenge, { flags: 0b100_0001 }));
    assert.ok(refused.status === 'wrong');
    assert.ok((await page.made(ticket, key.make(challenge))).status === 'wrong', 'the first question once more');
    const { status } = await page.made(ticket, key.make(refused.challenge));
    assert.equal(status, 'over', 'the third time');
    assert.deepEqual([await attempt.changed(), signIn.state.passkeys, records.count, disk.writes], ['not_usable', [], 0, writes]);

    const again = await making();
    const made = await again.page.made(again.ticket, again.key.make(again.challenge));
    assert.ok(made.status === 'use');
    assert.deepEqual(await again.page.made(again.ticket, again.key.make(made.challenge)), OVER, 'one is enough');
    assert.equal((await again.page.used(again.ticket, new Authenticator('ES256', again.key.id).use(made.challenge))).status, 'wrong');
    assert.deepEqual([again.signIn.state.passkeys, again.records.count], [[], 0]);
  });

  it('is not kept when it can\'t be recorded or written, and the terminal hears it', async () => {
    for (const outcome of ['not_recorded', 'not_saved'] as const) {
      const { page, ticket, challenge, key, attempt, signIn, records, disk, ends } = await making();
      records.works = outcome !== 'not_recorded';
      disk.works = false;
      const made = await page.made(ticket, key.make(challenge));
      assert.ok(made.status === 'use');
      assert.deepEqual([await page.used(ticket, key.use(made.challenge)), await attempt.changed(), signIn.state.passkeys], [{ status: outcome }, outcome, []]);
      assert.deepEqual(ends, [outcome], 'also when the terminal never asks');
    }
  });

  it('that a lock overtakes: before it is written there is none, and while it is written nobody says so', async () => {
    const before = await making();
    const made = await before.page.made(before.ticket, before.key.make(before.challenge));
    assert.ok(made.status === 'use');
    before.signIn.interrupt();
    assert.deepEqual([await before.page.used(before.ticket, before.key.use(made.challenge)), await before.attempt.changed(), before.signIn.state.passkeys], [OVER, 'over', []]);

    const during = await making();
    const step = await during.page.made(during.ticket, during.key.make(during.challenge));
    assert.ok(step.status === 'use');
    during.disk.during = () => { during.signIn.interrupt(); };
    assert.deepEqual([await during.page.used(during.ticket, during.key.use(step.challenge)), await during.attempt.changed(), during.signIn.state.passkeys], [{ status: 'done' }, 'done', [during.key.id]]);
  });

  it('may take longer than a sign-in, and may be wrong twice after wrong answers there', async () => {
    const { add, begin, open, answer, phone, page, runtime } = await atPage();
    await add('laptop');
    const { attempt } = begin('passkey');
    const { ticket } = open(attempt.key);
    for (let count = 0; count < 2; count++) await answer(ticket, '000000');
    assert.deepEqual(await answer(ticket, await phone.nextCode()), { status: 'signed_in' });
    await runtime.advance(5 * MINUTE);
    attempt.make(wanted('phone', 'x'));
    const step = await page.next(ticket);
    assert.ok(step.status === 'make');
    const key = new Authenticator();
    const wrong = await page.made(ticket, key.make(step.challenge, { flags: 0b100_0001 }));
    assert.ok(wrong.status === 'wrong');
    assert.equal((await page.made(ticket, key.make(wrong.challenge))).status, 'use');
  });

  it('is written once, also when the page says twice that it was used', async () => {
    const { page, ticket, challenge, key, attempt, records } = await making();
    const made = await page.made(ticket, key.make(challenge));
    assert.ok(made.status === 'use');
    const first = page.used(ticket, key.use(made.challenge));
    const second = page.used(ticket, key.use(attempt.asking.challenge));
    assert.deepEqual([await second, await first, records.count], [OVER, { status: 'done' }, 1]);
  });

  it('has ten minutes, and then nothing is changed', async () => {
    const { page, ticket, attempt, runtime, signIn, challenge, key } = await making();
    await runtime.advance(10 * MINUTE);
    assert.deepEqual([await attempt.changed(), await page.made(ticket, key.make(challenge)), signIn.state.passkeys], ['over', OVER, []]);
  });
});
