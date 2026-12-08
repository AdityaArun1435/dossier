// GET /api/icon?s=512&pad=0.1 : draws the Dossier mark (a serif-style D with an oxblood rule) as a PNG.
// Generated in code so the repo has no binary files.
import zlib from "node:zlib";

const INK = [22, 19, 15], PAPER = [245, 241, 232], ACC = [138, 31, 43];

function crc32(buf) {
  let c, crc = 0xffffffff;
  for (let n = 0; n < buf.length; n++) {
    c = (crc ^ buf[n]) & 0xff;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crc = (crc >>> 8) ^ c;
  }
  return (crc ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}

// Which colour a point (in 0..1 units of the inner box) belongs to.
function shade(x, y) {
  // Letter D: vertical stem plus a half-ellipse bowl, with serifs on the stem.
  const top = 0.12, bot = 0.78, left = 0.24, stem = 0.13;
  const cx = 0.44, cy = (top + bot) / 2, rx = 0.34, ry = (bot - top) / 2, t = 0.11;
  const inStem = x >= left && x <= left + stem && y >= top && y <= bot;
  const serif = (x >= left - 0.05 && x <= left + stem + 0.06) && ((y >= top && y <= top + 0.035) || (y >= bot - 0.035 && y <= bot));
  let inBowl = false;
  if (x >= cx) {
    const o = ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2;
    const i = ((x - cx) / (rx - t)) ** 2 + ((y - cy) / (ry - t * 0.42)) ** 2;
    inBowl = o <= 1 && i > 1;
  }
  const inBar = (x >= left && x <= cx && ((y >= top && y <= top + 0.045) || (y >= bot - 0.045 && y <= bot)));
  if (inStem || serif || inBowl || inBar) return PAPER;
  if (x >= 0.33 && x <= 0.67 && y >= 0.86 && y <= 0.885) return ACC;
  return INK;
}

export function png(size, pad = 0.1) {
  const SS = 3, rows = [];
  for (let py = 0; py < size; py++) {
    const row = Buffer.alloc(1 + size * 3);
    for (let px = 0; px < size; px++) {
      let r = 0, g = 0, b = 0;
      for (let sy = 0; sy < SS; sy++) for (let sx = 0; sx < SS; sx++) {
        const u = ((px + (sx + 0.5) / SS) / size - pad) / (1 - 2 * pad);
        const v = ((py + (sy + 0.5) / SS) / size - pad) / (1 - 2 * pad);
        const c = u < 0 || u > 1 || v < 0 || v > 1 ? INK : shade(u, v);
        r += c[0]; g += c[1]; b += c[2];
      }
      const n = SS * SS, o = 1 + px * 3;
      row[o] = r / n; row[o + 1] = g / n; row[o + 2] = b / n;
    }
    rows.push(row);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr),
    chunk("IDAT", zlib.deflateSync(Buffer.concat(rows), { level: 9 })), chunk("IEND", Buffer.alloc(0))]);
}

export default function handler(req, res) {
  const size = [180, 192, 512].includes(+req.query.s) ? +req.query.s : 192;
  const pad = req.query.pad === "mask" ? 0.2 : 0.08;
  res.setHeader("Content-Type", "image/png");
  res.setHeader("Cache-Control", "public, max-age=86400, s-maxage=604800, immutable");
  res.status(200).send(png(size, pad));
}
