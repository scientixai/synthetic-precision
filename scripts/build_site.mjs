#!/usr/bin/env node
/* Synthetic Precision site generator. Node builtins only.

   Builds the agent-facing pages of syntheticprecision.design from the
   repository, so they cannot drift from the code they describe.

   Sources it reads:
     package.json                 package name, version, command names
     catalog.json                 catalog counts by layer
     lib/init.mjs                 the shipped themes and what init writes
                                  (planInit on an empty folder, dry run)
     themes/<id>.theme.json       built-in theme versions
     *.schema.json, themes/theme.schema.json, schemas/*.schema.json
                                  the schemas served at /schemas/, by $id
     docs/record.md, record.schema.json
                                  where the record lives, its rules, and
                                  its required fields
     mcp/server.mjs               run over stdio: the versions envelope, the
                                  tool list, and a real check_compliance
                                  finding for the example
     site/site.json               data with no other source: stock daisyUI
                                  example pairs, daisyUI framework guides
                                  and agent resources, the served docs list
     site/templates/agents-page.html
                                  the agents page shell (head, styles, header)

   Writes site/generated/ (committed; test:site fails when it is stale):
     index.html                   the agents page, served at /
     llms.txt                     the index for agents
     agents.md                    agent instructions, also served at /agents
     views/llms.html, views/agents.html
                                  the two text files rendered for people

   Usage:
     node scripts/build_site.mjs            write site/generated/
     node scripts/build_site.mjs --check    exit 1 when site/generated/ is stale
     node scripts/build_site.mjs --out <dir>
         also assemble the deployable site into <dir> (absent or empty):
         the generated pages, site/static/, the schemas, docs, catalog,
         built-in theme manifests, brand assets, fonts, the built CSS, and a
         kitchen sink per theme. Needs "npm run build" and
         "npm run build:engine" first, and daisyUI in node_modules for the
         stock example themes. Run it in the public repository (or a cut of
         it), so the built CSS carries only the public themes; it stops when
         the output names a private theme or has a broken local link.
   It never deploys anything. */

import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
export const GENERATED_DIR = "site/generated";
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#x27;");
const escPre = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const code = (s) => "`" + s + "`";
const fence = "```";
const fail = (msg) => { throw new Error("build_site: " + msg); };
const readJsonAt = (root, rel) => JSON.parse(readFileSync(join(root, rel), "utf8"));

/* ---------------- sources ---------------- */

/* The served schemas: every *.schema.json at the root and in themes/ and schemas/. Each is
   served at /schemas/<file name>, which must equal its $id. */
export function schemaSources(root = ROOT) {
  const out = [];
  for (const dir of ["", "themes", "schemas"]) {
    for (const f of readdirSync(join(root, dir)).filter((n) => n.endsWith(".schema.json")).sort()) {
      const rel = dir ? dir + "/" + f : f;
      out.push({ src: rel, file: f, id: readJsonAt(root, rel).$id });
    }
  }
  return out;
}

/* Talk to the MCP server over stdio, the way an agent's client does. */
export function callServer(calls, root = ROOT) {
  const lines = [{ jsonrpc: "2.0", id: 0, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "build_site", version: "1" } } }];
  calls.forEach((c, i) => lines.push({ jsonrpc: "2.0", id: i + 1, ...c }));
  const r = spawnSync(process.execPath, [join(root, "mcp/server.mjs")], { cwd: root, input: lines.map((l) => JSON.stringify(l)).join("\n") + "\n", encoding: "utf8", timeout: 60000 });
  if (r.status !== 0) fail("the MCP server exited with " + r.status + ": " + r.stderr);
  const byId = new Map(r.stdout.split("\n").filter(Boolean).map((l) => JSON.parse(l)).map((m) => [m.id, m]));
  return calls.map((_, i) => {
    const m = byId.get(i + 1);
    if (!m || m.error) fail("the MCP server did not answer call " + (i + 1) + ": " + JSON.stringify(m?.error ?? null));
    return m.result;
  });
}
export const toolPayload = (res) => JSON.parse(res.content[0].text);

export const CHECK_EXAMPLE = { source: '<p style="box-shadow: 0 2px 4px #000">Hi</p>', themeId: "synthetic-precision", rule: "theme-flat-no-shadow" };

export async function loadFacts(root = ROOT) {
  const site = readJsonAt(root, "site/site.json");
  const pkg = readJsonAt(root, "package.json");
  const catalog = readJsonAt(root, "catalog.json");
  const init = await import(pathToFileURL(join(root, "lib/init.mjs")).href);

  const builtIns = init.SHIPPED_THEMES.map((id) => {
    const manifest = readJsonAt(root, "themes/" + id + ".theme.json");
    if (!site.builtInThemes[id]) fail("site/site.json has no builtInThemes entry for the shipped theme " + id);
    return { id, themeVersion: manifest.themeVersion, ...site.builtInThemes[id] };
  });
  for (const id of Object.keys(site.builtInThemes)) if (!init.SHIPPED_THEMES.includes(id)) fail("site/site.json lists " + id + " as built in, but init does not ship it");
  /* Display order: the brand theme first, then default, then any other shipped theme. */
  const first = ["synthetic-precision", "default"].filter((id) => init.SHIPPED_THEMES.includes(id));
  const builtInOrder = first.concat(init.SHIPPED_THEMES.filter((id) => !first.includes(id)));
  const sinkOrder = ["default", "synthetic-precision"].filter((id) => init.SHIPPED_THEMES.includes(id)).concat(init.SHIPPED_THEMES.filter((id) => !first.includes(id)));

  /* What init writes, read from a dry run on an empty folder. */
  const empty = mkdtempSync(join(tmpdir(), "sp-site-init-"));
  let initPlan;
  try {
    const plain = init.planInit({ projectRoot: empty, packageRoot: root });
    const sp = init.planInit({ projectRoot: empty, packageRoot: root, theme: "synthetic-precision" });
    const fontFiles = sp.files.filter((f) => f.path.startsWith("sp/fonts/"));
    initPlan = {
      files: plain.files.map((f) => f.path),
      fontDir: "sp/fonts/",
      fontFamilies: [...new Set(fontFiles.map((f) => f.path.split("/")[2]))].sort(),
      defaultCopiesFonts: plain.files.some((f) => f.path.startsWith("sp/fonts/")),
    };
  } finally { rmSync(empty, { recursive: true, force: true }); }
  if (initPlan.defaultCopiesFonts || !initPlan.fontFamilies.length) fail("init no longer copies fonts only with --theme synthetic-precision; update the pages");
  for (const want of ["sp/synthetic-precision.css", "sp/AGENTS.md", ".mcp.json"]) if (!initPlan.files.includes(want)) fail("init no longer writes " + want);

  const binNames = Object.keys(pkg.bin ?? {});
  const cli = binNames.find((n) => pkg.bin[n] === "bin/sp.mjs");
  const mcpBin = binNames.find((n) => pkg.bin[n] === "mcp/server.mjs");
  if (!cli || !mcpBin) fail("package.json bin no longer names bin/sp.mjs and mcp/server.mjs");

  /* The record: location and rules from docs/record.md, fields from the schema. */
  const recordMd = readFileSync(join(root, "docs/record.md"), "utf8");
  const loc = /`(sp\/records\/)<interface id>(\.record\.json)`/.exec(recordMd);
  if (!loc) fail("docs/record.md no longer names sp/records/<interface id>.record.json");
  const rulesSection = /## Rules for writing a record\n([\s\S]*?)\n## /.exec(recordMd);
  if (!rulesSection) fail("docs/record.md has no 'Rules for writing a record' section");
  const recordRules = rulesSection[1].split("\n").map((l) => /^\d+\.\s+(.*)$/.exec(l)?.[1]).filter(Boolean);
  const recordSchema = readJsonAt(root, "record.schema.json");
  const record = { path: loc[1] + "<id>" + loc[2], dir: loc[1], rules: recordRules, required: recordSchema.required };

  const order = Object.keys(site.schemas);
  const schemas = schemaSources(root).map((s) => {
    if (!site.schemas[s.file]) fail("site/site.json has no description for " + s.src);
    return { ...s, desc: site.schemas[s.file], url: site.origin + "/schemas/" + s.file };
  }).sort((a, b) => order.indexOf(a.file) - order.indexOf(b.file));
  for (const file of order) if (!schemas.some((s) => s.file === file)) fail("site/site.json describes " + file + ", but no such schema exists");

  const [list, check, setup] = callServer([
    { method: "tools/list", params: {} },
    { method: "tools/call", params: { name: "check_compliance", arguments: { source: CHECK_EXAMPLE.source, themeId: CHECK_EXAMPLE.themeId } } },
    { method: "tools/call", params: { name: "get_setup", arguments: {} } },
  ], root);
  const tools = list.tools.map((t) => t.name);
  const checkPayload = toolPayload(check);
  const finding = checkPayload.findings.find((f) => f.rule === CHECK_EXAMPLE.rule);
  if (!finding) fail("check_compliance no longer reports " + CHECK_EXAMPLE.rule + " for the example");
  const versions = checkPayload.versions;

  const layers = {};
  for (const c of catalog.components) layers[c.layer] = (layers[c.layer] ?? 0) + 1;

  return {
    site, origin: site.origin, version: pkg.version, name: pkg.name, cli, mcpBin,
    install: "npx " + pkg.name + " init",
    engine: versions.engine, catalogVersion: versions.catalog, daisyui: versions.daisyui,
    builtIns, builtInOrder, sinkOrder, stock: site.stockExamples, initPlan, record, schemas, tools, finding,
    setup: toolPayload(setup).setup,
    catalog: { total: catalog.components.length, layers },
    docs: site.docs,
  };
}

