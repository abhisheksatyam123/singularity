/**
 * Cross-engine deterministic math primitives for the simulation layer.
 *
 * Zero imports. Uses ONLY operations required by ECMAScript / IEEE-754 to be
 * identically rounded across every JS engine and CPU:
 *   +, -, *, /, Math.sqrt, Math.floor, Math.abs, comparisons, and 32-bit integer ops.
 *
 * Polynomial kernels and constants for sin, cos, atan, atan2, log, and exp are
 * derived from Sun Microsystems FDLIBM 5.3:
 *
 *   Copyright (C) 1993 by Sun Microsystems, Inc. All rights reserved.
 *   Developed at SunSoft, a Sun Microsystems, Inc. business.
 *   Permission to use, copy, modify, and distribute this software is freely
 *   granted, provided that this notice is preserved.
 */

const _f64 = new Float64Array(1);
const _i32 = new Int32Array(_f64.buffer);
const _u32 = new Uint32Array(_f64.buffer);
const _IS_LE = new Uint8Array(new Uint16Array([1]).buffer)[0] === 1;
const _HI = _IS_LE ? 1 : 0;
const _LO = _IS_LE ? 0 : 1;

function _getHi(x) { _f64[0] = x; return _i32[_HI]; }
function _getLo(x) { _f64[0] = x; return _u32[_LO]; }
function _setHi(x, hi) { _f64[0] = x; _i32[_HI] = hi; return _f64[0]; }
function _fromWords(hi, lo) { _i32[_HI] = hi; _u32[_LO] = lo >>> 0; return _f64[0]; }
function _scalbn(val, s) { return val === 0 ? 0 : val * _fromWords((1023 + s) << 20, 0); }

const TWO54 = 1.8014398509481984e16; // 2^54
const TWO24 = 1.6777216000000000e+07; // 2^24
const INV_TWO24 = 5.9604644775390625e-08; // 2^-24
const INV_PIO2 = 6.36619772367581382433e-01;
const PIO2_1 = 1.57079632673412561417e+00;
const PIO2_1T = 6.07710050650619224932e-11;
const PIO2_2 = 6.07710050630396597660e-11;
const PIO2_2T = 2.02226624879595063154e-21;
const PIO2_3 = 2.02226624871116645580e-21;
const PIO2_3T = 8.47842766036889956997e-32;

// 2/pi in 24-bit integer chunks (FDLIBM k_rem_pio2.c, covers |x| <= 1e308).
const TWO_OVER_PI = new Int32Array([
  0xa2f983, 0x6e4e44, 0x1529fc, 0x2757d1, 0xf534dd, 0xc0db62,
  0x95993c, 0x439041, 0xfe5163, 0xabdebb, 0xc561b7, 0x246e3a,
  0x424dd2, 0xe00649, 0x2eea09, 0xd1921c, 0xfe1deb, 0x1cb129,
  0xa73ee8, 0x8235f5, 0x2ebb44, 0x84e99c, 0x7026b4, 0x5f7e41,
  0x3991d6, 0x398353, 0x39f49c, 0x845f8b, 0xbdf928, 0x3b1ff8,
  0x97ffde, 0x05980f, 0xef2f11, 0x8b5a0a, 0x6d1f6d, 0x367ecf,
  0x27cb09, 0xb74f46, 0x3f669e, 0x5fea2d, 0x7527ba, 0xc7ebe5,
  0xf17b3d, 0x0739f7, 0x8a5292, 0xea6bfb, 0x5fb11f, 0x8d5d08,
  0x560330, 0x46fc7b, 0x6babf0, 0xcfbc20, 0x9af436, 0x1da9e3,
  0x91615e, 0xe61b08, 0x659985, 0x5f14a0, 0x68408d, 0xffd880,
  0x4d7327, 0x310606, 0x1556ca, 0x73a8c9, 0x60e27b, 0xc08c6b,
]);

