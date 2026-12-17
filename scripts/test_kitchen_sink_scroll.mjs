/* ============================================================
   Regression: the generated kitchen sink must scroll.

   daisyUI locks page scroll on the root while a modal or drawer
   is open. A kitchen sink that draws one open freezes the whole
   page. Two layers:
     1. static (always runs): the generated page carries no
        open-state modal or drawer markup.
     2. browser (runs when a Chrome or Chromium binary is found,
        or CHROME_PATH names one): load the page, scroll to the
        bottom, assert scrollY > 0 and that the root's computed
        overflow-y is not hidden, in light and in dark.
   Non-vacuity: the same probes must fail on a page that draws an
   open modal.
   ============================================================ */

import { existsSync, mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { readFileSync } from "node:fs";
import { loadEngine, assembleKit } from "../lib/brand_kit.mjs";

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const brief = JSON.parse(readFileSync(join(ROOT, "examples/briefs/example-biotech.brief.json"), "utf8"));

const OPEN_STATE = /(?<![\w-])modal-open(?![\w-])(?=[^<>]*>)|<dialog\b(?=[^>]*\bclass="[^"]*\bmodal\b)[^>]*\sopen[\s>=]|<input\b(?=[^>]*\b(?:modal|drawer)-toggle\b)[^>]*\schecked[\s>=]/;

const PROBE = `<script>window.addEventListener("load", () => {
  window.scrollTo(0, document.documentElement.scrollHeight);
  const out = { overflowY: getComputedStyle(document.documentElement).overflowY, bodyOverflowY: getComputedStyle(document.body).overflowY, scrollY: window.scrollY, mode: document.documentElement.getAttribute("data-mode") };
  const pre = document.createElement("pre"); pre.id = "ks-scroll-probe"; pre.textContent = JSON.stringify(out); document.body.appendChild(pre);
});</script>`;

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
  writeFileSync(file, html + PROBE);
  const dom = execFileSync(chrome, ["--headless=new", "--disable-gpu", "--no-sandbox", "--window-size=1280,800", "--virtual-time-budget=5000", "--dump-dom", `${pathToFileURL(file).href}?mode=${mode}`], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024, stdio: ["ignore", "pipe", "ignore"] });
  const m = /<pre id="ks-scroll-probe">([^<]*)<\/pre>/.exec(dom);
  if (!m) throw new Error(`probe output missing for ${name} (${mode})`);
  return JSON.parse(m[1].replace(/&quot;/g, '"'));
}

const failures = [];
let cases = 0;
const check = (label, ok, detail = "") => { cases++; if (!ok) failures.push(`${label}${detail ? `: ${detail}` : ""}`); };

const kit = assembleKit(brief, { engine: loadEngine(), generatedAt: "2026-01-01T00:00:00.000Z" });
const html = kit.files["kitchen-sink.html"];
check("kit assembled with a kitchen sink", typeof html === "string" && html.length > 1000);

/* 1. static */
const body = html.replace(/<style\b[\s\S]*?<\/style>/gi, "");
const hit = OPEN_STATE.exec(body);
check("no open-state modal or drawer markup in the generated page", !hit, hit ? body.slice(Math.max(0, hit.index - 60), hit.index + 80) : "");
const lockedHtml = html.replace("</body>", '<dialog class="modal modal-open" open><div class="modal-box">locked</div></dialog></body>');
check("non-vacuity: the static probe catches an open modal", OPEN_STATE.test(lockedHtml.replace(/<style\b[\s\S]*?<\/style>/gi, "")));

/* 2. browser */
const chrome = findChrome();
const onCi = Boolean(process.env.CI && !/^(?:0|false)$/i.test(process.env.CI));
if (!chrome && onCi) {
  /* On CI a missing browser is a failure: the static probe alone does not
     measure the computed overflow this test exists for. */
  check("a Chrome or Chromium binary is available on CI (set CHROME_PATH)", false);
} else if (!chrome) {
  console.log("test:kitchen-sink-scroll: no Chrome or Chromium found (set CHROME_PATH); browser cases skipped.");
} else {
  const dir = mkdtempSync(join(tmpdir(), "sp-ks-scroll-"));
  try {
    for (const mode of ["light", "dark"]) {
      const r = probe(chrome, dir, "kitchen-sink.html", html, mode);
      check(`${mode}: mode applied`, r.mode === mode, JSON.stringify(r));
      check(`${mode}: root overflow-y is not hidden`, r.overflowY !== "hidden" && r.overflowY !== "clip", JSON.stringify(r));
      check(`${mode}: body overflow-y is not hidden`, r.bodyOverflowY !== "hidden" && r.bodyOverflowY !== "clip", JSON.stringify(r));
      check(`${mode}: page scrolled to the bottom`, r.scrollY > 0, JSON.stringify(r));
    }
    const bad = probe(chrome, dir, "locked.html", lockedHtml, "light");
    check("non-vacuity: an open modal locks the root in this browser", bad.overflowY === "hidden", JSON.stringify(bad));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

if (failures.length) {
  console.error(`test:kitchen-sink-scroll FAILED (${failures.length} of ${cases}):`);
  for (const f of failures) console.error(`  - ${f}`);
  process.exit(1);
}
console.log(`test:kitchen-sink-scroll OK: ${cases} cases${chrome ? "" : " (static only)"}.`);