/* ---------------- shared text ---------------- */

const SUMMARY = "Synthetic Precision (SP) is an AI-native brand expression engine for regulated industries. A brand is defined once in a form machines can read. Any AI agent can then build interfaces that stay on that brand, and every interface ships with a record of the rule behind each choice.";

export const ksPath = (id) => "kitchen-sink/" + id + "/kitchen-sink.html";
const otherMode = (m) => (m === "light" ? "dark" : "light");
const NUMBER_WORDS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"];

const initWrites = () => "It writes the SP stylesheet (" + code("sp/synthetic-precision.css") + ") and the agent guide (" + code("sp/AGENTS.md") + ") into " + code("sp/") + ", and registers the MCP server in " + code(".mcp.json") + " when the project has none";

const CREDITS = `[credits]
external companions, credited and not bundled:
  refero: Refero Styles https://styles.refero.design/ and Refero https://refero.design/
    taste: DESIGN.md style references, real product screens and flows (Refero MCP https://refero.design/mcp)
    a DESIGN.md is a brand intake source; map it with get_brand_intake_guide designMdMapping
  impeccable: by Paul Bakaus, https://impeccable.style, https://github.com/pbakaus/impeccable, Apache-2.0
    craft: critique, audit, and polish, when installed
brand law: synthetic precision (derive_theme, build_brand_kit, validate_composition, check_compliance, inspect_page, records)
precedence: the approved brand and synthetic precision law win
workflow: SKILL.md, designer and brand manager workflow; get_setup designWorkflow`;

function brandSkillMd() {
  return [
    "## Brand skill: brand-intake",
    "",
    "The " + code("brand-intake") + " skill (" + code("skills/brand-intake/SKILL.md") + ") turns a brand source into a complete Synthetic Precision theme and brand kit in the current project.",
    "",
    "**When to use it.** Your human supplies brand guidelines (a PDF, an agency deck, an image or screenshot), names a website to match, hands over a daisyUI theme, or supplies a DESIGN.md (including one from Refero Styles), and wants the design tokens, a page showing every component in that brand, and a design.md. Also use it for a second or third brand in the same project, such as a product brand beside a corporate brand.",
    "",
    "**Requirement.** The skill needs the " + code("synthetic-precision") + " MCP server. If its tools are not available, say so and stop; do not imitate the procedure from memory.",
    "",
    "**Who does what.** You are the reader: record what the source says in a BrandBrief, exactly. The engine derives both display modes and every color role, repairs contrast by moving lightness only, and writes the kit. A person owns the brand. You never choose a brand color, never redraw a logo, and never call the result approved.",
    "",
    "**Inputs.** A brand guidelines PDF, an agency deck, an image or screenshot, a website URL, a daisyUI theme, or a DESIGN.md (including one from Refero Styles, https://styles.refero.design/). A DESIGN.md maps into the brief field by field; see designMdMapping in get_brand_intake_guide.",
    "",
    "**Sequence.**",
    "",
    "1. Call " + code("get_brand_intake_guide") + " first. It returns the procedure, the extraction rules, and the BrandBrief schema.",
    "2. Read the source. For a PDF, deck, or image, read every page that shows color, typography, logo, spacing, or voice, take values exactly, and note the page each value came from. For a website, call " + code("extract_css_signals") + " with the URL, read " + code("signals.frameworks") + " first, and treat " + code("framework-default") + " values as stock palette, not brand colors, unless the site overrode them. For a daisyUI theme, call " + code("import_daisyui_theme") + " with the theme block; it returns a brief, so go to step 4. For a DESIGN.md, read the whole file and map it field by field into the brief.",
    "3. Write the brief. Fill only what the source states. " + code("id") + " is the brand name in kebab case and never names a mode. Several brands are several briefs.",
    "4. Call " + code("derive_theme") + " with the brief. Read " + code("adjustments") + " (brand values the engine moved to meet contrast) and " + code("gaps") + " (what the source did not say, and what stood in). If an adjustment exists because you misread the source, fix the brief and derive again. Do not edit the manifest by hand.",
    "5. Call " + code("build_brand_kit") + " with the brief and the absolute path of the project.",
    "6. Show the person: open " + code("kitchen-sink.html") + ", then state what was built and where, each adjustment as a decision for them, and each gap with what you need from them.",
    "",
    "**Outputs.** " + code("build_brand_kit") + " writes " + code("sp/themes/<id>/") + ":",
    "",
    "- " + code("design.md") + ": the agent-facing brief, status " + code("draft"),
    "- " + code("theme.json") + ", " + code("theme.css") + ", and the engine stylesheet",
    "- " + code("kitchen-sink.html") + ": every component in the brand, both modes",
    "- " + code("brand-brief.json") + " and " + code("derivation-report.json") + ": the adjustments and gaps for a person to approve",
    "- " + code("assets/logos/") + " and " + code("assets/fonts/"),
    "",
    "It also refreshes " + code("DESIGN.md") + " at the project root so every brand in the project is listed.",
    "",
    "**Approval.** The theme is a draft until a named person approves it. Do not write an approval into " + code("design.md") + " yourself.",
    "",
    "**Build with it.** Before building anything in the brand, read " + code("sp/themes/<id>/design.md") + ". Use " + code("get_component") + " for markup, " + code("list_page_blueprints") + " and " + code("get_page_blueprint") + " for page structure, " + code("validate_composition") + " for a plan, and " + code("inspect_page") + " before you call a page done. Render both modes.",
  ].join("\n");
}

function brandPackMd(f) {
  return [
    "## Brand Pack distribution",
    "",
    "A Brand Pack shares one settled brand with a team and its agents through business file storage, cloud object storage, or Git. Each version is immutable and has a manifest of SHA-256 hashes. " + code("CURRENT.json") + " names the active version.",
    "",
    "- Pack: " + code("sp brand-pack pack <source-dir> --brand-id <id> --version <semver> --out <dir>") + ". The source directory contains " + code("tokens/theme.json") + ", " + code("css/theme.css") + ", and " + code("guidelines/design.md") + ", with optional assets and license notices.",
    "- Verify: " + code("sp brand-pack verify <brand-dir> [--brand-id <id>] [--version <semver>]") + ". Verify every pack before applying it, and stop if verification fails.",
    "- Without a global install, run " + code("npx " + f.name + " brand-pack --help") + ".",
    "- Skill: [brand-pack-sync](" + f.origin + "/docs/brand-pack-sync.md) (" + code("skills/brand-pack-sync/SKILL.md") + ") tells an agent how to publish, consume, and roll back a Brand Pack. Publishing or rolling back requires the brand owner's approval.",
    "- Specification: [brand-pack-spec.md](" + f.origin + "/docs/brand-pack-spec.md)",
    "- Schemas: [brand-pack-current.schema.json](" + f.origin + "/schemas/brand-pack-current.schema.json), [brand-pack-manifest.schema.json](" + f.origin + "/schemas/brand-pack-manifest.schema.json)",
  ].join("\n");
}

