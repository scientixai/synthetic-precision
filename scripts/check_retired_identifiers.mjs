#!/usr/bin/env node
/* Task 7.1: the retired-identifier check (Req 9.1, 11.1-11.4). Scope_Matrix
   row:
     corpus: docs/engine-contract.md, docs/, daisyui/README.md, mcp/README.md, SKILL.md,
       package.json, mcp/server.mjs, all shipped CSS/HTML/JSON
     exclusions: spec/, the readme migration note's single mapping table
       (narrow exemption, marked by the migration-note:begin/end comment
       pair, valid ONLY in docs/engine-contract.md, ONLY once, ONLY for the retired
       synthetic-dark / synthetic-light selectors), the non-shipping
       migration-regression test corpus (catalog-tests/)
     required failing fixture: a doc fixture containing _ds_manifest.json
       (catalog-tests/retired-identifiers/doc-with-manifest-ref.md) must
       fail; proven non-vacuous on every run
     pass condition: zero retired identifiers (_ds_manifest.json,
       ScientixAIDesignSystem_99eee2, synthetic-dark / synthetic-light as
       selectors or setup instructions, "ScientixAI Design System" as
       system identity) outside the exemptions
   Usage:
     npm run check:retired-identifiers            sweep the corpus
     npm run check:retired-identifiers -- <files> scan exactly these files
       (no exclusion filtering; how the failing fixture is proven)
   Exit codes: 0 clean, 1 findings, vacuous corpus, or a broken exemption. */

import { readFileSync, readdirSync, statSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join, relative, resolve } from "node:path";

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));

/* ---------------- the retired identifiers ------------------------------ */

const RULES = [
  { id: "retired-manifest", re: /_ds_manifest\.json/g, why: "the retired React-era manifest" },
  { id: "retired-global", re: /ScientixAIDesignSystem_99eee2/g, why: "the retired runtime global" },
  { id: "retired-selector", re: /synthetic-(?:dark|light)/g, why: "a retired theme-mode selector", exemptible: true },
  { id: "retired-identity", re: /ScientixAI Design System/gi, why: "the retired system identity (Synthetic Precision is the sole identity)" },
];

/* ---------------- the corpus (Scope_Matrix row, verbatim) --------------- */

const EXCLUDED_SEGMENTS = new Set(["spec", "catalog-tests", "node_modules", ".git", "pilot", "uploads", ".impeccable"]);
const isExcluded = (rel) => rel.split("/").some((s) => EXCLUDED_SEGMENTS.has(s));

const walk = (dir, extRe) => {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((e) => {
    const abs = join(dir, e);
    if (statSync(abs).isDirectory()) return walk(abs, extRe);
    return extRe.test(e) ? [abs] : [];
  });
};

const defaultCorpus = () => {
  const candidates = [
    /* the named documentation surface */
    join(ROOT, "docs/engine-contract.md"),
    join(ROOT, "SKILL.md"),
    join(ROOT, "daisyui/README.md"),
    join(ROOT, "mcp/README.md"),
    ...walk(join(ROOT, "docs"), /\.md$/),
    /* named machine surfaces */
    join(ROOT, "package.json"),
    join(ROOT, "mcp/server.mjs"),
    /* shipped CSS */
    join(ROOT, "app.css"),
    join(ROOT, "app.gen.css"),
    join(ROOT, "styles.css"),
    ...walk(join(ROOT, "tokens"), /\.css$/),
    ...walk(join(ROOT, "daisyui"), /\.css$/),
    ...walk(join(ROOT, "dist"), /\.css$/),
    /* shipped HTML */
    ...walk(join(ROOT, "fixtures"), /\.html$/),
    ...walk(join(ROOT, "guidelines"), /\.html$/),
    /* shipped JSON */
    join(ROOT, "catalog.json"),
    join(ROOT, "catalog.schema.json"),
    join(ROOT, "composition.schema.json"),
    ...walk(join(ROOT, "catalog-parts"), /\.json$/),
    ...walk(join(ROOT, "themes"), /\.json$/),
    ...walk(join(ROOT, "daisyui"), /\.json$/),
    ...walk(join(ROOT, "mcp"), /\.json$/),
  ];
  return [...new Set(candidates)]
    .filter((abs) => existsSync(abs))
    .filter((abs) => !isExcluded(relative(ROOT, abs)));
};

