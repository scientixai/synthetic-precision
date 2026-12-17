#!/usr/bin/env node
/* Synthetic Precision command line. Node builtins only.

   sp kit <brief.json> [--project <dir>] [--out <dir>] [--no-index] [--link-engine] [--overwrite-approved]
       Derive the theme and write the whole brand kit into a project.
   sp derive <brief.json>
       Print the derived manifest and report as JSON. Writes nothing.
   sp signals <url | file.css | file.html>
       Print the color, font, radius, and shadow evidence found in a site's CSS.
   sp import-daisyui <theme.css> [more.css] [--id <id>] [--name <name>]
       Print a brief built from a daisyUI theme block. The output feeds
       `sp derive` and `sp kit` as is.
   sp init [--project <dir>] [--theme <default|synthetic-precision>] [--dry-run] [--json] [--force]
       Set a project up for Synthetic Precision: detect its framework, name
       the daisyUI install guide for it, and write the SP layer into sp/.
       Never overwrites an existing file unless --force is given. */

import { readFileSync, existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { assembleKit, writeKit } from "../lib/brand_kit.mjs";
import { deriveTheme } from "../lib/derive_theme.mjs";
import { extractCssSignals, stylesFromHtml } from "../lib/css_signals.mjs";
import { briefFromDaisyTheme } from "../lib/daisy_import.mjs";
import { fetchSiteCss } from "../lib/fetch_site.mjs";
import { validateThemeManifest } from "../mcp/validators.gen.mjs";
import { runInit, formatText, toJson } from "../lib/init.mjs";

const validateManifest = (m) => (validateThemeManifest(m) ? [] : (validateThemeManifest.errors ?? []).map((e) => ({ pointer: e.instancePath || "/", message: `Derived manifest fails the theme schema: ${e.message}.`, repair: "Correct the brief field this value came from." })));

const [command, ...rest] = process.argv.slice(2);
const flags = {};
const args = [];
for (let i = 0; i < rest.length; i++) {
  if (rest[i].startsWith("--")) {
    const key = rest[i].slice(2);
    if (["no-index", "link-engine", "overwrite-approved", "dry-run", "json", "force", "help"].includes(key)) flags[key] = true;
    else flags[key] = rest[++i];
  } else args.push(rest[i]);
}
const die = (msg) => { console.error(msg); process.exit(1); };
const readBrief = (p) => {
  if (!p || !existsSync(p)) die(`Brief not found: ${p ?? "(none given)"}`);
  let parsed;
  try { parsed = JSON.parse(readFileSync(p, "utf8")); } catch (e) { die(`Brief is not valid JSON: ${e.message}`); }
  /* sp import-daisyui prints { brief, notes, schemes }; take the brief so its output feeds derive and kit directly. */
  return parsed && typeof parsed === "object" && parsed.brief && parsed.briefVersion === undefined ? parsed.brief : parsed;
};
const printFindings = (findings) => { for (const f of findings) console.error(`  ${f.pointer}: ${f.message} ${f.repair}`); };

try {
  if (command === "kit") {
    const briefPath = resolve(args[0] ?? "");
    const brief = readBrief(briefPath);
    const kit = assembleKit(brief, { sourceDir: dirname(briefPath), generatedAt: new Date().toISOString(), actor: "cli/sp-kit", linkEngine: flags["link-engine"], validateManifest });
    if (!kit.valid) { console.error("The brief is not valid:"); printFindings(kit.findings); process.exit(2); }
    const result = writeKit(kit, { projectRoot: flags.project ?? process.cwd(), outDir: flags.out, writeIndex: !flags["no-index"], generatedAt: new Date().toISOString(), overwriteApproved: flags["overwrite-approved"] === true });
    console.log(`Wrote the ${kit.brandName} kit to ${result.outDir}/ (${result.written.length} files, ${kit.kitchenSink.componentCount} components in the kitchen sink).`);
    if (result.index) console.log(result.index.written ? "Updated DESIGN.md at the project root." : result.index.note);
    console.log(`${kit.report.summary.adjusted} value(s) adjusted for contrast, ${kit.report.summary.gaps} detail(s) not in the source.`);
    for (const line of kit.report.humanReview) console.log(`  - ${line}`);
  } else if (command === "derive") {
    const out = deriveTheme(readBrief(resolve(args[0] ?? "")));
    if (!out.valid) { printFindings(out.findings); process.exit(2); }
    console.log(JSON.stringify({ manifest: out.manifest, report: out.report }, null, 2));
  } else if (command === "signals") {
    const target = args[0];
    if (!target) die("Usage: sp signals <url | file.css | file.html>");
    if (/^https?:\/\//i.test(target)) {
      const site = await fetchSiteCss(target);
      console.log(JSON.stringify({ source: site.source, signals: extractCssSignals(site.css) }, null, 2));
    } else {
      const text = readFileSync(resolve(target), "utf8");
      const css = /\.html?$/i.test(target) ? stylesFromHtml(text, "file:///").inline : text;
      console.log(JSON.stringify({ source: { file: target }, signals: extractCssSignals(css) }, null, 2));
    }
  } else if (command === "import-daisyui") {
    if (!args.length) die("Usage: sp import-daisyui <theme.css> [more.css] [--id <id>] [--name <name>]");
    const css = args.map((p) => readFileSync(resolve(p), "utf8")).join("\n");
    console.log(JSON.stringify(briefFromDaisyTheme(css, { id: flags.id, name: flags.name }), null, 2));
  } else if (command === "init") {
    if (flags.help) {
      console.log("Usage: synthetic-precision init [--project <dir>] [--theme <default|synthetic-precision>] [--dry-run] [--json] [--force]");
    } else {
      const result = runInit({ projectRoot: flags.project ?? process.cwd(), theme: flags.theme, dryRun: flags["dry-run"] === true, force: flags.force === true });
      console.log(flags.json ? JSON.stringify(toJson(result, flags["dry-run"] === true), null, 2) : formatText(result, flags["dry-run"] === true));
      /* Exit 3: a file was kept because it exists and differs, so the agent knows to look. */
      if (result.files.some((f) => f.action === "keep" && f.path !== ".mcp.json")) process.exitCode = 3;
    }
  } else {
    console.log("Synthetic Precision\n\n  sp init [--project <dir>] [--theme <default|synthetic-precision>] [--dry-run] [--json] [--force]\n  sp kit <brief.json> [--project <dir>] [--out <dir>] [--no-index] [--link-engine] [--overwrite-approved]\n  sp derive <brief.json>\n  sp signals <url | file.css | file.html>\n  sp import-daisyui <theme.css> [more.css] [--id <id>] [--name <name>]");
    process.exit(command ? 1 : 0);
  }
} catch (e) {
  die(e.message);
}
