#!/usr/bin/env node
/* init suite: npx synthetic-precision init.
     corpus: lib/init.mjs, bin/sp.mjs, the committed theme and token sources
     fixtures: scripts/fixtures/init/<framework>/, tiny invented projects
     covers: framework detection for each fixture, the dry run, idempotency,
       no overwrite without --force, refresh of unedited init files, links,
       --json output, the stylesheet's themes and font handling, and the Synthetic Precision fonts copied with --theme synthetic-precision, and that no
       private theme is reachable
   Run: npm run test:init */

import { readFileSync, readdirSync, mkdtempSync, writeFileSync, existsSync, rmSync, mkdirSync, symlinkSync, cpSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, join, relative } from "node:path";
import { createHash } from "node:crypto";
import { detectFramework, buildStylesheet, SHIPPED_THEMES } from "../lib/init.mjs";

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const BIN = join(ROOT, "bin/sp.mjs");
const FIX = join(ROOT, "scripts/fixtures/init");

let pass = 0;
const failures = [];
const check = (label, ok, detail = "") => { if (ok) pass++; else failures.push(label + (detail ? "\n      " + detail : "")); };

const run = (args, cwd) => {
  const r = spawnSync(process.execPath, [BIN, "init", ...args], { cwd, encoding: "utf8" });
  return { code: r.status, out: r.stdout, err: r.stderr };
};
const snapshot = (dir) => {
  const out = {};
  const walk = (d) => { for (const n of readdirSync(d)) { const a = join(d, n); const st = statSync(a); if (st.isDirectory()) walk(a); else out[relative(dir, a)] = createHash("sha256").update(readFileSync(a)).digest("hex"); } };
  walk(dir);
  return out;
};
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const project = (fixture) => { const d = mkdtempSync(join(tmpdir(), "sp-init-test-")); cpSync(join(FIX, fixture), d, { recursive: true }); return d; };
const temps = [];
const mk = (f) => { const d = project(f); temps.push(d); return d; };

/* ---- detection ---- */
const expected = JSON.parse(readFileSync(join(FIX, "expected.json"), "utf8"));
for (const [fixture, want] of Object.entries(expected)) {
  const got = detectFramework(join(FIX, fixture));
  check("detect " + fixture + " -> " + want.id, got.id === want.id, "got " + got.id + " (" + got.evidence.join("; ") + ")");
  check("guide for " + fixture, got.guide === want.guide, "got " + got.guide);
  const d = mk(fixture);
  const r = run(["--dry-run", "--json"], d);
  let j = null;
  try { j = JSON.parse(r.out); } catch { /* reported below */ }
  check("dry run json for " + fixture, r.code === 0 && j && j.dryRun === true && j.framework.id === want.id, r.err || r.out.slice(0, 300));
  check("dry run writes nothing for " + fixture, same(snapshot(d), snapshot(join(FIX, fixture))));
}