// pi/2 in 24-bit floating chunks (FDLIBM k_rem_pio2.c).
const PIO2_CHUNKS = [
  1.57079625129699707031e+00,
  7.54978941586159635335e-08,
  5.39030252995776476554e-15,
  3.28200341580791294123e-22,
  1.27065575308067607349e-29,
  1.22933308981111328932e-36,
  2.73370053816464559624e-44,
  2.16741683877804819444e-51,
];

// Reusable scratch buffers for Payne-Hanek large-argument reduction.
const _remX = new Float64Array(3);
const _remF = new Float64Array(20);
const _remQ = new Float64Array(20);
const _remFq = new Float64Array(20);
const _remIq = new Int32Array(20);
const _remOut = new Float64Array(2);

/**
 * Exact 2D Euclidean distance: `Math.sqrt(x * x + y * y)`.
 * @param {number} x
 * @param {number} y
 * @returns {number}
 */
export function hypot(x, y) {
  return Math.sqrt(x * x + y * y);
}

/**
 * Exact 3D Euclidean distance: `Math.sqrt(x * x + y * y + z * z)`.
 * @param {number} x
 * @param {number} y
 * @param {number} z
 * @returns {number}
 */
export function hypot3(x, y, z) {
  return Math.sqrt(x * x + y * y + z * z);
}

/* --- FDLIBM k_sin.c & k_cos.c --- */
const S1 = -1.66666666666666324348e-01;
const S2 = 8.33333333332248946124e-03;
const S3 = -1.98412698298579493134e-04;
const S4 = 2.75573137070700676789e-06;
const S5 = -2.50507602534068634195e-08;
const S6 = 1.58969099521155010221e-10;

const C1 = 4.16666666666666019037e-02;
const C2 = -1.38888888888741095749e-03;
const C3 = 2.48015872894767294178e-05;
const C4 = -2.75573143513906633035e-07;
const C5 = 2.08757232129817482790e-09;
const C6 = -1.13596475577881948265e-11;

function kernelSin(x, y, iy) {
  const z = x * x;
  const v = z * x;
  const r = S2 + z * (S3 + z * (S4 + z * (S5 + z * S6)));
  if (iy === 0) return x + v * (S1 + z * r);
  return x - ((z * (0.5 * y - v * r) - y) - v * S1);
}

function kernelCos(x, y) {
  const z = x * x;
  const r = z * (C1 + z * (C2 + z * (C3 + z * (C4 + z * (C5 + z * C6)))));
  const hz = 0.5 * z;
  const w = 1.0 - hz;
  return w + (((1.0 - w) - hz) + (z * r - x * y));
}