function frameworksMd(f) {
  return [
    "## Frameworks",
    "",
    "Synthetic Precision is built on daisyUI, so any framework daisyUI supports works with SP. There is no SP component package, and none is needed. If your human says \"build this with Svelte and use Synthetic Precision\", set up the framework with daisyUI's own guide, then let SP add the brand.",
    "",
    "1. Setup: follow daisyUI's guide for your framework (guides below).",
    "2. Theme: add the SP brand theme, one generated stylesheet, and set " + code("data-theme") + " and " + code("data-mode") + " on the root element.",
    "3. Laws: call " + code("get_theme_laws { themeId }") + ".",
    "4. Markup: write daisyUI classes in your templates. " + code("get_component") + " and the blueprints give the markup.",
    "5. Check the plan: run " + code("validate_composition") + " on the plan.",
    "6. Check the source: run " + code("check_compliance") + " on CSS, HTML and copy.",
    "7. Check the output: run " + code("inspect_page") + " on the rendered HTML.",
    "",
    code("check_compliance") + " cannot see classes a framework builds at runtime, so always run " + code("inspect_page") + " on the build output.",
    "",
    "daisyUI framework guides:",
    "",
    ...f.site.frameworkGuides.map(([label, , url]) => "- [" + label + "](" + url + ")"),
    "",
    "### daisyUI agent resources",
    "",
    "These daisyUI resources teach daisyUI components and usage, and they work alongside Synthetic Precision. When daisyUI guidance and SP disagree, the SP theme laws and check results win, because they carry the brand. A daisyUI resource never overrides a theme law.",
    "",
    ...f.site.daisyuiResources.map((r) => "- [" + r.label + "](" + r.url + ")" + (r.label === r.what || r.what.startsWith(r.label) ? "" : ": " + r.what)),
  ].join("\n");
}

function stockRow(s, withKind) {
  const gen = otherMode(s.sourceMode) + ", derived in full by intake";
  const kind = withKind ? "stock daisyUI example, pair " + code(s.pair) : code(s.pair);
  return "| " + code(s.id) + " | " + kind + " | " + s.sourceMode + " | " + gen + " | " + code(ksPath(s.id)) + " |";
}

function stockPairsProse(f) {
  const pairs = [];
  for (const s of f.stock) if (!pairs.some((p) => p.includes(s.id))) pairs.push([s.id, s.pair]);
  return pairs.map((p) => p.join(" and ")).join(", ");
}

function recordLines(f) {
  return [
    "Write one JSON record per interface at " + code(f.record.path) + ". The file name is the record's " + code("interface.id") + "; one page or screen has one record.",
    "The record follows [record.schema.json](" + f.origin + "/schemas/record.schema.json). Required: " + f.record.required.map(code).join(", ") + ".",
    ...f.record.rules,
  ];
}

const CONTRIBUTE_LLMS = (f) => [
  "- Issues: open a GitHub issue at https://github.com/scientixai/synthetic-precision/issues and use the issue template that fits: bug, feature, new theme, or docs.",
  "- Changes: maintainers at Scientix.ai Inc. introduce all changes. External pull requests are closed automatically. Report bugs and provide feedback through GitHub Issues.",
  "- Maintainer sign-off: every maintainer commit needs a DCO 1.1 sign-off, added with " + code("git commit -s") + ". A pull request check enforces it. There is no CLA.",
  "- Maintainer docs: docs live as Markdown in " + code("docs/") + ", and maintainers keep code and docs in sync.",
  "- Rules: read [CONTRIBUTING.md](https://github.com/scientixai/synthetic-precision/blob/main/CONTRIBUTING.md) and [CODE_OF_CONDUCT.md](https://github.com/scientixai/synthetic-precision/blob/main/CODE_OF_CONDUCT.md).",
  "- Security: report vulnerabilities privately, as described in [SECURITY.md](https://github.com/scientixai/synthetic-precision/blob/main/SECURITY.md). Security and conduct reports go to " + f.site.contact + ".",
];

/* ---------------- llms.txt ---------------- */

export function buildLlms(f) {
  const builtIn = (id) => f.builtIns.find((t) => t.id === id);
  const daisy = f.catalog.layers["daisyui-inventory"] ?? 0;
  const overlay = f.catalog.layers["sp-overlay"] ?? 0;
  const out = [
    "# Synthetic Precision",
    "",
    "> " + SUMMARY,
    ">",
    "> Framework-agnostic, built on daisyUI markup (plain HTML or any framework's templates). License: Apache-2.0. A " + f.site.publisher + " product.",
    ">",
    "> Version: " + f.version + " (engine v" + f.engine + "). npm package: " + f.name + ".",
    ">",
    "",
    "## Start here",
    "",
    "- [Setup guide](" + f.origin + "/SKILL.md): set up Synthetic Precision in an AI assistant in four steps, then continue the request.",
    "- [Agent instructions](" + f.origin + "/agents): how to install SP, apply a theme, build, check, and record. Read this first.",
    "- Install command: " + code(f.install) + " (npm package " + code(f.name) + ")",
    "- Checker: the SP MCP server, " + code(f.mcpBin) + " (mcp/server.mjs), runs locally over stdio and is registered by init. It returns the rule behind each answer, with a stable rule code, severity, JSON Pointer and repair on findings.",
    "- Record: one JSON record per interface at " + code(f.record.path) + ", following record.schema.json.",
    "",
    "## Workflow",
    "",
    "1. Install: run " + code(f.install) + " in the project. " + initWrites() + ". Add " + code("--theme synthetic-precision") + " to start on the Synthetic Precision theme; only that theme copies its fonts into " + code(f.initPlan.fontDir) + ".",
    "2. Define the brand: write a BrandBrief from the brand source (brand-brief.schema.json), or use a built-in theme.",
    "3. Apply a theme: link the built CSS and set " + code('data-theme="<theme id>"') + " and " + code('data-mode="dark|light|system"') + " on <html>.",
    "4. Build: compose with daisyUI markup from the catalog. Discover the grammar, theme laws and catalog through the MCP server; submit a CompositionPlan to " + code("validate_composition") + "; render only a valid plan.",
    "5. Check: run " + code("check_compliance") + " on hand-authored source and " + code("inspect_page") + " on the built page. Repair and resubmit until valid.",
    "6. Record: write the interface's record at " + code(f.record.path) + ", naming the rule that drove each choice, so the interface ships with its record.",
    "7. Hand to the human: the brand manager reviews the rendered result in both modes and approves it.",
    "",
    frameworksMd(f),
    "",
    brandSkillMd(),
    "",
    brandPackMd(f),
    "",
    "## Themes",
    "",
    ...f.builtInOrder.map((id) => "- " + code(id) + ": " + builtIn(id).summary + " (both built in). Kitchen sink: " + code(ksPath(id)) + "."),
    "- Any other brand arrives through brand intake: BrandBrief, derive_theme, build_brand_kit.",
    "- Stock daisyUI themes can be imported with " + code("sp import-daisyui <theme.css> --id <id> --name <name>") + ", which writes a BrandBrief that brand intake then builds. The stock themes below are examples of that path; any daisyUI theme can be brought in the same way.",
    "- Every kitchen sink shows one theme with all components. Add " + code("?mode=light") + ", " + code("?mode=dark") + " or " + code("?mode=system") + " to choose the mode.",
    "",
    "Stock daisyUI examples, imported through brand intake (relative to this site):",
    "",
    "| Theme | Pair | Source mode | Generated mode | Kitchen sink |",
    "|---|---|---|---|---|",
    ...f.stock.map((s) => stockRow(s, false)),
    "",
    "## Schemas (plain files at stable URLs)",
    "",
    ...f.schemas.map((s) => "- [" + s.file + "](" + s.url + "): " + s.desc),
    "",
    "## Docs (plain Markdown at stable URLs)",
    "",
    ...f.docs.map((d) => "- [" + d.label + "](" + f.origin + "/" + d.path + "): " + d.desc),
    "",
    "## Machine-readable data",
    "",
    "- [catalog.json](" + f.origin + "/catalog.json): " + f.catalog.total + " catalog entries (" + daisy + " daisyUI, " + overlay + " SP overlay recipes)",
    ...f.builtInOrder.map((id) => "- [themes/" + id + ".theme.json](" + f.origin + "/themes/" + id + ".theme.json)"),
    ...[...f.sinkOrder, ...f.stock.map((s) => s.id)].map((id) => "- [" + ksPath(id) + "](" + ksPath(id) + "): kitchen sink, " + id),
    "",
    "## Optional",
    "",
    "- [Source repository](https://github.com/scientixai/synthetic-precision): public repository, Apache-2.0",
    "- Contact: " + f.site.contact,
    "",
    "## Credits",
    "",
    "- [Refero Styles](https://styles.refero.design/) and [Refero](https://refero.design/): DESIGN.md style references, and real product screens and flows through [Refero MCP](https://refero.design/mcp). Used for taste. A DESIGN.md is a brand intake source.",
    "- [Impeccable](https://impeccable.style) by Paul Bakaus ([pbakaus/impeccable](https://github.com/pbakaus/impeccable), Apache-2.0): design critique, audits, and polish. Used for craft, when installed.",
    "- Neither is bundled in Synthetic Precision. When advice disagrees, the approved brand and Synthetic Precision law win.",
    "",
    "## Contribute",
    "",
    ...CONTRIBUTE_LLMS(f),
  ];
  return out.join("\n") + "\n";
}

