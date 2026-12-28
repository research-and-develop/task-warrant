import assert from 'node:assert/strict';
import { it } from 'node:test';

import { Outbox } from '../../../../src/mcp/protocol/index.ts';
import { settle } from '../../service/fakes.ts';

/** A reader that takes a write only when the test says so. */
function setUp(maxWaitingBytes = 1_000) {
  const writes: { readonly text: string; readonly done: () => void; readonly fail: () => void }[] = [];
  const seen = { gone: 0, atOnce: 0 };
  const outbox = new Outbox({
    maxWaitingBytes,
    onGone: () => { seen.gone += 1; },
    write: (bytes) => {
      const { promise, resolve, reject } = Promise.withResolvers<void>();
      seen.atOnce += 1;
      const text = Buffer.from(bytes).toString();
      const end = (settleIt: () => void) => () => { seen.atOnce -= 1; settleIt(); };
      writes.push({ text, done: end(resolve), fail: end(() => { reject(new Error('EPIPE')); }) });
      return promise;
    },
  });
  return { outbox, writes, seen };
}

const isIdle = async (outbox: Outbox): Promise<boolean> => {
  let idle = false;
  void outbox.idle().then(() => { idle = true; });
  await settle();
  return idle;
};

it('writes one at a time, in order, and what waited goes out together', async () => {
  const { outbox, writes, seen } = setUp();
  outbox.send('one');
  outbox.send('twö');
  outbox.send('three');
  assert.deepEqual(writes.map(({ text }) => text), ['one\n']);
  assert.equal(await isIdle(outbox), false);
  writes[0]?.done();
  await settle();
  assert.deepEqual(writes.map(({ text }) => text), ['one\n', 'twö\nthree\n']);
  assert.equal(seen.atOnce, 1);
  writes[1]?.done();
  assert.equal(await isIdle(outbox), true);
  outbox.send('four');
  assert.equal(writes.at(-1)?.text, 'four\n', 'it starts again after a rest');
  assert.equal(seen.gone, 0);
});

it('is idle when nothing was sent', async () => {
  assert.equal(await isIdle(setUp().outbox), true);
});

it('a reader who leaves too much unread counts as gone, once, and gets nothing more', async () => {
  const { outbox, writes, seen } = setUp(20);
  outbox.send('123456789');
  outbox.send('123456789');
  assert.equal(seen.gone, 0, 'exactly the limit');
  outbox.send('');
  outbox.send('x');
  assert.equal(seen.gone, 1);
  assert.equal(await isIdle(outbox), false, 'the first write is still stuck');
  writes[0]?.fail();
  assert.equal(await isIdle(outbox), true);
  assert.deepEqual({ gone: seen.gone, writes: writes.length }, { gone: 1, writes: 1 });
});

it('gone stays gone when the stuck write gets through after all', async () => {
  const { outbox, writes, seen } = setUp(20);
  for (let i = 0; i < 3; i++) outbox.send('123456789');
  writes[0]?.done();
  assert.equal(await isIdle(outbox), true);
  assert.deepEqual({ gone: seen.gone, writes: writes.length }, { gone: 1, writes: 1 });
});

it('what was read no longer counts', async () => {
  const { outbox, writes, seen } = setUp(20);
  for (let i = 0; i < 10; i++) {
    outbox.send('123456789');
    writes.at(-1)?.done();
    await settle();
  }
  assert.deepEqual({ gone: seen.gone, writes: writes.length }, { gone: 0, writes: 10 });
});

it('a failed write means that the reader is gone', async () => {
  const { outbox, writes, seen } = setUp();
  outbox.send('one');
  outbox.send('two');
  writes[0]?.fail();
  assert.equal(await isIdle(outbox), true);
  outbox.send('three');
  assert.deepEqual({ gone: seen.gone, writes: writes.length }, { gone: 1, writes: 1 });
});
