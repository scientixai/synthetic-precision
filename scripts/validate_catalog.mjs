#!/usr/bin/env node
/* ============================================================
   Task 3.4: catalog + theme validator (Req 3.7).

   Dev-time tool (ajv is a devDependency; this is NOT the MCP server,
   which stays zero-runtime-dep).

   1. Validates the target catalog (default ./catalog.json, or the
      path given as argv[2]) against catalog.schema.json with
      ajv 2020 + ajv-formats, allErrors.
   2. Validates every themes/*.theme.json against themes/theme.schema.json.
   3. Semantic checks ajv cannot express:
      a. every examples path (dark and light) exists on disk relative
         to the repo root; when the validated file lives under
         catalog-tests/ a missing fixture is a warning, not an error
         (fixtures reference fixtures/ paths that do not exist yet);
      b. restrictionReason present iff supportStatus is "restricted"
         (schema covers this; re-asserted for a clear message);
      c. tokenMapping "s.<role>" / "d.<role>" entries name roles from
         the frozen registry (theme.schema.json $defs.modeMap required
         lists); raw "--custom-property" entries are allowed;
      d. every {raw.x} reference in a theme manifest resolves against
         that manifest's own raw map;
      e. entry ids are unique and (id, version) pairs are unique.

   Run: npm run validate  |  node scripts/validate_catalog.mjs [path]
   Exits nonzero listing all failures; exits 0 with a summary when clean.
   ============================================================ */

import { existsSync, readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join, relative, resolve, sep } from "node:path";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const catalogPath = resolve(process.argv[2] || join(ROOT, "catalog.json"));
const catalogLabel = relative(ROOT, catalogPath) || catalogPath;
const isTestFixture = catalogLabel.split(sep)[0] === "catalog-tests";

const errors = [];
const warnings = [];
const fail = (msg) => errors.push(msg);
const warn = (msg) => warnings.push(msg);

function loadJson(path, label) {
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch (e) {
    fail(`${label}: cannot read or parse (${e.message})`);
    return null;
  }
}

const catalogSchema = loadJson(join(ROOT, "catalog.schema.json"), "catalog.schema.json");
const themeSchema = loadJson(join(ROOT, "themes/theme.schema.json"), "themes/theme.schema.json");
if (!catalogSchema || !themeSchema) {
  console.error(`INVALID: ${errors.length} error${errors.length === 1 ? "" : "s"}:`);
  for (const e of errors) console.error("  - " + e);
  process.exit(1);
}

const ajv = new Ajv2020({ allErrors: true, strict: false });
addFormats(ajv);

const formatAjvErrors = (label, ajvErrors) =>
  (ajvErrors || []).map((e) => {
    const path = e.instancePath || "(root)";
    const extra = e.params && Object.keys(e.params).length
      ? ` [${JSON.stringify(e.params)}]`
      : "";
    return `${label}: ${path} ${e.message}${extra}`;
  });

/* ---- 1. catalog against catalog.schema.json ---- */
const validateCatalog = ajv.compile(catalogSchema);
const catalog = loadJson(catalogPath, catalogLabel);
if (catalog !== null && !validateCatalog(catalog)) {
  for (const line of formatAjvErrors(catalogLabel, validateCatalog.errors)) fail(line);
}

/* ---- 2. every themes/*.theme.json against theme.schema.json ---- */
const validateTheme = ajv.compile(themeSchema);
const themeFiles = readdirSync(join(ROOT, "themes"))
  .filter((f) => f.endsWith(".theme.json"))
  .sort();
const themes = [];
for (const f of themeFiles) {
  const label = `themes/${f}`;
  const manifest = loadJson(join(ROOT, "themes", f), label);
  if (manifest === null) continue;
  themes.push({ label, manifest });
  if (!validateTheme(manifest)) {
    for (const line of formatAjvErrors(label, validateTheme.errors)) fail(line);
  }
}

/* ---- 3. semantic checks ---- */

/* Frozen role registry from theme.schema.json $defs.modeMap. */
const modeMapProps = themeSchema?.$defs?.modeMap?.properties || {};
const SEMANTIC_ROLES = new Set(modeMapProps.semantic?.required || []);
const DAISY_ROLES = new Set(modeMapProps.daisyui?.required || []);
if (SEMANTIC_ROLES.size === 0 || DAISY_ROLES.size === 0) {
  fail("themes/theme.schema.json: $defs.modeMap required role lists are missing or empty; cannot check tokenMapping");
}