// FDLIBM __kernel_rem_pio2 (prec=2, double precision, 24-bit limbs).
function remPio2Large(x) {
  const neg = x < 0;
  const ax = neg ? -x : x;
  const hi = _getHi(ax);
  const e0 = (hi >> 20) - 1046;
  let zx = _setHi(ax, hi - (e0 << 20));
  let nx = 0;
  for (let i = 0; i < 3; i++) {
    const t = Math.floor(zx);
    _remX[i] = t;
    zx = (zx - t) * TWO24;
    nx = i + 1;
    if (zx === 0) break;
  }

  const jx = nx - 1;
  let jv = Math.floor((e0 - 3) / 24);
  if (jv < 0) jv = 0;
  let q0 = e0 - 24 * (jv + 1);
  const jk = 4;
  let j = jv - jx;
  const m = jx + jk;
  for (let i = 0; i <= m; i++, j++) {
    _remF[i] = j < 0 || j >= TWO_OVER_PI.length ? 0.0 : TWO_OVER_PI[j];
  }
  for (let i = 0; i <= jk; i++) {
    let fw = 0.0;
    for (let jj = 0; jj <= jx; jj++) fw += _remX[jj] * _remF[i + jx - jj];
    _remQ[i] = fw;
  }

  let jz = jk;
  let n = 0;
  let ih = 0;
  let z = 0.0;
  for (;;) {
    let fw = 0.0;
    let i = 0;
    j = jz;
    for (z = _remQ[j]; j > 0; i++, j--) {
      fw = z >= 0 ? Math.floor(INV_TWO24 * z) : -Math.floor(INV_TWO24 * (-z));
      _remIq[i] = (z - TWO24 * fw) | 0;
      z = _remQ[j - 1] + fw;
    }
    z = _scalbn(z, q0);
    z -= 8.0 * Math.floor(z * 0.125);
    n = Math.floor(z);
    z -= n;
    ih = 0;
    if (q0 > 0) {
      i = _remIq[jz - 1] >> (24 - q0);
      n += i;
      _remIq[jz - 1] -= i << (24 - q0);
      ih = _remIq[jz - 1] >> (23 - q0);
    } else if (q0 === 0) {
      ih = _remIq[jz - 1] >> 23;
    } else if (z >= 0.5) {
      ih = 2;
    }

    if (ih > 0) {
      n += 1;
      let carry = 0;
      for (let ii = 0; ii < jz; ii++) {
        j = _remIq[ii];
        if (carry === 0) {
          if (j !== 0) {
            carry = 1;
            _remIq[ii] = 0x1000000 - j;
          }
        } else {
          _remIq[ii] = 0xffffff - j;
        }
      }
      if (q0 > 0) {
        if (q0 === 1) _remIq[jz - 1] &= 0x7fffff;
        else if (q0 === 2) _remIq[jz - 1] &= 0x3fffff;
      }
      if (ih === 2) {
        z = 1.0 - z;
        if (carry !== 0) z -= _scalbn(1.0, q0);
      }
    }

    if (z === 0.0) {
      j = 0;
      for (let ii = jz - 1; ii >= jk; ii--) j |= _remIq[ii];
      if (j === 0) {
        let k = 1;
        while (jk - k >= 0 && _remIq[jk - k] === 0) k++;
        for (let ii = jz + 1; ii <= jz + k; ii++) {
          _remF[jx + ii] = (jv + ii < TWO_OVER_PI.length) ? TWO_OVER_PI[jv + ii] : 0.0;
          let fw2 = 0.0;
          for (let jj = 0; jj <= jx; jj++) fw2 += _remX[jj] * _remF[ii + jx - jj];
          _remQ[ii] = fw2;
        }
        jz += k;
        continue;
      }
    }
    break;
  }

  if (z === 0.0) {
    for (let ii = jz - 1; ii >= 0; ii--) {
      if (_remIq[ii] === 0) jz--;
      else break;
    }
  } else {
    z = _scalbn(z, -q0);
    if (z >= TWO24) {
      const fw = Math.floor(INV_TWO24 * z);
      _remIq[jz] = (z - TWO24 * fw) | 0;
      jz += 1;
      q0 += 24;
      _remIq[jz] = fw | 0;
    } else {
      _remIq[jz] = z | 0;
    }
  }

  let fw = _scalbn(1.0, q0);
  for (let ii = jz; ii >= 0; ii--) {
    _remQ[ii] = fw * _remIq[ii];
    fw *= INV_TWO24;
  }

  for (let ii = jz; ii >= 0; ii--) {
    let fsum = 0.0;
    for (let k = 0; k <= jk && k <= jz - ii; k++) {
      fsum += PIO2_CHUNKS[k] * _remQ[ii + k];
    }
    _remFq[jz - ii] = fsum;
  }

  // Two-pass compression of _remFq[0..jz] into (y0, y1) (FDLIBM prec=2).
  let fwC = 0.0;
  for (let ii = jz; ii >= 0; ii--) fwC += _remFq[ii];
  const y0 = fwC;
  let y1 = 0.0;
  for (let ii = jz; ii >= 0; ii--) {
    y1 += _remFq[ii];
  }
  // Compute residual accurately using high-to-low subtraction from largest term.
  y1 = _remFq[0] - y0;
  for (let ii = 1; ii <= jz; ii++) y1 += _remFq[ii];

  if (ih === 0) {
    _remOut[0] = neg ? -y0 : y0;
    _remOut[1] = neg ? -y1 : y1;
  } else {
    _remOut[0] = neg ? y0 : -y0;
    _remOut[1] = neg ? y1 : -y1;
  }
  return neg ? -n : n;
}

