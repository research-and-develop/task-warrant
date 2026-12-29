/**
 * Two proofs. The fingerprints are of codes that were compared on 2026-12-29, square
 * by square and for 212 texts, with those of qrcode-terminal, the library in npm. And
 * a reader, written the other way round, gets the text back out of every length.
 * Codes with a tail were read by jsQR, another library in npm, on 2026-12-29.
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { it } from 'node:test';

import { correctionOf, times } from '../../../../src/kit/qr/correction.ts';
import { qrCode, type Squares } from '../../../../src/kit/qr/index.ts';

const MASKS: readonly ((r: number, c: number) => number)[] = [
  (r, c) => (r + c) % 2, (r) => r % 2, (_, c) => c % 3, (r, c) => (r + c) % 3, (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2,
  (r, c) => ((r * c) % 2) + ((r * c) % 3), (r, c) => (((r * c) % 2) + ((r * c) % 3)) % 2, (r, c) => (((r + c) % 2) + ((r * c) % 3)) % 2,
];

/** Whether a square belongs to the frame of a code of versions 1 to 5. */
function isFrame(size: number, r: number, c: number): boolean {
  const corner = (r < 9 && c < 9) || (r < 9 && c >= size - 8) || (r >= size - 8 && c < 9);
  const small = size > 21 && Math.abs(r - (size - 7)) <= 2 && Math.abs(c - (size - 7)) <= 2;
  return corner || small || r === 6 || c === 6;
}

function bytesOf(code: Squares): { readonly level: number; readonly bytes: readonly number[] } {
  const size = code.length;
  const dark = (r: number, c: number) => (code[r]?.[c] === true ? 1 : 0);
  // The five bits that say level and mask, from the row beside the first finder, without the pattern that is laid over them.
  const format = [0, 1, 2, 3, 4].reduce((bits, c) => (bits << 1) | dark(8, c), 0) ^ 0b10101;
  const mask = MASKS[format & 7] ?? assert.fail('no mask');
  const columns = Array.from({ length: size }, (_, c) => size - 1 - c).filter((c) => c !== 6);
  const bits: number[] = [];
  for (let pair = 0; pair < columns.length; pair += 2) {
    for (let step = 0; step < size; step++) {
      const r = (pair / 2) % 2 === 0 ? size - 1 - step : step;
      for (const c of columns.slice(pair, pair + 2)) if (!isFrame(size, r, c)) bits.push(dark(r, c) ^ (mask(r, c) === 0 ? 1 : 0));
    }
  }
  return { level: format >> 3, bytes: Array.from({ length: Math.floor(bits.length / 8) }, (_, at) => Number.parseInt(bits.slice(8 * at, 8 * at + 8).join(''), 2)) };
}

/** Made by that other library. */
const FINGERPRINTS = ['f195dbbdf146dae0', '1b4479a186c2f2ea', '684a89818d7f3dd3'];

const CORRECTION: Readonly<Record<number, number>> = { 21: 7, 25: 10, 29: 15, 33: 20, 37: 26 };

function read(code: Squares): string {
  const { level, bytes } = bytesOf(code);
  assert.equal(level, 1, 'the lowest level');
  // Every root of the divisor gives zero: then no byte is wrong.
  let root = 1;
  for (let count = 0; count < (CORRECTION[code.length] ?? assert.fail('size')); count++) {
    assert.equal(bytes.reduce((sum, byte) => times(sum, root) ^ byte, 0), 0, `check ${count}`);
    root = times(root, 2);
  }
  let bits = bytes.map((byte) => byte.toString(2).padStart(8, '0')).join('');
  const take = (count: number) => {
    const value = Number.parseInt(bits.slice(0, count), 2);
    bits = bits.slice(count);
    return value;
  };
  assert.equal(take(4), 4, 'bytes');
  const text = Array.from({ length: take(8) }, () => String.fromCharCode(take(8))).join('');
  if (bits.length < 4 || take(4) === 0) return text;
  const length = take(9);
  const letters = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ $%*+-./:';
  const pairs = Array.from({ length: Math.floor(length / 2) }, () => { const value = take(11); return `${letters[Math.floor(value / 45)]}${letters[value % 45]}`; });
  return `${text}${pairs.join('')}${length % 2 === 0 ? '' : letters[take(6)]}`;
}

it('can be read, for every length that fits', () => {
  for (let length = 0; length <= 106; length++) {
    const text = Array.from({ length }, (_, at) => String.fromCharCode(32 + ((at * 31 + length) % 95))).join('');
    assert.equal(read(qrCode(text) ?? assert.fail('no code')), text);
  }
});

it('can be read with a tail of any length, and is smaller', () => {
  const letters = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ $%*+-./:';
  for (let length = 0; length <= 100; length++) {
    const tail = Array.from({ length }, (_, at) => letters[(at * 7 + length) % 45]).join('');
    assert.equal(read(qrCode('Text: ', tail) ?? assert.fail('no code')), `Text: ${tail}`);
  }
  const [name, secret] = [`otpauth://totp/TaskWarrant:${'x'.repeat(19)}?secret=`, 'A'.repeat(32)];
  assert.deepEqual([qrCode(name, secret)?.length, qrCode(name + secret)?.length], [33, 37]);
  assert.equal(qrCode('a', 'b'), null);
  assert.equal(qrCode('a', 'A'.repeat(500)), null);
});

it('is the code that another library makes', () => {
  const print = (text: string) => createHash('sha256').update((qrCode(text) ?? []).map((row) => row.map(Number).join('')).join('\n')).digest('hex').slice(0, 16);
  assert.deepEqual(['A', 'https://example.test/', 'otpauth://totp/TaskWarrant:my-pc?secret=JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP&issuer=TaskWarrant'].map(print), FINGERPRINTS);
});

it('refuses what is too long, or not the same everywhere', () => {
  for (const text of ['x'.repeat(107), 'ä', 'a\nb']) assert.equal(qrCode(text), null);
});

it('the correction of the example in the standard, annex I', () => {
  const data = [0x10, 0x20, 0x0c, 0x56, 0x61, 0x80, 0xec, 0x11, 0xec, 0x11, 0xec, 0x11, 0xec, 0x11, 0xec, 0x11];
  assert.deepEqual(correctionOf(data, 10), [0xa5, 0x24, 0xd4, 0xc1, 0xed, 0x36, 0xc7, 0x87, 0x2c, 0x55]);
});
