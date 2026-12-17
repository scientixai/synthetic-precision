#!/usr/bin/env node
/* The compliance linter CLI (Req 8.3 / 8.4). Scope_Matrix row:
     corpus: shipped CSS, shipped HTML, generated theme artifacts, theme
       manifests, catalog examples, guidelines/, fixtures/
     exclusions: spec/, test corpora (catalog-tests/), historical fixtures
       (pilot/ staging, uploads/), node_modules/
     required failing fixture: the Known_Bad_Shadow string in a test-corpus
       CSS file (catalog-tests/compliance/known-bad-shadow.css) must be
       flagged when passed explicitly as an argument
     pass condition: zero violations (error-severity findings) across the
       corpus; warn-severity findings are reported but advisory
   Rules are NEVER defined here: engine rules live in mcp/knowledge.json,
   authored theme law in themes/<id>.law.json (lib/knowledge.mjs), and law
   for every other theme is derived by lib/theme_laws.mjs; and
   the engine lives in mcp/compliance_core.mjs, all shared verbatim with
   the MCP server's check_compliance (engine law unconditionally plus the
   theme law, Req 8.4).
   Theme: read from lint-compliance.config.json ({ "theme": "<id>",
   "folders": { "<folder>/": "<id>" } }). A file takes the theme of the
   longest folder prefix that matches its repo-relative path; else the theme
   the file names itself (a theme artifact such as themes/<id>.theme.json,
   or an HTML page whose root <html> carries data-theme), when served; else
   "theme".
   The committed config names the built-in default theme with no folder
   overrides. --config=<path> or
   SP_LINT_CONFIG points at another config (used by the test suite).
   Report format per violation: file:line  rule  severity  message  repair.
   Usage:
     npm run lint:compliance              sweep the default corpus
     npm run lint:compliance -- <files>   lint exactly these files
       (no exclusion filtering; this is how the test corpus fixture is
        proven non-vacuous)
   dist/ is deliberately not in the corpus: it is compiled build output
   whose authored inputs (app.css, tokens/, daisyui/) are all linted.
   Exit codes: 0 clean, 1 violations or an empty (vacuous) corpus. */

import { readFileSync, readdirSync, statSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join, relative, resolve } from "node:path";
import { checkCompliance } from "../mcp/compliance_core.mjs";
import { resolveThemeLaw } from "../lib/theme_laws.mjs";
import { loadKnowledge } from "../lib/knowledge.mjs";

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const readRepoJson = (rel) => JSON.parse(readFileSync(join(ROOT, rel), "utf8"));
const knowledge = loadKnowledge(ROOT);

/* ---------------- theme config ---------------- */

const configArg = process.argv.slice(2).find((a) => a.startsWith("--config="));
const CONFIG_PATH = configArg ? resolve(process.cwd(), configArg.slice("--config=".length))
  : process.env.SP_LINT_CONFIG ? resolve(process.cwd(), process.env.SP_LINT_CONFIG)
  : join(ROOT, "lint-compliance.config.json");
const config = JSON.parse(readFileSync(CONFIG_PATH, "utf8"));
const DEFAULT_THEME = String(config.theme ?? "default");
const FOLDERS = Object.entries(config.folders ?? {}).sort((a, b) => b[0].length - a[0].length);
const served = readRepoJson("mcp/theme.gen.json").themes ?? {};
const isKnownTheme = (id) => Object.hasOwn(served, id) || Object.hasOwn(knowledge.themes ?? {}, id);

/* A file's theme, in order: a folder override from the config; the theme
   the file itself names (a theme artifact named for its theme, such as
   themes/<id>.theme.json, daisyui/<id>.gen.css or tokens/<id>.css, or an
   HTML page whose root <html> carries data-theme="<id>"), when that theme
   is served or has authored law; else the config's default theme. */
const THEME_ARTIFACT_RE = /^(?:themes\/([a-z0-9-]+)\.theme\.json|daisyui\/([a-z0-9-]+)\.gen\.css|tokens\/([a-z0-9-]+)\.css)$/;
const declaredTheme = (rel, source) => {
  const art = THEME_ARTIFACT_RE.exec(rel);
  const fromPath = art ? (art[1] ?? art[2] ?? art[3]) : null;
  if (fromPath && isKnownTheme(fromPath)) return fromPath;
  if (/\.html?$/i.test(rel)) {
    const root = /<html\b[^>]*\bdata-theme\s*=\s*["']([^"']+)["']/i.exec(source);
    if (root && isKnownTheme(root[1])) return root[1];
  }
  return null;
};
const themeFor = (rel, source = "") =>
  (FOLDERS.find(([prefix]) => rel.startsWith(prefix))?.[1]) ?? declaredTheme(rel, source) ?? DEFAULT_THEME;

