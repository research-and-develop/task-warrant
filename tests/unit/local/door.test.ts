import assert from 'node:assert/strict';
import { it } from 'node:test';

import { Door } from '../../../src/local/door.ts';

const guest = (name: string, gone: string[]) => ({ destroy: () => void gone.push(name) });

it('when it is full the oldest stranger goes, each time another one', () => {
  const gone: string[] = [];
  const door = new Door(2);
  for (const name of ['1', '2', '3', '4']) door.enter(guest(name, gone));
  assert.deepEqual(gone, ['1', '2']);
});

it('strangers never push out somebody with a key, nor one name another', () => {
  const gone: string[] = [];
  const door = new Door(2);
  const known = guest('operator', gone);
  door.enter(known);
  door.recognise(known, 'operator');
  for (let count = 0; count < 10; count++) door.enter(guest('stranger', gone));
  for (let count = 0; count < 10; count++) door.recognise(guest('agent', gone), 'client-a');
  assert.deepEqual([...new Set(gone)], ['stranger', 'agent']);
  assert.equal(gone.length, 16);
});

it('who has left makes room', () => {
  const gone: string[] = [];
  const door = new Door(1);
  const [first, second] = [guest('1', gone), guest('2', gone)];
  door.enter(first);
  door.leave(first);
  door.recognise(second, 'a');
  door.leave(second);
  door.recognise(guest('3', gone), 'a');
  door.enter(guest('4', gone));
  assert.deepEqual(gone, []);
});
