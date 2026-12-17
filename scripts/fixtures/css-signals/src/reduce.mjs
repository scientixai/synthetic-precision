/* Reduce a fetched site stylesheet to the declarations brand intake reads:
   custom properties, colors, font families, radii, and shadows. Selectors
   and at-rule nesting are kept. Usage: node reduce.mjs in.css out.css */
import { readFileSync, writeFileSync } from "node:fs";
import { cssRulesWithContext } from "../../../../lib/css_signals.mjs";
const [, , input, output] = process.argv;
const css = readFileSync(input, "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
const KEEP = /^(?:--[\w-]+|color|background(?:-color)?|fill|stroke|border(?:-[a-z]+)*|outline(?:-color)?|box-shadow|font-family|font-weight|src|text-decoration-color|caret-color|color-scheme)$/i;
const out = [];
for (const r of cssRulesWithContext(css)) {
  const decls = r.body.split(";").map((d) => d.trim()).filter((d) => KEEP.test(d.split(":")[0].trim()) && d.length < 600);
  if (!decls.length) continue;
  out.push(`${r.context.map((c) => `${c}{`).join("")}${r.selector}{${decls.join(";")}}${"}".repeat(r.context.length)}`);
}
writeFileSync(output, out.join("\n") + "\n");
