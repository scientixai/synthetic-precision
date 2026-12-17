#!/usr/bin/env node
/* Task 2.1 exit checks: determinism (two runs byte-identical), contrast
   refusal on the known-bad manifest (bright teal as light text, Req 2.5),
   and drift detection. Uses the generator's SP_THEMES_DIR/SP_OUT_DIR test
   hooks; never touches production themes/. Run: npm run test:generator */

import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync, mkdirSync, rmSync, cpSync, readdirSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const GEN = join(ROOT, "scripts/generate_theme.mjs");
const results = [];
const record = (label, pass, detail) => results.push({ label, pass, detail });

const run = (env, args = []) => {
  try {
    const out = execFileSync("node", [GEN, ...args], { env: { ...process.env, ...env }, encoding: "utf8" });
    return { code: 0, out };
  } catch (e) {
    return { code: e.status, out: `${e.stdout || ""}${e.stderr || ""}` };
  }
};

const snapshot = (dir) => {
  const files = {};
  const walk = (d, rel) => {
    for (const e of readdirSync(d)) {
      const abs = join(d, e), r = rel ? `${rel}/${e}` : e;
      if (statSync(abs).isDirectory()) walk(abs, r);
      else files[r] = readFileSync(abs, "utf8");
    }
  };
  walk(dir, "");
  return files;
};

const work = join(tmpdir(), `sp-gen-test-${process.pid}`);
rmSync(work, { recursive: true, force: true });

/* 1. determinism: generate twice into two clean out dirs, compare bytes */
const outA = join(work, "a"), outB = join(work, "b");
mkdirSync(outA, { recursive: true }); mkdirSync(outB, { recursive: true });
const r1 = run({ SP_OUT_DIR: outA });
const r2 = run({ SP_OUT_DIR: outB });
if (r1.code !== 0 || r2.code !== 0) {
  record("determinism: both runs succeed", false, r1.out + r2.out);
} else {
  const a = snapshot(outA), b = snapshot(outB);
  const same = JSON.stringify(a) === JSON.stringify(b);
  record("determinism: two runs byte-identical", same, same ? `${Object.keys(a).length} artifacts` : "outputs differ");
}

/* 2. refusal: a pale cyan (#8fd8e0, about 1.6:1 on white) as light text-accent must refuse (exit 2) */
const badDir = join(work, "themes-bad");
mkdirSync(badDir, { recursive: true });
const bad = JSON.parse(readFileSync(join(ROOT, "themes/default.theme.json"), "utf8"));
bad.modes.light.semantic["text-accent"] = "#8fd8e0";
writeFileSync(join(badDir, "default.theme.json"), JSON.stringify(bad, null, 2));
const r3 = run({ SP_THEMES_DIR: badDir, SP_OUT_DIR: join(work, "c") });
record("refusal: pale cyan as light text refused (exit 2)", r3.code === 2 && /CONTRAST REFUSAL/.test(r3.out),
  `exit=${r3.code}`);
record("refusal report names role, mode, measured, required",
  /text-accent/.test(r3.out) && /mode=light/.test(r3.out) && /measured=1\.6/.test(r3.out) && /required=4\.5/.test(r3.out),
  r3.out.split("\n").find((l) => l.includes("text-accent")) || "no line");

/* 3. drift: fresh out dir, generate, mutate one artifact, --check must fail (exit 3) */
const outD = join(work, "d");
mkdirSync(outD, { recursive: true });
run({ SP_OUT_DIR: outD });
const target = join(outD, "tokens/colors.gen.css");
writeFileSync(target, readFileSync(target, "utf8") + "/* hand edit */\n");
const r4 = run({ SP_OUT_DIR: outD }, ["--check"]);
record("drift: hand-edited artifact fails --check (exit 3)", r4.code === 3 && /DRIFT: tokens\/colors\.gen\.css/.test(r4.out), `exit=${r4.code}`);

/* 4. clean --check passes against production tree (artifacts committed fresh) */
const r5 = run({}, ["--check"]);
record("drift: production tree clean", r5.code === 0, r5.out.trim().split("\n").pop());

rmSync(work, { recursive: true, force: true });

for (const r of results) console.log(`${r.pass ? "PASS" : "FAIL"}  ${r.label}${r.detail ? `  [${r.detail}]` : ""}`);
const failed = results.filter((r) => !r.pass);
if (failed.length) { console.error(`\n${failed.length} generator case(s) failed`); process.exit(1); }
console.log(`\nAll ${results.length} generator cases hold.`);