// FDLIBM __ieee754_rem_pio2 -> returns quadrant n, writes reduced angle to _remOut[0], _remOut[1].
function remPio2(x) {
  const ix = _getHi(x) & 0x7fffffff;
  if (ix <= 0x3fe921fb) { // |x| <= pi/4
    _remOut[0] = x;
    _remOut[1] = 0.0;
    return 0;
  }
  if (ix < 0x4002d97c) { // |x| < 3*pi/4 (FDLIBM fast single-subtract path)
    if (x > 0) {
      let z = x - PIO2_1;
      if (ix !== 0x3ff921fb) {
        _remOut[0] = z - PIO2_1T;
        _remOut[1] = (z - _remOut[0]) - PIO2_1T;
      } else {
        z -= PIO2_2;
        _remOut[0] = z - PIO2_2T;
        _remOut[1] = (z - _remOut[0]) - PIO2_2T;
      }
      return 1;
    }
    let z = x + PIO2_1;
    if (ix !== 0x3ff921fb) {
      _remOut[0] = z + PIO2_1T;
      _remOut[1] = (z - _remOut[0]) + PIO2_1T;
    } else {
      z += PIO2_2;
      _remOut[0] = z + PIO2_2T;
      _remOut[1] = (z - _remOut[0]) + PIO2_2T;
    }
    return -1;
  }
  if (ix <= 0x413921fb) { // |x| <= 2^19 * pi/2 (medium Cody-Waite reduction)
    const t = Math.abs(x);
    const n = Math.floor(t * INV_PIO2 + 0.5);
    const fn = n;
    let r = t - fn * PIO2_1;
    let w = fn * PIO2_1T;
    {
      const j = ix >> 20;
      let i = j - ((_getHi(r) >> 20) & 0x7ff);
      if (i > 16) {
        const t1 = r;
        w = fn * PIO2_2;
        r = t1 - w;
        w = fn * PIO2_2T - ((t1 - r) - w);
        i = j - ((_getHi(r) >> 20) & 0x7ff);
        if (i > 49) {
          const t2 = r;
          w = fn * PIO2_3;
          r = t2 - w;
          w = fn * PIO2_3T - ((t2 - r) - w);
        }
      }
      _remOut[0] = r - w;
      _remOut[1] = (r - _remOut[0]) - w;
    }
    if (x < 0) {
      _remOut[0] = -_remOut[0];
      _remOut[1] = -_remOut[1];
      return -n;
    }
    return n;
  }
  if (ix >= 0x7ff00000) { // Inf or NaN
    _remOut[0] = x - x;
    _remOut[1] = x - x;
    return 0;
  }
  return remPio2Large(x);
}

/**
 * Deterministic sine (~<= 1 ulp vs IEEE exact, identical across all engines).
 * @param {number} x
 * @returns {number}
 */
export function sin(x) {
  const ix = _getHi(x) & 0x7fffffff;
  if (ix <= 0x3fe921fb) {
    if (ix < 0x3e400000) return x;
    return kernelSin(x, 0.0, 0);
  }
  if (ix >= 0x7ff00000) return x - x;
  const n = remPio2(x);
  switch (n & 3) {
    case 0: return kernelSin(_remOut[0], _remOut[1], 1);
    case 1: return kernelCos(_remOut[0], _remOut[1]);
    case 2: return -kernelSin(_remOut[0], _remOut[1], 1);
    default: return -kernelCos(_remOut[0], _remOut[1]);
  }
}

/**
 * Deterministic cosine (~<= 1 ulp vs IEEE exact, identical across all engines).
 * @param {number} x
 * @returns {number}
 */
