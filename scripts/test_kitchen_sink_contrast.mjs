/* ============================================================
   Regression: alert text in the generated kitchen sink is
   readable in both modes.

   daisyUI's soft, outline, and dash alerts paint their text in the
   status fill (color: var(--alert-color)). A status fill is tuned
   as a fill, so in light mode the derived warning amber measured
   1.65:1 as text on its soft tint. The engine law in
   engine-base.css gives those variants the page text color, which
   the contrast matrix holds at 4.5:1.

   Two layers:
     1. static (always runs): the built engine stylesheet carries
        the law.
     2. browser (runs when a Chrome or Chromium binary is found, or
        CHROME_PATH names one; required on CI): build a kit for each
        example brief, load its kitchen sink in light and in dark,
        and measure the text of every alert against the background
        it actually sits on. Every alert must reach WCAG 1.4.3
        4.5:1.
   Non-vacuity: the same measurement must find a failing alert on a
   kitchen sink built from an engine stylesheet with the law
   removed.
   ============================================================ */

import { existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { loadEngine, assembleKit } from "../lib/brand_kit.mjs";

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const TEXT = 4.5;
const LAW = /\.alert\.alert-soft,\s*\.alert\.alert-outline,\s*\.alert\.alert-dash\s*\{\s*color:\s*var\(--color-base-content\);?\s*\}/;

const briefPaths = [
  ...readdirSync(join(ROOT, "examples/briefs")).filter((f) => f.endsWith(".brief.json")).sort().map((f) => join("examples/briefs", f)),
  "examples/example-biotech/source/example-biotech.brief.json",
].filter((rel) => existsSync(join(ROOT, rel)));

/* The probe resolves every computed color through a canvas, so oklab and
   color-mix() values are measured as the browser paints them. */
const PROBE = `<script>window.addEventListener("load", () => {
  const cv = document.createElement("canvas"); cv.width = cv.height = 1;
  const cx = cv.getContext("2d", { willReadFrequently: true });
  const rgba = (c) => { cx.clearRect(0, 0, 1, 1); cx.fillStyle = "#000"; cx.fillStyle = c; cx.fillRect(0, 0, 1, 1); const d = cx.getImageData(0, 0, 1, 1).data; return { r: d[0], g: d[1], b: d[2], a: d[3] / 255 }; };
  const lin = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
  const lum = (c) => 0.2126 * lin(c.r) + 0.7152 * lin(c.g) + 0.0722 * lin(c.b);
  const over = (f, b) => ({ r: f.r * f.a + b.r * (1 - f.a), g: f.g * f.a + b.g * (1 - f.a), b: f.b * f.a + b.b * (1 - f.a), a: 1 });
  const backdrop = (el) => { const stack = []; for (let e = el; e; e = e.parentElement) { const c = rgba(getComputedStyle(e).backgroundColor); if (c.a > 0) stack.push(c); if (c.a >= 1) break; } let b = { r: 255, g: 255, b: 255, a: 1 }; for (let i = stack.length - 1; i >= 0; i--) b = over(stack[i], b); return b; };
  const alerts = [...document.querySelectorAll(".alert")].map((a) => {
    const t = a.querySelector(":scope > span") ?? a;
    const bg = backdrop(t); const fg = over(rgba(getComputedStyle(t).color), bg);
    const l1 = lum(fg), l2 = lum(bg);
    return { cls: a.className, ratio: Math.round(((Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05)) * 100) / 100 };
  });
  const pre = document.createElement("pre"); pre.id = "ks-contrast-probe";
  pre.textContent = JSON.stringify({ mode: document.documentElement.getAttribute("data-mode"), alerts });
  document.body.appendChild(pre);
});<\/script>`;

function findChrome() {
  if (process.env.SP_TEST_NO_CHROME === "1") return null;
  const candidates = [
    process.env.CHROME_PATH,
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Chromium.app/Contents/MacOS/Chromium",
    "/usr/bin/google-chrome", "/usr/bin/google-chrome-stable", "/usr/bin/chromium", "/usr/bin/chromium-browser",
  ];
  return candidates.find((p) => p && existsSync(p)) ?? null;
}

function probe(chrome, dir, name, html, mode) {
  const file = join(dir, name);
  writeFileSync(file, html.replace("</body>", PROBE + "</body>"));
  const dom = execFileSync(chrome, ["--headless=new", "--disable-gpu", "--no-sandbox", "--window-size=1280,800", "--virtual-time-budget=5000", "--dump-dom", `${pathToFileURL(file).href}?mode=${mode}`], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024, stdio: ["ignore", "pipe", "ignore"] });
  const m = /<pre id="ks-contrast-probe">([^<]*)<\/pre>/.exec(dom);
  if (!m) throw new Error(`probe output missing for ${name} (${mode})`);
  return JSON.parse(m[1].replace(/&quot;/g, '"').replace(/&amp;/g, "&"));
}

