#!/usr/bin/env node
/* Generates the "What the checker does not check" section of
   docs/known-gaps.md from mcp/known_gaps.json, the one source list that
   check_compliance and get_theme_laws build notChecked from.
   Run: npm run docs:known-gaps            (rewrites the section)
        npm run docs:known-gaps -- --check (fails if the section drifted; run by test:mcp) */

import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const DOC = join(ROOT, "docs/known-gaps.md");
const BEGIN = "<!-- BEGIN GENERATED: npm run docs:known-gaps (source mcp/known_gaps.json) -->";
const END = "<!-- END GENERATED -->";

const WHEN = {
  always: "Every theme",
  "derived-law": "Themes with derived law",
  "authored-law": "Themes with authored law",
  "no-typeface": "Themes that name no typeface",
  "no-mode-provenance": "Themes that do not record which modes their source supplied",
  "no-contrast-provenance": "Themes that record no contrast adjustments",
  "daisyui-provenance": "Themes imported from daisyUI",
  "no-theme-law": "An id that is not a served theme",
  dynamic: "Per check, where it happens",
};

export function renderSection(root = ROOT) {
  const { gaps } = JSON.parse(readFileSync(join(root, "mcp/known_gaps.json"), "utf8"));
  const cell = (s) => String(s).replace(/\|/g, "\\|");
  const rows = gaps.map((g) => "| \`" + g.id + "\` | " + cell(g.what) + " | " + cell(WHEN[g.appliesWhen] ?? g.appliesWhen) + " | " + cell(g.why) + " |");
  return [BEGIN, "", "| Id | What is not checked | When it is listed | Why |", "|---|---|---|---|", ...rows, "", END].join("\n");
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const doc = readFileSync(DOC, "utf8");
  const a = doc.indexOf(BEGIN);
  const b = doc.indexOf(END);
  if (a === -1 || b === -1 || b < a) { console.error("docs/known-gaps.md has no generated section markers."); process.exit(1); }
  const next = doc.slice(0, a) + renderSection() + doc.slice(b + END.length);
  if (process.argv.includes("--check")) {
    if (next !== doc) { console.error("DRIFT: docs/known-gaps.md differs from mcp/known_gaps.json. Run: npm run docs:known-gaps"); process.exit(3); }
    console.log("known gaps: docs/known-gaps.md matches mcp/known_gaps.json.");
  } else {
    writeFileSync(DOC, next);
    console.log("wrote docs/known-gaps.md");
  }
}
