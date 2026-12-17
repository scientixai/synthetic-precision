#!/usr/bin/env node
/* Exit checks for scripts/lint_compliance.mjs (Scope_Matrix, lint:compliance
   row; Req 8.3/8.4). Proven here:
     1. clean corpus: the default sweep is green AND non-vacuous (the suite
        fails if the linter enumerated zero files)
     2. exclusions: the default sweep never lints the test corpus
        (catalog-tests/)
     3. required failing fixture: catalog-tests/compliance/known-bad-shadow.css
        (the exact Known_Bad_Shadow string) is red when passed explicitly
     4. every black-shadow form (#000000, rgb, rgba, named black) in the
        committed test corpus is red when passed explicitly
     5. an explicitly passed clean file stays green
     6. a background shorthand on a select (CSS block or inline style) is
        flagged by select-background-shorthand; the longhand and near
        misses (.selected, --background) are not
   Run: npm run test:lint-compliance */

import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync, rmSync, readFileSync, existsSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const LINTER = join(ROOT, "scripts/lint_compliance.mjs");

const results = [];
const record = (label, pass, detail) => {
  results.push({ label, pass, detail });
  console.log(`${pass ? "PASS" : "FAIL"}  ${label}${pass || detail === undefined ? "" : `  [${detail}]`}`);
};

const run = (args) => {
  try {
    const out = execFileSync("node", [LINTER, ...args], { cwd: ROOT, encoding: "utf8" });
    return { code: 0, out };
  } catch (e) {
    return { code: e.status ?? 1, out: `${e.stdout || ""}${e.stderr || ""}` };
  }
};

/* 1 + 2: default sweep green, non-vacuous, test corpus excluded */
const sweep = run([]);
record("default corpus sweep exits 0 (zero violations)", sweep.code === 0, sweep.out.split("\n").slice(-3).join(" | "));
const m = /OK; (\d+) files, 0 violations/.exec(sweep.out);
const fileCount = m ? Number(m[1]) : 0;
record("default sweep is non-vacuous (enumerated more than zero files)", fileCount > 0, `count=${fileCount}`);
record("default sweep excludes the test corpus (catalog-tests/)", !sweep.out.includes("catalog-tests"), sweep.out.slice(0, 200));

/* 3 + 4: the committed known-bad corpus, passed explicitly, is red. It is
   linted against the built-in synthetic-precision theme, which is flat (law:
   no shadow), so the suite needs no customer theme. When an installed
   customer theme carries an authored black-shadow rule (glow-not-shadow),
   the corpus is also red under that theme. */
const scratch = join(ROOT, "tmp/lint-theme-test");
rmSync(scratch, { recursive: true, force: true });
mkdirSync(scratch, { recursive: true });
writeFileSync(join(scratch, "flat.json"), JSON.stringify({ theme: "synthetic-precision" }));
const authoredShadowTheme = (existsSync(join(ROOT, "themes")) ? readdirSync(join(ROOT, "themes")) : [])
  .filter((f) => f.endsWith(".law.json"))
  .map((f) => ({ id: f.slice(0, -".law.json".length), law: JSON.parse(readFileSync(join(ROOT, "themes", f), "utf8")) }))
  .find(({ law }) => law.compliance?.rules?.some((r) => r.id === "glow-not-shadow"))?.id;
if (authoredShadowTheme) writeFileSync(join(scratch, "authored.json"), JSON.stringify({ theme: authoredShadowTheme }));
const badFixtures = [
  ["known-bad-shadow.css (the Known_Bad_Shadow regression string)", "catalog-tests/compliance/known-bad-shadow.css"],
  ["#000000 form", "catalog-tests/compliance/black-shadow-hex6.css"],
  ["rgb form", "catalog-tests/compliance/black-shadow-rgb.css"],
  ["rgba form", "catalog-tests/compliance/black-shadow-rgba.css"],
  ["named-black form", "catalog-tests/compliance/black-shadow-named.css"],
];
for (const [label, rel] of badFixtures) {
  const res = run(["--config=" + join(scratch, "flat.json"), rel]);
  record(`explicit test-corpus file is red on a flat theme: ${label}`,
    res.code !== 0 && res.out.includes("theme-flat-no-shadow"),
    `exit=${res.code} ${res.out.split("\n")[0]}`);
  if (authoredShadowTheme) {
    const authored = run(["--config=" + join(scratch, "authored.json"), rel]);
    record(`explicit test-corpus file is red under authored theme law (${authoredShadowTheme}): ${label}`,
      authored.code !== 0 && authored.out.includes("glow-not-shadow"),
      `exit=${authored.code} ${authored.out.split("\n")[0]}`);
  }
}

