#!/usr/bin/env node
/* Task 6.3: create or validate the releases.json record for one tag
   (design.md §Machine-verifiable release record, Req 5.2). Invoked by the
   tag-triggered release workflow; also runnable locally.

   Record shape (design.md, plus the two version fields the immutability
   checker's pass condition needs — see scripts/check_immutability.mjs):
     { tag, commitSha, workflowRunId, workflowRunUrl,
       catalogDigest, catalogVersion,
       themeManifestDigests: { <themeId>: "sha256:<hex>" },
       themeVersions:       { <themeId>: <int> },
       generatorVersion, date }

   Digest logic mirrors scripts/check_immutability.mjs digestOf() exactly
   (sha256 over raw file bytes, "sha256:<hex>"); the checker executes on
   import so its hashing is mirrored here rather than imported.

   Semantics:
     - releases.json absent: treated as an empty append-only array.
     - no record for the tag: append one built from the checked-out tree
       and the workflow environment, newest last (append-only; existing
       entries are never rewritten).
     - record exists for the tag: validate its digests and versions against
       the checked-out (tagged) tree; any mismatch fails the run.

   Usage: node scripts/release_record.mjs --tag v0.2.0
     (tag falls back to $GITHUB_REF_NAME; commit/run metadata comes from
      $GITHUB_SHA, $GITHUB_RUN_ID, $GITHUB_SERVER_URL, $GITHUB_REPOSITORY,
      with git/local fallbacks for local runs)
   Exit codes: 0 validated-or-created, 1 mismatch or missing input. */

import { readFileSync, writeFileSync, readdirSync, existsSync } from "node:fs";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, join, basename } from "node:path";

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const RELEASES_FILE = join(ROOT, "releases.json");

const die = (msg) => {
  console.error(`release:record — FAIL: ${msg}`);
  process.exit(1);
};

/* ---------------- inputs ---------------------------------------------- */

const argTag = (() => {
  const i = process.argv.indexOf("--tag");
  return i !== -1 ? process.argv[i + 1] : undefined;
})();
const tag = argTag ?? process.env.GITHUB_REF_NAME;
if (!tag) die("no tag given (pass --tag <tag> or set GITHUB_REF_NAME)");

const gitSha = () => {
  try {
    return execFileSync("git", ["rev-parse", "HEAD"], { cwd: ROOT, encoding: "utf8" }).trim();
  } catch {
    return null;
  }
};
const commitSha = process.env.GITHUB_SHA ?? gitSha();
if (!commitSha) die("no commit sha (GITHUB_SHA unset and git rev-parse failed)");

const workflowRunId = process.env.GITHUB_RUN_ID ?? "local";
const workflowRunUrl =
  process.env.GITHUB_SERVER_URL && process.env.GITHUB_REPOSITORY && process.env.GITHUB_RUN_ID
    ? `${process.env.GITHUB_SERVER_URL}/${process.env.GITHUB_REPOSITORY}/actions/runs/${process.env.GITHUB_RUN_ID}`
    : "local";

/* ---------------- digests (mirrors check_immutability.mjs) ------------- */

const digestOf = (file) =>
  `sha256:${createHash("sha256").update(readFileSync(file)).digest("hex")}`;

const readJson = (file, label) => {
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch (e) {
    die(`${label}: unreadable or invalid JSON (${e.message})`);
  }
};

const catalogFile = join(ROOT, "catalog.json");
if (!existsSync(catalogFile)) die("catalog.json missing from the tree");
const catalog = readJson(catalogFile, "catalog.json");
if (!Number.isInteger(catalog.catalogVersion)) die("catalog.json has no integer catalogVersion");

const themeFiles = readdirSync(join(ROOT, "themes"))
  .filter((f) => f.endsWith(".theme.json"))
  .sort();
if (themeFiles.length === 0) die("no theme manifests found under themes/");

const themeEntries = themeFiles.map((f) => {
  const id = basename(f, ".theme.json");
  const abs = join(ROOT, "themes", f);
  const manifest = readJson(abs, `themes/${f}`);
  if (!Number.isInteger(manifest.themeVersion)) die(`themes/${f} has no integer themeVersion`);
  return { id, digest: digestOf(abs), version: manifest.themeVersion };
});

const pkg = readJson(join(ROOT, "package.json"), "package.json");

const candidate = {
  tag,
  commitSha,
  workflowRunId,
  workflowRunUrl,
  catalogDigest: digestOf(catalogFile),
  catalogVersion: catalog.catalogVersion,
  themeManifestDigests: Object.fromEntries(themeEntries.map((t) => [t.id, t.digest])),
  themeVersions: Object.fromEntries(themeEntries.map((t) => [t.id, t.version])),
  generatorVersion: pkg.version,
  date: new Date().toISOString().slice(0, 10),
};

/* ---------------- create or validate ----------------------------------- */

const releases = existsSync(RELEASES_FILE)
  ? readJson(RELEASES_FILE, "releases.json")
  : [];
if (!Array.isArray(releases)) die("releases.json: top level must be an array");

const existing = releases.find((r) => r && r.tag === tag);

if (!existing) {
  const next = [...releases, candidate];
  writeFileSync(RELEASES_FILE, JSON.stringify(next, null, 2) + "\n");
  console.log(`release:record — created record for ${tag} (${next.length} record(s) total; commit ${commitSha.slice(0, 12)})`);
  process.exit(0);
}

const mismatches = [];
const compare = (field, recorded, current) => {
  if (recorded !== current) mismatches.push(`${field}: recorded ${recorded}, tagged tree has ${current}`);
};
compare("catalogDigest", existing.catalogDigest, candidate.catalogDigest);
compare("catalogVersion", existing.catalogVersion, candidate.catalogVersion);
for (const t of themeEntries) {
  compare(`themeManifestDigests.${t.id}`, existing.themeManifestDigests?.[t.id], t.digest);
  compare(`themeVersions.${t.id}`, existing.themeVersions?.[t.id], t.version);
}
for (const id of Object.keys(existing.themeManifestDigests ?? {})) {
  if (!themeEntries.some((t) => t.id === id)) {
    mismatches.push(`themeManifestDigests.${id}: released manifest missing from the tagged tree`);
  }
}

if (mismatches.length) {
  console.error(`release:record — FAIL: record for ${tag} does not match the tagged tree:`);
  for (const m of mismatches) console.error(`  ${m}`);
  process.exit(1);
}
console.log(`release:record — validated existing record for ${tag} against the tagged tree (commit ${commitSha.slice(0, 12)})`);
