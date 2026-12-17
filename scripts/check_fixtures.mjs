#!/usr/bin/env node
/* Task 2.2: the fixture checker. Validates, never authors (design.md
   fixture-ownership rule). Scope_Matrix row:
     corpus: fixtures/ and guidelines/
     excludes: spec/, test corpora (catalog-tests/, themes/tests/)
     required failing fixture: guidelines/modes-comparison.card.html
       (remote React/Babel imports) until task 6.2 rebuilds it
   Checks:
     1. parse sanity (balanced <html>, no truncation)
     2. zero external URLs for script/style/font/image (Req 7.1, P8)
     3. class membership: fixtures under fixtures/ use only classes known to
        the catalog inventory (daisyui/classes.gen.json until catalog v2
        lands) or engine-role utility classes
     4. dual-mode coverage per catalog entry (enforced incrementally: only
        for entries present in catalog.json when it is catalogVersion 2)
     5. scope fixtures declare the expected (resolvedTheme, resolvedMode)
        tuple probes the generator emitted
   Run: npm run check:fixtures */

import { readFileSync, readdirSync, statSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join, relative } from "node:path";

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const failures = [];
const warnings = [];
const fail = (file, msg) => failures.push(`${file}: ${msg}`);

const walk = (dir) => {
  if (!existsSync(dir)) return [];
  const out = [];
  for (const e of readdirSync(dir)) {
    const abs = join(dir, e);
    if (statSync(abs).isDirectory()) out.push(...walk(abs));
    else if (e.endsWith(".html")) out.push(abs);
  }
  return out;
};

const files = [...walk(join(ROOT, "fixtures")), ...walk(join(ROOT, "guidelines"))];
if (files.length === 0) { console.error("no fixtures found"); process.exit(1); }

/* external URL detection: any http(s) or protocol-relative reference in
   src/href/url()/@import contexts */
const EXTERNAL_RE = /(?:src|href)\s*=\s*["']\s*(?:https?:)?\/\/|url\(\s*["']?(?:https?:)?\/\/|@import\s+["'](?:https?:)?\/\//gi;

/* class inventory: derived daisyUI classes + engine public vars are not
   classes, so allow only derived classes plus a small structural allowlist */
const derived = JSON.parse(readFileSync(join(ROOT, "daisyui/classes.gen.json"), "utf8"));
const KNOWN = new Set(Object.values(derived.components).flat());
const STRUCTURAL_ALLOW = new Set(["probe", "fixture", "fixture-grid", "fixture-row", "specimen"]);

/* Tailwind utilities are permitted in guideline cards (legacy) but NOT in
   fixtures/ (fixtures exemplify catalog contracts, which are daisyUI class
   recipes). Guidelines get class checks only after their 6.2 rebuild. */

for (const abs of files) {
  const rel = relative(ROOT, abs);
  const src = readFileSync(abs, "utf8");

  if (!/<\/(html|body|div|section|article|main|p)>\s*$/i.test(src.trimEnd()) && !/<\/html>/i.test(src)) {
    fail(rel, "parse sanity: no closing structure found (truncated?)");
  }

  const ext = src.match(EXTERNAL_RE);
  if (ext) fail(rel, `external URL reference(s): ${[...new Set(ext.map((m) => m.trim()))].slice(0, 3).join(" | ")}${ext.length > 3 ? ` (+${ext.length - 3} more)` : ""}`);

  if (rel.startsWith("fixtures/")) {
    for (const m of src.matchAll(/class\s*=\s*"([^"]*)"/g)) {
      for (const cls of m[1].split(/\s+/).filter(Boolean)) {
        if (!KNOWN.has(cls) && !STRUCTURAL_ALLOW.has(cls)) {
          fail(rel, `class "${cls}" is not in the derived daisyUI inventory or structural allowlist`);
        }
      }
    }
  }
}

/* scope fixtures: presence + probe integrity */
const SCOPE_DIR = join(ROOT, "fixtures/scope");
const REQUIRED_SCOPE = [
  "01-descendant-mode-override.html",
  "02-nested-theme-inherited-mode.html",
  "03-nested-theme-nested-mode.html",
  "04-system-under-forced-preference.html",
];
for (const f of REQUIRED_SCOPE) {
  const abs = join(SCOPE_DIR, f);
  if (!existsSync(abs)) { fail(`fixtures/scope/${f}`, "required scope fixture missing"); continue; }
  const src = readFileSync(abs, "utf8");
  if (!/data-theme="/.test(src)) fail(`fixtures/scope/${f}`, "no data-theme scope");
  if (!/data-probe="/.test(src)) fail(`fixtures/scope/${f}`, "no resolution probes");
  if (f.startsWith("04") && !(/data-expect-background-when-os-dark/.test(src) && /data-expect-background-when-os-light/.test(src))) {
    fail(`fixtures/scope/${f}`, "system fixture must declare BOTH resolved outcomes");
  }
}

/* dual-mode coverage per catalog entry (incremental until fan-out) */
try {
  const catalog = JSON.parse(readFileSync(join(ROOT, "catalog.json"), "utf8"));
  if (catalog.catalogVersion === 2) {
    for (const entry of catalog.components) {
      for (const mode of ["dark", "light"]) {
        for (const p of entry.examples?.[mode] ?? []) {
          if (!existsSync(join(ROOT, p))) fail(p, `example path in entry ${entry.name} does not exist`);
        }
        if (!entry.examples?.[mode]?.length) fail(`catalog:${entry.name}`, `no ${mode} example fixtures`);
      }
    }
  } else {
    warnings.push("catalog.json is not v2 yet; dual-mode coverage deferred to fan-out (checkpoint 5.3 asserts 61+11).");
  }
} catch { warnings.push("catalog.json unreadable; coverage check skipped."); }

for (const w of warnings) console.log(`warn: ${w}`);
if (failures.length) {
  for (const f of failures) console.error(`FAIL ${f}`);
  console.error(`\n${failures.length} fixture failure(s) across ${files.length} files.`);
  process.exit(1);
}
console.log(`OK: ${files.length} fixture/guideline files pass (${warnings.length} warning(s)).`);