/* ---- dry run text ---- */
{
  const d = mk("next");
  const before = snapshot(d);
  const r = run(["--dry-run"], d);
  check("dry run text says nothing is written", r.code === 0 && /dry run: nothing is written/.test(r.out));
  check("dry run text names the framework and guide", /Framework: Next\.js/.test(r.out) && /https:\/\/daisyui\.com\/docs\/install\/nextjs\//.test(r.out));
  check("dry run leaves the project untouched", same(before, snapshot(d)) && !existsSync(join(d, "sp")));
}

/* ---- write, idempotency ---- */
{
  const d = mk("astro");
  const layout = readFileSync(join(d, "src/layouts/Base.astro"), "utf8");
  const r1 = run([], d);
  check("first run exits 0", r1.code === 0, r1.err);
  for (const f of ["sp/synthetic-precision.css", "sp/AGENTS.md", "sp/init.json", ".mcp.json"]) check("first run writes " + f, existsSync(join(d, f)));
  check("first run does not edit the root file", readFileSync(join(d, "src/layouts/Base.astro"), "utf8") === layout);
  const mcp = JSON.parse(readFileSync(join(d, ".mcp.json"), "utf8"));
  check(".mcp.json registers the MCP checker through npx", mcp.mcpServers?.["synthetic-precision"]?.command === "npx" && mcp.mcpServers["synthetic-precision"].args.includes("synthetic-precision-mcp"));
  const guide = readFileSync(join(d, "sp/AGENTS.md"), "utf8");
  check("guide names the Astro guide", guide.includes("https://daisyui.com/docs/install/astro/"));
  check("guide asks for inspect_page on the build output", /inspect_page/.test(guide) && /built HTML output/.test(guide));
  check("guide gives the root attributes", guide.includes('<html data-theme="default" data-mode="system">'));
  const after1 = snapshot(d);
  const r2 = run(["--json"], d);
  const j2 = JSON.parse(r2.out);
  check("second run exits 0", r2.code === 0, r2.err);
  check("second run changes nothing", same(after1, snapshot(d)));
  check("second run reports unchanged files", j2.files.filter((f) => f.path.startsWith("sp/") && f.path !== "sp/init.json").every((f) => f.action === "unchanged") && j2.written.length === 0, JSON.stringify(j2.files));
}

/* ---- no overwrite ---- */
{
  const d = mk("vite-react");
  run([], d);
  writeFileSync(join(d, "sp/AGENTS.md"), "# My own notes\n");
  writeFileSync(join(d, "sp/synthetic-precision.css"), "/* edited */\n");
  const r = run(["--json"], d);
  const j = JSON.parse(r.out);
  check("edited files are kept", readFileSync(join(d, "sp/AGENTS.md"), "utf8") === "# My own notes\n" && readFileSync(join(d, "sp/synthetic-precision.css"), "utf8") === "/* edited */\n");
  check("kept files are reported", j.files.filter((f) => f.action === "keep" && f.path.startsWith("sp/")).length === 2, JSON.stringify(j.files));
  check("kept files give exit 3", r.code === 3, "exit " + r.code);
  const rf = run(["--force"], d);
  check("--force replaces edited files", rf.code === 0 && readFileSync(join(d, "sp/AGENTS.md"), "utf8") !== "# My own notes\n" && readFileSync(join(d, "sp/synthetic-precision.css"), "utf8") !== "/* edited */\n", rf.err);
}
{
  const d = mk("html");
  mkdirSync(join(d, "sp"));
  writeFileSync(join(d, "sp/AGENTS.md"), "user file\n");
  const r = run([], d);
  check("a pre-existing user sp/AGENTS.md is not overwritten", readFileSync(join(d, "sp/AGENTS.md"), "utf8") === "user file\n" && r.code === 3);
  check("other files are still written", existsSync(join(d, "sp/synthetic-precision.css")));
}
{
  const d = mk("sveltekit");
  const existing = JSON.stringify({ mcpServers: { other: { command: "node", args: ["x.mjs"] } } }, null, 2) + "\n";
  writeFileSync(join(d, ".mcp.json"), existing);
  const r = run(["--json", "--force"], d);
  const j = JSON.parse(r.out);
  check("an existing .mcp.json is never edited, even with --force", readFileSync(join(d, ".mcp.json"), "utf8") === existing);
  check("the output says to add the server by hand", j.nextSteps.some((s) => /existing \.mcp\.json/.test(s)));
}

/* ---- refresh of unedited init files ---- */
{
  const d = mk("nuxt");
  run(["--theme", "synthetic-precision"], d);
  check("--theme synthetic-precision is written into the guide", readFileSync(join(d, "sp/AGENTS.md"), "utf8").includes('<html data-theme="synthetic-precision" data-mode="system">'));
  const r = run(["--theme", "default", "--json"], d);
  const j = JSON.parse(r.out);
  check("an unedited guide from an earlier run is refreshed when options change", r.code === 0 && j.files.some((f) => f.path === "sp/AGENTS.md" && f.action === "update") && readFileSync(join(d, "sp/AGENTS.md"), "utf8").includes('data-theme="default"'), JSON.stringify(j.files));
  const bad = run(["--theme", "nope"], d);
  check("an unknown theme is refused", bad.code === 1 && /Unknown theme/.test(bad.err));
}

/* ---- links ---- */
{
  const d = mk("remix");
  const outside = mkdtempSync(join(tmpdir(), "sp-init-outside-"));
  temps.push(outside);
  symlinkSync(outside, join(d, "sp"));
  const r = run([], d);
  check("a linked sp/ folder is refused and nothing is written", r.code === 1 && /link/.test(r.err) && readdirSync(outside).length === 0 && !existsSync(join(d, ".mcp.json")), r.err);
}

/* ---- stylesheet ---- */
{
  const { css } = buildStylesheet(ROOT);
  const bare = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const ids = [...new Set([...bare.matchAll(/\[data-theme="([^"]+)"\]/g)].map((m) => m[1]))].sort();
  check("stylesheet carries only the shipped themes", same(ids, [...SHIPPED_THEMES].sort()), ids.join(", "));
  check("stylesheet for the default theme has no @font-face or url()", !/@font-face|url\(/.test(css));
  check("stylesheet has the engine control height override", /--size-field:\s*3\.4px/.test(css) && /--size-field:\s*4\.4px/.test(css));
  check("stylesheet imports nothing", !/@import/.test(bare));
  const priv = readdirSync(join(ROOT, "themes")).filter((n) => n.endsWith(".theme.json")).map((n) => n.replace(".theme.json", "")).filter((id) => !SHIPPED_THEMES.includes(id));
  const d = mk("html");
  run([], d);
  const written = ["sp/synthetic-precision.css", "sp/AGENTS.md", "sp/init.json", ".mcp.json"].map((f) => readFileSync(join(d, f), "utf8")).join("\n");
  check("written files name no theme outside the shipped two", priv.every((id) => !written.toLowerCase().includes(id.toLowerCase())), priv.join(", "));
  const src = readFileSync(join(ROOT, "lib/init.mjs"), "utf8");
  check("init reads themes only by the shipped names", !/readdirSync\([^)]*themes/.test(src) && priv.every((id) => !src.toLowerCase().includes(id.toLowerCase())));
}


/* ---- Synthetic Precision fonts (published under the OFL, Bo Lora 2026-12-16) ---- */
{
  const fonts = ["jetbrainsmono/JetBrainsMono[wght].ttf", "jetbrainsmono/OFL.txt", "michroma/Michroma-Regular.ttf", "michroma/OFL.txt", "sansation/Sansation-Regular.ttf", "sansation/Sansation-Bold.ttf", "sansation/OFL.txt", "titilliumweb/TitilliumWeb-Regular.ttf", "titilliumweb/TitilliumWeb-SemiBold.ttf", "titilliumweb/TitilliumWeb-Bold.ttf", "titilliumweb/OFL.txt"];
  const d = mk("html");
  const dry = JSON.parse(run(["--theme", "synthetic-precision", "--dry-run", "--json"], d).out);
  check("dry run with synthetic-precision plans the font files and writes nothing", fonts.every((f) => dry.files.some((x) => x.path === "sp/fonts/" + f && x.action === "create")) && !existsSync(join(d, "sp")), JSON.stringify(dry.files));
  const r1 = run(["--theme", "synthetic-precision", "--json"], d);
  check("init with synthetic-precision exits 0", r1.code === 0, r1.err);
  check("init with synthetic-precision copies every font file and OFL notice byte for byte", fonts.every((f) => existsSync(join(d, "sp/fonts", f)) && readFileSync(join(d, "sp/fonts", f)).equals(readFileSync(join(ROOT, "assets/fonts/synthetic-precision", f)))));
  const css = readFileSync(join(d, "sp/synthetic-precision.css"), "utf8");
  const urls = [...css.matchAll(/url\((['"]?)([^'")]+)\1\)/g)].map((m) => m[2]);
  check("the stylesheet keeps the @font-face rules", (css.match(/@font-face/g) || []).length === 7, String(urls.length));
  check("every font url is relative to sp/ and resolves to a copied file", urls.length === 7 && urls.every((u) => u.startsWith("./fonts/") && existsSync(join(d, "sp", decodeURIComponent(u)))), urls.join(", "));
  check("no font url points back at the package", !css.includes("../assets/fonts/"));
  const guide = readFileSync(join(d, "sp/AGENTS.md"), "utf8");
  check("the guide no longer says font files are not copied", !/font files are not copied/.test(guide + r1.out));
  const after1 = snapshot(d);
  const r2 = run(["--theme", "synthetic-precision", "--json"], d);
  const j2 = JSON.parse(r2.out);
  check("a second run with synthetic-precision changes nothing", r2.code === 0 && same(after1, snapshot(d)) && j2.written.length === 0, JSON.stringify(j2.files));
  writeFileSync(join(d, "sp/fonts/sansation/OFL.txt"), "edited notice\n");
  const r3 = run(["--theme", "synthetic-precision", "--json"], d);
  const j3 = JSON.parse(r3.out);
  check("an edited font file is kept without --force", readFileSync(join(d, "sp/fonts/sansation/OFL.txt"), "utf8") === "edited notice\n" && j3.files.some((f) => f.path === "sp/fonts/sansation/OFL.txt" && f.action === "keep") && r3.code === 3, JSON.stringify(j3.files));
  const r4 = run(["--theme", "synthetic-precision", "--force"], d);
  check("--force restores an edited font file", r4.code === 0 && readFileSync(join(d, "sp/fonts/sansation/OFL.txt")).equals(readFileSync(join(ROOT, "assets/fonts/synthetic-precision/sansation/OFL.txt"))));

  const e = mk("html");
  run([], e);
  check("init with the default theme copies no fonts", !existsSync(join(e, "sp/fonts")));
  check("init with the default theme drops the @font-face rules", !/@font-face|url\(/.test(readFileSync(join(e, "sp/synthetic-precision.css"), "utf8")));
  check("the default guide no longer says font files are not copied", !/font files are not copied/.test(readFileSync(join(e, "sp/AGENTS.md"), "utf8")));
  const r5 = run(["--theme", "synthetic-precision", "--json"], e);
  check("switching an unedited default project to synthetic-precision adds the fonts and the @font-face rules", r5.code === 0 && existsSync(join(e, "sp/fonts/michroma/OFL.txt")) && /@font-face/.test(readFileSync(join(e, "sp/synthetic-precision.css"), "utf8")), r5.err);
}

/* ---- usage ---- */
{
  const r = run(["--help"], ROOT);
  check("--help prints usage", r.code === 0 && /Usage: synthetic-precision init/.test(r.out));
  const missing = run(["--project", "/nonexistent/sp-init-project"], ROOT);
  check("a missing project folder fails cleanly", missing.code === 1 && /Project folder not found/.test(missing.err));
  const top = spawnSync(process.execPath, [BIN], { encoding: "utf8" });
  check("top-level help lists init", /sp init/.test(top.stdout));
}

for (const d of temps) rmSync(d, { recursive: true, force: true });
console.log("test_init: " + pass + " passed, " + failures.length + " failed");
for (const f of failures) console.log("  FAIL  " + f);
process.exit(failures.length ? 1 : 0);
