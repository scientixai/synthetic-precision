#!/usr/bin/env node
/* Example Biotech: rebuild sp-output/ and artifacts/kitchen-sink.html from
   source/ with this checkout of Synthetic Precision, then run the real
   checks over every artifact and write the record.

   Run from the repository root, after npm ci and npm run build:engine:
     node examples/example-biotech/build/build.mjs
   The rendered PDFs and merch PNGs are not rebuilt here; see render.mjs.

   Steps:
     1. sp kit:  assembleKit(source/example-biotech.brief.json) -> sp-output/kit/
                 (the kitchen sink goes to artifacts/kitchen-sink.html)
     2. MCP:     validate_theme, inspect_page, check_compliance, check_merch_asset
                 over stdio against mcp/server.mjs
     3. library: export_dtcg, plan_merch_asset, check_portfolio_collision, voice
     4. record:  sp-output/record.json, validated against record.schema.json
   Every timestamp is fixed so a rebuild of unchanged sources is identical. */

import { spawn } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const EX = dirname(dirname(fileURLToPath(import.meta.url)));
const ROOT = dirname(dirname(EX));
const GENERATED_AT = "2026-12-21T12:00:00-06:00";
const lib = (p) => import(join(ROOT, p));
const { assembleKit, loadEngine } = await lib("lib/brand_kit.mjs");
const { exportDtcg, planMerchAsset, loadMerchCatalog, checkPortfolioCollision, lineageFor, checkVoice, contrastRatio, parseColor, teammateManifest } = await lib("lib/brand_runtime.mjs");
const { resolveMode } = await lib("lib/theme_css.mjs");
const { validateInterfaceRecord } = await lib("mcp/validators.gen.mjs");

const J = (p) => JSON.parse(readFileSync(p, "utf8"));
const at = (...p) => join(EX, ...p);
const json = (p, v) => writeFileSync(p, JSON.stringify(v, null, 2) + "\n");
const fail = (msg) => { console.error("example-biotech: " + msg); process.exit(1); };

/* ---- 1. sp kit ---- */
const brief = J(at("source/example-biotech.brief.json"));
const kit = assembleKit(brief, { engine: loadEngine(ROOT), sourceDir: at("source"), generatedAt: GENERATED_AT, actor: "examples/example-biotech/build" });
if (!kit.valid) fail("the brief is not valid: " + JSON.stringify(kit.findings).slice(0, 600));
const KIT = at("sp-output/kit");
rmSync(KIT, { recursive: true, force: true });
for (const [rel, content] of Object.entries(kit.files)) {
  if (rel === "kitchen-sink.html") continue;
  mkdirSync(dirname(join(KIT, rel)), { recursive: true });
  writeFileSync(join(KIT, rel), content);
}
for (const c of kit.copies) { mkdirSync(dirname(join(KIT, c.to)), { recursive: true }); copyFileSync(c.from, join(KIT, c.to)); }
/* The kitchen sink is shown with the other artifacts. Its only relative
   references are the kit's logo copies, so they are pointed back at the kit. */
const sink = kit.files["kitchen-sink.html"].replaceAll('src="assets/logos/', 'src="../sp-output/kit/assets/logos/');
writeFileSync(at("artifacts/kitchen-sink.html"), sink);
console.log("sp kit: " + Object.keys(kit.files).length + " files, " + kit.kitchenSink.componentCount + " components, " + kit.report.summary.adjusted + " contrast adjustment(s), " + kit.report.summary.gaps + " gap(s)");

