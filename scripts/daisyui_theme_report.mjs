#!/usr/bin/env node
/* Report: what happens to each stock daisyUI theme when it goes through the
   Synthetic Precision brand-intake path (lib/daisy_import.mjs, then
   lib/derive_theme.mjs).

   For every theme in node_modules/daisyui/theme/ it prints one row:
     schemes      the color schemes the daisyUI theme itself ships. A theme with
                  one scheme gets its other mode derived and flagged.
     verbatim     how many of the 20 daisyUI roles per mode kept daisyUI's own value
     adjusted     values moved (lightness only) to satisfy the normative contrast
                  matrix; each one is a place daisyUI's own pairing fails SP's check
     derived      roles daisyUI has no value for, which SP fills (semantic roles,
                  and a whole mode when the theme ships one)
     engine-valid schema plus every matrix pair in both modes (must always be yes)

   Run: node scripts/daisyui_theme_report.mjs [--json] [--themes light,dark,cupcake,nord] */

import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { briefFromDaisyTheme } from "../lib/daisy_import.mjs";
import { deriveTheme } from "../lib/derive_theme.mjs";
import { resolveMode } from "../lib/theme_css.mjs";
import { contrastRatio } from "../lib/color.mjs";
import { validateThemeManifest } from "../mcp/validators.gen.mjs";

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const matrix = JSON.parse(readFileSync(join(ROOT, "themes/contrast-matrix.json"), "utf8"));
const THRESHOLDS = { text: 4.5, ui: 3 };
const dir = join(ROOT, "node_modules/daisyui/theme");
const argv = process.argv.slice(2);
const only = argv.includes("--themes") ? argv[argv.indexOf("--themes") + 1].split(",") : null;

function engineValid(m) {
  if (!validateThemeManifest(m)) return false;
  for (const mode of ["dark", "light"]) {
    const r = resolveMode(m, mode);
    for (const p of matrix.pairs) {
      const pick = (ref) => { const [ns, role] = ref.split("."); return (ns === "s" ? r.semantic : r.daisyui)[role]; };
      if (contrastRatio(pick(p.fg), pick(p.bg)) < THRESHOLDS[p.threshold]) return false;
    }
  }
  return true;
}

const rows = [];
for (const f of readdirSync(dir).filter((x) => x.endsWith(".css")).sort()) {
  const name = f.replace(/\.css$/, "");
  if (only && !only.includes(name)) continue;
  const { brief, schemes } = briefFromDaisyTheme(readFileSync(join(dir, f), "utf8"), { id: `stock-${name}`.replace(/-(light|dark)$/, "-$1x") });
  const out = deriveTheme(brief);
  if (!out.valid) { rows.push({ name, schemes, error: out.findings.map((x) => x.message).join(" | ") }); continue; }
  const daisyAdjusted = out.report.adjustments.filter((a) => a.ns === "d");
  const semanticAdjusted = out.report.adjustments.filter((a) => a.ns === "s");
  const shipped = schemes.length;
  rows.push({
    name,
    schemes,
    daisyRolesVerbatim: shipped * 20 - daisyAdjusted.length,
    daisyRolesAdjusted: daisyAdjusted.map((a) => ({ mode: a.mode, role: a.role, from: a.adjustedFrom, to: a.value, reason: a.reason })),
    semanticRolesAdjusted: semanticAdjusted.map((a) => ({ mode: a.mode, role: a.role, from: a.adjustedFrom, to: a.value })),
    derivedModes: ["light", "dark"].filter((m) => !schemes.includes(m)),
    radius: out.manifest.radius,
    elevation: out.manifest.elevation.model,
    engineValid: engineValid(out.manifest),
  });
}

if (argv.includes("--json")) {
  console.log(JSON.stringify(rows, null, 2));
} else {
  console.log("| Theme | Ships | Own daisyUI values kept | daisyUI values adjusted | Semantic roles adjusted | Mode derived by SP | Engine-valid |");
  console.log("|---|---|---|---|---|---|---|");
  for (const r of rows) {
    if (r.error) { console.log(`| ${r.name} | ${r.schemes.join("+")} | error | ${r.error} | | | no |`); continue; }
    const kept = `${r.daisyRolesVerbatim} of ${r.schemes.length * 20}`;
    console.log(`| ${r.name} | ${r.schemes.join("+")} | ${kept} | ${r.daisyRolesAdjusted.length} | ${r.semanticRolesAdjusted.length} | ${r.derivedModes.join("") || "none"} | ${r.engineValid ? "yes" : "no"} |`);
  }
}
