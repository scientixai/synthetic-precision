#!/usr/bin/env node
/* Which daisyUI radius token each component class uses, read mechanically
   from the installed pinned daisyUI (node_modules/daisyui/components/*.css).
   Output: daisyui/radius-roles.gen.json, { classes: { "<class>": "box" |
   "field" | "selector" } }. check_compliance uses it to tell which radius
   role an element has (a .card is a box, a .btn is a field, a .badge is a
   selector), so it can ask whether the right token was used for the role.

   Method: for every declaration whose property ends in "radius" and whose
   value references var(--radius-box|field|selector) (directly or as a
   fallback), take the first class of the outermost style rule that encloses
   it, and count a vote for that token. A class gets the token with the most
   votes; a tie is left unmapped rather than guessed.

   Run: npm run derive:radius-roles          (writes the file)
        npm run derive:radius-roles -- --check (drift check, run by test:brand-intake) */

import { readFileSync, readdirSync, writeFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const OUT = join(ROOT, "daisyui/radius-roles.gen.json");

const firstClasses = (selector) => {
  const out = [];
  for (const part of selector.split(/,(?![^(]*\))/)) {
    const m = /^(?::(?:is|where)\()?\.([a-z][a-z0-9-]*)(?![\\a-z0-9-])/.exec(part.trim());
    if (m) out.push(m[1]);
  }
  return out;
};

export function deriveRadiusRoles(root = ROOT) {
  const pkg = join(root, "node_modules/daisyui");
  const dir = join(pkg, "components");
  const version = JSON.parse(readFileSync(join(pkg, "package.json"), "utf8")).version;
  const votes = {};
  for (const f of readdirSync(dir).filter((x) => x.endsWith(".css")).sort()) {
    const css = readFileSync(join(dir, f), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
    const stack = [];
    let buf = "";
    const decl = (text) => {
      const m = /^[a-z-]*radius\s*:.*var\(--radius-(box|field|selector)\)/.exec(text.trim());
      if (!m) return;
      const outer = stack.find((s) => !s.startsWith("@"));
      if (!outer) return;
      for (const cls of firstClasses(outer)) {
        const v = (votes[cls] ??= {});
        v[m[1]] = (v[m[1]] ?? 0) + 1;
      }
    };
    for (const c of css) {
      if (c === "{") { stack.push(buf.trim()); buf = ""; }
      else if (c === "}") { decl(buf); stack.pop(); buf = ""; }
      else if (c === ";") { decl(buf); buf = ""; }
      else buf += c;
    }
  }
  const classes = {};
  const ties = [];
  for (const cls of Object.keys(votes).sort()) {
    const ranked = Object.entries(votes[cls]).sort((a, b) => b[1] - a[1]);
    if (ranked.length === 1 || ranked[0][1] > ranked[1][1]) classes[cls] = ranked[0][0];
    else ties.push(cls);
  }
  return {
    _generated: { source: "node_modules/daisyui@" + version + "/components", command: "npm run derive:radius-roles" },
    daisyuiVersion: version,
    tokens: { box: "--radius-box", field: "--radius-field", selector: "--radius-selector" },
    classes,
    unmappedTies: ties,
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const text = JSON.stringify(deriveRadiusRoles(), null, 2) + "\n";
  if (process.argv.includes("--check")) {
    const current = existsSync(OUT) ? readFileSync(OUT, "utf8") : null;
    if (current !== text) { console.error("DRIFT: daisyui/radius-roles.gen.json differs from a fresh derivation. Run: npm run derive:radius-roles"); process.exit(3); }
    console.log("radius roles: match a fresh derivation of the installed daisyUI.");
  } else {
    writeFileSync(OUT, text);
    console.log("wrote daisyui/radius-roles.gen.json");
  }
}
