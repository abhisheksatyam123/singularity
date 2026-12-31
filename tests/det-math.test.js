// Protects pinned IEEE-754 bit patterns of deterministic math helpers so cross-engine lockstep stays identical.
// Covers js/simulation/core/detMath.js.
import { describe, expect, test } from 'bun:test';
import { hypot, hypot3, sin, cos, atan2, pow } from '../js/simulation/core/detMath.js';

const f64 = new Float64Array(1);
const u32 = new Uint32Array(f64.buffer);
const i64 = new BigInt64Array(f64.buffer);
const IS_LE = new Uint8Array(new Uint16Array([1]).buffer)[0] === 1;
const HI = IS_LE ? 1 : 0;
const LO = IS_LE ? 0 : 1;

function hexBits(v) {
  f64[0] = v;
  return (u32[HI] >>> 0).toString(16).padStart(8, '0') + (u32[LO] >>> 0).toString(16).padStart(8, '0');
}

function toOrderedInt(x) {
  f64[0] = x;
  const b = i64[0];
  return b < 0n ? (0x8000000000000000n - b) : (b + 0x8000000000000000n);
}

function ulpDiff(a, b) {
  if (Number.isNaN(a) && Number.isNaN(b)) return 0n;
  if (a === b) return Object.is(a, b) ? 0n : 1n;
  if (!Number.isFinite(a) || !Number.isFinite(b)) return 999999n;
  const d = toOrderedInt(a) - toOrderedInt(b);
  return d < 0n ? -d : d;
}

describe('detMath pinned IEEE-754 bit patterns', () => {
  test('sin', () => {
    const cases = [
      [0, '0000000000000000'],
      [-0, '8000000000000000'],
      [0.5, '3fdeaee8744b05f0'],
      [-1.23456789, 'bfee354b7e843329'],
      [Math.PI / 2, '3ff0000000000000'],
      [Math.PI, '3ca1a62633145c07'],
      [-Math.PI, 'bca1a62633145c07'],
      [100.5, 'bf9fb3f833470ff1'],
      [1e12, 'bfe38f4477984352'],
      [-1e100, '3fd85c5e5b929359'],
    ];
    for (const [x, bits] of cases) expect(hexBits(sin(x))).toBe(bits);
  });

  test('cos', () => {
    const cases = [
      [0, '3ff0000000000000'],
      [0.5, '3fec1528065b7d50'],
      [-1.23456789, '3fd51d8ed14b6b82'],
      [Math.PI / 2, '3c91a62633145c07'],
      [Math.PI, 'bff0000000000000'],
      [100.5, '3feffc12adaecec2'],
      [1e12, '3fe9538731dff223'],
      [-1e100, '3fed9757496841f5'],
    ];
    for (const [x, bits] of cases) expect(hexBits(cos(x))).toBe(bits);
  });

  test('atan2', () => {
    const cases = [
      [0, 0, '0000000000000000'],
      [-0, 0, '8000000000000000'],
      [0, -0, '400921fb54442d18'],
      [-0, -0, 'c00921fb54442d18'],
      [1, 1, '3fe921fb54442d18'],
      [-5.48, -6.5040000000000004, 'c003880eead98d24'],
      [3, -4, '4003fc176b7a8560'],
      [-1, 0, 'bff921fb54442d18'],
      [1, 0, '3ff921fb54442d18'],
    ];
    for (const [y, x, bits] of cases) expect(hexBits(atan2(y, x))).toBe(bits);
  });

  test('hypot and hypot3', () => {
    expect(hexBits(hypot(0, 0))).toBe('0000000000000000');
    expect(hexBits(hypot(3, 4))).toBe('4014000000000000');
    expect(hexBits(hypot(-5.48, -6.5040000000000004))).toBe('4021027b4185c7e7');
    expect(hexBits(hypot(-4.932, -10.84))).toBe('4027d1892701dc6a');
    expect(hexBits(hypot(0.62, 0.92))).toBe('3ff1c0292abda221');
    expect(hexBits(hypot3(3, 4, 12))).toBe('402a000000000000');
    expect(hexBits(hypot3(-1.5, 2.5, -3.5))).toBe('4012388ac0059c28');
  });

  test('pow', () => {
    const cases = [
      [0.9, 4, '3fe4fec56d5cfaae'],
      [0.9, 5, '3fe2e54b48d3ae6a'],
      [0.9, 64, '3f5351296debd535'],
      [2, 10, '4090000000000000'],
      [2, -3, '3fc0000000000000'],
      [10, 0.7, '40140c28430012e7'],
      [0.5, 0.6, '3fe51cb453b9536c'],
      [47, 0.7, '402d9d3577e6a57b'],
    ];
    for (const [b, e, bits] of cases) expect(hexBits(pow(b, e))).toBe(bits);
  });
});