function checkTokenMapping(entry, where) {
  for (const [i, token] of (entry.tokenMapping || []).entries()) {
    const at = `${where}.tokenMapping[${i}]`;
    if (typeof token !== "string") {
      fail(`${catalogLabel}: ${at} is not a string`);
      continue;
    }
    if (token.startsWith("s.")) {
      const role = token.slice(2);
      if (!SEMANTIC_ROLES.has(role)) {
        fail(`${catalogLabel}: ${at} "${token}" names semantic role "${role}" absent from the frozen registry (theme.schema.json $defs.modeMap semantic required)`);
      }
    } else if (token.startsWith("d.")) {
      const role = token.slice(2);
      if (!DAISY_ROLES.has(role)) {
        fail(`${catalogLabel}: ${at} "${token}" names daisyui role "${role}" absent from the frozen registry (theme.schema.json $defs.modeMap daisyui required)`);
      }
    } else if (!token.startsWith("--")) {
      fail(`${catalogLabel}: ${at} "${token}" is neither s.<role>, d.<role>, nor a raw --custom-property`);
    }
  }
}

function checkExamples(entry, where) {
  const examples = entry.examples;
  if (!examples || typeof examples !== "object") return;
  for (const mode of ["dark", "light"]) {
    const paths = Array.isArray(examples[mode]) ? examples[mode] : [];
    for (const [i, p] of paths.entries()) {
      if (typeof p !== "string") continue;
      if (existsSync(join(ROOT, p))) continue;
      const msg = `${catalogLabel}: ${where}.examples.${mode}[${i}] "${p}" does not exist on disk relative to the repo root`;
      if (isTestFixture) warn(`${msg} (fixture under catalog-tests/, downgraded to warning)`);
      else fail(msg);
    }
  }
}

function checkRestriction(entry, where) {
  const restricted = entry.supportStatus === "restricted";
  const hasReason = typeof entry.restrictionReason === "string" && entry.restrictionReason.length > 0;
  if (restricted && !hasReason) {
    fail(`${catalogLabel}: ${where} has supportStatus "restricted" but no restrictionReason; every restricted entry must state why (Req 3.4)`);
  }
  if (!restricted && "restrictionReason" in entry) {
    fail(`${catalogLabel}: ${where} carries restrictionReason but supportStatus is "${entry.supportStatus}"; restrictionReason is allowed only when restricted`);
  }
}

if (catalog && Array.isArray(catalog.components)) {
  const seenIds = new Map();
  const seenPairs = new Set();
  catalog.components.forEach((entry, i) => {
    const where = `/components/${i}`;
    if (entry === null || typeof entry !== "object" || Array.isArray(entry)) return;

    checkExamples(entry, where);
    checkRestriction(entry, where);
    checkTokenMapping(entry, where);

    if (typeof entry.id === "string") {
      if (seenIds.has(entry.id)) {
        fail(`${catalogLabel}: ${where} duplicate entry id "${entry.id}" (first seen at /components/${seenIds.get(entry.id)})`);
      } else {
        seenIds.set(entry.id, i);
      }
      const pair = `${entry.id}@@${entry.version}`;
      if (seenPairs.has(pair)) {
        fail(`${catalogLabel}: ${where} duplicate (id, version) pair ("${entry.id}", ${entry.version})`);
      }
      seenPairs.add(pair);
    }
  });
}

/* {raw.x} references in each theme manifest resolve against its raw map. */
const RAW_REF = /^\{raw\.([a-z][a-z0-9]*(?:-[a-z0-9]+)*)\}$/;
function walkRawRefs(node, path, rawKeys, label) {
  if (typeof node === "string") {
    const m = RAW_REF.exec(node);
    if (m && !rawKeys.has(m[1])) {
      fail(`${label}: ${path} references {raw.${m[1]}} but "${m[1]}" is not in this manifest's raw map`);
    }
    return;
  }
  if (Array.isArray(node)) {
    node.forEach((v, i) => walkRawRefs(v, `${path}[${i}]`, rawKeys, label));
    return;
  }
  if (node !== null && typeof node === "object") {
    for (const [k, v] of Object.entries(node)) walkRawRefs(v, `${path}.${k}`, rawKeys, label);
  }
}
for (const { label, manifest } of themes) {
  const rawKeys = new Set(Object.keys(manifest.raw || {}));
  walkRawRefs(manifest, "$", rawKeys, label);
}

/* ---- report ---- */
report();

function report() {
  for (const w of warnings) console.warn("WARN  " + w);
  if (errors.length) {
    console.error(`INVALID: ${errors.length} error${errors.length === 1 ? "" : "s"} (${catalogLabel}, ${themeFiles?.length ?? 0} theme manifest${themeFiles?.length === 1 ? "" : "s"}):`);
    for (const e of errors) console.error("  - " + e);
    process.exit(1);
  }
  const n = catalog?.components?.length ?? 0;
  console.log(`VALID: ${catalogLabel} (${n} entries, catalogVersion ${catalog?.catalogVersion}) and ${themeFiles.length} theme manifest${themeFiles.length === 1 ? "" : "s"} pass schema and semantic checks${warnings.length ? `; ${warnings.length} warning${warnings.length === 1 ? "" : "s"}` : ""}.`);
  process.exit(0);
}