/* ---- 2. MCP client ---- */
const srv = spawn(process.execPath, [join(ROOT, "mcp/server.mjs")], { cwd: ROOT, stdio: ["pipe", "pipe", "inherit"] });
let buf = "";
const pending = new Map();
let nextId = 1;
srv.stdout.on("data", (d) => {
  buf += d;
  let i;
  while ((i = buf.indexOf("\n")) >= 0) {
    const line = buf.slice(0, i); buf = buf.slice(i + 1);
    if (!line.trim()) continue;
    const msg = JSON.parse(line);
    if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); }
  }
});
const rpc = (method, params) => new Promise((res) => { const id = nextId++; pending.set(id, res); srv.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n"); });
const call = async (name, args) => {
  const r = await rpc("tools/call", { name, arguments: args });
  if (r.error) throw new Error(name + ": " + JSON.stringify(r.error));
  const t = r.result?.content?.[0]?.text;
  return t ? JSON.parse(t) : r.result;
};
await rpc("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "example-biotech", version: "1" } });
srv.stdin.write(JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }) + "\n");

const manifest = J(join(KIT, "theme.json"));
const generated = { themeVersion: manifest.themeVersion, daisyuiVersion: manifest.daisyuiVersion, modes: { dark: resolveMode(manifest, "dark"), light: resolveMode(manifest, "light") }, typography: manifest.typography, spacing: manifest.spacing, radius: manifest.radius, elevation: manifest.elevation, motion: manifest.motion, motifs: manifest.motifs, assets: manifest.assets };
const pkg = J(join(ROOT, "package.json"));
const out = { spPackage: pkg.version, mcpTools: (await rpc("tools/list", {})).result.tools.length };
out.validateTheme = await call("validate_theme", { manifest });

const pages = { website: "artifacts/website/index.html", flyer: "artifacts/print/example-biotech-flyer.html", brochure: "artifacts/print/example-biotech-brochure.html", "business-card": "artifacts/print/example-biotech-business-card.html" };
const voiceOpts = { bannedWords: brief.voice.bannedWords, bannedCharacters: brief.voice.bannedCharacters };
const EMOJI = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{1F000}-\u{1F2FF}]/u;
const textOf = (html) => html.replace(/<style[\s\S]*?<\/style>/gi, " ").replace(/<[^>]+>/g, " ").replace(/&[a-z]+;/g, " ").replace(/\s+/g, " ");
out.inspect = {}; out.compliance = {}; out.voice = {};
out.compliance["artifacts/shared/eb-layout.css"] = await call("check_compliance", { source: readFileSync(at("artifacts/shared/eb-layout.css"), "utf8"), themeId: "default" });
for (const [id, rel] of Object.entries(pages)) {
  const html = readFileSync(at(rel), "utf8");
  out.inspect[id] = await call("inspect_page", { html, bannedWords: brief.voice.bannedWords });
  out.compliance[id] = await call("check_compliance", { source: html, themeId: "default" });
  const txt = textOf(html);
  out.voice[id] = { findings: checkVoice(txt, voiceOpts), emoji: EMOJI.test(txt), emDash: txt.includes("\u2014"), enDash: txt.includes("\u2013") };
}
out.inspect["kitchen-sink"] = await call("inspect_page", { html: sink });

/* ---- 3. library: tokens, contrast, portfolio, merch ---- */
const dtcg = exportDtcg({ themeId: manifest.name, manifest, generated, mode: "both" });
json(at("sp-output/tokens.dtcg.json"), dtcg);
out.dtcg = { format: dtcg.format, totalRoleTokens: dtcg.totalRoleTokens, light: dtcg.modes.light.roleCount, dark: dtcg.modes.dark.roleCount };
const pairs = [["text-primary", "background"], ["text-body", "background"], ["text-muted", "background"], ["primary-foreground", "primary"], ["secondary-ink", "background"], ["text-accent", "background"]];
out.contrast = ["light", "dark"].flatMap((m) => pairs.map(([fg, bg]) => { const s = generated.modes[m].semantic; const r = Math.round(contrastRatio(parseColor(s[fg]), parseColor(s[bg])) * 100) / 100; return { mode: m, fg, bg, fgHex: s[fg], bgHex: s[bg], ratio: r, aa: r >= 4.5 }; }));
const shipped = J(join(ROOT, "mcp/theme.gen.json")).themes;
out.portfolio = checkPortfolioCollision({ themes: { "example-biotech": generated, ...Object.fromEntries(["default", "synthetic-precision"].filter((id) => shipped[id]).map((id) => [id, shipped[id]])) } });

