#!/usr/bin/env node
/* Record schema suite: the compiled standalone validator (mcp/validators.gen.mjs,
   no runtime ajv) accepts the valid example record and rejects each invalid
   fixture. It also checks that the schema $id is the public one, that the
   schema text avoids the words held back from public copy, and, when ajv is
   installed, that record.schema.json itself compiles.
   Run: npm run test:record-schema (after npm run compile:validators). */

import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { validateInterfaceRecord, validateCompositionPlan } from "../mcp/validators.gen.mjs";

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const FIX = join(ROOT, "record-tests");
let passed = 0, failed = 0;
const check = (label, ok, detail) => {
  if (ok) { passed++; console.log("PASS  " + label); }
  else { failed++; console.log("FAIL  " + label + (detail ? "  " + detail : "")); }
};
const load = (name) => JSON.parse(readFileSync(join(FIX, name), "utf8"));
const errs = (v) => JSON.stringify(v.errors ?? []);

const schemaText = readFileSync(join(ROOT, "record.schema.json"), "utf8");
const schema = JSON.parse(schemaText);
check("schema $id is https://syntheticprecision.design/schemas/record.schema.json", schema.$id === "https://syntheticprecision.design/schemas/record.schema.json", schema.$id);
const held = ["proven" + "ance", "substr" + "ate", "connec" + "ts", "connec" + "ted"];
const publicText = [schemaText, readFileSync(join(ROOT, "docs/record.md"), "utf8")].join("\n").toLowerCase();
check("schema and spec avoid the words held back from public copy", held.every((w) => !new RegExp("\\b" + w + "\\b").test(publicText)));
check("schema and spec use no em or en dashes", !/[\u2013\u2014]/.test(publicText));

const valid = load("valid.record.json");
check("valid example record passes", validateInterfaceRecord(valid) === true, errs(validateInterfaceRecord));

const starter = {
  recordVersion: 1,
  interface: { id: "project", files: ["README.md"] },
  theme: { id: "default", themeVersion: 1, modes: ["system"] },
  versions: { package: "1.0.0", engine: "2.0.0", catalog: 2, daisyui: "5.7.16" },
  choices: [], checks: [], notChecked: [],
};
check("an empty starter record passes", validateInterfaceRecord(starter) === true, errs(validateInterfaceRecord));

const invalid = readdirSync(FIX).filter((n) => n.startsWith("invalid.")).sort();
check("there are invalid fixtures", invalid.length >= 5, String(invalid.length));
for (const name of invalid) {
  const ok = validateInterfaceRecord(load(name));
  check(name + " is rejected", ok === false);
}

/* Spot checks that each rejection is for the intended rule. */
const why = {
  "invalid.missing-choices.record.json": /"missingProperty":"choices"/,
  "invalid.choice-without-rule.record.json": /minItems/,
  "invalid.rule-level-off.record.json": /\/choices\/0\/rules\/0\/level/,
  "invalid.unknown-key.record.json": /additionalProperties/,
  "invalid.mode-named-theme.record.json": /\/theme\/id/,
  "invalid.accepted-finding-without-note.record.json": /"missingProperty":"note"/,
  "invalid.absolute-file-path.record.json": /\/interface\/files\/0/,
  "invalid.wrong-record-version.record.json": /\/recordVersion/,
};
for (const [name, re] of Object.entries(why)) {
  validateInterfaceRecord(load(name));
  check(name + " fails for the intended reason", re.test(errs(validateInterfaceRecord)), errs(validateInterfaceRecord).slice(0, 300));
}

check("the composition validator still rejects a record-shaped document", validateCompositionPlan(valid) === false);

try {
  const { default: Ajv2020 } = await import("ajv/dist/2020.js");
  const ajv = new Ajv2020({ allErrors: true, strict: false });
  const v = ajv.compile(schema);
  check("record.schema.json compiles with ajv and accepts the valid example", v(valid) === true, JSON.stringify(v.errors));
} catch (e) {
  if (e?.code === "ERR_MODULE_NOT_FOUND") console.log("SKIP  ajv is not installed; the schema compile check needs devDependencies");
  else throw e;
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
