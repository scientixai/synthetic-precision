#!/usr/bin/env node
/* Task 3.1 exit check: the v2 catalog schema accepts the valid fixture and
   rejects one fixture per structural rule (P4 non-vacuity). Dev-time only
   (ajv is a devDependency). Run: npm run test:catalog-schema */

import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const FIXTURES = join(ROOT, "catalog-tests");

const schema = JSON.parse(readFileSync(join(ROOT, "catalog.schema.json"), "utf8"));
const ajv = new Ajv2020({ allErrors: true, strict: false });
addFormats(ajv);
const validate = ajv.compile(schema);

const files = readdirSync(FIXTURES)
  .filter((f) => f.endsWith(".catalog.json"))
  .sort();

if (files.length === 0) {
  console.error("No fixtures found under catalog-tests/");
  process.exit(1);
}

const cases = [];
for (const file of files) {
  const shouldPass = file.startsWith("valid.");
  const shouldFail = file.startsWith("invalid.");
  if (!shouldPass && !shouldFail) {
    console.error(`Fixture ${file} must be named valid.*.catalog.json or invalid.*.catalog.json`);
    process.exit(1);
  }
  let doc;
  try {
    doc = JSON.parse(readFileSync(join(FIXTURES, file), "utf8"));
  } catch (err) {
    console.error(`Fixture ${file} is not parseable JSON: ${err.message}`);
    process.exit(1);
  }
  const ok = validate(doc);
  const pass = ok === shouldPass;
  cases.push({
    file,
    pass,
    expected: shouldPass ? "valid" : "invalid",
    got: ok ? "valid" : "invalid",
    errors: pass ? null : validate.errors,
  });
}

const validCount = files.filter((f) => f.startsWith("valid.")).length;
const invalidCount = files.length - validCount;
if (validCount < 1 || invalidCount < 7) {
  console.error(`Fixture coverage too thin: ${validCount} valid, ${invalidCount} invalid (need >=1 and >=7).`);
  process.exit(1);
}

const failed = cases.filter((c) => !c.pass);
for (const c of cases) {
  console.log(`${c.pass ? "PASS" : "FAIL"}  ${c.file} (expected ${c.expected}, got ${c.got})`);
}
if (failed.length) {
  console.error(`\n${failed.length} case(s) failed`);
  for (const f of failed) console.error(f.file, JSON.stringify(f.errors, null, 2));
  process.exit(1);
}
console.log(`\nAll ${cases.length} catalog schema cases hold.`);