/* ---------------- the narrow exemption ---------------------------------
   The readme migration note's single mapping table, delimited by exactly
   one begin/end comment pair, exempts ONLY the retired selectors. */

const EXEMPT_BEGIN = "<!-- migration-note:begin -->";
const EXEMPT_END = "<!-- migration-note:end -->";

function exemptRange(rel, source, problems) {
  if (rel !== "docs/engine-contract.md") {
    if (source.includes(EXEMPT_BEGIN) || source.includes(EXEMPT_END)) {
      problems.push(`${rel}: migration-note exemption markers are valid only in docs/engine-contract.md`);
    }
    return null;
  }
  const begins = source.split(EXEMPT_BEGIN).length - 1;
  const ends = source.split(EXEMPT_END).length - 1;
  if (begins === 0 && ends === 0) return null;
  if (begins !== 1 || ends !== 1) {
    problems.push(`${rel}: exactly one migration-note marker pair is allowed (found ${begins} begin / ${ends} end)`);
    return null;
  }
  const start = source.indexOf(EXEMPT_BEGIN) + EXEMPT_BEGIN.length;
  const end = source.indexOf(EXEMPT_END);
  if (end < start) {
    problems.push(`${rel}: migration-note markers are out of order`);
    return null;
  }
  return [start, end];
}

/* ---------------- the scan --------------------------------------------- */

const lineOf = (source, index) => source.slice(0, index).split("\n").length;

function scanFile(abs, findings, problems) {
  const rel = relative(ROOT, abs) || abs;
  let source;
  try {
    source = readFileSync(abs, "utf8");
  } catch (e) {
    problems.push(`${rel}: unreadable (${e.message})`);
    return;
  }
  const exempt = exemptRange(rel, source, problems);
  for (const rule of RULES) {
    for (const m of source.matchAll(rule.re)) {
      const inExemption = exempt && m.index >= exempt[0] && m.index < exempt[1];
      if (inExemption && rule.exemptible) continue;
      if (inExemption && !rule.exemptible) {
        problems.push(`${rel}:${lineOf(source, m.index)}: the migration-note exemption covers only retired selectors, not "${m[0]}"`);
        continue;
      }
      findings.push(`${rel}:${lineOf(source, m.index)}  ${rule.id}  "${m[0]}"  (${rule.why})`);
    }
  }
}

/* ---------------- non-vacuity proof (required failing fixture) ---------- */

const FIXTURE = join(ROOT, "catalog-tests/retired-identifiers/doc-with-manifest-ref.md");

function proveNonVacuous() {
  const findings = [];
  const problems = [];
  if (!existsSync(FIXTURE)) {
    return `required failing fixture is missing: ${relative(ROOT, FIXTURE)}`;
  }
  scanFile(FIXTURE, findings, problems);
  if (!findings.some((f) => f.includes("retired-manifest"))) {
    return `required failing fixture was NOT flagged (vacuous check): ${relative(ROOT, FIXTURE)}`;
  }
  return null;
}

/* ---------------- run --------------------------------------------------- */

const args = process.argv.slice(2);
const explicit = args.length > 0;
const files = explicit ? args.map((a) => resolve(process.cwd(), a)) : defaultCorpus();

if (files.length === 0) {
  console.error("check:retired-identifiers — FAIL: empty corpus (vacuous run)");
  process.exit(1);
}

const findings = [];
const problems = [];
for (const abs of files) scanFile(abs, findings, problems);

for (const line of [...problems, ...findings]) console.error(`VIOLATION  ${line}`);

if (!explicit) {
  const vacuity = proveNonVacuous();
  if (vacuity) {
    console.error(`check:retired-identifiers — FAIL: ${vacuity}`);
    process.exit(1);
  }
}

const scope = explicit ? "explicit file list" : "default corpus";
if (findings.length > 0 || problems.length > 0) {
  console.error(`check:retired-identifiers — ${findings.length + problems.length} finding(s) across ${files.length} files (${scope})`);
  process.exit(1);
}
console.log(`check:retired-identifiers — OK; ${files.length} files, 0 retired identifiers (${scope}${explicit ? "" : "; failing fixture proven non-vacuous"})`);
