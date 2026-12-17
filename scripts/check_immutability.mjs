#!/usr/bin/env node
/* Task 6.1: the immutability checker (P7, Req 5). Scope_Matrix row:
     corpus: releases.json vs current content hashes
     exclusions: none
     required failing fixture: catalog-tests/immutability/ (a committed
       release record whose recorded digest no longer matches the mutated
       released content) must fail in the test suite
     pass condition: with zero releases report not_applicable, zero entries
       checked, exit 0; with releases, no hash change without version bump
   Release record: releases.json at repo root, an append-only JSON array,
   newest entry last. Each entry (design.md §Exact Strings, plus the two
   version fields the pass condition needs — see execution log, task 6.1):
     { tag, commitSha, workflowRunId, workflowRunUrl,
       catalogDigest, catalogVersion,
       themeManifestDigests: { <themeId>: "sha256:<hex>" },
       themeVersions:       { <themeId>: <int> },
       generatorVersion, date }
   Semantics: older entries are history pinned by commitSha; the current
   tree is compared against the NEWEST entry only. A digest change in
   catalog.json without a catalogVersion increment fails; a digest change in
   a released theme manifest without a themeVersion increment fails; a
   released theme manifest disappearing fails. New themes are allowed.
   Run: npm run check:immutability */

import { readFileSync, existsSync } from "node:fs";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

/* Test hook only (same convention as SP_THEMES_DIR in the generator):
   lets the P7 suite point at a temp copy of released state. */
const ROOT = process.env.SP_ROOT_DIR
  ? process.env.SP_ROOT_DIR
  : dirname(dirname(fileURLToPath(import.meta.url)));

const RELEASES_FILE = join(ROOT, "releases.json");
const CATALOG_FILE = join(ROOT, "catalog.json");
const THEMES_DIR = join(ROOT, "themes");

const failures = [];
const fail = (msg) => failures.push(msg);

const digestOf = (file) =>
  `sha256:${createHash("sha256").update(readFileSync(file)).digest("hex")}`;

const readJson = (file, label) => {
  let text;
  try {
    text = readFileSync(file, "utf8");
  } catch (e) {
    fail(`${label}: unreadable (${e.message})`);
    return null;
  }
  try {
    return JSON.parse(text);
  } catch (e) {
    fail(`${label}: invalid JSON (${e.message})`);
    return null;
  }
};

/* ---------------- zero-release short-circuit (Scope_Matrix) ------------- */

if (!existsSync(RELEASES_FILE)) {
  console.log("check:immutability — not_applicable (no releases.json); 0 released entries checked");
  process.exit(0);
}

const releases = readJson(RELEASES_FILE, "releases.json");
if (releases !== null && Array.isArray(releases) && releases.length === 0) {
  console.log("check:immutability — not_applicable (releases.json is empty); 0 released entries checked");
  process.exit(0);
}

/* ---------------- record-shape validation ------------------------------ */

const REQUIRED_STRING_FIELDS = [
  "tag", "commitSha", "workflowRunUrl", "catalogDigest", "generatorVersion", "date",
];
const DIGEST_RE = /^sha256:[0-9a-f]{64}$/;