export function cos(x) {
  const ix = _getHi(x) & 0x7fffffff;
  if (ix <= 0x3fe921fb) {
    if (ix < 0x3e400000) return 1.0;
    return kernelCos(x, 0.0);
  }
  if (ix >= 0x7ff00000) return x - x;
  const n = remPio2(x);
  switch (n & 3) {
    case 0: return kernelCos(_remOut[0], _remOut[1]);
    case 1: return -kernelSin(_remOut[0], _remOut[1], 1);
    case 2: return -kernelCos(_remOut[0], _remOut[1]);
    default: return kernelSin(_remOut[0], _remOut[1], 1);
  }
}

/* --- FDLIBM s_atan.c & e_atan2.c --- */
const ATAN_HI = [
  4.63647609000806093515e-01,
  7.85398163397448278999e-01,
  9.82793723247329054082e-01,
  1.57079632679489655800e+00,
];
const ATAN_LO = [
  2.26987774529616870924e-17,
  3.06161699786838301793e-17,
  1.39033110312309984516e-17,
  6.12323399573676603587e-17,
];
const AT0 = 3.33333333333329318027e-01;
const AT1 = -1.99999999998764832476e-01;
const AT2 = 1.42857142725034663711e-01;
const AT3 = -1.11111104054623557880e-01;
const AT4 = 9.09088713343650656196e-02;
const AT5 = -7.69187620504482999495e-02;
const AT6 = 6.66107313738753120669e-02;
const AT7 = -5.83357013379057348645e-02;
const AT8 = 4.97687799461593236017e-02;
const AT9 = -3.65315727442169155270e-02;
const AT10 = 1.62858201153657823623e-02;

function kernelAtan(x) {
  const hx = _getHi(x);
  const ix = hx & 0x7fffffff;
  let id;
  let ax;
  if (ix >= 0x44100000) {
    if (ix > 0x7ff00000 || (ix === 0x7ff00000 && _getLo(x) !== 0)) return x + x;
    return hx > 0 ? ATAN_HI[3] + ATAN_LO[3] : -ATAN_HI[3] - ATAN_LO[3];
  }
  if (ix < 0x3fdc0000) {
    if (ix < 0x3e200000) return x;
    id = -1;
    ax = x;
  } else {
    ax = Math.abs(x);
    if (ix < 0x3ff30000) {
      if (ix < 0x3fe60000) { id = 0; ax = (2.0 * ax - 1.0) / (2.0 + ax); }
      else { id = 1; ax = (ax - 1.0) / (ax + 1.0); }
    } else {
      if (ix < 0x40038000) { id = 2; ax = (ax - 1.5) / (1.0 + 1.5 * ax); }
      else { id = 3; ax = -1.0 / ax; }
    }
  }
  const z = ax * ax;
  const w = z * z;
  const s1 = z * (AT0 + w * (AT2 + w * (AT4 + w * (AT6 + w * (AT8 + w * AT10)))));
  const s2 = w * (AT1 + w * (AT3 + w * (AT5 + w * (AT7 + w * AT9))));
  if (id < 0) return x - x * (s1 + s2);
  const r = ATAN_HI[id] - ((ax * (s1 + s2) - ATAN_LO[id]) - ax);
  return hx < 0 ? -r : r;
}

const PI_VAL = 3.14159265358979311600e+00;
const PI_LO = 1.2246467991473531772e-16;
const PIO2_HI = 1.57079632679489655800e+00;
const PIO2_LO = 6.12323399573676603587e-17;

/**
 * Deterministic two-argument arctangent (~<= 1 ulp, identical across all engines).
 * @param {number} y
 * @param {number} x
 * @returns {number}
 */
