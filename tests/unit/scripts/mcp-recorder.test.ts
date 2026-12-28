/** The recorder passes on every byte, writes down both sides, and ends with either of them. */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { it } from 'node:test';

import { readRecording } from '../../../scripts/lib/mcp-recording.ts';

const RECORDER = path.resolve(import.meta.dirname, '../../../scripts/lib/mcp-recorder.ts');
/** Sends back what it gets and ends with code 3 when its input ends. */
const ECHO = "process.stdin.on('data', (d) => process.stdout.write(d)).on('end', () => { process.exitCode = 3; });";

it('stands between a client and a server without changing anything', async () => {
  const folder = mkdtempSync(path.join(tmpdir(), 'twarrant-recorder-'));
  try {
    const file = path.join(folder, 'recording.jsonl');
    const child = spawn(process.execPath, [RECORDER, file, process.execPath, '--eval', ECHO], { stdio: ['pipe', 'pipe', 'inherit'] });
    let heard = '';
    child.stdout.setEncoding('utf8').on('data', (text: string) => {
      heard += text;
      if (heard.endsWith('not json\n')) child.stdin.end();
    });
    child.stdin.write('{"id":1,"text":"é😀"}\nnot json\n');
    await new Promise((resolve) => child.once('close', resolve));
    assert.equal(heard, '{"id":1,"text":"é😀"}\nnot json\n');
    const entries = readRecording(readFileSync(file, 'utf8'));
    const said = (from: string) => entries.flatMap((entry) => (entry.kind === 'message' && entry.from === from ? [entry.message] : []));
    assert.deepEqual(said('client'), [{ id: 1, text: 'é😀' }, 'not json']);
    assert.deepEqual(said('server'), said('client'));
    assert.deepEqual(entries.map(({ kind }) => kind).filter((kind) => kind !== 'message'), ['started', 'input-closed', 'ended']);
    assert.deepEqual(entries.flatMap((entry) => (entry.kind === 'ended' ? [entry.code] : [])), [3]);
    assert.deepEqual(entries.flatMap((entry) => (entry.kind === 'started' ? [entry.client] : [])), [process.pid]);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});
