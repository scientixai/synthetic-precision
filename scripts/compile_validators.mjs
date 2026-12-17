#!/usr/bin/env node
/* Task 3.2: compile composition.schema.json, themes/theme.schema.json,
   and record.schema.json
   into one standalone ESM validator module (mcp/validators.gen.mjs) so the
   MCP server validates plans and manifests with zero runtime ajv (Req 10.6,
   P10 runtime purity). ajv stays a devDependency; this script is build-time
   only. Run: npm run compile:validators */

import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import Ajv2020 from "ajv/dist/2020.js";
import standaloneCode from "ajv/dist/standalone/index.js";

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const OUT_PATH = join(ROOT, "mcp/validators.gen.mjs");
const HEADER = "/* GENERATED from composition.schema.json + themes/theme.schema.json + record.schema.json, do not edit. Run: npm run compile:validators */";

const loadSchema = (relPath) => {
  const text = readFileSync(join(ROOT, relPath), "utf8");
  try {
    return JSON.parse(text);
  } catch (err) {
    console.error(`FAIL  ${relPath} is not valid JSON: ${err.message}`);
    process.exit(1);
  }
};

const compositionSchema = loadSchema("composition.schema.json");
const themeSchema = loadSchema("themes/theme.schema.json");
const recordSchema = loadSchema("record.schema.json");

const ajv = new Ajv2020({
  schemas: [compositionSchema, themeSchema, recordSchema],
  code: { source: true, esm: true },
  allErrors: true,
  strict: false,
});

const rawCode = standaloneCode(ajv, {
  validateCompositionPlan: compositionSchema.$id,
  validateThemeManifest: themeSchema.$id,
  validateInterfaceRecord: recordSchema.$id,
});

/* ajv emits its runtime helpers as CJS requires even under esm: true
   (a known ajv 8 quirk). ucs2length is the only helper minLength/maxLength
   pull in; inline its implementation (verbatim behavior of
   ajv/dist/runtime/ucs2length) so the module needs no imports at all.
   Any other helper require survives to the purity gate below and fails
   the build loudly instead of being shimmed silently. */
const UCS2LENGTH_INLINE = [
  "(function ucs2length(str) {",
  "  const len = str.length; let length = 0, pos = 0, value;",
  "  while (pos < len) {",
  "    length++;",
  "    value = str.charCodeAt(pos++);",
  "    if (value >= 0xd800 && value <= 0xdbff && pos < len) {",
  "      value = str.charCodeAt(pos);",
  "      if ((value & 0xfc00) === 0xdc00) pos++;",
  "    }",
  "  }",
  "  return length;",
  "})",
].join("\n");

const moduleCode = rawCode.replaceAll(
  'require("ajv/dist/runtime/ucs2length").default',
  UCS2LENGTH_INLINE,
);

/* Purity gate: the emitted module may reference nothing outside node
   builtins. Standalone ajv code should have no imports at all; fail loudly
   if any non-node specifier sneaks in. */
const importPattern = /(?:from\s*|require\()\s*["']([^"']+)["']/g;
const offenders = [];
for (const match of moduleCode.matchAll(importPattern)) {
  const specifier = match[1];
  if (!specifier.startsWith("node:")) offenders.push(specifier);
}
if (offenders.length > 0) {
  console.error("FAIL  emitted module imports non-node specifiers:");
  for (const specifier of offenders) console.error(`  ${specifier}`);
  process.exit(1);
}

mkdirSync(join(ROOT, "mcp"), { recursive: true });
writeFileSync(OUT_PATH, `${HEADER}\n${moduleCode}`);
console.log("PASS  emitted module is import-pure (no non-node specifiers)");
console.log(`Wrote ${OUT_PATH}`);
console.log("Exports: validateCompositionPlan, validateThemeManifest, validateInterfaceRecord");
