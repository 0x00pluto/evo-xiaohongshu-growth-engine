// @ts-check
'use strict';

/**
 * 自包含 QR（byte mode）→ SVG data URL。无 npm 依赖。
 * 覆盖常见 https 短链长度（自动选版本 1–10，纠错 M）。
 */

const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i += 1) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i += 1) GF_EXP[i] = GF_EXP[i - 255];
})();

/**
 * @param {number} a
 * @param {number} b
 */
function gfMul(a, b) {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

/**
 * @param {number[]} message
 * @param {number} ecLen
 */
function rsEncode(message, ecLen) {
  /** @type {number[]} */
  const generator = [1];
  for (let i = 0; i < ecLen; i += 1) {
    /** @type {number[]} */
    const next = new Array(generator.length + 1).fill(0);
    for (let j = 0; j < generator.length; j += 1) {
      next[j] ^= generator[j];
      next[j + 1] ^= gfMul(generator[j], GF_EXP[i]);
    }
    generator.length = 0;
    generator.push(...next);
  }
  const ecc = new Array(ecLen).fill(0);
  for (const byte of message) {
    const factor = byte ^ /** @type {number} */ (ecc[0]);
    ecc.shift();
    ecc.push(0);
    if (factor === 0) continue;
    for (let i = 0; i < ecLen; i += 1) {
      ecc[i] ^= gfMul(generator[i + 1], factor);
    }
  }
  return ecc;
}

/** @type {Array<{ ver: number; size: number; dataCodewords: number; ecPerBlock: number; blocks: number }>} */
const VERSIONS_M = [
  { ver: 1, size: 21, dataCodewords: 16, ecPerBlock: 10, blocks: 1 },
  { ver: 2, size: 25, dataCodewords: 28, ecPerBlock: 16, blocks: 1 },
  { ver: 3, size: 29, dataCodewords: 44, ecPerBlock: 26, blocks: 1 },
  { ver: 4, size: 33, dataCodewords: 64, ecPerBlock: 18, blocks: 2 },
  { ver: 5, size: 37, dataCodewords: 86, ecPerBlock: 24, blocks: 2 },
  { ver: 6, size: 41, dataCodewords: 108, ecPerBlock: 16, blocks: 4 },
  { ver: 7, size: 45, dataCodewords: 124, ecPerBlock: 18, blocks: 4 },
  { ver: 8, size: 49, dataCodewords: 154, ecPerBlock: 22, blocks: 4 },
  { ver: 9, size: 53, dataCodewords: 182, ecPerBlock: 22, blocks: 5 },
  { ver: 10, size: 57, dataCodewords: 216, ecPerBlock: 26, blocks: 5 },
];

/**
 * @param {string} text
 */
function pickVersion(text) {
  const bytes = Buffer.from(text, 'utf8');
  const need = bytes.length + (bytes.length > 255 ? 3 : 2) + 1; // mode + len + data rough
  for (const v of VERSIONS_M) {
    const capacity = v.dataCodewords - 2 - (v.ver >= 10 ? 1 : 0);
    if (bytes.length <= capacity - 1) return { ...v, bytes };
  }
  throw new Error('链接太长，做不出二维码');
}

/**
 * @param {ReturnType<typeof pickVersion>} info
 */
function buildDataCodewords(info) {
  const { bytes, ver, dataCodewords } = info;
  /** @type {number[]} */
  const bits = [];
  /**
   * @param {number} val
   * @param {number} len
   */
  const push = (val, len) => {
    for (let i = len - 1; i >= 0; i -= 1) bits.push((val >>> i) & 1);
  };
  push(0b0100, 4); // byte mode
  push(bytes.length, ver >= 10 ? 16 : 8);
  for (const b of bytes) push(b, 8);
  const maxBits = dataCodewords * 8;
  const terminators = Math.min(4, maxBits - bits.length);
  for (let i = 0; i < terminators; i += 1) bits.push(0);
  while (bits.length % 8 !== 0) bits.push(0);
  /** @type {number[]} */
  const codewords = [];
  for (let i = 0; i < bits.length; i += 8) {
    let v = 0;
    for (let j = 0; j < 8; j += 1) v = (v << 1) | bits[i + j];
    codewords.push(v);
  }
  const pad = [0xec, 0x11];
  let pi = 0;
  while (codewords.length < dataCodewords) {
    codewords.push(pad[pi % 2]);
    pi += 1;
  }
  return codewords.slice(0, dataCodewords);
}

/**
 * @param {number[]} data
 * @param {{ dataCodewords: number; ecPerBlock: number; blocks: number }} info
 */
function interleave(data, info) {
  const { blocks, ecPerBlock, dataCodewords } = info;
  const shortBlocks = blocks - (dataCodewords % blocks);
  const shortLen = Math.floor(dataCodewords / blocks);
  /** @type {number[][]} */
  const dataBlocks = [];
  /** @type {number[][]} */
  const ecBlocks = [];
  let offset = 0;
  for (let i = 0; i < blocks; i += 1) {
    const len = i < shortBlocks ? shortLen : shortLen + 1;
    const block = data.slice(offset, offset + len);
    offset += len;
    dataBlocks.push(block);
    ecBlocks.push(rsEncode(block, ecPerBlock));
  }
  /** @type {number[]} */
  const out = [];
  const maxData = Math.max(...dataBlocks.map((b) => b.length));
  for (let i = 0; i < maxData; i += 1) {
    for (const block of dataBlocks) {
      if (i < block.length) out.push(block[i]);
    }
  }
  for (let i = 0; i < ecPerBlock; i += 1) {
    for (const block of ecBlocks) out.push(block[i]);
  }
  return out;
}

/**
 * @param {number} size
 */
function makeMatrix(size) {
  /** @type {(null | boolean)[][]} */
  const m = Array.from({ length: size }, () => Array(size).fill(null));
  return m;
}

/**
 * @param {(null | boolean)[][]} m
 * @param {number} row
 * @param {number} col
 * @param {boolean} dark
 */
function set(m, row, col, dark) {
  if (row < 0 || col < 0 || row >= m.length || col >= m.length) return;
  if (m[row][col] !== null) return;
  m[row][col] = dark;
}

/**
 * @param {(null | boolean)[][]} m
 * @param {number} r
 * @param {number} c
 */
function placeFinder(m, r, c) {
  for (let y = -1; y <= 7; y += 1) {
    for (let x = -1; x <= 7; x += 1) {
      const rr = r + y;
      const cc = c + x;
      if (rr < 0 || cc < 0 || rr >= m.length || cc >= m.length) continue;
      const dark = x === -1 || y === -1 || x === 7 || y === 7
        || (x >= 0 && x <= 6 && (y === 0 || y === 6))
        || (y >= 0 && y <= 6 && (x === 0 || x === 6))
        || (x >= 2 && x <= 4 && y >= 2 && y <= 4);
      m[rr][cc] = dark;
    }
  }
}

/**
 * @param {(null | boolean)[][]} m
 * @param {number} ver
 */
function placePatterns(m, ver) {
  const size = m.length;
  placeFinder(m, 0, 0);
  placeFinder(m, 0, size - 7);
  placeFinder(m, size - 7, 0);
  for (let i = 8; i < size - 8; i += 1) {
    m[6][i] = i % 2 === 0;
    m[i][6] = i % 2 === 0;
  }
  // alignment for v2+
  if (ver >= 2) {
    const positions = alignmentPositions(ver);
    for (const r of positions) {
      for (const c of positions) {
        if ((r < 9 && c < 9) || (r < 9 && c > size - 10) || (r > size - 10 && c < 9)) continue;
        for (let y = -2; y <= 2; y += 1) {
          for (let x = -2; x <= 2; x += 1) {
            m[r + y][c + x] = Math.max(Math.abs(x), Math.abs(y)) !== 1;
          }
        }
      }
    }
  }
  // dark module
  m[size - 8][8] = true;
  // reserve format
  for (let i = 0; i < 9; i += 1) {
    if (m[8][i] === null) m[8][i] = false;
    if (m[i][8] === null) m[i][8] = false;
  }
  for (let i = 0; i < 8; i += 1) {
    if (m[8][size - 1 - i] === null) m[8][size - 1 - i] = false;
    if (m[size - 1 - i][8] === null) m[size - 1 - i][8] = false;
  }
}

/**
 * @param {number} ver
 */
function alignmentPositions(ver) {
  if (ver === 2) return [6, 18];
  if (ver === 3) return [6, 22];
  if (ver === 4) return [6, 26];
  if (ver === 5) return [6, 30];
  if (ver === 6) return [6, 34];
  if (ver === 7) return [6, 22, 38];
  if (ver === 8) return [6, 24, 42];
  if (ver === 9) return [6, 26, 46];
  if (ver === 10) return [6, 28, 50];
  return [6];
}

/**
 * @param {number} row
 * @param {number} col
 * @param {number} mask
 */
function maskBit(row, col, mask) {
  switch (mask) {
    case 0: return (row + col) % 2 === 0;
    case 1: return row % 2 === 0;
    case 2: return col % 3 === 0;
    case 3: return (row + col) % 3 === 0;
    case 4: return (Math.floor(row / 2) + Math.floor(col / 3)) % 2 === 0;
    case 5: return ((row * col) % 2) + ((row * col) % 3) === 0;
    case 6: return (((row * col) % 2) + ((row * col) % 3)) % 2 === 0;
    default: return (((row + col) % 2) + ((row * col) % 3)) % 2 === 0;
  }
}

/**
 * @param {(null | boolean)[][]} m
 * @param {number[]} codewords
 * @param {number} mask
 */
function placeData(m, codewords, mask) {
  const size = m.length;
  let bitIndex = 0;
  const totalBits = codewords.length * 8;
  let upward = true;
  for (let col = size - 1; col > 0; col -= 2) {
    if (col === 6) col -= 1;
    for (let i = 0; i < size; i += 1) {
      const row = upward ? size - 1 - i : i;
      for (let dx = 0; dx < 2; dx += 1) {
        const c = col - dx;
        if (m[row][c] !== null) continue;
        let dark = false;
        if (bitIndex < totalBits) {
          const byte = codewords[bitIndex >> 3];
          dark = ((byte >> (7 - (bitIndex & 7))) & 1) === 1;
          bitIndex += 1;
        }
        if (maskBit(row, c, mask)) dark = !dark;
        m[row][c] = dark;
      }
    }
    upward = !upward;
  }
}

/**
 * @param {number} mask
 * ECC M = 00
 */
function formatBits(mask) {
  const data = (0b00 << 3) | mask;
  let rem = data << 10;
  for (let i = 14; i >= 10; i -= 1) {
    if (((rem >> i) & 1) === 0) continue;
    rem ^= 0x537 << (i - 10);
  }
  return ((data << 10) | rem) ^ 0x5412;
}

/**
 * @param {(null | boolean)[][]} m
 * @param {number} mask
 */
function placeFormat(m, mask) {
  const bits = formatBits(mask);
  const size = m.length;
  for (let i = 0; i < 15; i += 1) {
    const dark = ((bits >> (14 - i)) & 1) === 1;
    // horizontal near finder
    if (i < 6) m[8][i] = dark;
    else if (i < 8) m[8][i + 1] = dark;
    else m[8][size - 15 + i] = dark;
    // vertical
    if (i < 8) m[size - 1 - i][8] = dark;
    else if (i < 9) m[15 - i][8] = dark;
    else m[14 - i][8] = dark;
  }
  m[size - 8][8] = true;
}

/**
 * @param {(null | boolean)[][]} m
 */
function penalty(m) {
  const size = m.length;
  let score = 0;
  for (let r = 0; r < size; r += 1) {
    let run = 1;
    for (let c = 1; c < size; c += 1) {
      if (m[r][c] === m[r][c - 1]) {
        run += 1;
        if (run === 5) score += 3;
        else if (run > 5) score += 1;
      } else run = 1;
    }
  }
  for (let c = 0; c < size; c += 1) {
    let run = 1;
    for (let r = 1; r < size; r += 1) {
      if (m[r][c] === m[r - 1][c]) {
        run += 1;
        if (run === 5) score += 3;
        else if (run > 5) score += 1;
      } else run = 1;
    }
  }
  let dark = 0;
  for (let r = 0; r < size; r += 1) {
    for (let c = 0; c < size; c += 1) {
      if (m[r][c]) dark += 1;
      if (r + 1 < size && c + 1 < size) {
        const n = (m[r][c] ? 1 : 0) + (m[r][c + 1] ? 1 : 0)
          + (m[r + 1][c] ? 1 : 0) + (m[r + 1][c + 1] ? 1 : 0);
        if (n === 0 || n === 4) score += 3;
      }
    }
  }
  const ratio = (dark * 100) / (size * size);
  score += Math.floor(Math.abs(ratio - 50) / 5) * 10;
  return score;
}

/**
 * @param {string} text
 * @returns {boolean[][]}
 */
function encodeMatrix(text) {
  const info = pickVersion(text);
  const data = buildDataCodewords(info);
  const codewords = interleave(data, info);
  let best = /** @type {(null | boolean)[][] | null} */ (null);
  let bestScore = Infinity;
  let bestMask = 0;
  for (let mask = 0; mask < 8; mask += 1) {
    const m = makeMatrix(info.size);
    placePatterns(m, info.ver);
    placeData(m, codewords, mask);
    placeFormat(m, mask);
    const score = penalty(m);
    if (score < bestScore) {
      bestScore = score;
      best = m;
      bestMask = mask;
    }
  }
  void bestMask;
  if (!best) throw new Error('做不出二维码');
  return /** @type {boolean[][]} */ (best.map((row) => row.map((cell) => Boolean(cell))));
}

/**
 * @param {string} text
 * @returns {string} SVG data URL
 */
function toQrDataUrl(text) {
  const value = String(text || '').trim();
  if (!value) throw new Error('没有链接');
  const matrix = encodeMatrix(value);
  const n = matrix.length;
  const quiet = 4;
  const dim = n + quiet * 2;
  const parts = [`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${dim} ${dim}" shape-rendering="crispEdges">`];
  parts.push(`<rect width="${dim}" height="${dim}" fill="#fff"/>`);
  for (let r = 0; r < n; r += 1) {
    for (let c = 0; c < n; c += 1) {
      if (!matrix[r][c]) continue;
      parts.push(`<rect x="${c + quiet}" y="${r + quiet}" width="1" height="1" fill="#000"/>`);
    }
  }
  parts.push('</svg>');
  const svg = parts.join('');
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

module.exports = {
  toQrDataUrl,
  encodeMatrix,
};
