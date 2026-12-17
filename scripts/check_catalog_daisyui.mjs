#!/usr/bin/env node
/* Task 3.3: verify catalog metadata daisyuiVersion and the inventory entry
   set against the installed pinned package (property P3, Req 3.1-3.3).
   Fails listing added/removed/renamed. Run: npm run check:catalog-daisyui */

import { readFileSync, readdirSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const installed = JSON.parse(readFileSync(join(ROOT, "node_modules/daisyui/package.json"), "utf8")).version;
const catalog = JSON.parse(readFileSync(process.argv[2] || join(ROOT, "catalog.json"), "utf8"));

let failed = false;
const fail = (msg) => { console.error(`FAIL: ${msg}`); failed = true; };

if (catalog.daisyuiVersion !== installed) {
  fail(`catalog daisyuiVersion "${catalog.daisyuiVersion}" != installed "${installed}"`);
}

const compDir = join(ROOT, "node_modules/daisyui/components");
const upstream = new Set(
  readdirSync(compDir).filter((e) => statSync(join(compDir, e)).isDirectory())
);

const inventory = new Set(
  (catalog.components || [])
    .filter((c) => c.layer === "daisyui-inventory")
    .map((c) => (c.source || "").replace(/^daisyui:/, ""))
);

const missing = [...upstream].filter((u) => !inventory.has(u)).sort();
const extra = [...inventory].filter((i) => !upstream.has(i)).sort();

if (missing.length) fail(`upstream components missing from catalog (${missing.length}): ${missing.join(", ")}`);
if (extra.length) fail(`catalog inventory entries with no upstream component (${extra.length}): ${extra.join(", ")}`);

if (failed) process.exit(1);
console.log(`OK: catalog inventory == daisyui@${installed} component set (${upstream.size} components).`);