describe('detMath accuracy and special values', () => {
  test('sin/cos stay within 1 ulp over wide range including huge values', () => {
    for (let i = -500; i <= 500; i++) {
      const a = i * 0.0173;
      const b = i * (Math.PI / 4);
      expect(ulpDiff(sin(a), Math.sin(a)) <= 1n).toBe(true);
      expect(ulpDiff(cos(a), Math.cos(a)) <= 1n).toBe(true);
      expect(ulpDiff(sin(b), Math.sin(b)) <= 1n).toBe(true);
      expect(ulpDiff(cos(b), Math.cos(b)) <= 1n).toBe(true);
    }
    for (const x of [1e6, 1e12, 1e20, 1e100, -1e15, -1e100]) {
      expect(ulpDiff(sin(x), Math.sin(x)) <= 1n).toBe(true);
      expect(ulpDiff(cos(x), Math.cos(x)) <= 1n).toBe(true);
    }
    expect(Object.is(sin(-0), -0)).toBe(true);
    expect(Object.is(sin(0), 0)).toBe(true);
    expect(Number.isNaN(sin(Infinity))).toBe(true);
    expect(Number.isNaN(cos(-Infinity))).toBe(true);
    expect(Number.isNaN(sin(NaN))).toBe(true);
  });

  test('atan2 stays within 1 ulp and preserves quadrant/Inf/NaN semantics', () => {
    for (let y = -10; y <= 10; y += 2) {
      for (let x = -10; x <= 10; x += 2) {
        expect(ulpDiff(atan2(y * 0.37, x * 0.71), Math.atan2(y * 0.37, x * 0.71)) <= 1n).toBe(true);
      }
    }
    expect(ulpDiff(atan2(Infinity, Infinity), Math.atan2(Infinity, Infinity)) <= 1n).toBe(true);
    expect(ulpDiff(atan2(-Infinity, -Infinity), Math.atan2(-Infinity, -Infinity)) <= 1n).toBe(true);
    expect(Number.isNaN(atan2(NaN, 1))).toBe(true);
    expect(Number.isNaN(atan2(1, NaN))).toBe(true);
  });

  test('pow stays within 4 ulp across armor/builder/terrain ranges and matches edge specs', () => {
    for (let k = 0; k <= 100; k++) {
      expect(ulpDiff(pow(0.9, k), Math.pow(0.9, k)) <= 2n).toBe(true);
    }
    for (let n = 1; n <= 64; n++) {
      expect(ulpDiff(pow(n, 0.7), Math.pow(n, 0.7)) <= 4n).toBe(true);
      expect(ulpDiff(pow(n * 0.015, 0.6), Math.pow(n * 0.015, 0.6)) <= 4n).toBe(true);
    }
    expect(pow(0, 0)).toBe(1);
    expect(pow(0, 2)).toBe(0);
    expect(pow(0, -1)).toBe(Infinity);
    expect(pow(-2, 3)).toBe(-8);
    expect(pow(-2, 2)).toBe(4);
    expect(Number.isNaN(pow(-2, 0.5))).toBe(true);
    expect(Number.isNaN(pow(1, Infinity))).toBe(true);
    expect(Number.isNaN(pow(-1, Infinity))).toBe(true);
    expect(pow(NaN, 0)).toBe(1);
  });
});
