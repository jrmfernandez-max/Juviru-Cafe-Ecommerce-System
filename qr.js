// =====================================
// JUVIRU CAFÉ - TINY QR CODE MAKER (no internet needed)
// makeQR("text") returns a square grid of true/false; qrSVG("text") returns it as an <svg> string.
// Handles up to ~100 letters (QR versions 1-6, error correction M, byte mode). Used by the "Pay now" screen (DEMO payment).
// =====================================
(function () {
  // maths for the error-correction bytes (Reed-Solomon over GF(256))
  const EXP = new Array(512), LOG = new Array(256);
  let x = 1;
  for (let i = 0; i < 255; i++) { EXP[i] = x; LOG[x] = i; x <<= 1; if (x & 256) x ^= 0x11d; }
  for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
  const mul = (a, b) => (a && b ? EXP[LOG[a] + LOG[b]] : 0);

  function generator(degree) {
    let poly = [1];
    for (let i = 0; i < degree; i++) {
      const next = new Array(poly.length + 1).fill(0);
      for (let j = 0; j < poly.length; j++) { next[j] ^= poly[j]; next[j + 1] ^= mul(poly[j], EXP[i]); }
      poly = next;
    }
    return poly;
  }

  function remainder(data, degree) {
    const gen = generator(degree);
    const result = new Array(degree).fill(0);
    for (const byte of data) {
      const factor = byte ^ result.shift();
      result.push(0);
      if (factor) for (let i = 0; i < degree; i++) result[i] ^= mul(gen[i + 1], factor);
    }
    return result;
  }

  // version: [all codewords, error-correction codewords per block, blocks]   (level M)
  const VERSIONS = { 1: [26, 10, 1], 2: [44, 16, 1], 3: [70, 26, 1], 4: [100, 18, 2], 5: [134, 24, 2], 6: [172, 16, 4] };

  function makeQR(text) {
    const bytes = Array.from(new TextEncoder().encode(String(text)));

    let version = 0;
    for (let v = 1; v <= 6; v++) {
      const [all, ec, blocks] = VERSIONS[v];
      if (4 + 8 + 8 * bytes.length <= 8 * (all - ec * blocks)) { version = v; break; }
    }
    if (!version) throw new Error("QR text too long");

    const [all, ecPerBlock, blocks] = VERSIONS[version];
    const dataLen = all - ecPerBlock * blocks;

    // 1. bits: mode (0100 = bytes), length, the bytes, then padding
    const bits = [];
    const push = (value, count) => { for (let i = count - 1; i >= 0; i--) bits.push((value >>> i) & 1); };
    push(4, 4);
    push(bytes.length, 8);
    bytes.forEach(b => push(b, 8));
    push(0, Math.min(4, dataLen * 8 - bits.length));
    while (bits.length % 8) bits.push(0);
    const data = [];
    for (let i = 0; i < bits.length; i += 8) data.push(parseInt(bits.slice(i, i + 8).join(""), 2));
    for (let pad = 0xec; data.length < dataLen; pad ^= 0xec ^ 0x11) data.push(pad);

    // 2. error correction per block, then the blocks are interleaved
    const size1 = dataLen / blocks;
    const dataBlocks = [], ecBlocks = [];
    for (let b = 0; b < blocks; b++) {
      const part = data.slice(b * size1, (b + 1) * size1);
      dataBlocks.push(part);
      ecBlocks.push(remainder(part, ecPerBlock));
    }
    const codewords = [];
    for (let i = 0; i < size1; i++) dataBlocks.forEach(block => codewords.push(block[i]));
    for (let i = 0; i < ecPerBlock; i++) ecBlocks.forEach(block => codewords.push(block[i]));

    // 3. draw
    const size = 17 + 4 * version;
    const modules = Array.from({ length: size }, () => new Array(size).fill(false));
    const fixed = Array.from({ length: size }, () => new Array(size).fill(false));
    const setFixed = (px, py, dark) => { if (px >= 0 && px < size && py >= 0 && py < size) { modules[py][px] = dark; fixed[py][px] = true; } };

    for (let i = 0; i < size; i++) { setFixed(6, i, i % 2 === 0); setFixed(i, 6, i % 2 === 0); }   // timing lines
    const finder = (cx, cy) => {
      for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
        const dist = Math.max(Math.abs(dx), Math.abs(dy));
        setFixed(cx + dx, cy + dy, dist !== 2 && dist !== 4);
      }
    };
    finder(3, 3); finder(size - 4, 3); finder(3, size - 4);
    if (version >= 2) {
      const c = size - 7;
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) setFixed(c + dx, c + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
    }

    const formatBits = (target, mask) => {
      let rem = mask;                                     // level M = 00, then the mask number
      for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
      const bitsValue = ((mask << 10) | rem) ^ 0x5412;
      const bit = i => ((bitsValue >>> i) & 1) !== 0;
      const set = (px, py, dark) => { target[py][px] = dark; };
      for (let i = 0; i <= 5; i++) set(8, i, bit(i));
      set(8, 7, bit(6)); set(8, 8, bit(7)); set(7, 8, bit(8));
      for (let i = 9; i < 15; i++) set(14 - i, 8, bit(i));
      for (let i = 0; i < 8; i++) set(size - 1 - i, 8, bit(i));
      for (let i = 8; i < 15; i++) set(8, size - 15 + i, bit(i));
      set(8, size - 8, true);                             // the always-dark module
    };
    // reserve the format squares so data never lands on them
    const reserve = Array.from({ length: size }, () => new Array(size).fill(false));
    formatBits(reserve, 0);
    for (let i = 0; i <= 5; i++) fixed[i][8] = true;
    [[8, 7], [8, 8], [7, 8]].forEach(([px, py]) => { fixed[py][px] = true; });
    for (let i = 9; i < 15; i++) fixed[8][14 - i] = true;
    for (let i = 0; i < 8; i++) fixed[8][size - 1 - i] = true;
    for (let i = 8; i < 15; i++) fixed[size - 15 + i][8] = true;
    fixed[size - 8][8] = true;

    let n = 0;
    const raw = modules.map(row => row.slice());
    for (let right = size - 1; right >= 1; right -= 2) {
      if (right === 6) right = 5;
      for (let vert = 0; vert < size; vert++) {
        for (let j = 0; j < 2; j++) {
          const px = right - j;
          const upward = ((right + 1) & 2) === 0;
          const py = upward ? size - 1 - vert : vert;
          if (!fixed[py][px] && n < codewords.length * 8) {
            raw[py][px] = ((codewords[n >>> 3] >>> (7 - (n & 7))) & 1) !== 0;
            n++;
          }
        }
      }
    }

    const masks = [
      (px, py) => (px + py) % 2 === 0,
      (px, py) => py % 2 === 0,
      (px, py) => px % 3 === 0,
      (px, py) => (px + py) % 3 === 0,
      (px, py) => (Math.floor(px / 3) + Math.floor(py / 2)) % 2 === 0,
      (px, py) => ((px * py) % 2) + ((px * py) % 3) === 0,
      (px, py) => (((px * py) % 2) + ((px * py) % 3)) % 2 === 0,
      (px, py) => (((px + py) % 2) + ((px * py) % 3)) % 2 === 0
    ];

    // the standard "penalty" score: long runs, 2x2 blocks, finder-like lines, and an uneven dark/light balance are all bad
    const penalty = grid => {
      let score = 0;
      const lines = [];
      for (let a = 0; a < size; a++) {
        lines.push(grid[a].slice());
        lines.push(grid.map(row => row[a]));
      }
      lines.forEach(line => {
        let run = 1;
        for (let i = 1; i <= size; i++) {
          if (i < size && line[i] === line[i - 1]) run++;
          else { if (run >= 5) score += run - 2; run = 1; }
        }
        const text = line.map(c => (c ? 1 : 0)).join("");
        const finderLike = /(?=(00001011101|10111010000))/g;
        let m; while ((m = finderLike.exec(text))) { score += 40; finderLike.lastIndex = m.index + 1; }
      });
      for (let py = 0; py < size - 1; py++) for (let px = 0; px < size - 1; px++) {
        const c = grid[py][px];
        if (c === grid[py][px + 1] && c === grid[py + 1][px] && c === grid[py + 1][px + 1]) score += 3;
      }
      let dark = 0;
      grid.forEach(row => row.forEach(c => { if (c) dark++; }));
      score += Math.floor(Math.abs(dark * 20 - size * size * 10) / (size * size)) * 10;
      return score;
    };

    let best = null, bestScore = Infinity;
    masks.forEach((test, mask) => {
      const grid = raw.map(row => row.slice());
      for (let py = 0; py < size; py++) for (let px = 0; px < size; px++) {
        if (!fixed[py][px] && test(px, py)) grid[py][px] = !grid[py][px];
      }
      formatBits(grid, mask);
      const score = penalty(grid);
      if (score < bestScore) { bestScore = score; best = grid; }
    });
    return best;
  }


  function qrSVG(text, pixels) {
    const grid = makeQR(text);
    const border = 4;
    const full = grid.length + border * 2;
    let path = "";
    grid.forEach((row, y) => row.forEach((dark, px) => { if (dark) path += `M${px + border} ${y + border}h1v1h-1z`; }));
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${full} ${full}" width="${pixels || 200}" height="${pixels || 200}" shape-rendering="crispEdges" role="img" aria-label="QR code"><rect width="${full}" height="${full}" fill="#fff"/><path d="${path}" fill="#2b1d14"/></svg>`;
  }

  window.makeQR = makeQR;
  window.qrSVG = qrSVG;
})();