const failures = [];
let cases = 0;
const check = (label, ok, detail = "") => { cases++; if (!ok) failures.push(label + (detail ? ": " + detail : "")); };

/* 1. static */
const engine = loadEngine();
check("the engine stylesheet carries the readable alert text law", LAW.test(engine.engineCss));
check("at least two example briefs are measured", briefPaths.length >= 2, briefPaths.join(", "));
const kits = briefPaths.map((rel) => {
  const kit = assembleKit(JSON.parse(readFileSync(join(ROOT, rel), "utf8")), { engine, generatedAt: "2026-01-01T00:00:00.000Z" });
  check(rel + ": kit assembled with a kitchen sink", kit.valid === true && typeof kit.files["kitchen-sink.html"] === "string");
  return { rel, html: kit.files["kitchen-sink.html"] };
});
const lawless = { ...engine, engineCss: engine.engineCss.replace(LAW, "") };
const controlBrief = JSON.parse(readFileSync(join(ROOT, briefPaths.find((p) => p.endsWith("example-biotech.brief.json")) ?? briefPaths[0]), "utf8"));
const controlHtml = assembleKit(controlBrief, { engine: lawless, generatedAt: "2026-01-01T00:00:00.000Z" }).files["kitchen-sink.html"];
check("non-vacuity: removing the law changes the engine stylesheet", lawless.engineCss !== engine.engineCss);

/* 2. browser */
const chrome = findChrome();
const onCi = Boolean(process.env.CI && !/^(?:0|false)$/i.test(process.env.CI));
let measured = 0;
let worst = Infinity;
if (!chrome && onCi) {
  check("a Chrome or Chromium binary is available on CI (set CHROME_PATH)", false);
} else if (!chrome) {
  console.log("test:kitchen-sink-contrast: no Chrome or Chromium found (set CHROME_PATH); browser cases skipped.");
} else {
  const dir = mkdtempSync(join(tmpdir(), "sp-ks-contrast-"));
  try {
    kits.forEach(({ rel, html }, i) => {
      for (const mode of ["light", "dark"]) {
        const r = probe(chrome, dir, `kit-${i}-${mode}.html`, html, mode);
        check(rel + " " + mode + ": mode applied", r.mode === mode, JSON.stringify(r.mode));
        check(rel + " " + mode + ": alerts found", r.alerts.length >= 10, String(r.alerts.length));
        const low = r.alerts.filter((a) => !(a.ratio >= TEXT));
        measured += r.alerts.length;
        for (const a of r.alerts) worst = Math.min(worst, a.ratio);
        check(rel + " " + mode + ": every alert's text reaches 4.5:1", low.length === 0, low.slice(0, 6).map((a) => a.cls + " " + a.ratio + ":1").join(" | "));
      }
    });
    const bad = probe(chrome, dir, "lawless.html", controlHtml, "light");
    const badLow = bad.alerts.filter((a) => a.ratio < TEXT);
    check("non-vacuity: without the law the light warning alerts fall below 4.5:1 in this browser", badLow.some((a) => /alert-warning/.test(a.cls)), JSON.stringify(badLow.slice(0, 3)));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

if (failures.length) {
  console.error(`test:kitchen-sink-contrast FAILED (${failures.length} of ${cases}):`);
  for (const f of failures) console.error("  - " + f);
  process.exit(1);
}
console.log(`test:kitchen-sink-contrast OK: ${cases} cases${chrome ? `, ${measured} alerts measured, lowest ${worst}:1` : " (static only)"}.`);