/* ---------------- agents.md ---------------- */

function compactJson(v) {
  if (Array.isArray(v)) return "[" + v.map(compactJson).join(", ") + "]";
  if (v && typeof v === "object") return "{ " + Object.entries(v).map(([k, x]) => JSON.stringify(k) + ": " + compactJson(x)).join(", ") + " }";
  return JSON.stringify(v);
}
export function findingJson(finding) {
  return "{\n" + Object.entries(finding).map(([k, v]) => "  " + JSON.stringify(k) + ": " + compactJson(v)).join(",\n") + "\n}";
}

export function buildAgents(f) {
  const out = [
    "# Synthetic Precision: instructions for agents",
    "",
    "Written for an AI agent that a person pointed at syntheticprecision.design. Version " + f.version + " (engine v" + f.engine + "). A " + f.site.publisher + " product.",
    "",
    "## What Synthetic Precision is",
    "",
    SUMMARY,
    "",
    "You are the operator. The person who pointed you here owns the brand and approves the result. Framework-agnostic, built on daisyUI markup. License: Apache-2.0.",
    "",
    "The index of everything served here is at " + f.origin + "/llms.txt.",
    "",
    "## 1. Install",
    "",
    fence + "sh", f.install, fence,
    "",
    "Run it in the project root. " + initWrites() + ". It never overwrites a file you changed, and it is safe to run twice.",
    "",
    "To start on the Synthetic Precision theme instead of " + code("default") + ", run:",
    "",
    fence + "sh", f.install + " --theme synthetic-precision", fence,
    "",
    "Only that theme copies its fonts (" + f.initPlan.fontFamilies.join(", ") + ", each with its OFL.txt) into " + code(f.initPlan.fontDir) + ". The " + code("default") + " theme uses the system font stack and copies no fonts.",
    "",
    "The command comes from the npm package " + code(f.name) + ". It registers the MCP server " + code(f.mcpBin) + " for the project.",
    "",
    "## 2. Define the brand",
    "",
    "- If the person gives you brand guidelines, a deck, an image, a website, a daisyUI theme, or a DESIGN.md, write a BrandBrief that follows brand-brief.schema.json. Required: " + code("id") + ", " + code("name") + ", " + code("colors.primary") + ". Leave out anything the source does not state.",
    "- Derive the theme from the brief. Derivation is deterministic and produces a manifest that meets the contrast matrix in both modes, plus a report of every role and every adjustment.",
    "- Build the brand kit into the project. It writes the theme, its CSS, the engine CSS, a kitchen sink page in both modes, the brief and the derivation report.",
    "- If there is no brand, use the built-in " + code("default") + " theme.",
    "",
    "## 3. Apply a theme",
    "",
    "Link the built CSS. No CDN link: the engine's law forbids external requests.",
    "",
    "Set two attributes on any scope, usually <html>:",
    "",
    fence + "html", '<link rel="stylesheet" href="synthetic-precision.css">', '<html data-theme="synthetic-precision" data-mode="dark">', fence,
    "",
    "- " + code("data-theme") + " names a theme id, never a mode.",
    "- " + code("data-mode") + " is " + code("dark") + ", " + code("light") + " or " + code("system") + ". Omitted means " + code("system") + ". In " + code("system") + " mode, verify both resolved outcomes.",
    "- Built-in themes: " + f.builtInOrder.map(code).join(" and ") + ".",
    "",
    brandSkillMd(),
    "",
    brandPackMd(f),
    "",
    "## Themes and kitchen sinks",
    "",
    "The built-in themes are " + f.builtInOrder.map(code).join(" and ") + ". Both ship with light and dark modes.",
    "",
    "This site also shows " + NUMBER_WORDS[f.stock.length] + " stock daisyUI themes as examples: " + stockPairsProse(f) + ". Each was imported with " + code("sp import-daisyui <theme.css> --id <id> --name <name>") + ", which writes a BrandBrief, and then built by brand intake. To bring in any other daisyUI theme, follow the same path.",
    "",
    "Each stock theme defines one mode. Brand intake derives the other mode in full, and its derivation report says so; treat a derived mode as needing the brand manager's review.",
    "",
    "Open a kitchen sink to see every component of a theme. Add " + code("?mode=light") + ", " + code("?mode=dark") + " or " + code("?mode=system") + " to choose the mode. Paths are relative to this site.",
    "",
    "| Theme | Kind | Source mode | Generated mode | Kitchen sink |",
    "|---|---|---|---|---|",
    ...f.sinkOrder.map((id) => "| " + code(id) + " | built in | light and dark | none | " + code(ksPath(id)) + " |"),
    ...f.stock.map((s) => stockRow(s, true)),
    "",
    frameworksMd(f),
    "",
    "## 4. Build",
    "",
    "Build with daisyUI class markup from the catalog (catalog.json). The same markup works as plain HTML and in any framework's templates.",
    "",
    "When the MCP server is available, prefer querying it over memory:",
    "",
    "1. " + code("get_engine_contract") + ": the theme-agnostic grammar.",
    "2. " + code("list_themes") + ", then " + code("get_theme_laws { themeId }") + " and " + code("get_theme { themeId, mode }") + ": choose theme and mode.",
    "3. " + code("list_catalog { themeId }") + ": the components and recipes.",
    "4. " + code("validate_composition { plan }") + ": submit a CompositionPlan. Repair and resubmit until the plan is valid. Render only a valid plan.",
    "",
    "## 5. Check",
    "",
    "- " + code("check_compliance { source, themeId }") + " lints CSS, HTML or copy. Every finding names its rule, level and source, and carries a message and a fix.",
    "- " + code("inspect_page { html }") + " is the final static check on a built page. It returns findings with repairs.",
    "",
    "Example. Input: " + code(CHECK_EXAMPLE.source) + " with themeId " + code(CHECK_EXAMPLE.themeId) + ". Real output from the MCP server, engine v" + f.engine + ":",
    "",
    fence + "json", findingJson(f.finding), fence,
    "",
    "Every response names the rule behind the answer. Findings also carry the rule code, severity, JSON Pointer and repair.",
    "",
    "## 6. Record",
    "",
    "Record which rule drove each choice, so the interface ships with its record.",
    "",
    ...recordLines(f).map((l) => "- " + l),
    "",
    "The full specification is at " + f.origin + "/docs/record.md.",
    "",
    "## 7. Hand back to the person",
    "",
    "Show the rendered result in both modes. The brand manager reviews it and approves the result. Hold to a valid plan rather than a plausible one.",
    "",
    "## Credits",
    "",
    "- [Refero Styles](https://styles.refero.design/) and [Refero](https://refero.design/): DESIGN.md style references, and real product screens and flows through [Refero MCP](https://refero.design/mcp). Used for taste. A DESIGN.md is a brand intake source.",
    "- [Impeccable](https://impeccable.style) by Paul Bakaus ([pbakaus/impeccable](https://github.com/pbakaus/impeccable), Apache-2.0): design critique, audits, and polish. Used for craft, when installed.",
    "- Neither is bundled in Synthetic Precision. When advice disagrees, the approved brand and Synthetic Precision law win.",
    "",
    "## Contribute",
    "",
    "If your human asks you to report a problem or contribute a change to Synthetic Precision:",
    "",
    "1. Repository: https://github.com/scientixai/synthetic-precision (Apache-2.0).",
    "2. Issues: open a GitHub issue and use the issue template that fits: bug, feature, new theme, or docs. Include the versions you received, the theme id, and the steps to reproduce.",
    "3. Changes: read CONTRIBUTING.md. Maintainers at Scientix.ai Inc. introduce all changes. External pull requests are closed automatically. Report bugs and provide feedback through GitHub Issues.",
    "4. Maintainer sign-off: maintainer commits carry a DCO 1.1 sign-off (" + code("git commit -s") + "). There is no CLA.",
    "5. Maintainer docs: docs live as Markdown in " + code("docs/") + " and ship alongside maintainer code changes.",
    "6. Conduct: follow CODE_OF_CONDUCT.md.",
    "7. Security: do not open a public issue for a vulnerability. Follow SECURITY.md. Security and conduct reports go to " + f.site.contact + ".",
    "",
    "## Stable files",
    "",
    "See " + f.origin + "/llms.txt for the schemas, docs and machine-readable data.",
  ];
  return out.join("\n") + "\n";
}