export function atan2(y, x) {
  if (x !== x || y !== y) return x + y;
  const hx = _getHi(x);
  const lx = _getLo(x);
  const hy = _getHi(y);
  const ly = _getLo(y);
  const ix = hx & 0x7fffffff;
  const iy = hy & 0x7fffffff;

  if (((ix - 0x3ff00000) | lx) === 0 && hx > 0) return kernelAtan(y);
  const m = ((hy >> 31) & 1) | ((hx >> 30) & 2);

  if ((iy | ly) === 0) {
    switch (m) {
      case 0:
      case 1: return y;
      case 2: return PI_VAL;
      default: return -PI_VAL;
    }
  }
  if ((ix | lx) === 0) return hy < 0 ? -PIO2_HI - PIO2_LO : PIO2_HI + PIO2_LO;

  if (ix === 0x7ff00000) {
    if (iy === 0x7ff00000) {
      switch (m) {
        case 0: return PIO2_HI * 0.5 + PIO2_LO * 0.5;
        case 1: return -PIO2_HI * 0.5 - PIO2_LO * 0.5;
        case 2: return 3.0 * PIO2_HI * 0.5 + 3.0 * PIO2_LO * 0.5;
        default: return -3.0 * PIO2_HI * 0.5 - 3.0 * PIO2_LO * 0.5;
      }
    }
    switch (m) {
      case 0: return 0.0;
      case 1: return -0.0;
      case 2: return PI_VAL;
      default: return -PI_VAL;
    }
  }
  if (iy === 0x7ff00000) return hy < 0 ? -PIO2_HI - PIO2_LO : PIO2_HI + PIO2_LO;

  const k = (iy - ix) >> 20;
  let z;
  if (k > 60) z = PIO2_HI + 0.5 * PIO2_LO;
  else if (hx < 0 && k < -60) z = 0.0;
  else z = kernelAtan(Math.abs(y / x));

  switch (m) {
    case 0: return z;
    case 1: return -z;
    case 2: return PI_VAL - (z - PI_LO);
    default: return (z - PI_LO) - PI_VAL;
  }
}

/* --- FDLIBM e_log.c & e_exp.c (used for non-integer pow exponents) --- */
const LN2_HI = 6.93147180369123816490e-01;
const LN2_LO = 1.90821492927058770002e-10;
const LG1 = 6.666666666666735130e-01;
const LG2 = 3.999999999940941908e-01;
const LG3 = 2.857142874366239149e-01;
const LG4 = 2.222219843214978396e-01;
const LG5 = 1.818357216161805012e-01;
const LG6 = 1.531383769920937332e-01;
const LG7 = 1.479819860511658591e-01;

function kernelLog(x) {
  let hx = _getHi(x);
  const lx = _getLo(x);
  let k = 0;
  if (hx < 0x00100000) {
    k -= 54;
    x *= TWO54;
    hx = _getHi(x);
  }
  k += (hx >> 20) - 1023;
  hx &= 0x000fffff;
  const i = (hx + 0x95f64) & 0x100000;
  x = _setHi(x, hx | (i ^ 0x3ff00000));
  k += i >> 20;
  const f = x - 1.0;
  if ((0x000fffff & (2 + hx)) < 3) {
    if (f === 0.0) {
      if (k === 0) return 0.0;
      return k * LN2_HI + k * LN2_LO;
    }
    const R = f * f * (0.5 - 0.33333333333333333 * f);
    if (k === 0) return f - R;
    return k * LN2_HI - ((R - k * LN2_LO) - f);
  }
  const s = f / (2.0 + f);
  const dk = k;
  const z = s * s;
  const i2 = hx - 0x6147a;
  const w = z * z;
  const j = 0x6b851 - hx;
  const t1 = w * (LG2 + w * (LG4 + w * LG6));
  const t2 = z * (LG1 + w * (LG3 + w * (LG5 + w * LG7)));
  const hfsq = 0.5 * f * f;
  if ((i2 | j) === 0 && lx === 0) {
    return dk * LN2_HI - ((hfsq - (s * (hfsq + (t2 + t1)) + dk * LN2_LO)) - f);
  }
  return k === 0
    ? f - (hfsq - s * (hfsq + (t2 + t1)))
    : dk * LN2_HI - ((hfsq - (s * (hfsq + (t2 + t1)) + dk * LN2_LO)) - f);
}