/* 6: select-background-shorthand (warn severity, so the exit code stays 0;
   assert on the reported rule id instead) */
for (const [label, rel] of [
  ["multi-line CSS rule block", "catalog-tests/compliance/select-background-shorthand.css"],
  ["inline style on <select>", "catalog-tests/compliance/select-background-shorthand.html"],
]) {
  const res = run([rel]);
  record(`select background shorthand is flagged: ${label}`,
    res.out.includes("select-background-shorthand"),
    `exit=${res.code} ${res.out.split("\n")[0]}`);
}
const longhand = run(["catalog-tests/compliance/select-background-longhand.css"]);
record("select background longhand and near misses are not flagged",
  !longhand.out.includes("select-background-shorthand"),
  longhand.out.split("\n")[0]);

/* 5: an explicitly passed clean shipped file stays green */
const clean = run(["app.gen.css"]);
record("explicit clean file (app.gen.css) exits 0", clean.code === 0, clean.out.split("\n").slice(-2).join(" | "));

/* 7: the theme comes from config, with a per-folder override, else from the
   file itself (its root data-theme), else the config default */
mkdirSync(join(scratch, "declared"), { recursive: true });
writeFileSync(join(scratch, "declared/page.html"), '<!doctype html>\n<html lang="en" data-theme="synthetic-precision" data-mode="dark">\n<body><div class="card" style="border-radius: 8px;">x</div></body>\n</html>\n');
const declaredRun = run(["tmp/lint-theme-test/declared/page.html"]);
record("an HTML page that names a served theme on its root is linted against that theme",
  declaredRun.out.includes("theme-radius-role") && declaredRun.out.includes("synthetic-precision radius roles"), declaredRun.out.split("\n").slice(-2).join(" | "));
const committedConfig = JSON.parse(readFileSync(join(ROOT, "lint-compliance.config.json"), "utf8"));
record("committed config names the built-in default theme, no folder overrides",
  committedConfig.theme === "default" && Object.keys(committedConfig.folders ?? {}).length === 0 && /theme laws? [^)]*"default"/.test(sweep.out));
mkdirSync(join(scratch, "sp"), { recursive: true });
mkdirSync(join(scratch, "other"), { recursive: true });
const css = ".card { border-radius: 8px; }\n.a { font-family: Inter, sans-serif; }\n";
writeFileSync(join(scratch, "sp/a.css"), css);
writeFileSync(join(scratch, "other/a.css"), css);
writeFileSync(join(scratch, "config.json"), JSON.stringify({ theme: "default", folders: { "tmp/lint-theme-test/sp/": "synthetic-precision" } }));
const spRun = run(["--config=" + join(scratch, "config.json"), "tmp/lint-theme-test/sp/a.css"]);
record("a folder override lints that folder against its theme (synthetic-precision: role radius and typeface are law)",
  spRun.code !== 0 && spRun.out.includes("theme-radius-role") && spRun.out.includes("theme-font-family"), spRun.out.split("\n").slice(0, 3).join(" | "));
const otherRun = run(["--config=" + join(scratch, "config.json"), "tmp/lint-theme-test/other/a.css"]);
record("a file outside the override keeps the default theme (default: radius token advice, no typeface rule)",
  otherRun.code === 0 && otherRun.out.includes("theme-radius-token") && !otherRun.out.includes("theme-font-family") && otherRun.out.includes('theme law "default"'), otherRun.out.split("\n").slice(-2).join(" | "));
const bothRun = run(["--config=" + join(scratch, "config.json"), "tmp/lint-theme-test/sp/a.css", "tmp/lint-theme-test/other/a.css"]);
record("a mixed run names every theme it applied", bothRun.out.includes("synthetic-precision") && bothRun.out.includes('"default"'));
writeFileSync(join(scratch, "bad.json"), JSON.stringify({ theme: "no-such-theme" }));
const badRun = run(["--config=" + join(scratch, "bad.json"), "app.gen.css"]);
record("a config naming an unknown theme fails loudly instead of checking engine law alone",
  badRun.code !== 0 && badRun.out.includes("no-such-theme"), badRun.out.split("\n")[0]);
rmSync(scratch, { recursive: true, force: true });

const failed = results.filter((r) => !r.pass);
if (failed.length) {
  console.error(`\n${failed.length} lint:compliance case(s) failed.`);
  process.exit(1);
}
console.log(`\nAll ${results.length} lint:compliance cases hold.`);