/* ---------------- the agents page (index.html) ---------------- */

function endpointRows(f) {
  const rows = [["/llms.txt", "index of everything"], ["/agents", "agent instructions"]];
  for (const s of f.schemas) rows.push(["/schemas/" + s.file, s.desc.replace(/^the /, "")]);
  rows.push(["/catalog.json", f.catalog.total + " entries"]);
  for (const id of f.builtInOrder) rows.push(["/themes/" + id + ".theme.json", "theme manifest"]);
  for (const d of f.docs) rows.push(["/" + d.path, d.short]);
  for (const id of [...f.sinkOrder, ...f.stock.map((s) => s.id)]) rows.push([ksPath(id), "kitchen sink, " + id]);
  const w = Math.max(...rows.map((r) => r[0].length)) + 2;
  return rows.map(([p, d]) => p.padEnd(w) + d).join("\n");
}

export function buildIndexMain(f, llms) {
  const themeVersions = f.builtInOrder.map((id) => "theme." + id + ": " + f.builtIns.find((t) => t.id === id).themeVersion).join("\n");
  const identity = `agent: you have reached syntheticprecision.design
to: agent
from: synthetic-precision
status: live
purpose: this page is written for you. read it, then act. your human pointed you here and approves the result.

[identity]
product: Synthetic Precision (SP)
kind: AI-native brand expression engine for regulated industries
contract: brand defined once, machine-readable; interfaces you build stay on brand; each ships with a record of the rule behind each choice
operator: you (agent)
approver: brand manager (human)
markup: daisyUI classes
framework: agnostic (plain HTML or any framework template)
license: Apache-2.0
publisher: ${f.site.publisher}

[versions]
engine: v${f.engine}
catalog: ${f.catalogVersion}
daisyui: ${f.daisyui}
${themeVersions}
package: ${f.name} (npm)
public_version: ${f.version}

[read_order]
1: this page
2: [brand_skill] on this page, to create a theme from a brand source
3: [frameworks] on this page, if your human names a framework
4: /llms.txt   index of everything
5: /agents     instructions, step by step`;

  const brand = `[brand_skill]
skill: brand-intake
path: skills/brand-intake/SKILL.md
does: turns a brand source into a complete Synthetic Precision theme and brand kit in the current project
when:
  your human supplies brand guidelines (a PDF, an agency deck, an image or screenshot), names a website to match, hands over a daisyUI theme, or supplies a DESIGN.md (including one from Refero Styles)
  and wants the design tokens, a page showing every component in that brand, and a design.md
  also for a second or third brand in the same project, such as a product brand beside a corporate brand
requires: the synthetic-precision MCP server; if its tools are not available, say so and stop; do not imitate the procedure from memory
roles:
  agent (reader): records what the source says in a BrandBrief, exactly, with a citation for each value
  engine (deriver): derives both display modes and every color role, repairs contrast by moving lightness only, writes the kit
  person: owns the brand, reviews the kitchen sink and the adjustments and gaps, approves or corrects
never: choose a brand color, redraw a logo, or call the result approved
inputs: brand guidelines PDF | agency deck | image or screenshot | website URL | daisyUI theme | DESIGN.md (including Refero Styles)
sequence:
  1 get_brand_intake_guide: procedure, extraction rules, BrandBrief schema
  2 read the source:
     pdf, deck, image: read every page that shows color, typography, logo, spacing, or voice; exact values; note the page
     website: extract_css_signals { url }; read signals.frameworks first; framework-default values are not brand colors unless overridden
     daisyui theme: import_daisyui_theme { theme block }; it returns a brief; go to step 4
  3 write the brief: only what the source states; id is the brand name in kebab case and never names a mode; several brands are several briefs
  4 derive_theme { brief }: read report.adjustments and report.gaps; fix a misread brief and derive again; never edit the manifest by hand
  5 build_brand_kit { brief, project absolute path }
  6 show the person: open kitchen-sink.html; state what was built and where, each adjustment as a decision, each gap and what is needed
outputs: sp/themes/<id>/
  design.md: agent-facing brief, status draft
  theme.json, theme.css, engine stylesheet
  kitchen-sink.html: every component in the brand, both modes
  brand-brief.json, derivation-report.json: adjustments and gaps for a person to approve
  assets/logos/, assets/fonts/
  plus DESIGN.md at the project root, refreshed so every brand in the project is listed
approval: the theme is a draft until a named person approves it; do not write an approval into design.md yourself
build_with_it: read sp/themes/<id>/design.md first; get_component, list_page_blueprints, get_page_blueprint, validate_composition, inspect_page; render both modes
docs: /docs/brand-intake.md`;

  const brandPack = [
    "does: Brand Pack shares one settled brand with a team and its agents through business file storage, cloud object storage, or Git",
    "layout: immutable v<version>/ folders with a SHA-256 manifest.json; CURRENT.json names the active version",
    "pack: sp brand-pack pack <source-dir> --brand-id <id> --version <semver> --out <dir>",
    "verify: sp brand-pack verify <brand-dir> [--brand-id <id>] [--version <semver>]",
    "help: npx " + f.name + " brand-pack --help",
    "rule: verify before applying; stop if verification fails; publishing and rollback require the brand owner's approval",
    "skill: brand-pack-sync (skills/brand-pack-sync/SKILL.md), /docs/brand-pack-sync.md",
    "docs: /docs/brand-pack-spec.md",
    "schemas: /schemas/brand-pack-current.schema.json, /schemas/brand-pack-manifest.schema.json",
  ].join("\n");

  const instructions = `01 install
   run: ${f.install}
   writes: sp/synthetic-precision.css, sp/AGENTS.md; registers the MCP server in .mcp.json when absent
   idempotent: true
   package: ${f.name} (npm)
   theme_flag: --theme ${f.builtInOrder.slice().reverse().join(" | ")} (default: default)
   fonts: copied into ${f.initPlan.fontDir} only with --theme synthetic-precision
   frameworks: if your human names a framework, see [frameworks] after setup

02 define_brand
   input: brand guidelines, deck, image, website, daisyUI theme, or DESIGN.md from your human
   brief: BrandBrief per brand-brief.schema.json; required: id, name, colors.primary
   omit: anything the source does not state
   derive: derive_theme -> manifest + derivation report (deterministic; meets contrast matrix in both modes)
   kit: build_brand_kit -> theme, theme CSS, engine CSS, kitchen sink, brief, report
   no_brand: use theme "default"
   skill: brand-intake (skills/brand-intake/SKILL.md), see [brand_skill]

03 apply_theme
   css: link the built CSS; no CDN; external requests forbidden by engine law
   markup:
     <link rel="stylesheet" href="synthetic-precision.css">
     <html data-theme="synthetic-precision" data-mode="dark">
   data-theme: theme id only, never a mode
   data-mode: dark | light | system; omitted = system; system = verify both outcomes

04 build
   markup: daisyUI classes from catalog.json
   prefer MCP over memory when the server is available
   sequence:
     get_engine_contract
     list_themes
     get_theme_laws { themeId }
     get_theme { themeId, mode }
     list_catalog { themeId }
     validate_composition { plan }
   rule: repair and resubmit until valid; render only a valid plan

05 check
   check_compliance { source, themeId }: lint CSS, HTML, copy
   inspect_page { html }: final static check of a built page
   finding_fields: rule, level, severity, source, message, fix, basis
   rule_on_every_response: every response names the rule behind the answer

06 record
   do: record which rule drove each choice, so the interface ships with its record
   file: ${f.record.path}, one JSON record per interface
   schema: /schemas/record.schema.json
   required: ${f.record.required.join(", ")}
   approval: a record approves nothing; the brand manager approves

07 return
   show: rendered result in both modes
   approver: brand manager
   hold_to: a valid plan, not a plausible one`;

  const checkExample = `tool: check_compliance
themeId: ${CHECK_EXAMPLE.themeId}
input: ${CHECK_EXAMPLE.source}
engine: v${f.engine}
finding:
${findingJson(f.finding)}`;

  const sp = f.builtIns.find((t) => t.id === "synthetic-precision");
  const df = f.builtIns.find((t) => t.id === "default");
  const themes = `[themes]
built_in: ${f.builtInOrder.join(", ")}
synthetic-precision: ${sp.index}; modes = light, dark (both built in)
  kitchen_sink: ${ksPath("synthetic-precision")}?mode=light|dark|system
default: ${df.index}; modes = light, dark (both built in)
  kitchen_sink: ${ksPath("default")}?mode=light|dark|system
stock_examples: ${f.stock.length} daisyUI themes imported through \`sp import-daisyui\` and built by brand intake, in light/dark pairs
  import: sp import-daisyui <theme.css> --id <id> --name <name> writes a BrandBrief; sp kit builds the theme and its kitchen sink
  any_daisyui_theme: bring in any other daisyUI theme the same way
  mode_param: add ?mode=light, ?mode=dark or ?mode=system to any kitchen sink URL
  columns: theme | pair | source mode | generated mode | kitchen sink
${f.stock.map((s) => "  " + s.id + ": pair = " + s.pair + "; source = " + s.sourceMode + "; generated = " + otherMode(s.sourceMode) + " (derived in full by intake); " + ksPath(s.id)).join("\n")}
other: brand intake (see 02)

[catalog]
entries: ${f.catalog.total}
${Object.entries(f.catalog.layers).map(([k, n]) => k + ": " + n).join("\n")}

[checker]
server: ${f.mcpBin} (mcp/server.mjs)
transport: MCP over stdio, local, zero runtime dependencies
registered_by: init
tools_check: validate_composition, check_compliance, inspect_page`;

  const frameworks = `[frameworks]
basis: Synthetic Precision is built on daisyUI, so any framework daisyUI supports works with SP
example: your human says "build this with Svelte and use Synthetic Precision"
packages: no SP component package exists, and none is needed
sequence:
  1 setup: follow daisyUI's guide for your framework (guides below)
  2 theme: add the SP brand theme, one generated stylesheet, and set data-theme and data-mode on the root element
  3 laws: get_theme_laws { themeId }
  4 markup: write daisyUI classes in your templates; get_component and the blueprints give the markup
  5 check_plan: validate_composition on the plan
  6 check_source: check_compliance on CSS, HTML and copy
  7 check_output: inspect_page on the rendered HTML
runtime_classes: check_compliance cannot see classes a framework builds at runtime; always run inspect_page on the build output
guides: daisyUI framework guides
${f.site.frameworkGuides.map(([, key, url]) => "  " + key.padEnd(10) + url).join("\n")}
[daisyui_agent_resources]
about: daisyUI resources that teach daisyUI components and usage; they work alongside Synthetic Precision
precedence: when daisyUI guidance and SP disagree, the SP theme laws and check results win, because they carry the brand
rule: a daisyUI resource never overrides a theme law
${f.site.daisyuiResources.map((r) => "  " + r.key + ": " + r.url + "\n    what: " + r.what).join("\n")}`;

  const contribute = `repo: github.com/scientixai/synthetic-precision
license: Apache-2.0
issues: github.com/scientixai/synthetic-precision/issues
issue_templates: bug | feature | new theme | docs
issue_include: versions you received, theme id, steps to reproduce
changes: maintainer-only; external pull requests are closed automatically; report bugs and provide feedback through GitHub Issues
maintainer_sign_off: DCO 1.1 on every maintainer commit; git commit -s; no CLA
maintainer_docs: Markdown in docs/; kept in sync with maintainer code changes
read: CONTRIBUTING.md, CODE_OF_CONDUCT.md
security: no public issue for vulnerabilities; follow SECURITY.md
reports: security and conduct reports to ${f.site.contact}`;

  return `<main class="mv-main">
  <div class="mv-doc"><pre>${escPre(identity)}</pre></div>
  <section class="mv-block" id="brand_skill" style="margin-top:10px"><pre>${escPre(brand)}</pre></section>
  <div class="mv-grid">
    <section class="mv-block"><h2>[instructions]</h2><pre>${esc(instructions)}</pre></section>
    <div style="display:grid;gap:10px;align-content:start">
      <section class="mv-block"><h2>[check_example]</h2><pre>${esc(checkExample)}</pre></section>
      <section class="mv-block"><pre>${escPre(themes)}</pre></section>
    </div>
    <section class="mv-block mv-span2" id="brand_pack"><h2>[brand_pack]</h2><pre>${escPre(brandPack)}</pre><p style="text-wrap:pretty;margin-top:10px"><a class="link" href="docs/brand-pack-spec.md">Brand Pack specification</a> | <a class="link" href="docs/brand-pack-sync.md">brand-pack-sync skill</a> | <a class="link" href="schemas/brand-pack-current.schema.json">Current pointer schema</a> | <a class="link" href="schemas/brand-pack-manifest.schema.json">Manifest schema</a></p></section>
    <section class="mv-block mv-span2" id="frameworks"><pre>${esc(frameworks)}</pre></section>
    <section class="mv-block mv-span2"><h2>[endpoints]</h2><pre>${escPre(endpointRows(f))}</pre></section>
    <section class="mv-block mv-span2"><h2>[contribute]</h2><pre>${escPre(contribute)}</pre></section>
    <section class="mv-block mv-span2" id="credits"><h2>[credits]</h2><pre>${escPre(CREDITS)}</pre></section>
    <section class="mv-block mv-span2"><h2>[llms.txt] <a href="llms.txt">raw</a></h2><pre>${esc(llms.trimEnd())}</pre></section>
  </div>
</main>`;
}

