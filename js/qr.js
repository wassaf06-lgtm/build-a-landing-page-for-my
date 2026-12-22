/* Pure-JS SVG QR Code Generator (Versions 1-6, Byte Mode, ECC-M) */
(function (global) {
  "use strict";

  // ECC Level M specs: [version]: { totalCodewords, ecPerBlock, blocks: [numBlocks, dataCodewords], align: [] }
  const VERSION_SPECS = {
    1: { size: 21, ecPerBlock: 10, blocks: [[1, 16]], align: [] },
    2: { size: 25, ecPerBlock: 16, blocks: [[1, 28]], align: [6, 18] },
    3: { size: 29, ecPerBlock: 26, blocks: [[1, 44]], align: [6, 22] },
    4: { size: 33, ecPerBlock: 18, blocks: [[2, 32]], align: [6, 26] },
    5: { size: 37, ecPerBlock: 24, blocks: [[2, 43]], align: [6, 30] },
    6: { size: 41, ecPerBlock: 16, blocks: [[4, 27]], align: [6, 34] }
  };

  // Precomputed 15-bit format strings for ECC Level M (00) + mask 0..7, already XORed with 101010000010010
  const FORMAT_BITS_M = [
    0x5412, 0x5125, 0x5e7c, 0x5b4b,
    0x45f9, 0x40ce, 0x4f97, 0x4aa0
  ];

  // GF(256) with primitive polynomial 0x11d
  const EXP = new Uint8Array(512);
  const LOG = new Uint8Array(256);
  (function initGF() {
    let x = 1;
    for (let i = 0; i < 255; i++) {
      EXP[i] = x;
      LOG[x] = i;
      x <<= 1;
      if (x & 0x100) x ^= 0x11d;
    }
    for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
  })();

  function gfMul(a, b) {
    if (a === 0 || b === 0) return 0;
    return EXP[LOG[a] + LOG[b]];
  }

  function rsGenerator(degree) {
    let poly = [1];
    for (let i = 0; i < degree; i++) {
      const next = new Array(poly.length + 1).fill(0);
      const factor = EXP[i];
      for (let j = 0; j < poly.length; j++) {
        next[j] ^= poly[j];
        next[j + 1] ^= gfMul(poly[j], factor);
      }
      poly = next;
    }
    return poly;
  }

  function rsEncode(data, ecCount) {
    const gen = rsGenerator(ecCount);
    const res = new Uint8Array(ecCount);
    for (let i = 0; i < data.length; i++) {
      const factor = data[i] ^ res[0];
      res.copyWithin(0, 1);
      res[ecCount - 1] = 0;
      if (factor !== 0) {
        for (let j = 0; j < ecCount; j++) {
          res[j] ^= gfMul(gen[j + 1], factor);
        }
      }
    }
    return res;
  }

  function utf8Bytes(str) {
    if (typeof TextEncoder !== "undefined") {
      return Array.from(new TextEncoder().encode(str));
    }
    const out = [];
    for (let i = 0; i < str.length; i++) {
      const c = str.charCodeAt(i);
      if (c < 0x80) out.push(c);
      else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 0x3f));
      else out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f));
    }
    return out;
  }

  function chooseVersion(byteLen) {
    for (let v = 1; v <= 6; v++) {
      const spec = VERSION_SPECS[v];
      const totalData = spec.blocks.reduce((sum, [n, d]) => sum + n * d, 0);
      // 4 bits mode + 8 bits length (versions 1-9)
      const capBytes = totalData - 2;
      if (byteLen <= capBytes) return v;
    }
    return 6;
  }

  function buildCodewords(bytes, version) {
    const spec = VERSION_SPECS[version];
    const totalData = spec.blocks.reduce((sum, [n, d]) => sum + n * d, 0);
    const maxBytes = totalData - 2;
    const payload = bytes.slice(0, maxBytes);

    const bits = [];
    const pushBits = (val, len) => {
      for (let i = len - 1; i >= 0; i--) bits.push((val >> i) & 1);
    };

    // Byte mode indicator 0100
    pushBits(0b0100, 4);
    pushBits(payload.length, 8);
    payload.forEach((b) => pushBits(b, 8));

    // Terminator (up to 4 zeros)
    const totalBits = totalData * 8;
    const termLen = Math.min(4, totalBits - bits.length);
    pushBits(0, termLen);

    // Byte alignment
    while (bits.length % 8 !== 0) bits.push(0);

    const data = [];
    for (let i = 0; i < bits.length; i += 8) {
      let b = 0;
      for (let j = 0; j < 8; j++) b = (b << 1) | bits[i + j];
      data.push(b);
    }

    // Pad bytes 0xEC, 0x11
    let padToggle = true;
    while (data.length < totalData) {
      data.push(padToggle ? 0xec : 0x11);
      padToggle = !padToggle;
    }

    // Split into RS blocks
    const dataBlocks = [];
    const ecBlocks = [];
    let offset = 0;
    for (const [count, len] of spec.blocks) {
      for (let i = 0; i < count; i++) {
        const blk = data.slice(offset, offset + len);
        offset += len;
        dataBlocks.push(blk);
        ecBlocks.push(rsEncode(blk, spec.ecPerBlock));
      }
    }

    // Interleave data then EC codewords
    const out = [];
    const maxDataLen = Math.max(...dataBlocks.map((b) => b.length));
    for (let i = 0; i < maxDataLen; i++) {
      for (const blk of dataBlocks) {
        if (i < blk.length) out.push(blk[i]);
      }
    }
    for (let i = 0; i < spec.ecPerBlock; i++) {
      for (const blk of ecBlocks) out.push(blk[i]);
    }
    return out;
  }

  function createMatrix(size) {
    return Array.from({ length: size }, () => new Int8Array(size).fill(-1));
  }

  function placeFinder(mat, r0, c0) {
    const size = mat.length;
    for (let dr = -1; dr <= 7; dr++) {
      for (let dc = -1; dc <= 7; dc++) {
        const r = r0 + dr;
        const c = c0 + dc;
        if (r < 0 || r >= size || c < 0 || c >= size) continue;
        const inOuter = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
        if (!inOuter) {
          mat[r][c] = 0;
        } else {
          const border = dr === 0 || dr === 6 || dc === 0 || dc === 6;
          const center = dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4;
          mat[r][c] = border || center ? 1 : 0;
        }
      }
    }
  }

  function placeAlignment(mat, r0, c0) {
    for (let dr = -2; dr <= 2; dr++) {
      for (let dc = -2; dc <= 2; dc++) {
        const dist = Math.max(Math.abs(dr), Math.abs(dc));
        mat[r0 + dr][c0 + dc] = dist === 2 || dist === 0 ? 1 : 0;
      }
    }
  }

  function placeFormatBits(mat, mask) {
    const size = mat.length;
    const fmt = FORMAT_BITS_M[mask];
    const bit = (i) => (fmt >> i) & 1;

    // Top-left around finder
    const coordsA = [
      [8, 0], [8, 1], [8, 2], [8, 3], [8, 4], [8, 5], [8, 7], [8, 8],
      [7, 8], [5, 8], [4, 8], [3, 8], [2, 8], [1, 8], [0, 8]
    ];
    for (let i = 0; i < 15; i++) {
      const [r, c] = coordsA[i];
      mat[r][c] = bit(14 - i);
    }

    // Bottom-left & top-right
    for (let i = 0; i < 7; i++) mat[size - 1 - i][8] = bit(14 - i);
    for (let i = 0; i < 8; i++) mat[8][size - 8 + i] = bit(7 - i);
  }

  function maskFn(mask, r, c) {
    switch (mask) {
      case 0: return (r + c) % 2 === 0;
      case 1: return r % 2 === 0;
      case 2: return c % 3 === 0;
      case 3: return (r + c) % 3 === 0;
      case 4: return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
      case 5: return ((r * c) % 2) + ((r * c) % 3) === 0;
      case 6: return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
      case 7: return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
      default: return false;
    }
  }

  function penaltyScore(mat) {
    const n = mat.length;
    let score = 0;

    // Run penalty (rows & cols)
    for (let r = 0; r < n; r++) {
      let run = 1;
      for (let c = 1; c < n; c++) {
        if (mat[r][c] === mat[r][c - 1]) run++;
        else {
          if (run >= 5) score += 3 + (run - 5);
          run = 1;
        }
      }
      if (run >= 5) score += 3 + (run - 5);
    }
    for (let c = 0; c < n; c++) {
      let run = 1;
      for (let r = 1; r < n; r++) {
        if (mat[r][c] === mat[r - 1][c]) run++;
        else {
          if (run >= 5) score += 3 + (run - 5);
          run = 1;
        }
      }
      if (run >= 5) score += 3 + (run - 5);
    }

    // 2x2 blocks
    for (let r = 0; r < n - 1; r++) {
      for (let c = 0; c < n - 1; c++) {
        const v = mat[r][c];
        if (v === mat[r][c + 1] && v === mat[r + 1][c] && v === mat[r + 1][c + 1]) {
          score += 3;
        }
      }
    }

    // Dark ratio penalty
    let dark = 0;
    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n; c++) if (mat[r][c] === 1) dark++;
    }
    const pct = (dark * 100) / (n * n);
    score += Math.floor(Math.abs(pct - 50) / 5) * 10;
    return score;
  }

  function encodeQR(text) {
    const bytes = utf8Bytes(String(text || ""));
    const version = chooseVersion(bytes.length);
    const spec = VERSION_SPECS[version];
    const size = spec.size;
    const codewords = buildCodewords(bytes, version);

    const base = createMatrix(size);
    placeFinder(base, 0, 0);
    placeFinder(base, 0, size - 7);
    placeFinder(base, size - 7, 0);

    // Timing patterns
    for (let i = 8; i < size - 8; i++) {
      if (base[6][i] === -1) base[6][i] = i % 2 === 0 ? 1 : 0;
      if (base[i][6] === -1) base[i][6] = i % 2 === 0 ? 1 : 0;
    }

    // Alignment patterns
    if (spec.align.length) {
      for (const r of spec.align) {
        for (const c of spec.align) {
          if (base[r][c] === -1) placeAlignment(base, r, c);
        }
      }
    }

    // Dark module
    base[size - 8][8] = 1;

    // Reserve format areas
    for (let i = 0; i < 9; i++) {
      if (base[8][i] === -1) base[8][i] = 0;
      if (base[i][8] === -1) base[i][8] = 0;
    }
    for (let i = 0; i < 8; i++) {
      if (base[8][size - 1 - i] === -1) base[8][size - 1 - i] = 0;
      if (base[size - 1 - i][8] === -1) base[size - 1 - i][8] = 0;
    }

    // Remember data positions
    const isData = base.map((row) => row.map((v) => v === -1));

    // Place data bits zigzag
    let bitIdx = 0;
    const totalBits = codewords.length * 8;
    let upward = true;
    for (let col = size - 1; col > 0; col -= 2) {
      if (col === 6) col--;
      for (let i = 0; i < size; i++) {
        const r = upward ? size - 1 - i : i;
        for (let dc = 0; dc < 2; dc++) {
          const c = col - dc;
          if (!isData[r][c]) continue;
          let b = 0;
          if (bitIdx < totalBits) {
            b = (codewords[bitIdx >> 3] >> (7 - (bitIdx & 7))) & 1;
            bitIdx++;
          }
          base[r][c] = b;
        }
      }
      upward = !upward;
    }

    // Evaluate all 8 masks
    let bestMat = null;
    let bestScore = Infinity;
    for (let m = 0; m < 8; m++) {
      const candidate = base.map((row, r) => {
        const out = new Int8Array(size);
        for (let c = 0; c < size; c++) {
          const v = row[c];
          out[c] = isData[r][c] && maskFn(m, r, c) ? v ^ 1 : v;
        }
        return out;
      });
      placeFormatBits(candidate, m);
      const sc = penaltyScore(candidate);
      if (sc < bestScore) {
        bestScore = sc;
        bestMat = candidate;
      }
    }

    return bestMat;
  }

  function renderQRSVG(text, opts) {
    const options = Object.assign({ size: 160, quiet: 3, fg: "#0f172a", bg: "#ffffff" }, opts);
    const mat = encodeQR(text);
    const n = mat.length;
    const dim = n + options.quiet * 2;
    let path = "";
    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n; c++) {
        if (mat[r][c] === 1) {
          path += `M${c + options.quiet},${r + options.quiet}h1v1h-1z`;
        }
      }
    }
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${dim} ${dim}" width="${options.size}" height="${options.size}" shape-rendering="crispEdges" role="img" aria-label="رمز QR"><rect width="${dim}" height="${dim}" fill="${options.bg}"/><path d="${path}" fill="${options.fg}"/></svg>`;
  }

  global.HaderQR = { encodeQR, renderQRSVG };
})(window);