const validateRecord = (rec, i) => {
  const where = `releases.json[${i}]`;
  if (typeof rec !== "object" || rec === null || Array.isArray(rec)) {
    fail(`${where}: entry is not an object`);
    return false;
  }
  let ok = true;
  for (const f of REQUIRED_STRING_FIELDS) {
    if (typeof rec[f] !== "string" || rec[f].length === 0) {
      fail(`${where}: missing or empty field "${f}"`);
      ok = false;
    }
  }
  if (rec.workflowRunId === undefined || rec.workflowRunId === null || `${rec.workflowRunId}`.length === 0) {
    fail(`${where}: missing field "workflowRunId"`);
    ok = false;
  }
  if (!Number.isInteger(rec.catalogVersion)) {
    fail(`${where}: missing or non-integer field "catalogVersion"`);
    ok = false;
  }
  if (typeof rec.catalogDigest === "string" && !DIGEST_RE.test(rec.catalogDigest)) {
    fail(`${where}: catalogDigest is not "sha256:<64 hex>"`);
    ok = false;
  }
  for (const mapField of ["themeManifestDigests", "themeVersions"]) {
    if (typeof rec[mapField] !== "object" || rec[mapField] === null || Array.isArray(rec[mapField])) {
      fail(`${where}: missing or non-object field "${mapField}"`);
      ok = false;
    }
  }
  if (ok) {
    const dKeys = Object.keys(rec.themeManifestDigests).sort();
    const vKeys = Object.keys(rec.themeVersions).sort();
    if (JSON.stringify(dKeys) !== JSON.stringify(vKeys)) {
      fail(`${where}: themeManifestDigests and themeVersions cover different theme ids`);
      ok = false;
    }
    for (const [id, d] of Object.entries(rec.themeManifestDigests)) {
      if (!DIGEST_RE.test(d)) { fail(`${where}: themeManifestDigests["${id}"] is not "sha256:<64 hex>"`); ok = false; }
    }
    for (const [id, v] of Object.entries(rec.themeVersions)) {
      if (!Number.isInteger(v)) { fail(`${where}: themeVersions["${id}"] is not an integer`); ok = false; }
    }
  }
  return ok;
};

let checkedEntries = 0;

if (releases !== null) {
  if (!Array.isArray(releases)) {
    fail("releases.json: top level must be an append-only array of release records");
  } else {
    releases.forEach((rec, i) => validateRecord(rec, i));
  }
}

/* ---------------- current tree vs newest release ----------------------- */

const latest = failures.length === 0 ? releases[releases.length - 1] : null;

if (latest) {
  /* catalog */
  checkedEntries += 1;
  if (!existsSync(CATALOG_FILE)) {
    fail(`catalog.json: released (tag ${latest.tag}) but missing from the tree`);
  } else {
    const currentDigest = digestOf(CATALOG_FILE);
    if (currentDigest !== latest.catalogDigest) {
      const catalog = readJson(CATALOG_FILE, "catalog.json");
      const currentVersion = catalog && Number.isInteger(catalog.catalogVersion) ? catalog.catalogVersion : null;
      if (currentVersion === null) {
        fail("catalog.json: content changed since release and catalogVersion is unreadable");
      } else if (currentVersion <= latest.catalogVersion) {
        fail(`catalog.json: content changed since release ${latest.tag} without a catalogVersion bump ` +
          `(released v${latest.catalogVersion} ${latest.catalogDigest.slice(0, 19)}…, ` +
          `current v${currentVersion} ${currentDigest.slice(0, 19)}…)`);
      }
    }
  }

  /* theme manifests */
  for (const [themeId, releasedDigest] of Object.entries(latest.themeManifestDigests)) {
    checkedEntries += 1;
    const file = join(THEMES_DIR, `${themeId}.theme.json`);
    if (!existsSync(file)) {
      fail(`themes/${themeId}.theme.json: released (tag ${latest.tag}) but missing from the tree`);
      continue;
    }
    const currentDigest = digestOf(file);
    if (currentDigest === releasedDigest) continue;
    const manifest = readJson(file, `themes/${themeId}.theme.json`);
    const currentVersion = manifest && Number.isInteger(manifest.themeVersion) ? manifest.themeVersion : null;
    if (currentVersion === null) {
      fail(`themes/${themeId}.theme.json: content changed since release and themeVersion is unreadable`);
    } else if (currentVersion <= latest.themeVersions[themeId]) {
      fail(`themes/${themeId}.theme.json: content changed since release ${latest.tag} without a themeVersion bump ` +
        `(released v${latest.themeVersions[themeId]} ${releasedDigest.slice(0, 19)}…, ` +
        `current v${currentVersion} ${currentDigest.slice(0, 19)}…)`);
    }
  }
}

/* ---------------- report ---------------------------------------------- */

if (failures.length) {
  console.error(`check:immutability — ${failures.length} violation(s):`);
  for (const f of failures) console.error(`  ${f}`);
  process.exit(1);
}

console.log(`check:immutability — OK; ${releases.length} release record(s), ${checkedEntries} released entr${checkedEntries === 1 ? "y" : "ies"} checked against the newest (${latest.tag})`);