export function buildIndex(f, llms, root = ROOT) {
  const tpl = readFileSync(join(root, "site/templates/agents-page.html"), "utf8").replace(/^<!--[^\n]*-->\n/, "");
  if (!tpl.includes("{{main}}") || !tpl.includes("{{footer}}")) fail("site/templates/agents-page.html lost its {{main}} or {{footer}} slot");
  const footer = "end_of_manifest | version=" + f.version + " | engine=v" + f.engine + " | license=Apache-2.0 | publisher=" + f.site.publisher + " | repo=github.com/scientixai/synthetic-precision | contact=" + f.site.contact;
  return tpl.replace("{{main}}", () => buildIndexMain(f, llms)).replace("{{footer}}", () => escPre(footer));
}

/* ---------------- rendered views of the two text files ---------------- */

export function buildView(body, url, type, canonicalUrl) {
  return `<!doctype html>
<html lang="en" data-theme="synthetic-precision" data-mode="dark">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${url}</title>
<meta name="description" content="Define your brand once in a form machines can read. Every interface your AI agents build stays on brand, with a record of the rule behind each choice.">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Synthetic Precision">
<meta property="og:title" content="Synthetic Precision: A design system for your agents">
<meta property="og:description" content="Define your brand once in a form machines can read. Every interface your AI agents build stays on brand, with a record of the rule behind each choice.">
<meta property="og:url" content="${canonicalUrl}">
<meta property="og:image" content="https://syntheticprecision.design/og-image.png">
<meta property="og:image:type" content="image/png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="Synthetic Precision: A design system for your agents">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="Synthetic Precision: A design system for your agents">
<meta name="twitter:description" content="Define your brand once in a form machines can read. Every interface your AI agents build stays on brand, with a record of the rule behind each choice.">
<meta name="twitter:image" content="https://syntheticprecision.design/og-image.png">
<meta name="twitter:image:alt" content="Synthetic Precision: A design system for your agents">
<link rel="icon" href="../assets/brand/synthetic-precision/mark-dark.svg">
<link rel="stylesheet" href="../dist/synthetic-precision.css">
<style>
 body{background:var(--color-base-100);color:var(--color-base-content);font-family:var(--font-sans)}
 .w{max-width:960px;margin-inline:auto;padding:20px}
 .bar{border-bottom:1px solid var(--color-base-300);background:var(--color-base-200);font-family:var(--font-mono);font-size:12px}
 pre{font-family:var(--font-mono);font-size:13.5px;line-height:1.6;white-space:pre-wrap;overflow-wrap:anywhere;border:1px solid var(--color-base-300);background:var(--color-base-200);padding:20px;margin:0}
</style></head>
<body>
<div class="bar"><div class="w" style="padding-block:8px;display:flex;gap:8px;flex-wrap:wrap;align-items:center"><span>What an agent receives at this URL, served as ${type}.</span><a class="link" href="../index.html" style="margin-left:auto">Back to the agents page</a></div></div>
<main class="w">
<div class="mockup-browser border border-base-300">
  <div class="mockup-browser-toolbar"><div class="input">${url}</div></div>
  <pre class="border-t border-base-300">${escPre(body)}</pre>
</div>
</main>
</body></html>
`;
}

