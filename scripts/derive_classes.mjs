#!/usr/bin/env node
/* Task 3.3: mechanical class derivation from the installed pinned daisyUI.
   DERIVED data only: component names and class inventories. Makes no markup,
   slot, or accessibility claims (those are curated catalog data with an
   auditBasis). Output: daisyui/classes.gen.json.
   Run: npm run derive:classes */

import { readFileSync, readdirSync, writeFileSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const PKG_DIR = join(ROOT, "node_modules/daisyui");
const COMPONENTS_DIR = join(PKG_DIR, "components");

const daisyVersion = JSON.parse(readFileSync(join(PKG_DIR, "package.json"), "utf8")).version;

/* Frozen-inventory enumeration method: one directory + one <name>.css per
   component under components/. Verify the layout instead of shimming it. */
const entries = readdirSync(COMPONENTS_DIR);
const dirs = entries.filter((e) => statSync(join(COMPONENTS_DIR, e)).isDirectory()).sort();
const cssFiles = entries.filter((e) => e.endsWith(".css")).map((e) => e.replace(/\.css$/, "")).sort();

if (JSON.stringify(dirs) !== JSON.stringify(cssFiles)) {
  console.error("Package layout deviates from the frozen-inventory enumeration method.");
  console.error("dirs-without-css:", dirs.filter((d) => !cssFiles.includes(d)));
  console.error("css-without-dir:", cssFiles.filter((c) => !dirs.includes(c)));
  console.error("Log an inventory amendment; do not shim the mapping (design.md).");
  process.exit(1);
}

/* daisyUI class names do not always match the component directory name
   (button -> .btn, radialprogress -> .radial-progress). The honest
   mechanical claim is "every class selector defined in this component's
   CSS", with no family guessing: the file boundary IS the component
   boundary in the pinned package layout. */
const CLASS_RE = /\.([a-zA-Z][a-zA-Z0-9_\\-]*)/g;
const derived = {};
for (const name of dirs) {
  const classes = new Set();
  const files = [join(COMPONENTS_DIR, `${name}.css`)];
  for (const f of readdirSync(join(COMPONENTS_DIR, name)).filter((f) => f.endsWith(".css"))) {
    files.push(join(COMPONENTS_DIR, name, f));
  }
  for (const file of files) {
    const css = readFileSync(file, "utf8");
    for (const m of css.matchAll(CLASS_RE)) classes.add(m[1].replace(/\\/g, ""));
  }
  derived[name] = [...classes].sort();
}

const out = {
  _generated: {
    source: `node_modules/daisyui@${daisyVersion}`,
    command: "npm run derive:classes",
  },
  daisyuiVersion: daisyVersion,
  componentCount: dirs.length,
  components: derived,
};

writeFileSync(join(ROOT, "daisyui/classes.gen.json"), JSON.stringify(out, null, 2) + "\n");
console.log(`Derived ${dirs.length} components from daisyui@${daisyVersion} -> daisyui/classes.gen.json`);
const empty = dirs.filter((d) => derived[d].length === 0);
if (empty.length) console.log(`note: ${empty.length} component(s) with zero family classes (utility/behavioral): ${empty.join(", ")}`);
