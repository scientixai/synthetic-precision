#!/usr/bin/env node
/* The generic default theme: themes/default.theme.json.

   Source of every color and shape value: daisyUI's own stock "light" and
   "dark" themes, read from the installed package at the pinned version
   (node_modules/daisyui/theme/light.css and dark.css). daisyUI ships these
   two as the plugin defaults (`light --default`, `dark --prefersdark`).
   The values are not copied by hand. This script runs the same brand-intake
   path any daisyUI theme takes (lib/daisy_import.mjs, then
   lib/derive_theme.mjs), so the default theme is the worked example of
   "any daisyUI theme works with SP" and cannot drift from the pinned package
   unnoticed: `--check` fails when the committed manifest differs from a fresh
   derivation, and test:brand-intake runs that check.

   The derivation keeps daisyUI's own values verbatim and moves lightness only
   where the normative contrast matrix demands it. Each adjustment is written
   into the manifest's provenance (original value, new value, reason, the
   matrix pair, and the ratio before and after), so the drift check covers it
   and get_theme_laws serves it. The manifest also binds radius to daisyUI's
   three roles (radiusRoles).

   Run: node scripts/derive_default_theme.mjs           (writes the manifest)
        node scripts/derive_default_theme.mjs --check   (drift check) */

import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { briefFromDaisyTheme } from "../lib/daisy_import.mjs";
import { deriveTheme } from "../lib/derive_theme.mjs";
import { resolveMode } from "../lib/theme_css.mjs";
import { contrastRatio } from "../lib/color.mjs";

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const OUT = join(ROOT, "themes/default.theme.json");

export function deriveDefaultTheme(root = ROOT) {
  const dir = join(root, "node_modules/daisyui/theme");
  const css = ["light.css", "dark.css"].map((f) => readFileSync(join(dir, f), "utf8")).join("\n");
  const version = JSON.parse(readFileSync(join(root, "node_modules/daisyui/package.json"), "utf8")).version;
  const { brief } = briefFromDaisyTheme(css, { id: "default", name: "Default" });
  const out = deriveTheme(brief, { daisyuiVersion: version });
  if (!out.valid) throw new Error(`default theme derivation failed: ${out.findings.map((f) => f.message).join(" | ")}`);
  const matrix = JSON.parse(readFileSync(join(root, "themes/contrast-matrix.json"), "utf8"));
  const round2 = (n) => Math.round(n * 100) / 100;
  const adjustments = out.report.adjustments.map((a) => {
    const resolved = resolveMode(out.manifest, a.mode);
    const ref = `${a.ns}.${a.role}`;
    const pick = (r) => { const [ns, role] = r.split("."); return (ns === "s" ? resolved.semantic : resolved.daisyui)[role]; };
    /* the matrix pair this role is the foreground of, tightest after the move */
    const pairs = matrix.pairs.filter((p) => p.fg === ref).map((p) => ({ p, after: contrastRatio(a.value, pick(p.bg)) })).sort((x, y) => x.after - y.after);
    if (!pairs.length) throw new Error(`adjusted role ${ref} is the foreground of no matrix pair`);
    const { p, after } = pairs[0];
    return {
      mode: a.mode, role: ref, original: a.adjustedFrom, value: a.value, reason: a.reason,
      pair: `${p.fg} on ${p.bg}`, ratioBefore: round2(contrastRatio(a.adjustedFrom, pick(p.bg))), ratioAfter: round2(after),
      required: p.threshold === "text" ? 4.5 : 3,
    };
  });
  out.manifest.radiusRoles = { box: { token: "--radius-box" }, field: { token: "--radius-field" }, selector: { token: "--radius-selector" } };
  out.manifest.provenance = { source: `daisyui@${version} theme/light.css and theme/dark.css`, schemes: ["light", "dark"], adjustments };
  return out;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { manifest } = deriveDefaultTheme();
  const text = JSON.stringify(manifest, null, 2) + "\n";
  if (process.argv.includes("--check")) {
    let current = null;
    try { current = readFileSync(OUT, "utf8"); } catch { /* absent */ }
    if (current !== text) { console.error("DRIFT: themes/default.theme.json differs from a fresh derivation of daisyUI light and dark."); process.exit(3); }
    console.log("default theme: matches a fresh derivation of daisyUI light and dark.");
  } else {
    writeFileSync(OUT, text);
    console.log("wrote themes/default.theme.json");
  }
}
