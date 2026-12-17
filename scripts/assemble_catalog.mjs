#!/usr/bin/env node
/* Fan-out support (task 5.1): assemble catalog.json deterministically from
   catalog-parts/*.entry.json. Entries sort by name; metadata is fixed here.
   Usage: node scripts/assemble_catalog.mjs [--out <path>]
   (--out lets fan-out agents validate a candidate assembly without touching
   the published catalog.json.) */

import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const outIdx = process.argv.indexOf("--out");
const OUT = outIdx > -1 ? process.argv[outIdx + 1] : join(ROOT, "catalog.json");

const daisyuiVersion = JSON.parse(readFileSync(join(ROOT, "daisyui/classes.gen.json"), "utf8")).daisyuiVersion;
const PARTS = join(ROOT, "catalog-parts");
const files = readdirSync(PARTS).filter((f) => f.endsWith(".entry.json")).sort();
const seen = new Map();
for (const f of files) {
  const entry = JSON.parse(readFileSync(join(PARTS, f), "utf8"));
  if (seen.has(entry.id)) { console.error(`duplicate id ${entry.id} (${f} and ${seen.get(entry.id)})`); process.exit(1); }
  seen.set(entry.id, f);
}
const components = files.map((f) => JSON.parse(readFileSync(join(PARTS, f), "utf8")))
  .sort((a, b) => a.name.localeCompare(b.name, "en"));

const catalog = { catalogVersion: 2, daisyuiVersion, engineVersion: "2.0.0", components };
writeFileSync(OUT, JSON.stringify(catalog, null, 2) + "\n");
console.log(`assembled ${components.length} entries -> ${OUT}`);
