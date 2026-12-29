/** Reed-Solomon over the 256 numbers that a QR code calculates with: what lets a phone read a code that is partly covered. */

/** Multiplies as polynomials over two, modulo x^8 + x^4 + x^3 + x^2 + 1. */
export function times(a: number, b: number): number {
  let product = 0;
  for (let bit = 7; bit >= 0; bit--) {
    product = (product << 1) ^ ((product >> 7) * 0x11d);
    product ^= ((b >> bit) & 1) * a;
  }
  return product;
}

/** (x - 1)(x - 2)(x - 4)… with `count` factors, without its leading 1. */
function divisorOf(count: number): readonly number[] {
  let divisor: readonly number[] = Array.from({ length: count }, (_, index) => (index === count - 1 ? 1 : 0));
  let root = 1;
  for (let factor = 0; factor < count; factor++) {
    divisor = divisor.map((value, index) => times(value, root) ^ (divisor[index + 1] ?? 0));
    root = times(root, 2);
  }
  return divisor;
}

export function correctionOf(data: readonly number[], count: number): readonly number[] {
  const divisor = divisorOf(count);
  let rest: readonly number[] = divisor.map(() => 0);
  for (const byte of data) {
    const factor = byte ^ (rest[0] ?? 0);
    rest = divisor.map((value, index) => (rest[index + 1] ?? 0) ^ times(value, factor));
  }
  return rest;
}