const lawCache = new Map();
const lawFor = (themeId) => {
  if (!lawCache.has(themeId)) {
    const law = resolveThemeLaw({
      themeId, knowledge, themes: served, matrix: readRepoJson("themes/contrast-matrix.json"),
      readText: (rel) => (existsSync(join(ROOT, rel)) ? readFileSync(join(ROOT, rel), "utf8") : null),
      radiusRoles: readRepoJson("daisyui/radius-roles.gen.json"), knownGaps: readRepoJson("mcp/known_gaps.json"),
    });
    if (!law) {
      console.error(`lint:compliance — FAIL: ${relative(ROOT, CONFIG_PATH)} names theme "${themeId}", which has no law and is not served (served: ${Object.keys(served).join(", ")})`);
      process.exit(1);
    }
    lawCache.set(themeId, law);
  }
  return lawCache.get(themeId);
};
for (const id of new Set([DEFAULT_THEME, ...FOLDERS.map(([, t]) => t)])) lawFor(id);

/* ---------------- corpus enumeration (default sweep) ------------------- */

const EXCLUDED_SEGMENTS = new Set(["spec", "catalog-tests", "pilot", "uploads", "node_modules", "tests", ".git"]);

const isExcluded = (rel) => rel.split("/").some((seg) => EXCLUDED_SEGMENTS.has(seg));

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
    /* shipped CSS (authored + generated theme artifacts) */
    join(ROOT, "app.css"),
    join(ROOT, "app.gen.css"),
    join(ROOT, "styles.css"),
    ...walk(join(ROOT, "tokens"), /\.css$/),
    ...walk(join(ROOT, "daisyui"), /\.css$/),
    /* generated theme artifact (JSON carrier) */
    join(ROOT, "mcp/theme.gen.json"),
    /* theme manifests */
    ...walk(join(ROOT, "themes"), /\.theme\.json$/),
    /* shipped HTML: catalog examples + fixtures/ + guidelines/ */
    ...walk(join(ROOT, "fixtures"), /\.html$/),
    ...walk(join(ROOT, "guidelines"), /\.html$/),
  ];
  return candidates
    .filter((abs) => existsSync(abs))
    .filter((abs) => !isExcluded(relative(ROOT, abs)));
};

/* ---------------- run ------------------------------------------------- */

/* Generated token DECLARATIONS (7.2 gate ruling 5): the generated theme
   artifacts (*.gen.css / *.gen.json) are where source brand hex values are
   declared; they are the source from which semantic tokens generate, not
   consumer styling. They are excluded from the raw-brand-hex-as-color
   WARNING only; every other rule (and every error-severity rule) still
   applies to them in full. */

const GENERATED_DECLARATION_RE = /(?:^|\/)[^/]+\.gen\.(?:css|json)$/;
const EXCLUDED_WARN_RULES_FOR_GENERATED = new Set(["raw-brand-hex-as-color", "theme-raw-palette-hex"]);

const isExcludedFinding = (rel, f) =>
  f.severity === "warn" &&
  EXCLUDED_WARN_RULES_FOR_GENERATED.has(f.rule) &&
  GENERATED_DECLARATION_RE.test(rel);

const args = process.argv.slice(2).filter((a) => !a.startsWith("--config="));
const explicit = args.length > 0;
const files = explicit ? args.map((a) => resolve(process.cwd(), a)) : defaultCorpus();

if (files.length === 0) {
  console.error("lint:compliance — FAIL: empty corpus (vacuous run; nothing was linted)");
  process.exit(1);
}

let violations = 0;
let warnings = 0;
let hints = 0;
const themesUsed = new Set();
const reportLines = [];

for (const abs of files) {
  const rel = relative(ROOT, abs) || abs;
  let source;
  try {
    source = readFileSync(abs, "utf8");
  } catch (e) {
    violations += 1;
    reportLines.push(`${rel}: unreadable (${e.message})`);
    continue;
  }
  const themeId = themeFor(rel, source);
  themesUsed.add(themeId);
  const result = checkCompliance(source, themeId, knowledge, lawFor(themeId));
  const kept = result.findings.filter((f) => !isExcludedFinding(rel, f));
  violations += kept.filter((f) => f.severity === "error").length;
  warnings += kept.filter((f) => f.severity === "warn").length;
  hints += kept.filter((f) => f.severity === "info").length;
  for (const f of kept) {
    const tag = f.severity === "error" ? "VIOLATION" : f.severity === "info" ? "hint" : "warn";
    reportLines.push(`${tag}  ${rel}:${f.line}  ${f.rule}  ${f.severity}  ${f.message}  repair: ${f.fix}`);
  }
}

for (const line of reportLines) {
  (line.startsWith("VIOLATION") || line.includes("unreadable") ? console.error : console.log)(line);
}

const scope = explicit ? "explicit file list" : "default corpus";
if (violations > 0) {
  /* one theme: the line this linter has always printed; several: name them */
  const mixed = themesUsed.size > 1 ? `; theme laws ${[...themesUsed].map((t) => `"${t}"`).join(", ")}` : "";
  console.error(`lint:compliance — ${violations} violation(s) across ${files.length} files (${scope}; ${warnings} warning(s)${mixed})`);
  process.exit(1);
}
const themeText = themesUsed.size <= 1 ? `theme law "${[...themesUsed][0] ?? DEFAULT_THEME}"` : `theme laws ${[...themesUsed].map((t) => `"${t}"`).join(", ")}`;
console.log(`lint:compliance — OK; ${files.length} files, 0 violations (${scope}; ${warnings} warning(s)${hints ? `; ${hints} hint(s)` : ""}; engine law + ${themeText})`);
