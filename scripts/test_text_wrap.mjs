#!/usr/bin/env node
/* Typography law regression: no widows or orphans.

   engine-base.css sets text-wrap: balance on headings, card titles, alerts
   and callouts, hero and lead subheads, and stat labels, and text-wrap:
   pretty on running text. Both shipped stylesheets must carry the law, and
   every selector must be wrapped in :where() so the rule keeps zero
   specificity and a theme or page can override it.

   Two layers:
     1. static (always runs): both built stylesheets carry both rules, with
        the balance rule after the pretty rule.
     2. browser (runs when Chrome is found, or CHROME_PATH names one):
        computed text-wrap on sample elements, and a theme override wins.
   Non-vacuity: the browser pass also loads a page without the engine and
   must see the browser default there.
   ============================================================ */

import { existsSync, mkdtempSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
let cases = 0;
const failures = [];
const check = (label, ok, detail = "") => { cases++; if (!ok) failures.push(label + (detail ? ": " + detail : "")); };

const PRETTY = ":where(p,li,td,th,dd,figcaption,blockquote){text-wrap:pretty}";
const BALANCE_PARTS = ["h1", "h2", "h3", "h4", "h5", "h6", ".card-title", ".alert", ".callout", ".hero p", ".hero-content p", ".lead", ".ks-lead", ".subhead", ".stat-title", ".stat-desc"];

for (const rel of ["dist/synthetic-precision.css", "dist/synthetic-precision-engine.css"]) {
  const css = readFileSync(join(ROOT, rel), "utf8");
  const pi = css.indexOf(PRETTY);
  check(rel + ": pretty wrapping on running text", pi > -1);
  const m = /:where\(([^{}]*)\)\{text-wrap:balance\}/.exec(css);
  check(rel + ": balance wrapping rule present", Boolean(m));
  if (m) {
    const parts = m[1].split(",").map((x) => x.trim());
    for (const part of BALANCE_PARTS) check(rel + ": balance covers " + part, parts.includes(part));
    check(rel + ": balance rule follows pretty rule", css.indexOf(m[0]) > pi);
  }
  const decls = [...css.matchAll(/([^{}]*)\{[^{}]*text-wrap:\s*(balance|pretty)[;}]/g)].map((x) => x[1].trim());
  check(rel + ": every balance or pretty selector uses :where()", decls.length >= 2 && decls.filter((sel) => sel.startsWith(":where(")).length >= 2 && decls.every((sel) => sel.startsWith(":where(") || sel === ".text-pretty"), decls.join(" | "));
}

function findChrome() {
  if (process.env.SP_TEST_NO_CHROME === "1") return null;
  const candidates = [process.env.CHROME_PATH, "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/usr/bin/google-chrome", "/usr/bin/google-chrome-stable", "/usr/bin/chromium", "/usr/bin/chromium-browser"];
  return candidates.find((p) => p && existsSync(p)) ?? null;
}

const chrome = findChrome();
if (chrome) {
  const dir = mkdtempSync(join(tmpdir(), "sp-text-wrap-"));
  const body = `<h2 id="h">Two goals for the sample Accelerator</h2><div class="card"><div class="card-body"><h3 class="card-title" id="ct">Card title</h3><p id="p">Paragraph text that runs on for a while.</p></div></div><div class="alert" id="a"><span>Alert text</span></div><div class="stat"><div class="stat-title" id="st">Stat label</div></div><ul><li id="li">List item</li></ul><table><tr><td id="td">Cell</td><th id="th">Head</th></tr></table><figure><figcaption id="fc">Caption</figcaption></figure><blockquote id="bq">Quote</blockquote><p class="lead" id="lead">Lead</p><h3 id="ov" class="theme-wrap">Override</h3>
  <script>window.addEventListener("load",()=>{const ids=["h","ct","p","a","st","li","td","th","fc","bq","lead","ov"];const o={};for(const id of ids)o[id]=getComputedStyle(document.getElementById(id)).textWrap;const pre=document.createElement("pre");pre.id="probe";pre.textContent=JSON.stringify(o);document.body.appendChild(pre);});<\/script>`;
  const run = (name, html) => {
    const file = join(dir, name);
    writeFileSync(file, html);
    const dom = execFileSync(chrome, ["--headless=new", "--disable-gpu", "--no-sandbox", "--virtual-time-budget=3000", "--dump-dom", pathToFileURL(file).href], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024, stdio: ["ignore", "pipe", "ignore"] });
    const m = /<pre id="probe">([^<]*)<\/pre>/.exec(dom);
    if (!m) throw new Error("probe output missing for " + name);
    return JSON.parse(m[1].replace(/&quot;/g, '"'));
  };
  const engine = readFileSync(join(ROOT, "dist/synthetic-precision-engine.css"), "utf8");
  const themed = run("engine.html", `<!doctype html><html data-theme="default"><head><style>` + engine + `</style><style>h3.theme-wrap{text-wrap:nowrap}</style></head><body>` + body + `</body></html>`);
  for (const id of ["h", "ct", "a", "st", "lead"]) check("browser: " + id + " is balanced", /(^| )balance$/.test(themed[id]), themed[id]);
  for (const id of ["p", "li", "td", "th", "fc", "bq"]) check("browser: " + id + " is pretty", themed[id] === "pretty", themed[id]);
  check("browser: a theme rule overrides the engine default", themed.ov === "nowrap", themed.ov);
  const bare = run("bare.html", `<!doctype html><html><head></head><body>` + body + `</body></html>`);
  check("non-vacuity: without the engine, headings keep the browser default", bare.h !== "balance", bare.h);
  rmSync(dir, { recursive: true, force: true });
}

if (failures.length) {
  console.error("test:text-wrap FAILED\n" + failures.map((f) => "  - " + f).join("\n"));
  process.exit(1);
}
console.log(`test:text-wrap OK: ` + cases + ` checks` + (chrome ? "" : " (static only)") + ".");