const cat = loadMerchCatalog(ROOT);
const merch = [
  { file: "artifacts/merch/example-biotech-tee-front-4500x5400.png", templateId: "amazon-merch-4500x5400", product: "classic-t-shirt", side: "front", substrate: "#0B1F3A", substrateName: "Ink navy tee", tagline: "Precision RNA therapeutics. Boston, MA" },
  { file: "artifacts/merch/example-biotech-tote-2925x2925.png", templateId: "amazon-merch-2925x2925", product: "tote-bag", substrate: "#E8DCC4", substrateName: "Natural canvas tote", tagline: "EXB-104 EXB-218 EXB-305 examplebiotech.com" },
  { file: "artifacts/merch/example-biotech-tumbler-3000x1400.png", templateId: "amazon-merch-3000x1400", product: "tumbler", substrate: "#FFFFFF", substrateName: "White tumbler", tagline: "Precision RNA therapeutics" },
];
out.merch = [];
for (const m of merch) {
  const plan = planMerchAsset(cat, { theme: generated, themeId: manifest.name, templateId: m.templateId, substrate: m.substrate, product: m.product, side: m.side });
  const check = await call("check_merch_asset", { templateId: m.templateId, file: at(m.file), substrate: m.substrate, tagline: m.tagline, bannedWords: brief.voice.bannedWords, bannedCharacters: brief.voice.bannedCharacters });
  if (check.file) check.file = relative(EX, check.file);
  out.merch.push({ ...m, plan: { selected: plan.selected, recommended: plan.recommended, candidates: plan.candidates, safeBox: plan.placement.safeBox, collar: plan.placement.collar, minimums: plan.minimums, findings: plan.findings }, check });
}
json(at("sp-output/merch-receipts.json"), out.merch);
srv.kill();
json(at("sp-output/runtime-report.json"), out);