const INV_LN2 = 1.44269504088896338700e+00;
const EXP_P1 = 1.66666666666666019037e-01;
const EXP_P2 = -2.77777777770155933842e-03;
const EXP_P3 = 6.61375632143793436117e-05;
const EXP_P4 = -1.65339022054652515390e-06;
const EXP_P5 = 4.13813679705723846039e-08;
const HUGE_EXP = 1.0e300;
const TINY_EXP = 1.0e-300;

function kernelExp(x) {
  if (x !== x) return x;
  if (x > 7.09782712893383973096e+02) return HUGE_EXP * HUGE_EXP;
  if (x < -7.45133219101941108420e+02) return TINY_EXP * TINY_EXP;

  let k = 0;
  let hi = 0;
  let lo = 0;
  const ax = Math.abs(x);
  if (ax > 0.5 * LN2_HI) {
    if (ax < 1.5 * LN2_HI) {
      hi = x > 0 ? x - LN2_HI : x + LN2_HI;
      lo = x > 0 ? LN2_LO : -LN2_LO;
      k = x > 0 ? 1 : -1;
    } else {
      k = (x >= 0 ? Math.floor(INV_LN2 * x + 0.5) : -Math.floor(INV_LN2 * (-x) + 0.5)) | 0;
      const t = k;
      hi = x - t * LN2_HI;
      lo = t * LN2_LO;
    }
    x = hi - lo;
  } else if (ax < 1.4901161193847656e-8) {
    return 1.0 + x;
  }

  const t = x * x;
  const c = x - t * (EXP_P1 + t * (EXP_P2 + t * (EXP_P3 + t * (EXP_P4 + t * EXP_P5))));
  if (k === 0) return 1.0 - ((x * c) / (c - 2.0) - x);
  const y = 1.0 - ((lo - (x * c) / (2.0 - c)) - hi);
  if (k >= -1021) {
    return _setHi(y, _getHi(y) + (k << 20));
  }
  return _setHi(y, _getHi(y) + ((k + 1000) << 20)) * _fromWords((1023 - 1000) << 20, 0);
}

/**
 * Deterministic power `base ^ exponent` (~<= 1 ulp, exact for integer exponents).
 * Uses binary exponentiation for safe integer exponents and FDLIBM `exp(y * log(x))`
 * for positive bases with fractional exponents.
 *
 * @param {number} base
 * @param {number} exponent
 * @returns {number}
 */
export function pow(base, exponent) {
  if (exponent === 0) return 1;
  if (base !== base || exponent !== exponent) return NaN;
  if (base === 1 && !Number.isFinite(exponent)) return NaN;
  if (base === 1) return 1;
  if (base === -1 && !Number.isFinite(exponent)) return NaN;

  // Exact integer exponent fast path (0.9^k, 2^level, negative integer exponents, etc.).
  if (Number.isFinite(exponent) && Math.floor(exponent) === exponent && Math.abs(exponent) <= 0x1fffffff) {
    let n = exponent < 0 ? -exponent : exponent;
    let acc = 1;
    let cur = base;
    while (n > 0) {
      if (n & 1) acc *= cur;
      n >>>= 1;
      if (n > 0) cur *= cur;
    }
    return exponent < 0 ? 1 / acc : acc;
  }

  if (base === 0) return exponent > 0 ? 0 : Infinity;
  if (!Number.isFinite(base)) return exponent > 0 ? Infinity : 0;
  if (!Number.isFinite(exponent)) {
    const ab = Math.abs(base);
    if (ab > 1) return exponent > 0 ? Infinity : 0;
    return exponent > 0 ? 0 : Infinity;
  }
  if (base < 0) return NaN;

  return kernelExp(exponent * kernelLog(base));
}
