// A QR code for a web address: byte mode, error correction M, versions 1 to 10 (up to 213 bytes), as an SVG string.
// Pure: no DOM, no dependency. `qrModules` gives the dark modules; `qrSvg` draws them in one of three shapes in `currentColor`.

const EC_M = [0, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26];      // error-correction codewords in each block, by version
const BLOCKS_M = [0, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5];             // blocks, by version
export const QR_SHAPES = ['square', 'dots', 'rounded'];
export const QR_COLOURS = ['ink', 'accent'];
export const QR_SIZES = { small: 16, medium: 22, large: 28 };      // mm

const bit = (x, i) => ((x >>> i) & 1) !== 0;

function rawCodewords(v){
  let n = (16 * v + 128) * v + 64;
  if (v >= 2){ const a = Math.floor(v / 7) + 2; n -= (25 * a - 10) * a - 55; if (v >= 7) n -= 36; }
  return Math.floor(n / 8);
}

function mul(x, y){ let z = 0; for (let i = 7; i >= 0; i--){ z = (z << 1) ^ ((z >>> 7) * 0x11d); z ^= ((y >>> i) & 1) * x; } return z & 255; }

function remainder(data, deg){
  const div = new Array(deg).fill(0); div[deg - 1] = 1;
  for (let i = 0, root = 1; i < deg; i++, root = mul(root, 2)) for (let j = 0; j < deg; j++){ div[j] = mul(div[j], root); if (j + 1 < deg) div[j] ^= div[j + 1]; }
  const r = new Array(deg).fill(0);
  for (const b of data){ const f = b ^ r.shift(); r.push(0); div.forEach((c, i) => { r[i] ^= mul(c, f); }); }
  return r;
}

// boolean[][] (true = dark) for a text, or null when it does not fit version 10.
export function qrModules(text){
  const bytes = [...new TextEncoder().encode(text)];
  let v = 1;
  const dataCw = n => rawCodewords(n) - EC_M[n] * BLOCKS_M[n];
  while (v <= 10 && 4 + (v < 10 ? 8 : 16) + 8 * bytes.length > dataCw(v) * 8) v++;
  if (v > 10 || !bytes.length) return null;
  const bits = [];
  const put = (x, n) => { for (let i = n - 1; i >= 0; i--) bits.push((x >>> i) & 1); };
  put(4, 4); put(bytes.length, v < 10 ? 8 : 16); bytes.forEach(b => put(b, 8));
  put(0, Math.min(4, dataCw(v) * 8 - bits.length));
  put(0, (8 - bits.length % 8) % 8);
  for (let pad = 0xec; bits.length < dataCw(v) * 8; pad ^= 0xec ^ 0x11) put(pad, 8);
  const data = []; for (let i = 0; i < bits.length; i += 8) data.push(parseInt(bits.slice(i, i + 8).join(''), 2));

  // blocks, each with its error correction, interleaved
  const raw = rawCodewords(v), nb = BLOCKS_M[v], ec = EC_M[v], short = nb - raw % nb, shortLen = Math.floor(raw / nb);
  const blocks = [];
  for (let i = 0, k = 0; i < nb; i++){
    const d = data.slice(k, k + shortLen - ec + (i < short ? 0 : 1)); k += d.length;
    const e = remainder(d, ec);
    if (i < short) d.push(0);
    blocks.push([...d, ...e]);
  }
  const out = [];
  for (let i = 0; i < blocks[0].length; i++) blocks.forEach((b, j) => { if (i !== shortLen - ec || j >= short) out.push(b[i]); });

  const size = v * 4 + 17;
  const grid = Array.from({ length: size }, () => new Array(size).fill(false));
  const fn = Array.from({ length: size }, () => new Array(size).fill(false));
  const set = (x, y, dark) => { grid[y][x] = dark; fn[y][x] = true; };
  for (let i = 0; i < size; i++){ set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }
  for (const [cx, cy] of [[3, 3], [size - 4, 3], [3, size - 4]]) for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++){
    const x = cx + dx, y = cy + dy, d = Math.max(Math.abs(dx), Math.abs(dy));
    if (x >= 0 && x < size && y >= 0 && y < size) set(x, y, d !== 2 && d !== 4);
  }
  const na = v === 1 ? 0 : Math.floor(v / 7) + 2, step = v === 1 ? 0 : Math.ceil((v * 4 + 4) / (na * 2 - 2)) * 2;
  const pos = v === 1 ? [] : [6]; for (let p = size - 7; pos.length < na; p -= step) pos.splice(1, 0, p);
  for (const cy of pos) for (const cx of pos){
    if ((cx === 6 && cy === 6) || (cx === 6 && cy === pos.at(-1)) || (cx === pos.at(-1) && cy === 6)) continue;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) set(cx + dx, cy + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
  }
  const formatBits = mask => {      // M is 0b00
    let rem = mask; for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
    const b = ((mask << 10) | rem) ^ 0x5412;
    for (let i = 0; i <= 5; i++) set(8, i, bit(b, i));
    set(8, 7, bit(b, 6)); set(8, 8, bit(b, 7)); set(7, 8, bit(b, 8));
    for (let i = 9; i < 15; i++) set(14 - i, 8, bit(b, i));
    for (let i = 0; i < 8; i++) set(size - 1 - i, 8, bit(b, i));
    for (let i = 8; i < 15; i++) set(8, size - 15 + i, bit(b, i));
    set(8, size - 8, true);
  };
  formatBits(0);
  if (v >= 7){
    let rem = v; for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
    const b = (v << 12) | rem;
    for (let i = 0; i < 18; i++){ const a = size - 11 + i % 3, c = Math.floor(i / 3); set(a, c, bit(b, i)); set(c, a, bit(b, i)); }
  }
  // the codewords, in the zigzag
  for (let right = size - 1, i = 0; right >= 1; right -= 2){
    if (right === 6) right = 5;
    for (let vert = 0; vert < size; vert++) for (let j = 0; j < 2; j++){
      const x = right - j, y = ((right + 1) & 2) === 0 ? size - 1 - vert : vert;
      if (!fn[y][x] && i < out.length * 8){ grid[y][x] = bit(out[i >>> 3], 7 - (i & 7)); i++; }
    }
  }
  // the mask with the lowest penalty
  const masks = [(x, y) => (x + y) % 2 === 0, (x, y) => y % 2 === 0, (x, y) => x % 3 === 0, (x, y) => (x + y) % 3 === 0,
    (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0, (x, y) => x * y % 2 + x * y % 3 === 0,
    (x, y) => (x * y % 2 + x * y % 3) % 2 === 0, (x, y) => ((x + y) % 2 + x * y % 3) % 2 === 0];
  const penalty = g => {
    let p = 0, dark = 0;
    const FIND = [1, 0, 1, 1, 1, 0, 1, 0, 0, 0, 0], REV = [...FIND].reverse();
    for (const line of [...g, ...g.map((_, x) => g.map(r => r[x]))]){
      for (let i = 0, run = 1; i < size; i++){
        if (i && line[i] === line[i - 1]) run++; else run = 1;
        if (run === 5) p += 3; else if (run > 5) p++;
        if (i + 11 <= size){ const w = line.slice(i, i + 11).map(Number); if (w.every((b, k) => b === FIND[k]) || w.every((b, k) => b === REV[k])) p += 40; }
      }
    }
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++){
      if (g[y][x]) dark++;
      if (x && y && g[y][x] === g[y][x - 1] && g[y][x] === g[y - 1][x] && g[y][x] === g[y - 1][x - 1]) p += 3;
    }
    return p + Math.max(0, Math.ceil(Math.abs(dark * 20 - size * size * 10) / (size * size)) - 1) * 10;
  };
  let best = null;
  for (let m = 0; m < 8; m++){
    const g = grid.map((row, y) => row.map((d, x) => d !== (!fn[y][x] && masks[m](x, y))));
    const p = penalty(g);
    if (!best || p < best.p) best = { p, m, g };
  }
  for (let y = 0; y < size; y++) grid[y] = best.g[y];
  formatBits(best.m);
  return grid;
}