/* ---- 4. record ---- */
const sev = (s) => (s === "warn" ? "warning" : s === "error" ? "error" : "info");
const rule = (id, statement, origin, level, source) => ({ id, statement, origin, ...(level ? { level } : {}), ...(source ? { source } : {}) });
const choices = [
  { id: "one-primary-action", target: { file: pages.website, selector: ".hero .btn-primary", description: "The hero call to action" }, choice: "btn btn-primary on Request the EXB-104 data summary; Explore the pipeline is btn-outline, section and card actions are ghost or secondary", rules: [rule("one-primary-action", "Each page has exactly one primary action. Section actions are secondary and repeated card actions are link-style.", "brand-owner", null, "S1 p.2 Controls")], reason: "Requesting the data summary is the one action the page exists for." },
  { id: "control-height", target: { file: pages.website, selector: ".btn, .input", description: "Every standard button and input across the web and print artifacts" }, choice: "Default daisyUI sizes on the engine's --size-field override, no height overrides", rules: [rule("control-height", "A standard button and a standard input field share one height: 34px on desktop and 44px on mobile.", "engine", "law", "check_compliance")], reason: "The engine stylesheet pins --size-field to 3.4px and 4.4px, so leaving sizes alone keeps fields and buttons matched." },
  { id: "highlight-card", target: { file: pages.website, selector: ".ebcard.accent-edge", description: "Clinical trial readiness callout, flyer study design card, brochure platform card" }, choice: "4px left accent edge with square left corners, no corner bracket marks", rules: [rule("highlight-card-no-corner-brackets", "A highlighted card, one with an accent edge such as a colored left border, never also gets corner bracket marks.", "brand-owner", "law", "S1 p.2 Do and do not"), rule("accent-edge-square-corners", "The side that carries a bold highlight border has square corners so the line stays straight.", "brand-owner", null, "S1 p.2 Do and do not")], reason: "The accent edge already marks the card; brackets would compete and a curled corner would bend the line." },
  { id: "no-eyebrow-bar", target: { file: pages.website, selector: "h1, h2, .lab", description: "Every headline and section label" }, choice: "Section labels are plain mono text above headlines; no decorative dash, bar, or rule above any headline", rules: [rule("no-eyebrow-bar", "No short accent dash or eyebrow bar above a headline.", "brand-owner", null, "S1 p.2 Do and do not")], reason: "The brand owner treats the eyebrow bar as a generic AI design tell." },
  { id: "card-radius", target: { file: "artifacts/shared/eb-layout.css", selector: ".ebcard, .panel", description: "Cards and panels" }, choice: "border-radius: var(--radius-box) (4px); hover changes the fill to --surface-container-high with no lift or shadow", rules: [rule("theme-radius-role", "A radius uses the token of the element's role.", "theme", "derived", "check_compliance"), rule("card-hover-subtle", "Card hover is a quiet tint with no lift.", "brand-owner", null, "S1 p.2 Do and do not")], reason: "A card has the box role, so it uses the box radius token, which the brief sets to 4px." },
  { id: "tokens-only-color", target: { file: "artifacts/shared/eb-layout.css", selector: "*", description: "Every color in the website, flyer, brochure, and business card" }, choice: "Colors read Synthetic Precision variables only (--background, --text-*, --primary, --secondary-ink, --border-color); dark surfaces come from data-mode=\"dark\" subtrees", rules: [rule("tokens-only-color", "Color comes from theme tokens, never literals.", "engine", "law", "inspect_page")], reason: "One token set drives every surface, so a brand change regenerates every artifact." },
  { id: "type-roles", target: { file: "artifacts/shared/eb-layout.css", selector: ".d, .mono", description: "Headlines and data" }, choice: "Headlines use --font-display (Instrument Sans 600), body --font-sans (IBM Plex Sans), codes and figures --font-mono (IBM Plex Mono)", rules: [rule("brand-type-roles", "Headlines are set in Instrument Sans; body in IBM Plex Sans; data and program codes in IBM Plex Mono.", "brand-owner", null, "S1 p.2")], reason: "The source assigns each typeface a role." },
  { id: "primary-color", target: { file: pages.website, selector: ".btn-primary", description: "Primary actions" }, choice: "Signal cobalt #1E40AF on light, cobalt light #7DA2FF on navy, both through --color-primary", rules: [rule("primary-action-color", "Signal cobalt is the only color used for primary actions.", "brand-owner", null, "S1 p.1")], reason: "The source reserves cobalt for primary actions; terracotta stays a highlight and secondary color." },
];
const checks = [{ tool: "validate_theme", result: out.validateTheme.valid ? "pass" : "fail", findings: (out.validateTheme.findings ?? []).map((f) => ({ rule: f.ruleCode, severity: sev(f.severity), message: f.message, status: "open" })) }];
for (const [k, v] of Object.entries(out.compliance)) checks.push({ tool: "check_compliance", result: v.compliant ? "pass" : "fail", findings: (v.findings ?? []).map((f) => ({ rule: f.rule ?? f.ruleCode, ...(f.level ? { level: f.level } : {}), severity: sev(f.severity), message: k + ": " + (f.message ?? ""), status: "open" })) });
for (const [k, v] of Object.entries(out.inspect)) checks.push({ tool: "inspect_page", mode: "light", result: v.done ? "pass" : "fail", findings: (v.findings ?? []).map((f) => ({ rule: f.rule, severity: sev(f.severity), message: k + ": " + f.message, status: "open" })) });
const nc = new Map();
for (const v of Object.values(out.compliance)) for (const n of v.notChecked ?? []) if (!nc.has(n.id)) nc.set(n.id, { id: n.id, what: n.what, why: n.why });
nc.set("theme-law-served", { id: "theme-law-served", what: "check_compliance theme law for example-biotech", why: "check_compliance applies theme law only to served themes. example-biotech is a brand-intake kit, not served by this server, so engine law plus the default theme's law were applied; role-bound radii were also checked by hand against theme.json." });
nc.set("print-color-accuracy", { id: "print-color-accuracy", what: "CMYK and Pantone output of the PDFs and merch", why: "Screen color does not predict ink on paper or garments; a physical proof does. CMYK and PMS values in the brand PDF are reference values." });
nc.set("artwork-rights", { id: "artwork-rights", what: "Rights to the mark and fonts", why: "Whether the art and any marks in it are licensed is a human check. The artifacts name OFL families (Instrument Sans, IBM Plex) installed on the rendering machine; no font file is bundled." });
nc.set("rendered-review", { id: "rendered-review", what: "The rendered artifacts", why: "Static checks read source only, so every rendered PNG and PDF page needs a visual review by a person." });
const tm = teammateManifest(ROOT);
const record = {
  $schema: "https://syntheticprecision.design/schemas/record.schema.json",
  recordVersion: 1,
  interface: { id: "example-biotech-showcase", title: "Example Biotech brand showcase: website, flyer, brochure, business card, and merch from one BrandBrief", files: [...Object.values(pages), "artifacts/shared/eb-layout.css", "artifacts/kitchen-sink.html", ...merch.map((m) => m.file)] },
  theme: { id: manifest.name, themeVersion: manifest.themeVersion, modes: ["light", "dark"] },
  versions: { package: pkg.version, engine: out.validateTheme.versions.engine, catalog: out.validateTheme.versions.catalog, daisyui: out.validateTheme.versions.daisyui },
  recordedBy: { kind: "agent", name: "Synthetic Precision brand teammate (examples/example-biotech/build/build.mjs)" },
  choices, checks, notChecked: [...nc.values()],
  lineage: { ...lineageFor({ themeId: manifest.name, theme: manifest, skill: { id: "brand-identity", version: "1.1.0" }, locale: "en-US", lifecycleMode: "demonstration", audience: "hcp" }), disclaimer: "Example Biotech is fictional. Programs and data are illustrative. A record approves nothing; it gives a human proof to approve." },
  humanReviewChecklist: tm.decisionReceipts.humanReviewChecklist.map((h) => ({ id: h.id, result: "pending" })),
};
if (!validateInterfaceRecord(record)) fail("record.json does not satisfy record.schema.json: " + JSON.stringify(validateInterfaceRecord.errors).slice(0, 800));
json(at("sp-output/record.json"), record);

