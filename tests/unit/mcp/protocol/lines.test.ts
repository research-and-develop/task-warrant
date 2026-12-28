import assert from 'node:assert/strict';
import { it } from 'node:test';

import { type Line, LineReader } from '../../../../src/mcp/protocol/index.ts';

function reader(maxBytes = 100) {
  const lines: (string | null)[] = [];
  const problems: string[] = [];
  const onLine = (line: Line) => {
    lines.push(line.ok ? line.text : null);
    if (!line.ok) problems.push(line.problem);
  };
  const reads = new LineReader(maxBytes, onLine);
  return { lines, problems, push: (bytes: Uint8Array | string) => { reads.push(typeof bytes === 'string' ? Buffer.from(bytes) : bytes); } };
}

it('a message arrives whole wherever it is cut, also inside a character', () => {
  const text = '{"a":"é漢😀\u2028"}\r\n{"b":2}\n';
  const bytes = Buffer.from(text);
  for (let cut = 0; cut <= bytes.length; cut++) {
    const { lines, push } = reader();
    push(bytes.subarray(0, cut));
    push(bytes.subarray(cut));
    assert.deepEqual(lines, ['{"a":"é漢😀\u2028"}\r', '{"b":2}'], `cut at ${cut}`);
  }
  const { lines, push } = reader();
  for (const byte of bytes) push(new Uint8Array([byte]));
  assert.equal(lines.length, 2);
});

it('what follows the last line end is never a line', () => {
  const { lines, push } = reader();
  push('{"a":1}\n{"b":2}');
  assert.deepEqual(lines, ['{"a":1}']);
});

it('empty lines are skipped', () => {
  const { lines, push } = reader();
  push('\n\r\n \t\nx\n\n');
  assert.deepEqual(lines, ['x']);
});

it('a line of exactly the limit passes, one byte more is reported once and dropped to its end', () => {
  const { lines, problems, push } = reader(10);
  push(`${'x'.repeat(10)}\n${'y'.repeat(11)}`);
  assert.deepEqual(problems, ['too-long'], 'reported before its end');
  push('yyy\n');
  push('z\n');
  assert.deepEqual(lines, ['x'.repeat(10), null, 'z']);
  assert.deepEqual(problems, ['too-long']);
});

it('the limit counts bytes, not characters', () => {
  const { problems, push } = reader(10);
  push(`${'é'.repeat(6)}\n`);
  assert.deepEqual(problems, ['too-long']);
});

it('a broken character is refused, not replaced, and the next line is read', () => {
  const { lines, problems, push } = reader();
  push(new Uint8Array([0x22, 0xc3, 0x22, 0x0a]));
  push('ok\n');
  assert.deepEqual({ lines, problems }, { lines: [null, 'ok'], problems: ['not-utf8'] });
});

it('a byte order mark is kept, so the JSON parser can refuse it', () => {
  const { lines, push } = reader();
  push('\ufeffx\n');
  assert.deepEqual(lines, ['\ufeffx']);
});

it('a line of 100 MiB costs no memory', () => {
  const { problems, push } = reader(1_000);
  const chunk = new Uint8Array(1024 * 1024).fill(0x78);
  const before = process.memoryUsage().arrayBuffers;
  for (let i = 0; i < 100; i++) push(chunk);
  const grown = process.memoryUsage().arrayBuffers - before;
  assert.deepEqual(problems, ['too-long']);
  assert.ok(grown < 1024 * 1024, `${grown} bytes more`);
});
