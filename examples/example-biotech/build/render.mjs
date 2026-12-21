#!/usr/bin/env node
/* Example Biotech: render the print PDFs and the merch PNGs from their
   HTML sources with headless Chrome. Optional: the rendered files are
   committed, so build.mjs and the checks run without a browser.

   Run from the repository root:
     node examples/example-biotech/build/render.mjs [--out <dir>]
   CHROME_PATH names the browser when it is not in a standard place. The
   artifacts name Instrument Sans, IBM Plex Sans, and IBM Plex Mono (all
   OFL); install them first or the renders fall back to system fonts.
   Then run build.mjs again so check_merch_asset measures the new PNGs. */

import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { deflateSync, inflateSync, crc32 } from "node:zlib";

const EX = dirname(dirname(fileURLToPath(import.meta.url)));
const argv = process.argv.slice(2);
const OUT = argv.includes("--out") ? resolve(argv[argv.indexOf("--out") + 1]) : join(EX, "artifacts");

const chrome = [process.env.CHROME_PATH, "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/Applications/Chromium.app/Contents/MacOS/Chromium", "/usr/bin/google-chrome", "/usr/bin/google-chrome-stable", "/usr/bin/chromium", "/usr/bin/chromium-browser"].find((p) => p && existsSync(p));
if (!chrome) { console.error("render: no Chrome or Chromium found; set CHROME_PATH."); process.exit(2); }
const run = (args) => execFileSync(chrome, ["--headless=new", "--disable-gpu", "--no-sandbox", "--hide-scrollbars", "--font-render-hinting=none", "--virtual-time-budget=3000", ...args], { stdio: ["ignore", "ignore", "pipe"] });

/* Print: the HTML sets its own @page size, so Chrome prints to that size. */
const print = ["example-biotech-flyer", "example-biotech-brochure", "example-biotech-business-card"];
mkdirSync(join(OUT, "print"), { recursive: true });
for (const name of print) {
  run(["--no-pdf-header-footer", "--print-to-pdf=" + join(OUT, "print", name + ".pdf"), pathToFileURL(join(EX, "artifacts/print", name + ".html")).href]);
  console.log("pdf  print/" + name + ".pdf");
}

/* Merch: CSS-pixel artboards rendered at a device scale to the template's
   exact pixel size, on a transparent background, then tagged 300 ppi sRGB. */
const merch = [
  { html: "example-biotech-tee.html", png: "example-biotech-tee-front-4500x5400.png", w: 900, h: 1080, scale: 5 },
  { html: "example-biotech-tote.html", png: "example-biotech-tote-2925x2925.png", w: 975, h: 975, scale: 3 },
  { html: "example-biotech-tumbler.html", png: "example-biotech-tumbler-3000x1400.png", w: 1000, h: 467, scale: 3 },
];

const chunk = (type, data) => { const t = Buffer.from(type, "latin1"); const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(Buffer.concat([t, data])) >>> 0); return Buffer.concat([len, t, data, crc]); };
function readPng(buf) {
  const chunks = [];
  for (let o = 8; o < buf.length;) { const n = buf.readUInt32BE(o); chunks.push({ type: buf.toString("latin1", o + 4, o + 8), data: buf.subarray(o + 8, o + 8 + n) }); o += 12 + n; }
  return chunks;
}
/* Crop or pad an 8-bit RGBA PNG to exactly W x H (Chrome may round a
   fractional artboard by one pixel), then write sRGB, gAMA, and pHYs. */
function finalize(buf, W, H, ppi) {
  const chunks = readPng(buf);
  const ihdr = chunks.find((c) => c.type === "IHDR").data;
  const w = ihdr.readUInt32BE(0), h = ihdr.readUInt32BE(4);
  if (ihdr[8] !== 8 || ihdr[9] !== 6 || ihdr[12] !== 0) throw new Error("render: expected an 8-bit RGBA non-interlaced PNG from Chrome");
  const raw = inflateSync(Buffer.concat(chunks.filter((c) => c.type === "IDAT").map((c) => c.data)));
  const bpp = 4, stride = w * bpp;
  const px = Buffer.alloc(h * stride);
  let prev = Buffer.alloc(stride);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)], line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1)), cur = px.subarray(y * stride, (y + 1) * stride);
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? cur[x - bpp] : 0, b = prev[x], c = x >= bpp ? prev[x - bpp] : 0;
      let v = line[x];
      if (f === 1) v += a; else if (f === 2) v += b; else if (f === 3) v += (a + b) >> 1;
      else if (f === 4) { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
      cur[x] = v & 255;
    }
    prev = cur;
  }
  const out = Buffer.alloc(H * (W * bpp + 1));
  for (let y = 0; y < Math.min(h, H); y++) px.copy(out, y * (W * bpp + 1) + 1, y * stride, y * stride + Math.min(w, W) * bpp);
  const head = Buffer.alloc(13); head.writeUInt32BE(W, 0); head.writeUInt32BE(H, 4); head[8] = 8; head[9] = 6;
  const ppm = Math.round(ppi / 0.0254);
  const phys = Buffer.alloc(9); phys.writeUInt32BE(ppm, 0); phys.writeUInt32BE(ppm, 4); phys[8] = 1;
  const gama = Buffer.alloc(4); gama.writeUInt32BE(45455);
  return Buffer.concat([buf.subarray(0, 8), chunk("IHDR", head), chunk("sRGB", Buffer.from([0])), chunk("gAMA", gama), chunk("pHYs", phys), chunk("IDAT", deflateSync(out, { level: 9 })), chunk("IEND", Buffer.alloc(0))]);
}

mkdirSync(join(OUT, "merch"), { recursive: true });
const tmp = mkdtempSync(join(tmpdir(), "eb-render-"));
try {
  for (const m of merch) {
    const shot = join(tmp, m.png);
    run(["--default-background-color=00000000", "--force-device-scale-factor=" + m.scale, "--window-size=" + m.w + "," + m.h, "--screenshot=" + shot, pathToFileURL(join(EX, "artifacts/merch", m.html)).href]);
    const W = Number(/(\d+)x(\d+)\.png$/.exec(m.png)[1]), H = Number(/(\d+)x(\d+)\.png$/.exec(m.png)[2]);
    writeFileSync(join(OUT, "merch", m.png), finalize(readFileSync(shot), W, H, 300));
    console.log("png  merch/" + m.png + " (" + W + "x" + H + ", 300 ppi, sRGB)");
  }
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