/* ---- summary; any failed check fails the build ---- */
const problems = [];
if (!out.validateTheme.valid) problems.push("validate_theme failed");
for (const [k, v] of Object.entries(out.inspect)) if (!v.done) problems.push("inspect_page " + k + ": score " + v.score);
for (const [k, v] of Object.entries(out.compliance)) if (!v.compliant || v.errors || v.warnings) problems.push("check_compliance " + k + ": " + v.errors + " error(s), " + v.warnings + " warning(s)");
for (const [k, v] of Object.entries(out.voice)) if (v.findings.length || v.emoji || v.emDash || v.enDash) problems.push("voice " + k);
for (const c of out.contrast) if (!c.aa) problems.push("contrast " + c.mode + " " + c.fg + " on " + c.bg + " " + c.ratio + ":1");
if (out.portfolio.collisions.length) problems.push(out.portfolio.collisions.length + " portfolio collision(s)");
for (const m of out.merch) if (!m.check.passed || m.check.findings?.length) problems.push("check_merch_asset " + m.file + ": " + JSON.stringify(m.check.findings));
console.log("validate_theme " + (out.validateTheme.valid ? "pass" : "fail") + "; DTCG " + out.dtcg.totalRoleTokens + " role tokens; inspect_page " + Object.entries(out.inspect).map(([k, v]) => k + " " + v.score).join(", ") + "; merch " + out.merch.map((m) => (m.check.passed ? "pass" : "fail")).join("/") + "; record valid");
if (problems.length) fail(problems.length + " problem(s):\n  " + problems.join("\n  "));
console.log("example-biotech: every check passed.");
