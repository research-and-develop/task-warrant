import assert from 'node:assert/strict';
import { PassThrough } from 'node:stream';
import { it } from 'node:test';

import { stdioOf, writeAll } from '../../../src/cli/stdio.ts';

type Write = NonNullable<Parameters<typeof writeAll>[1]>;

/** A pipe that takes at most `room` bytes at a time and is full at every second attempt. */
function pipe(room: number) {
  const taken: number[] = [];
  let attempts = 0;
  const write: Write = (_fd, bytes, offset, length, _position, done) => {
    attempts += 1;
    if (attempts % 2 === 1) {
      setImmediate(done, Object.assign(new Error('full'), { code: 'EAGAIN' }), 0);
      return;
    }
    const count = Math.min(room, length);
    taken.push(...bytes.subarray(offset, offset + count));
    setImmediate(done, null, count);
  };
  return { write, text: () => Buffer.from(taken).toString() };
}

it('a full pipe and a partial write lose nothing and repeat nothing', async () => {
  const { write, text } = pipe(3);
  await writeAll(Buffer.from('0123456789é'), write);
  assert.equal(text(), '0123456789é');
});

it('any other error is passed on', async () => {
  const broken: Write = (_fd, _bytes, _offset, _length, _position, done) => {
    done(Object.assign(new Error('gone'), { code: 'EPIPE' }), 0);
  };
  await assert.rejects(writeAll(new Uint8Array(1), broken), { code: 'EPIPE' });
});

it('reading that fails counts as the end', async () => {
  const stdin = new PassThrough();
  const stdio = stdioOf({ ...process, stdin: stdin as unknown as NodeJS.Process['stdin'] });
  const ended = new Promise<void>((resolve) => { stdio.read(() => {}, resolve); });
  stdin.destroy(new Error('EIO'));
  await ended;
});
