#!/usr/bin/env node
/* Task 6.1 exit checks (P7): released state copied to a temp dir, a released
   entry mutated in place, checker must fail; clean released state must pass;
   zero releases must report not_applicable and exit 0. Non-vacuity is also
   proven against the committed fixture catalog-tests/immutability/ (Scope_
   Matrix row for check:immutability). Uses the checker's SP_ROOT_DIR test
   hook; never touches production files. Run: npm run test:immutability */

import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync, mkdirSync, rmSync, cpSync } from "node:fs";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const CHECKER = join(ROOT, "scripts/check_immutability.mjs");
const results = [];
const record = (label, pass, detail) => results.push({ label, pass, detail });

const run = (rootDir) => {
  try {
    const out = execFileSync("node", [CHECKER], {
      env: { ...process.env, SP_ROOT_DIR: rootDir },
      encoding: "utf8",
    });
    return { code: 0, out };
  } catch (e) {
    return { code: e.status, out: `${e.stdout || ""}${e.stderr || ""}` };
  }
};

const digestOf = (file) =>
  `sha256:${createHash("sha256").update(readFileSync(file)).digest("hex")}`;

/* A fresh temp root holding a copy of the real released surface. */
const makeRoot = (name) => {
  const dir = join(work, name);
  mkdirSync(join(dir, "themes"), { recursive: true });
  cpSync(join(ROOT, "catalog.json"), join(dir, "catalog.json"));
  cpSync(join(ROOT, "themes/default.theme.json"), join(dir, "themes/default.theme.json"));
  return dir;
};

const writeRelease = (dir, overrides = {}) => {
  const rec = {
    tag: "v2.0.0",
    commitSha: "0000000000000000000000000000000000000000",
    workflowRunId: "1",
    workflowRunUrl: "https://github.com/example/synthetic-precision/actions/runs/1",
    catalogDigest: digestOf(join(dir, "catalog.json")),
    catalogVersion: JSON.parse(readFileSync(join(dir, "catalog.json"), "utf8")).catalogVersion,
    themeManifestDigests: { "default": digestOf(join(dir, "themes/default.theme.json")) },
    themeVersions: {
      "default": JSON.parse(readFileSync(join(dir, "themes/default.theme.json"), "utf8")).themeVersion,
    },
    generatorVersion: "0.1.0",
    date: "2026-08-11",
    ...overrides,
  };
  writeFileSync(join(dir, "releases.json"), JSON.stringify([rec], null, 2) + "\n");
};

const work = join(tmpdir(), `sp-immutability-test-${process.pid}`);
rmSync(work, { recursive: true, force: true });

/* 1. zero releases (no releases.json): not_applicable, exit 0 */
const r1 = run(makeRoot("no-releases"));
record("zero releases (missing file): not_applicable, exit 0",
  r1.code === 0 && /not_applicable/.test(r1.out) && /0 released entries checked/.test(r1.out),
  `exit=${r1.code}`);

/* 2. zero releases (empty array): not_applicable, exit 0 */
const d2 = makeRoot("empty-releases");
writeFileSync(join(d2, "releases.json"), "[]\n");
const r2 = run(d2);
record("zero releases (empty array): not_applicable, exit 0",
  r2.code === 0 && /not_applicable/.test(r2.out) && /0 released entries checked/.test(r2.out),
  `exit=${r2.code}`);

/* 3. clean released state: green */
const d3 = makeRoot("clean");
writeRelease(d3);
const r3 = run(d3);
record("clean released state: green, entries checked",
  r3.code === 0 && /2 released entries checked/.test(r3.out), `exit=${r3.code}`);

/* 4. P7 core: mutate a released catalog entry in the temp copy, no bump: red */
const d4 = makeRoot("catalog-mutation");
writeRelease(d4);
const cat = readFileSync(join(d4, "catalog.json"), "utf8");
const mutated = cat.replace('"catalogVersion": 2,', '"catalogVersion": 2, "mutatedField": "in-place edit of released content",');
if (mutated === cat) throw new Error("test setup: catalog mutation did not apply");
writeFileSync(join(d4, "catalog.json"), mutated);
const r4 = run(d4);
record("mutated released catalog entry without version bump: red",
  r4.code === 1 && /catalog\.json: content changed since release/.test(r4.out) && /without a catalogVersion bump/.test(r4.out),
  `exit=${r4.code}`);

