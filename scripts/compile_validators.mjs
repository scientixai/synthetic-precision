#!/usr/bin/env node
/* Task 3.2: compile composition.schema.json, themes/theme.schema.json,
   and record.schema.json into one standalone ESM validator module
   (mcp/validators.gen.mjs), and Brand Pack schemas into
   lib/brand_pack_validators.gen.mjs, so the MCP server and CLI validate
   with zero runtime ajv (Req 10.6, P10 runtime purity). ajv stays a
   devDependency; this script is build-time only.
   Run: npm run compile:validators */

import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import Ajv2020 from "ajv/dist/2020.js";
import standaloneCode from "ajv/dist/standalone/index.js";
import { _ } from "ajv/dist/compile/codegen/index.js";

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const OUT_PATH = join(ROOT, "mcp/validators.gen.mjs");
const BP_OUT_PATH = join(ROOT, "lib/brand_pack_validators.gen.mjs");
const HEADER = "/* GENERATED from composition.schema.json + themes/theme.schema.json + record.schema.json, do not edit. Run: npm run compile:validators */";
const BP_HEADER = "/* GENERATED from schemas/brand-pack-current.schema.json + schemas/brand-pack-manifest.schema.json, do not edit. Run: npm run compile:validators */";

const loadSchema = (relPath) => {
  const text = readFileSync(join(ROOT, relPath), "utf8");
  try {
    return JSON.parse(text);
  } catch (err) {
    console.error(`FAIL  ${relPath} is not valid JSON: ${err.message}`);
    process.exit(1);
  }
};

function validateDateTime(str) {
  const m = /^(\d{4})-(\d{2})-(\d{2})[Tt](\d{2}):(\d{2}):(\d{2})(?:\.\d+)?(?:[Zz]|[+-](\d{2}):(\d{2}))$/.exec(str);
  if (!m) return false;
  const year = Number(m[1]), month = Number(m[2]), day = Number(m[3]);
  const hour = Number(m[4]), minute = Number(m[5]), second = Number(m[6]);
  if (month < 1 || month > 12) return false;
  const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  const maxDay = [0, 31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month];
  if (day < 1 || day > maxDay) return false;
  if (hour > 23 || minute > 59 || second > 60) return false;
  if (m[7] !== undefined && (Number(m[7]) > 23 || Number(m[8]) > 59)) return false;
  return true;
}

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

const EQUAL_INLINE = [
  "(function equal(a, b) {",
  "  if (a === b) return true;",
  "  if (a && b && typeof a === 'object' && typeof b === 'object') {",
  "    if (a.constructor !== b.constructor) return false;",
  "    if (Array.isArray(a)) {",
  "      if (a.length !== b.length) return false;",
  "      for (let i = a.length; i-- !== 0;) if (!equal(a[i], b[i])) return false;",
  "      return true;",
  "    }",
  "    const keys = Object.keys(a);",
  "    if (keys.length !== Object.keys(b).length) return false;",
  "    for (let i = keys.length; i-- !== 0;) if (!Object.prototype.hasOwnProperty.call(b, keys[i])) return false;",
  "    for (let i = keys.length; i-- !== 0;) if (!equal(a[keys[i]], b[keys[i]])) return false;",
  "    return true;",
  "  }",
  "  return a !== a && b !== b;",
  "})",
].join("\n");

function inlineAndCheck(rawCode, label) {
  const code = rawCode
    .replaceAll('require("ajv/dist/runtime/ucs2length").default', UCS2LENGTH_INLINE)
    .replaceAll('require("ajv/dist/runtime/equal").default', EQUAL_INLINE)
    .replaceAll("__SP_FORMATS__", `({ "date-time": (${validateDateTime.toString()}) })`);
  const importPattern = /(?:from\s*|require\()\s*["']([^"']+)["']/g;
  const offenders = [];
  for (const match of code.matchAll(importPattern)) {
    const specifier = match[1];
    if (!specifier.startsWith("node:")) offenders.push(specifier);
  }
  if (offenders.length > 0) {
    console.error(`FAIL  ${label} imports non-node specifiers:`);
    for (const specifier of offenders) console.error(`  ${specifier}`);
    process.exit(1);
  }
  return code;
}

const compositionSchema = loadSchema("composition.schema.json");
const themeSchema = loadSchema("themes/theme.schema.json");
const recordSchema = loadSchema("record.schema.json");

const mcpAjv = new Ajv2020({
  schemas: [compositionSchema, themeSchema, recordSchema],
  code: { source: true, esm: true },
  allErrors: true,
  strict: false,
});
const mcpCode = inlineAndCheck(
  standaloneCode(mcpAjv, {
    validateCompositionPlan: compositionSchema.$id,
    validateThemeManifest: themeSchema.$id,
    validateInterfaceRecord: recordSchema.$id,
  }),
  "mcp/validators.gen.mjs",
);
mkdirSync(join(ROOT, "mcp"), { recursive: true });
writeFileSync(OUT_PATH, `${HEADER}\n${mcpCode}`);
console.log("PASS  emitted mcp/validators.gen.mjs is import-pure");

const bpCurrentSchema = loadSchema("schemas/brand-pack-current.schema.json");
const bpManifestSchema = loadSchema("schemas/brand-pack-manifest.schema.json");
const bpAjv = new Ajv2020({
  schemas: [bpCurrentSchema, bpManifestSchema],
  code: { source: true, esm: true, formats: _`__SP_FORMATS__` },
  allErrors: true,
  strict: false,
});
bpAjv.addFormat("date-time", validateDateTime);
const bpCode = inlineAndCheck(
  standaloneCode(bpAjv, {
    validateBrandPackCurrent: bpCurrentSchema.$id,
    validateBrandPackManifest: bpManifestSchema.$id,
  }),
  "lib/brand_pack_validators.gen.mjs",
);
mkdirSync(join(ROOT, "lib"), { recursive: true });
writeFileSync(BP_OUT_PATH, `${BP_HEADER}\n${bpCode}`);
console.log("PASS  emitted lib/brand_pack_validators.gen.mjs is import-pure");