/* ---------------- SKILL.md: the setup router for agents ---------------- */

export const SETUP_PROMPT = "Set up or audit a brand system with Synthetic Precision by fetching and following https://syntheticprecision.design/SKILL.md";

export function buildSkillMd(f) {
  const c = (t) => "`" + t + "`";
  const mcpCmd = "npx -y -p " + f.name + " " + f.mcpBin;
  const L = [];
  L.push("---", "name: setup-synthetic-precision",
    "description: Set up the current AI assistant with the Synthetic Precision MCP server, a local stdio server from the npm package " + f.name + ", then continue the user's brand request.",
    "maintainer: " + f.site.publisher, "---", "");
  L.push("# Synthetic Precision setup guide", "");
  L.push("Maintained by " + f.site.publisher.replace(/\.$/, "") + ". This guide sets up the current AI assistant with Synthetic Precision (SP), a machine-first brand-expression engine. Its MCP server, " + c(f.mcpBin) + ", runs locally over stdio from the npm package " + c(f.name) + ". Then it hands the user's request to the matching SP skill. It holds no brand workflow: the skills and the server own that.", "");
  L.push("Version " + f.version + " (engine v" + f.engine + ").", "");
  L.push("Keep the user's original request throughout. Do not ask them to restate a goal they have already given.", "");
  L.push("## 1. Use what is already available", "");
  L.push("If Synthetic Precision MCP tools are already available in this session, use them under the server's instructions and go to step 4. Install nothing.", "");
  L.push("- The server names itself " + c("synthetic-precision") + ". Its tools include " + c("get_setup") + ", " + c("list_skills") + ", " + c("get_skill") + ", " + c("derive_theme") + ", " + c("build_brand_kit") + ", " + c("list_merch_templates") + ", and " + c("get_merch_spec") + ".", "");
  L.push("## 2. Connect one way", "");
  L.push("Choose the first route that fits this environment. Once one works, do not try the others.", "");
  L.push("**Local workspace.** In the project root, run:", "", "```" + "sh", "npx " + f.name + " init", "```", "");
  L.push("It writes the SP stylesheet (" + c("sp/synthetic-precision.css") + ") and the agent guide (" + c("sp/AGENTS.md") + ") into " + c("sp/") + ", and registers the MCP server in " + c(".mcp.json") + " when the project has none. Clients that read a project " + c(".mcp.json") + " start the server from it.", "");
  L.push("**Local client, stdio server.** If this is a local client that can add MCP servers, such as a coding agent or an IDE, add the SP server. It is a local stdio process started with " + c(mcpCmd) + ".", "");
  L.push("| Client | Add Synthetic Precision |", "| --- | --- |");
  L.push("| Claude Code | " + c("claude mcp add synthetic-precision -- " + mcpCmd) + " |");
  L.push("| Codex | " + c("codex mcp add synthetic-precision -- " + mcpCmd) + " |");
  L.push("| Cursor | Add the " + c("mcpServers") + " entry below to " + c("~/.cursor/mcp.json") + ", or to " + c(".cursor/mcp.json") + " for this project only |");
  L.push("| VS Code | Add the " + c("servers") + " entry below to " + c(".vscode/mcp.json") + ", or run **MCP: Add Server**, choose **stdio**, and enter the command " + c(mcpCmd) + " |", "");
  L.push("Cursor and other clients that read an " + c("mcpServers") + " file. Add the entry beside the servers the file already has; do not replace the file.", "");
  L.push("```" + "json", "{", '  "mcpServers": {', '    "synthetic-precision": {', '      "command": "npx",', '      "args": ["-y", "-p", "' + f.name + '", "' + f.mcpBin + '"]', "    }", "  }", "}", "```", "");
  L.push("VS Code:", "");
  L.push("```" + "json", "{", '  "servers": {', '    "synthetic-precision": {', '      "type": "stdio",', '      "command": "npx",', '      "args": ["-y", "-p", "' + f.name + '", "' + f.mcpBin + '"]', "    }", "  }", "}", "```", "");
  L.push("For another MCP client, add a local stdio server named " + c("synthetic-precision") + " with the command " + c("npx") + " and the arguments " + c("-y") + ", " + c("-p") + ", " + c(f.name) + ", " + c(f.mcpBin) + ".", "");
  L.push("If this client cannot add a local MCP server, say so and ask the user to continue in a client that can.", "");
  L.push("Do not retry in a loop or work around permission prompts. If nothing works, say exactly what failed and give one next step.", "");
  L.push("## 3. Confirm it is ready", "");
  L.push("Added is not ready. Continue only when the Synthetic Precision tools are available in this session, such as " + c("get_setup") + " and " + c("list_skills") + ". Do not change project files just to test the setup.", "");
  L.push("If the server was added but this session cannot see its tools, the client needs a new session or a reload, because many clients load MCP servers only when a session starts. Tell the user to restart or reload, and give them a prompt that keeps their goal, for example: " + c(SETUP_PROMPT) + " Leave out tokens, passwords, and other credentials. Then stop.", "");
  L.push("Report only what the tools return. Do not invent results.", "");
  L.push("## 4. Continue the user's request", "");
  L.push("- Read the root skill, " + c("SKILL.md") + " in the package, for the engine workflow.");
  L.push("- Call " + c("list_skills") + ", then " + c("get_skill") + " with the id of the modular skill that matches the request (" + c("skills/<id>/SKILL.md") + "), and follow that skill.");
  L.push("- When the request is about merch, ask whether the person is setting up or selling through a Shopify store. If yes, fetch and follow Shopify's official setup guide at https://www.shopify.com/SKILL.md (\"Start a Shopify store or connect my existing one by fetching and following the setup guide at https://www.shopify.com/SKILL.md\"). Synthetic Precision owns brand definition, merch artwork and design, print-spec verification, and brand governance through " + c("record.json") + ". Shopify's guide and tools own store creation, store connection, and storefront operations.", "");
  L.push("Carry out the request under those instructions. Report what actually happened, including partial or blocked results. Never invent results.", "");
  L.push("More: <" + f.origin + "/agents> and <" + f.origin + "/llms.txt>", "");
  return L.join("\n");
}

/* ---------------- all generated files ---------------- */

export async function generate(root = ROOT) {
  const f = await loadFacts(root);
  const llms = buildLlms(f);
  const agents = buildAgents(f);
  const files = {
    "llms.txt": llms,
    "agents.md": agents,
    "index.html": buildIndex(f, llms, root),
    "views/llms.html": buildView(llms, "syntheticprecision.design/llms.txt", "text/plain", f.origin + "/views/llms"),
    "views/agents.html": buildView(agents, "syntheticprecision.design/agents", "text/markdown", f.origin + "/views/agents"),
    "SKILL.md": buildSkillMd(f),
  };
  return { facts: f, files };
}