// The code as an SVG in `currentColor`, two modules of quiet zone round it. Squares are one path of runs; dots and rounded squares keep the finder
// patterns square, so a scanner still finds them.
export function qrSvg(text, { shape = 'square', mm = QR_SIZES.medium, label = '' } = {}){
  const g = qrModules(text);
  if (!g) return null;
  const n = g.length, Q = 2, find = (x, y) => (x < 8 && y < 8) || (x >= n - 8 && y < 8) || (x < 8 && y >= n - 8);
  let d = '';
  g.forEach((row, y) => row.forEach((dark, x) => {
    if (!dark) return;
    const X = x + Q, Y = y + Q;
    if (shape === 'dots' && !find(x, y)) d += `M${X + .5} ${Y + .5}m-.45 0a.45 .45 0 1 0 .9 0a.45 .45 0 1 0 -.9 0`;
    else if (shape === 'rounded' && !find(x, y)) d += `M${X + .3} ${Y}h.4a.3 .3 0 0 1 .3 .3v.4a.3 .3 0 0 1 -.3 .3h-.4a.3 .3 0 0 1 -.3 -.3v-.4a.3 .3 0 0 1 .3 -.3z`;
    else { let w = 1; while (shape === 'square' && row[x + w]) w++; d += `M${X} ${Y}h${w}v1h-${w}z`; row.fill(false, x + 1, x + w); }
  }));
  const s = n + 2 * Q;
  return `<svg class="qr" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${s} ${s}" width="${mm}mm" height="${mm}mm" role="img" aria-label="${label.replace(/[&"<>]/g, '')}" shape-rendering="${shape === 'square' ? 'crispEdges' : 'auto'}"><path fill="currentColor" d="${d}"/></svg>`;
}