/* 5. mutate a released theme manifest, no bump: red */
const d5 = makeRoot("theme-mutation");
writeRelease(d5);
const themeFile = join(d5, "themes/default.theme.json");
const theme = JSON.parse(readFileSync(themeFile, "utf8"));
writeFileSync(themeFile, JSON.stringify({ ...theme, mutatedField: "edit" }, null, 2) + "\n");
const r5 = run(d5);
record("mutated released theme manifest without version bump: red",
  r5.code === 1 && /themes\/default\.theme\.json: content changed/.test(r5.out) && /without a themeVersion bump/.test(r5.out),
  `exit=${r5.code}`);

/* 6. same catalog mutation WITH a catalogVersion bump: green */
const d6 = makeRoot("catalog-bump");
writeRelease(d6);
const cat6 = readFileSync(join(d6, "catalog.json"), "utf8");
writeFileSync(join(d6, "catalog.json"), cat6.replace('"catalogVersion": 2,', '"catalogVersion": 3,'));
const r6 = run(d6);
record("changed catalog with catalogVersion bump: green", r6.code === 0, `exit=${r6.code}`);

/* 7. released theme manifest deleted: red */
const d7 = makeRoot("theme-deleted");
writeRelease(d7);
rmSync(join(d7, "themes/default.theme.json"));
const r7 = run(d7);
record("released theme manifest missing from tree: red",
  r7.code === 1 && /released \(tag v2\.0\.0\) but missing/.test(r7.out), `exit=${r7.code}`);

/* 8. malformed release record: red, names the field */
const d8 = makeRoot("malformed");
writeRelease(d8, { catalogDigest: "sha256:short" });
const r8 = run(d8);
record("malformed release record (bad digest format): red",
  r8.code === 1 && /catalogDigest is not/.test(r8.out), `exit=${r8.code}`);

/* 9. Scope_Matrix non-vacuity: the COMMITTED release-record fixture with a
      mutated entry must fail */
const r9 = run(join(ROOT, "catalog-tests/immutability"));
record("committed fixture catalog-tests/immutability/: red",
  r9.code === 1 && /without a catalogVersion bump/.test(r9.out), `exit=${r9.code}`);

/* 10. zero releases: not_applicable, exit 0. Uses a temp copy of the
      released surface with no releases.json, so the case holds whether or
      not the production tree has release records (this repository records
      v0.2.0 and v0.2.1; the public cut starts with none). */
const d10 = makeRoot("zero-releases");
const r10 = run(d10);
record("zero releases (no releases.json): not_applicable, exit 0",
  r10.code === 0 && /not_applicable \(no releases\.json\)/.test(r10.out), `exit=${r10.code}`);

/* 10b. zero releases (releases.json is an empty array): not_applicable, exit 0 */
const d10b = makeRoot("empty-releases");
writeFileSync(join(d10b, "releases.json"), "[]\n");
const r10b = run(d10b);
record("zero releases (releases.json is empty): not_applicable, exit 0",
  r10b.code === 0 && /not_applicable \(releases\.json is empty\)/.test(r10b.out), `exit=${r10b.code}`);

/* 11. production tree today: the checker passes, either with its release
      records (OK) or with none (not_applicable) */
const r11 = run(ROOT);
record("production tree: check passes (OK or not_applicable), exit 0",
  r11.code === 0 && /check:immutability.*(OK|not_applicable)/.test(r11.out), `exit=${r11.code}`);

rmSync(work, { recursive: true, force: true });

for (const r of results) console.log(`${r.pass ? "PASS" : "FAIL"}  ${r.label}${r.detail ? `  [${r.detail}]` : ""}`);
const failed = results.filter((r) => !r.pass);
if (failed.length) { console.error(`\n${failed.length} immutability case(s) failed`); process.exit(1); }
console.log(`\nAll ${results.length} immutability cases hold.`);