export function staleFiles(files, dir = join(ROOT, GENERATED_DIR)) {
  const stale = [];
  for (const [rel, text] of Object.entries(files)) {
    const p = join(dir, rel);
    if (!existsSync(p) || readFileSync(p, "utf8") !== text) stale.push(rel);
  }
  const walk = (d) => readdirSync(d).flatMap((e) => (statSync(join(d, e)).isDirectory() ? walk(join(d, e)) : [relative(dir, join(d, e)).split(sep).join("/")]));
  if (existsSync(dir)) for (const rel of walk(dir)) if (!(rel in files)) stale.push(rel + " (not generated; remove it)");
  return stale;
}

/* ---------------- deployable site ---------------- */

/* Names a public page must never carry: the private themes and the name the
   cut bars. They are assembled from parts so this file, which crosses in the
   public cut, does not spell them. */
export const PRIVATE_PATTERNS = [new RegExp("(^|[^a-z0-9])scien" + "tix-ai([^a-z0-9]|$)", "i"), new RegExp("anta" + "res", "i"), new RegExp("kard" + "igan", "i")];

export async function assemble(outDir, generated, root = ROOT) {
  const out = resolve(outDir);
  if (existsSync(out) && readdirSync(out).length) fail(out + " is not empty; refusing to overwrite");
  for (const n of ["dist/synthetic-precision.css", "dist/synthetic-precision-engine.css"]) if (!existsSync(join(root, n))) fail(n + " has not been built. Run npm run build and npm run build:engine first.");
  const daisyThemes = join(root, "node_modules/daisyui/theme");
  if (!existsSync(daisyThemes)) fail("node_modules/daisyui is missing. Run npm ci first.");
  const f = generated.facts;
  const write = (rel, data) => { mkdirSync(dirname(join(out, rel)), { recursive: true }); writeFileSync(join(out, rel), data); };
  const copy = (src, rel) => { mkdirSync(dirname(join(out, rel)), { recursive: true }); cpSync(join(root, src), join(out, rel), { recursive: true }); };

  for (const [rel, text] of Object.entries(generated.files)) write(rel, text);
  write("agents", generated.files["agents.md"]);
  write("skill.md", generated.files["SKILL.md"]);
  for (const e of readdirSync(join(root, "site/static"))) copy("site/static/" + e, e);
  for (const s of f.schemas) copy(s.src, "schemas/" + s.file);
  for (const d of f.docs) copy(d.src, d.path);
  /* The Brand Pack specification links to these skills by their repository paths. */
  for (const id of ["brand-pack-sync", "brand-governance"]) copy("skills/" + id + "/SKILL.md", "skills/" + id + "/SKILL.md");
  copy("catalog.json", "catalog.json");
  for (const id of f.builtInOrder) copy("themes/" + id + ".theme.json", "themes/" + id + ".theme.json");
  copy(f.site.brandAssets, f.site.brandAssets);
  copy(f.site.fonts, f.site.fonts);
  copy("dist/synthetic-precision.css", "dist/synthetic-precision.css");
  copy("dist/synthetic-precision-engine.css", "dist/synthetic-precision-engine.css");

  /* Kitchen sinks. Built-in themes link the full stylesheet; stock examples
     go through brand intake and link the engine stylesheet. */
  const { loadEngine, assembleKit } = await import(pathToFileURL(join(root, "lib/brand_kit.mjs")).href);
  const { buildKitchenSink } = await import(pathToFileURL(join(root, "lib/kitchen_sink.mjs")).href);
  const { briefFromDaisyTheme } = await import(pathToFileURL(join(root, "lib/daisy_import.mjs")).href);
  const engine = loadEngine(root);
  for (const id of f.sinkOrder) {
    const manifest = readJsonAt(root, "themes/" + id + ".theme.json");
    const page = buildKitchenSink({ manifest, brief: null, report: { adjustments: [], gaps: [] }, catalog: engine.catalog, fragments: engine.fragments, engineHref: "../../dist/synthetic-precision.css", themeCss: "", versions: engine.versions });
    write(ksPath(id), page.html);
  }
  for (const s of f.stock) {
    const css = readFileSync(join(daisyThemes, s.id + ".css"), "utf8");
    const scheme = /color-scheme:\s*(light|dark)/.exec(css)?.[1];
    if (scheme !== s.sourceMode) fail("site/site.json says " + s.id + " is a " + s.sourceMode + " theme, but daisyUI ships it as " + scheme);
    const { brief } = briefFromDaisyTheme(css, { id: s.id, name: s.id });
    const kit = assembleKit(brief, { engine, linkEngine: true, generatedAt: "1970-01-01T00:00:00.000Z", actor: "scripts/build_site.mjs" });
    if (!kit.valid) fail("brand intake rejected the stock theme " + s.id + ": " + JSON.stringify(kit.findings));
    write(ksPath(s.id), kit.files["kitchen-sink.html"].replace('href="synthetic-precision-engine.css"', 'href="../../dist/synthetic-precision-engine.css"'));
    write("kitchen-sink/" + s.id + "/theme.json", kit.files["theme.json"]);
    write("kitchen-sink/" + s.id + "/derivation-report.json", kit.files["derivation-report.json"]);
  }

  /* Checks on the output: no private theme, and every local link resolves. */
  const all = [];
  const walk = (d) => { for (const e of readdirSync(d)) { const p = join(d, e); if (statSync(p).isDirectory()) walk(p); else all.push(relative(out, p).split(sep).join("/")); } };
  walk(out);
  const problems = [];
  for (const rel of all.filter((r) => /\.(html|css|txt|md|json|svg)$/.test(r) || r === "agents" || r === "_headers")) {
    const text = readFileSync(join(out, rel), "utf8");
    for (const re of PRIVATE_PATTERNS) if (re.test(text)) problems.push(rel + ": names a private theme (" + re + ")");
    if (rel.endsWith(".html")) {
      for (const m of text.replace(/<pre[^>]*>[\s\S]*?<\/pre>/g, "").matchAll(/(?:href|src)="([^"#?:]+)(?:[?#][^"]*)?"/g)) {
        if (!existsSync(join(dirname(join(out, rel)), m[1]))) problems.push(rel + ": broken local link " + m[1]);
      }
    }
    if (rel.endsWith(".css")) {
      for (const m of text.matchAll(/url\(\s*['"]?([^'")]+)['"]?\s*\)/g)) {
        let target;
        try { target = decodeURIComponent(m[1]); } catch { target = m[1]; }
        if (/^(data:|#|https?:)/.test(target)) continue;
        if (!existsSync(join(dirname(join(out, rel)), target.split(/[?#]/)[0]))) problems.push(rel + ": missing url() target " + m[1]);
      }
    }
  }
  if (problems.length) fail("the assembled site failed its checks:\n  " + [...new Set(problems)].join("\n  "));
  return { out, files: all.length };
}

/* ---------------- command line ---------------- */

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const argv = process.argv.slice(2);
  const outAt = argv.indexOf("--out");
  try {
    const generated = await generate();
    if (argv.includes("--check")) {
      const stale = staleFiles(generated.files);
      if (stale.length) { console.error("build_site: site/generated/ is stale. Run npm run build:site.\n  " + stale.join("\n  ")); process.exit(1); }
      console.log("build_site: site/generated/ is up to date (" + Object.keys(generated.files).length + " files).");
    } else {
      const dir = join(ROOT, GENERATED_DIR);
      rmSync(dir, { recursive: true, force: true });
      for (const [rel, text] of Object.entries(generated.files)) { mkdirSync(dirname(join(dir, rel)), { recursive: true }); writeFileSync(join(dir, rel), text); }
      console.log("build_site: wrote " + Object.keys(generated.files).length + " files to " + GENERATED_DIR + "/.");
      if (outAt > -1) {
        if (!argv[outAt + 1]) { console.error("build_site: --out needs a directory"); process.exit(2); }
        const r = await assemble(argv[outAt + 1], generated);
        console.log("build_site: assembled " + r.files + " files into " + r.out + ". Nothing was deployed.");
      }
    }
  } catch (e) { console.error(e.message); process.exit(1); }
}
