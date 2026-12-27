#!/usr/bin/env node
/* Task 5.2 MCP server suite (properties P9, P10 static half, P11 over stdio).
   Spawns `node mcp/server.mjs`, drives the MCP protocol (initialize,
   tools/list, tools/call), and asserts the reworked surface:
     - get_brand_laws is gone; every new tool is listed
     - versions envelope: theme null on get_engine_contract, populated on get_theme
     - get_theme with mode system returns BOTH dark and light
     - validate_composition round trip (good plan valid; unknown component invalid)
     - validate_theme rejects "acme-dark" (R8) and #8fd8e0 as light text-accent
     - check_compliance flags the Known_Bad_Shadow and all four black-shadow forms
       on a flat theme, and distinguishes a declared radius token from a literal
       radius that breaks a role
     - per-theme suites in scripts/theme-tests/<id>.mjs for served themes
     - static import scan: only node:* plus ./composition_core.mjs,
       ./validators.gen.mjs, and ./compliance_core.mjs (the server never
       imports from node_modules; the empty-node_modules smoke start itself
       is covered in CI, not here)
   Run: npm run test:mcp */

import { spawn, execFileSync } from "node:child_process";
import { readFileSync, readdirSync, mkdtempSync, existsSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const readJson = (rel) => JSON.parse(readFileSync(join(ROOT, rel), "utf8"));

const catalog = readJson("catalog.json");
const themeGen = readJson("mcp/theme.gen.json");
const defaultManifest = readJson("themes/default.theme.json");
const ENGINE_VERSION = catalog.engineVersion;

/* ---------------- stdio JSON-RPC driver ---------------- */

const child = spawn(process.execPath, [join(ROOT, "mcp/server.mjs")], {
  cwd: ROOT,
  stdio: ["pipe", "pipe", "inherit"],
});

const pending = new Map();
let buffer = "";
let parts = [];
child.stdout.setEncoding("utf8");
child.stdout.on("data", (chunk) => {
  /* A reply can run to many megabytes; join it once, when its line ends. */
  parts.push(chunk);
  if (!chunk.includes("\n")) return;
  buffer = parts.join("");
  let nl;
  while ((nl = buffer.indexOf("\n")) !== -1) {
    const line = buffer.slice(0, nl).trim();
    buffer = buffer.slice(nl + 1);
    if (!line) continue;
    let msg;
    try { msg = JSON.parse(line); } catch { continue; }
    const waiter = pending.get(msg.id);
    if (waiter) { pending.delete(msg.id); waiter(msg); }
  }
  parts = [buffer];
});

let nextId = 0;
function rpc(method, params) {
  const id = ++nextId;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { pending.delete(id); reject(new Error(`timeout waiting for ${method} (id ${id})`)); }, 10000);
    pending.set(id, (msg) => { clearTimeout(timer); resolve(msg); });
    child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n");
  });
}

async function callTool(name, args) {
  const msg = await rpc("tools/call", { name, arguments: args ?? {} });
  if (msg.error) throw new Error(`tools/call ${name} returned protocol error: ${msg.error.message}`);
  const text = msg.result?.content?.[0]?.text ?? "";
  return { isError: msg.result?.isError === true, payload: JSON.parse(text) };
}

/* ---------------- assertions ---------------- */

const cases = [];
const check = (label, pass, detail) => {
  cases.push({ label, pass, detail });
  console.log(`${pass ? "PASS" : "FAIL"}  ${label}${pass || detail === undefined ? "" : `  [${detail}]`}`);
};

/* Known-good plan mirroring scripts/test_composition_core.mjs good():
   catalog.json Button + LabeledField with structural slots. */
const goodPlan = () => ({
  expectedVersions: {
    engineVersion: ENGINE_VERSION,
    catalogVersion: catalog.catalogVersion,
    daisyuiVersion: catalog.daisyuiVersion,
    themeVersion: themeGen.themes["default"].themeVersion,
  },
  themeId: "default",
  mode: "dark",
  components: [
    { id: "urn:synthetic-precision:component:Button", version: 1 },
    { id: "urn:synthetic-precision:component:LabeledField", version: 1 },
  ],
  recipes: ["urn:synthetic-precision:component:LabeledField"],
  tree: {
    component: "urn:synthetic-precision:component:LabeledField",
    nodeId: "field-1",
    slots: {
      "label-text": { text: "Site identifier" },
      "control": { node: { component: "urn:synthetic-precision:component:Button", nodeId: "btn-1", props: { class: "btn btn-primary" }, slots: { label: { text: "Request a Briefing" } } } },
    },
  },
});

const clone = (v) => JSON.parse(JSON.stringify(v));

async function main() {
  /* protocol handshake */
  const init = await rpc("initialize", { protocolVersion: "2025-06-18", capabilities: {} });
  check("initialize answers with serverInfo", init.result?.serverInfo?.name === "synthetic-precision");
  child.stdin.write(JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }) + "\n");

  /* tools/list surface */
  const list = await rpc("tools/list", {});
  const names = (list.result?.tools ?? []).map((t) => t.name);
  check("get_brand_laws is absent from tools/list", !names.includes("get_brand_laws"), names.join(","));
  const required = [
    "get_engine_contract", "get_theme_laws", "get_theme", "list_themes",
    "get_theme_schema", "validate_theme", "validate_composition", "list_catalog",
    "get_principles", "get_writing", "get_setup", "check_compliance",
  ];
  for (const n of required) check(`tool listed: ${n}`, names.includes(n));

  /* versions envelope */
  const engine = await callTool("get_engine_contract");
  check("get_engine_contract: envelope with theme null",
    !engine.isError
    && engine.payload.versions?.engine === ENGINE_VERSION
    && engine.payload.versions?.catalog === catalog.catalogVersion
    && engine.payload.versions?.daisyui === catalog.daisyuiVersion
    && engine.payload.versions?.theme === null,
    JSON.stringify(engine.payload.versions));
  check("get_engine_contract carries the role registry and contrast thresholds",
    Array.isArray(engine.payload.requiredThemeRoles?.semantic)
    && engine.payload.requiredThemeRoles.semantic.includes("text-accent")
    && engine.payload.contrast?.thresholds?.text === 4.5
    && engine.payload.contrast?.thresholds?.ui === 3);

  const themeDark = await callTool("get_theme", { themeId: "default", mode: "dark" });
  check("get_theme: envelope theme populated",
    !themeDark.isError
    && themeDark.payload.versions?.theme?.id === "default"
    && themeDark.payload.versions?.theme?.themeVersion === themeGen.themes["default"].themeVersion,
    JSON.stringify(themeDark.payload.versions));
  check("get_theme mode dark returns only dark",
    themeDark.payload.modes?.dark !== undefined && themeDark.payload.modes?.light === undefined);

  const themeSystem = await callTool("get_theme", { themeId: "default", mode: "system" });
  check("get_theme mode system returns both dark and light",
    themeSystem.payload.modes?.dark !== undefined && themeSystem.payload.modes?.light !== undefined);
  const themeOmitted = await callTool("get_theme", { themeId: "default" });
  check("get_theme with mode omitted returns both dark and light",
    themeOmitted.payload.modes?.dark !== undefined && themeOmitted.payload.modes?.light !== undefined);

  /* composition round trip */
  const goodResult = await callTool("validate_composition", { plan: goodPlan() });
  check("validate_composition: known-good plan is valid with zero findings",
    goodResult.payload.valid === true && goodResult.payload.findings?.length === 0
    && goodResult.payload.versions?.theme?.id === "default",
    JSON.stringify(goodResult.payload.findings ?? []).slice(0, 300));

  const badPlan = goodPlan();
  badPlan.components[0].id = "urn:synthetic-precision:component:Ghost";
  badPlan.tree.slots.control.node.component = "urn:synthetic-precision:component:Ghost";
  const badResult = await callTool("validate_composition", { plan: badPlan });
  check("validate_composition: unknown component id is invalid with unknown-component",
    badResult.payload.valid === false
    && (badResult.payload.findings ?? []).some((f) => f.ruleCode === "unknown-component"),
    JSON.stringify(badResult.payload.findings ?? []).slice(0, 300));

  /* validate_theme: R8 naming */
  const renamed = clone(defaultManifest);
  renamed.name = "acme-dark";
  const r8 = await callTool("validate_theme", { manifest: renamed });
  check("validate_theme rejects a manifest named acme-dark (R8)",
    r8.payload.valid === false
    && (r8.payload.findings ?? []).some((f) => f.ruleCode === "r8-flattened-identifier" && f.pointer === "/name"),
    JSON.stringify(r8.payload.findings ?? []).slice(0, 300));
  check("validate_theme findings are machine-addressable",
    (r8.payload.findings ?? []).every((f) => typeof f.ruleCode === "string" && typeof f.severity === "string" && typeof f.pointer === "string" && typeof f.repair === "string"));

  /* validate_theme: contrast (a pale cyan, about 1.6:1 on white, as a light text role) */
  const badContrast = clone(defaultManifest);
  badContrast.modes.light.semantic["text-accent"] = "#8fd8e0";
  const contrast = await callTool("validate_theme", { manifest: badContrast });
  check("validate_theme rejects #8fd8e0 as light text-accent (contrast)",
    contrast.payload.valid === false
    && (contrast.payload.findings ?? []).some((f) => f.ruleCode === "contrast-threshold" && f.pointer === "/modes/light/semantic/text-accent"),
    JSON.stringify(contrast.payload.findings ?? []).slice(0, 300));

  /* a clean manifest still validates */
  const cleanTheme = await callTool("validate_theme", { manifest: clone(defaultManifest) });
  check("validate_theme accepts the shipping default manifest",
    cleanTheme.payload.valid === true && cleanTheme.payload.findings?.length === 0,
    JSON.stringify(cleanTheme.payload.findings ?? []).slice(0, 300));

  /* compliance linter: the regression string and all four black-shadow forms,
     against the built-in synthetic-precision theme, which is flat (law: no shadow) */
  const shadowForms = [
    ["Known_Bad_Shadow regression", "box-shadow: 0 4px 8px #000;"],
    ["#000000 form", "box-shadow: 0 4px 8px #000000;"],
    ["rgb form", "box-shadow: 0 4px 8px rgb(0, 0, 0);"],
    ["rgba form", "box-shadow: 0 4px 8px rgba(0, 0, 0, 0.4);"],
    ["named black form", "box-shadow: 0 4px 8px black;"],
  ];
  for (const [label, css] of shadowForms) {
    const res = await callTool("check_compliance", { source: `.card { ${css} }`, themeId: "synthetic-precision" });
    check(`check_compliance flags a black shadow on a flat theme: ${label}`,
      (res.payload.findings ?? []).some((f) => f.rule === "theme-flat-no-shadow" && f.level === "law"),
      JSON.stringify(res.payload.findings ?? []).slice(0, 200));
  }
  const declaredRadius = await callTool("check_compliance", {
    source: '<div style="border-radius:var(--radius-lg)"></div>',
  });
  check("check_compliance accepts a declared radius token without a trailing semicolon",
    !(declaredRadius.payload.findings ?? []).some((f) => /radius/.test(f.rule)),
    JSON.stringify(declaredRadius.payload.findings ?? []).slice(0, 200));
  const literalRadius = await callTool("check_compliance", {
    source: '<div class="card" style="border-radius:13px"></div>',
  });
  check("check_compliance flags a literal radius that breaks the default theme's box role",
    (literalRadius.payload.findings ?? []).some((f) => f.rule === "theme-radius-role"),
    JSON.stringify(literalRadius.payload.findings ?? []).slice(0, 200));
  const themedLint = await callTool("check_compliance", { source: "clean prose with no violations" });
  check("check_compliance: envelope theme defaults to the built-in default theme",
    themedLint.payload.versions?.theme?.id === "default"
    && themedLint.payload.compliant === true);
  const engineOnly = await callTool("check_compliance", { source: "@import url('https://cdn.jsdelivr.net/x.css');", themeId: "unknown-theme" });
  check("check_compliance: engine law runs unconditionally for an unregistered theme",
    (engineOnly.payload.findings ?? []).some((f) => f.rule === "no-cdn")
    && engineOnly.payload.scope?.themeLaw?.includes("no theme law"));

  /* theme law for every served theme: authored (a themes/<id>.law.json file) or derived from the theme's own data */
  const knownGaps = readJson("mcp/known_gaps.json");
  const gapIds = new Set(knownGaps.gaps.map((g) => g.id));
  const explained = (list) => Array.isArray(list) && list.every((n) => gapIds.has(n.id) && n.what && n.why);
  const served = await callTool("list_themes", {});
  const servedIds = (served.payload.themes ?? []).map((t) => t.id);
  check("list_themes names every served theme with its law source and active rule count",
    ["synthetic-precision", "default"].every((id) => servedIds.includes(id))
    && served.payload.themes.every((t) => ["authored", "derived"].includes(t.lawSource) && t.complianceRuleCount > 0)
    && served.payload.themes.every((t) => (t.lawSource === "authored") === (existsSync(join(ROOT, "themes", t.id + ".law.json")) && JSON.parse(readFileSync(join(ROOT, "themes", t.id + ".law.json"), "utf8")).extends !== "derived"))
    && served.payload.themes.find((t) => t.id === "default").lawSource === "derived"
    && served.payload.themes.find((t) => t.id === "synthetic-precision").lawSource === "derived",
    JSON.stringify(served.payload.themes));
  const writing = await callTool("get_writing", {});
  check("get_writing: the built-in default theme declares no writing guidelines and says so",
    writing.payload.themeId === "default" && writing.payload.writing === null && typeof writing.payload.note === "string"
    && writing.payload.versions?.theme?.id === "default");
  const setup = await callTool("get_setup", {});
  check("get_setup: engine scope, no theme in the envelope, markup examples use the default theme",
    setup.payload.versions?.theme === null && JSON.stringify(setup.payload.setup).includes('data-theme=\\"default\\"'));
  const s = setup.payload.setup ?? {};
  check("get_setup: install is npx synthetic-precision init, the built-in themes are default and synthetic-precision, fonts come only with --theme synthetic-precision, and the record lives at sp/records/<id>.record.json",
    String(s.install).startsWith("npx synthetic-precision init")
    && JSON.stringify(s.themes?.builtIn) === JSON.stringify(["default", "synthetic-precision"])
    && /only with --theme synthetic-precision/.test(String(s.fonts)) && String(s.fonts).includes("sp/fonts/")
    && String(s.record).includes("sp/records/<id>.record.json") && String(s.record).includes("record.schema.json"),
    JSON.stringify(s));

  const spLaws = await callTool("get_theme_laws", { themeId: "synthetic-precision" });
  const spType = spLaws.payload.brand?.typography?.byRole ?? {};
  const spRules = Object.fromEntries((spLaws.payload.complianceRules ?? []).map((r) => [r.id, r]));
  check("get_theme_laws synthetic-precision: derived law, envelope names the theme",
    spLaws.payload.lawSource === "derived" && spLaws.payload.versions?.theme?.id === "synthetic-precision" && spLaws.payload.laws?.length >= 5
    && JSON.stringify(spLaws.payload.brand.modes) === '["dark","light"]' && spLaws.payload.writing === undefined);
  check("get_theme_laws synthetic-precision: Sansation 700 for display and headline, Michroma 400 wordmark, Titillium Web body, JetBrains Mono mono",
    ["display-lg", "headline-md", "headline-sm"].every((r) => spType[r]?.family === "Sansation" && spType[r]?.weight === 700)
    && spType["wordmark-sm"]?.family === "Michroma" && spType["wordmark-sm"]?.weight === 400
    && ["body-md", "body-sm"].every((r) => spType[r]?.family === "Titillium Web")
    && ["mono-label", "mono-code"].every((r) => spType[r]?.family === "JetBrains Mono"),
    JSON.stringify(spType).slice(0, 400));
  const spRoles = spLaws.payload.brand?.radius?.roles ?? {};
  check("get_theme_laws synthetic-precision: radius bound to role: box, field, selector 0px on daisyUI tokens, mark 4px and specimen 12px on SP tokens",
    ["box", "field", "selector"].every((r) => spRoles[r]?.token === "--radius-" + r && spRoles[r]?.value === "0px")
    && spRoles.mark?.token === "--sp-radius-mark" && spRoles.mark?.value === "4px"
    && spRoles.specimen?.token === "--sp-radius-specimen" && spRoles.specimen?.value === "12px"
    && spLaws.payload.brand?.elevation?.model === "flat",
    JSON.stringify(spRoles));
  const spTokens = readFileSync(join(ROOT, "tokens/synthetic-precision.css"), "utf8");
  check("synthetic-precision: the tokens file declares the same mark and specimen radii as the manifest",
    new RegExp("--sp-radius-mark:\\s*" + spRoles.mark?.value + ";").test(spTokens) && new RegExp("--sp-radius-specimen:\\s*" + spRoles.specimen?.value + ";").test(spTokens));
  check("get_theme_laws synthetic-precision: levels: declared typeface, role radius, and flat elevation are law; raw token use and palette hex are derived; the text-role rule is off",
    spRules["theme-font-family"]?.level === "law" && spRules["theme-radius-role"]?.level === "law" && spRules["theme-flat-no-shadow"]?.level === "law"
    && spRules["theme-radius-token"]?.level === "derived" && spRules["theme-raw-palette-hex"]?.level === "derived"
    && spRules["theme-daisy-role-as-text"]?.level === "off" && spRules["theme-daisy-role-as-text"]?.enableAs === "hint"
    && Object.values(spRules).every((r) => r.levelFrom === "default" && r.basis && r.fix),
    JSON.stringify(Object.values(spRules).map((r) => [r.id, r.level, r.levelFrom])));
  const spNc = new Set((spLaws.payload.notChecked ?? []).map((n) => n.id + (n.rule ? "/" + n.rule : "")));
  check("get_theme_laws synthetic-precision: notChecked lists the off text-role rule, the missing contrast record, the unrecorded modes, the fixed size, and voice",
    explained(spLaws.payload.notChecked)
    && ["rule-off/theme-daisy-role-as-text", "contrast-provenance-missing", "single-scheme-derived-mode", "size-fixed", "voice-not-declared", "static-source-only"].every((x) => spNc.has(x))
    && !spNc.has("typeface-not-declared"),
    [...spNc].join(","));

  const dfLaws = await callTool("get_theme_laws", { themeId: "default" });
  const dfPairs = dfLaws.payload.brand?.contrast?.pairs ?? [];
  const dfPair = (name) => dfPairs.find((p) => p.pair === name);
  check("get_theme_laws default: daisyUI 5.7.16, role radii 0.5rem box and selector and 0.25rem field, shadow depth 1, no prescribed typeface",
    dfLaws.payload.lawSource === "derived" && dfLaws.payload.brand?.daisyuiVersion === "5.7.16"
    && dfLaws.payload.brand.radius.roles.box?.value === "0.5rem" && dfLaws.payload.brand.radius.roles.field?.value === "0.25rem" && dfLaws.payload.brand.radius.roles.selector?.value === "0.5rem"
    && dfLaws.payload.brand.radius.roles.box?.source === "manifest radiusRoles"
    && dfLaws.payload.brand.elevation.model === "shadow"
    && dfLaws.payload.laws.some((l) => l.includes("No typeface is prescribed"))
    && !dfLaws.payload.complianceRules.some((r) => r.id === "theme-font-family"),
    JSON.stringify(dfLaws.payload.brand?.radius));
  check("get_theme_laws default: the measured contrast of the tight pairs (primary on base-100 3.40 dark, text-secondary 4.52 light and 4.50 dark)",
    dfPair("d.primary on d.base-100")?.dark === 3.4 && dfPair("s.text-secondary on s.background")?.light === 4.52 && dfPair("s.text-secondary on s.background")?.dark === 4.5
    && dfLaws.payload.brand.contrast.tightest[0].pair.includes("text-secondary"),
    JSON.stringify(dfLaws.payload.brand?.contrast?.tightest?.slice(0, 2)));
  const adj = dfLaws.payload.brand?.contrast?.adjustments ?? [];
  const adjOf = (mode, role) => adj.find((a) => a.mode === mode && a.role === role);
  check("get_theme_laws default: serves the six contrast adjustments with original, new value, reason, pair, and ratio before and after",
    adj.length === 6
    && adj.every((a) => a.original && a.value && a.reason && a.pair && a.ratioBefore < a.required && a.ratioAfter >= a.required)
    && adjOf("dark", "s.text-accent")?.original === "#605dff" && adjOf("dark", "s.text-accent")?.value === "#737bff" && adjOf("dark", "s.text-accent")?.ratioBefore === 3.4 && adjOf("dark", "s.text-accent")?.ratioAfter === 4.53
    && adjOf("light", "d.secondary-content")?.pair === "d.secondary-content on d.secondary" && adjOf("light", "d.secondary-content")?.ratioBefore === 3.04
    && adjOf("dark", "d.primary-content")?.ratioBefore === 4.13 && adjOf("light", "s.text-secondary")?.ratioBefore === 3.67 && adjOf("dark", "s.text-secondary")?.ratioBefore === 4.32,
    JSON.stringify(adj.map((a) => [a.mode, a.role, a.ratioBefore, a.ratioAfter])));
  const dfNc = new Set((dfLaws.payload.notChecked ?? []).map((n) => n.id));
  check("get_theme_laws default: notChecked names no typeface and the wide-gamut clamp; modes and adjustments are recorded so those gaps are not listed",
    explained(dfLaws.payload.notChecked) && dfNc.has("typeface-not-declared") && dfNc.has("wide-gamut-clamp") && dfNc.has("size-fixed")
    && !dfNc.has("single-scheme-derived-mode") && !dfNc.has("contrast-provenance-missing"),
    [...dfNc].join(","));
  check("get_theme_laws: every pair of every derived theme is measured and meets its threshold in both modes",
    (await Promise.all(servedIds.map((id) => callTool("get_theme_laws", { themeId: id })))).every((r) =>
      r.payload.lawSource === "authored"
      || ((r.payload.brand?.contrast?.pairs ?? []).length > 0 && r.payload.brand.contrast.pairs.every((p) => p.dark >= p.required && p.light >= p.required))));
  const unknownLaws = await callTool("get_theme_laws", { themeId: "no-such-theme" });
  check("get_theme_laws: an unknown theme is an error that lists the served themes",
    unknownLaws.isError === true && servedIds.every((id) => unknownLaws.payload.error.includes(id)), JSON.stringify(unknownLaws.payload).slice(0, 200));

  const spCss = [
    ".a { font-family: Inter, sans-serif; }",
    ".b { font-family: 'Sansation', system-ui, sans-serif; box-shadow: none; }",
    ".card { border-radius: 8px; }",
    ".btn { border-radius: var(--radius-field); }",
    ".badge { border-radius: var(--radius-box); }",
    ".logo { border-radius: 4px; }",
    ".logo { border-radius: var(--sp-radius-mark); }",
    ".e { box-shadow: 0 2px 6px rgba(0, 0, 0, 0.3); }",
    ".f { color: #22d3ee; background: var(--color-primary); }",
    '<p style="font-family:\'Titillium Web\', Arial">x</p>',
    "Copy with an em dash \u2014 and no voice rules.",
    '<div class="card" style="border-radius:12px">x</div>',
    '<p class="text-secondary">daisyUI role as text</p>',
  ].join("\n");
  const spLint = await callTool("check_compliance", { themeId: "synthetic-precision", source: spCss });
  const spHit = (rule, line) => (spLint.payload.findings ?? []).filter((f) => f.rule === rule && (line === undefined || f.line === line));
  const lines = (rule) => spHit(rule).map((f) => f.line).join();
  check("check_compliance synthetic-precision: an off-brand typeface is law (error) naming the family; declared ones pass",
    spHit("theme-font-family", 1)[0]?.level === "law" && spHit("theme-font-family", 1)[0]?.severity === "error" && spHit("theme-font-family", 1)[0].message.includes("Inter")
    && lines("theme-font-family") === "1,10" && spHit("theme-font-family", 10)[0].message.includes("Arial") && !spHit("theme-font-family", 10)[0].message.includes("Titillium"),
    JSON.stringify(spHit("theme-font-family")));
  check("check_compliance synthetic-precision: a card at 8px or 12px breaks its box role (law); the right token passes",
    lines("theme-radius-role") === "3,12" && spHit("theme-radius-role", 3)[0].message.includes("var(--radius-box)") && spHit("theme-radius-role").every((f) => f.level === "law"),
    lines("theme-radius-role"));
  check("check_compliance synthetic-precision: a raw radius or another role's token of the same value comes back derived, suggesting the role's token",
    lines("theme-radius-token") === "5,6" && spHit("theme-radius-token", 5)[0].message.includes("var(--radius-selector)") && spHit("theme-radius-token", 6)[0].message.includes("var(--sp-radius-mark)")
    && spHit("theme-radius-token").every((f) => f.level === "derived" && f.severity === "warn"),
    lines("theme-radius-token"));
  const unmapped = (spLint.payload.notChecked ?? []).find((n) => n.id === "radius-role-unmapped");
  check("check_compliance synthetic-precision: a radius token on an element with no mappable role is reported not checked, with its line",
    unmapped && JSON.stringify(unmapped.lines) === "[7]" && unmapped.what && unmapped.why, JSON.stringify(unmapped));
  check("check_compliance synthetic-precision: a shadow on a flat theme is law; shadow none is not",
    lines("theme-flat-no-shadow") === "8" && spHit("theme-flat-no-shadow")[0].level === "law", lines("theme-flat-no-shadow"));
  check("check_compliance synthetic-precision: raw palette hex as a color is derived; a daisyUI role is not flagged",
    lines("theme-raw-palette-hex") === "9" && spHit("theme-raw-palette-hex")[0].level === "derived", lines("theme-raw-palette-hex"));
  check("check_compliance synthetic-precision: no authored voice rule leaks in, and the off text-role rule does not run but is listed",
    (spLint.payload.findings ?? []).every((f) => f.line !== 11 && f.line !== 13)
    && spLint.payload.notChecked.some((n) => n.id === "rule-off" && n.rule === "theme-daisy-role-as-text")
    && spLint.payload.notChecked.some((n) => n.id === "voice-not-declared"));
  const spRuleIds = new Set([...Object.keys(spRules), "no-external-font", "no-cdn", "select-background-shorthand"]);
  check("check_compliance synthetic-precision: every finding names its rule, level, origin, level source, message, fix, and basis",
    spLint.payload.findings.length > 0
    && spLint.payload.findings.every((f) => spRuleIds.has(f.rule) && ["law", "derived", "hint"].includes(f.level) && f.source?.origin === "theme-derived" && f.source?.levelFrom === "default" && f.message && f.fix && f.basis)
    && spLint.payload.compliant === false && spLint.payload.scope?.themeLawSource === "derived" && explained(spLint.payload.notChecked),
    JSON.stringify(spLint.payload.scope));
  const spClean = await callTool("check_compliance", { themeId: "synthetic-precision", source: ".card { font-family: var(--font-display); border-radius: var(--radius-box); color: var(--text-primary); }" });
  check("check_compliance synthetic-precision: on-brand CSS is compliant with zero findings, and still lists what it did not check",
    spClean.payload.compliant === true && spClean.payload.findings.length === 0 && spClean.payload.notChecked.length > 0 && explained(spClean.payload.notChecked));
  const spEngine = await callTool("check_compliance", { themeId: "synthetic-precision", source: "@import url('https://fonts.googleapis.com/css2?family=Inter');" });
  check("check_compliance synthetic-precision: engine law still runs as law from the engine",
    spEngine.payload.findings.some((f) => f.rule === "no-external-font" && f.level === "law" && f.source?.origin === "engine" && f.fix) && spEngine.payload.compliant === false);

  const dfLint = await callTool("check_compliance", { themeId: "default", source: [
    ".card { font-family: Inter, sans-serif; border-radius: 8px; }",
    ".card { border-radius: 12px; }",
    ".c { box-shadow: 0 2px 6px rgba(0, 0, 0, 0.3); }",
    ".d { color: #605dff; }",
    ".x { border-radius: 13px; }",
  ].join("\n") });
  const dfHit = (rule) => (dfLint.payload.findings ?? []).filter((f) => f.rule === rule).map((f) => f.line).join();
  check("check_compliance default: a card at 8px (its 0.5rem box value) is derived advice to use the token; 12px breaks the box role; 13px on an unmapped element is derived",
    dfHit("theme-radius-token") === "1,5" && dfHit("theme-radius-role") === "2", JSON.stringify(dfLint.payload.findings.map((f) => [f.rule, f.line, f.level])));
  check("check_compliance default: a shadow is allowed on a shadow theme, no typeface is imposed, the theme's raw hex is derived",
    dfHit("theme-flat-no-shadow") === "" && dfHit("theme-font-family") === "" && dfHit("theme-raw-palette-hex") === "4"
    && dfLint.payload.findings.every((f) => f.basis && f.fix && f.level) && dfLint.payload.scope?.themeLawSource === "derived"
    && dfLint.payload.notChecked.some((n) => n.id === "typeface-not-declared"));
  const dfStill = await callTool("check_compliance", { source: ".a { font-family: Inter; border-radius: 12px; }\nem \u2014 dash" });
  check("check_compliance without themeId: the default theme's derived law applies; it imposes no typeface and no voice rules",
    dfStill.payload.versions?.theme?.id === "default" && dfStill.payload.scope?.themeLawSource === "derived"
    && !dfStill.payload.findings.some((f) => f.rule === "theme-font-family" || f.rule === "no-em-dash"));
  const unknownLint = await callTool("check_compliance", { source: "x", themeId: "unknown-theme" });
  check("check_compliance: an unknown theme lists theme law as not checked, never a silent pass",
    unknownLint.payload.notChecked?.some((n) => n.id === "theme-law-missing" && n.why) && unknownLint.payload.scope?.themeLawSource === null);

  /* known gaps: one source list, a generated docs section, and no unlisted limitation */
  let docsInSync = true;
  try { execFileSync(process.execPath, [join(ROOT, "scripts/known_gaps_doc.mjs"), "--check"], { stdio: "pipe" }); } catch { docsInSync = false; }
  check("known gaps: docs/known-gaps.md matches mcp/known_gaps.json (npm run docs:known-gaps -- --check)", docsInSync);
  const emitted = new Set([
    ...[...readFileSync(join(ROOT, "lib/theme_laws.mjs"), "utf8").matchAll(/gap\("([a-z-]+)"/g)].map((x) => x[1]),
    ...[...readFileSync(join(ROOT, "mcp/compliance_core.mjs"), "utf8").matchAll(/\{\s*id:\s*"([a-z-]+)"/g)].map((x) => x[1]),
    ...knownGaps.gaps.filter((g) => g.appliesWhen !== "dynamic").map((g) => g.id),
  ]);
  check("known gaps: every gap the checker can report is in the source list", [...emitted].every((id) => gapIds.has(id)), [...emitted].filter((id) => !gapIds.has(id)).join(","));
  const KNOWN_LIMITATIONS = [
    "single-scheme-derived-mode", "size-fixed", "static-source-only", "hairline-border-contrast", "alpha-text-contrast",
    "wide-gamut-clamp", "radius-role-unmapped", "rule-off", "theme-law-missing", "voice-not-declared", "typeface-not-declared",
    "contrast-provenance-missing", "authored-law-only", "logo-imagery-not-declared",
  ];
  check("known gaps: every known limitation is listed, with what and why", KNOWN_LIMITATIONS.every((id) => gapIds.has(id))
    && knownGaps.gaps.every((g) => g.what && g.why && ["always", "derived-law", "authored-law", "no-typeface", "no-mode-provenance", "no-contrast-provenance", "daisyui-provenance", "no-theme-law", "dynamic"].includes(g.appliesWhen)),
    KNOWN_LIMITATIONS.filter((id) => !gapIds.has(id)).join(","));

  /* list_catalog with and without theme context */
  const cat = await callTool("list_catalog", { layer: "sp-overlay" });
  check("list_catalog filters by layer, envelope theme null",
    cat.payload.versions?.theme === null
    && cat.payload.entries?.length >= 1
    && cat.payload.entries.every((e) => e.layer === "sp-overlay"));
  const catThemed = await callTool("list_catalog", { themeId: "default" });
  check("list_catalog with themeId resolves token context and populates the envelope",
    catThemed.payload.versions?.theme?.id === "default"
    && catThemed.payload.entries.every((e) => e.tokenContext !== undefined)
    && catThemed.payload.entries.some((e) => Object.values(e.tokenContext).some((v) => v && v.dark && v.light)));

  /* brand runtime v1.1 surface (behavior covered in scripts/test_brand_runtime.mjs) */
  for (const t of ["list_skills", "get_skill", "get_teammate_manifest", "list_merch_templates", "get_merch_spec", "plan_merch_asset", "check_merch_asset", "export_dtcg", "resolve_brand_brief", "check_expression_guards", "check_portfolio_collision", "get_feedback_template"]) {
    check(`tools/list includes ${t}`, names.includes(t));
  }

  /* brand intake and build surface */
  for (const t of ["get_brand_intake_guide", "extract_css_signals", "import_daisyui_theme", "derive_theme", "build_brand_kit", "get_component", "list_page_blueprints", "get_page_blueprint", "inspect_page"]) {
    check(`tools/list includes ${t}`, names.includes(t));
  }
  const guide = await callTool("get_brand_intake_guide", {});
  check("get_brand_intake_guide returns the procedure and the brief schema", guide.payload.procedure?.length >= 5 && guide.payload.briefSchema?.title === "Synthetic Precision BrandBrief");
  const exampleBrief = readJson("examples/briefs/example-biotech.brief.json");
  const derived = await callTool("derive_theme", { brief: exampleBrief });
  check("derive_theme returns a manifest that validate_theme accepts", derived.payload.valid === true && derived.payload.validation?.valid === true, JSON.stringify(derived.payload.validation?.findings ?? derived.payload.findings).slice(0, 300));
  check("derive_theme reports adjustments and gaps for human review", Array.isArray(derived.payload.report?.adjustments) && derived.payload.report.humanReview.length > 0);
  const badBrief = await callTool("derive_theme", { brief: { id: "acme-dark", name: "Acme", colors: { primary: "#123456" } } });
  check("derive_theme rejects a brief whose id encodes a mode", badBrief.payload.valid === false && badBrief.payload.findings.some((f) => f.pointer === "/id"));
  const viaValidate = await callTool("validate_theme", { manifest: derived.payload.manifest });
  check("a derived manifest passes validate_theme over the protocol", viaValidate.payload.valid === true);
  const project = mkdtempSync(join(tmpdir(), "sp-kit-"));
  const built = await callTool("build_brand_kit", { brief: exampleBrief, projectRoot: project, generatedAt: "2026-11-20T12:00:00-06:00" });
  check("build_brand_kit writes the kit and the root DESIGN.md",
    built.payload.written === true && ["design.md", "theme.json", "theme.css", "kitchen-sink.html", "synthetic-precision-engine.css"].every((f) => existsSync(join(project, "sp/themes/example-biotech", f))) && existsSync(join(project, "DESIGN.md")),
    JSON.stringify(built.payload).slice(0, 300));
  check("build_brand_kit covers every catalog entry and reports status draft",
    built.payload.kitchenSink?.catalogEntriesWithoutSection?.length === 0 && built.payload.kitchenSink.components >= catalog.components.length && built.payload.status === "draft");
  check("build_brand_kit returns paths, never file contents", JSON.stringify(built.payload).length < 20000);
  const relRoot = await callTool("build_brand_kit", { brief: exampleBrief, projectRoot: "relative/path" });
  check("build_brand_kit refuses a relative projectRoot", relRoot.isError === true);
  const escape = await callTool("build_brand_kit", { brief: exampleBrief, projectRoot: project, outDir: "../outside" });
  check("build_brand_kit refuses to write outside the project", escape.isError === true && /outside the project/.test(escape.payload.error));
  rmSync(project, { recursive: true, force: true });
  const comp = await callTool("get_component", { name: "table-shell" });
  check("get_component resolves a slug to the entry and its example fragment", comp.payload.component?.name === "TableShell" && typeof comp.payload.example === "string" && comp.payload.example.includes("table"));
  const noComp = await callTool("get_component", { name: "nope" });
  check("get_component reports an unknown name as an error", noComp.isError === true);
  const bps = await callTool("list_page_blueprints", {});
  const catalogNames = new Set(catalog.components.map((c) => c.name));
  let blueprintOk = bps.payload.blueprints.length >= 8;
  for (const b of bps.payload.blueprints) {
    const one = await callTool("get_page_blueprint", { id: b.id });
    for (const section of one.payload.blueprint.sections) for (const c of section.components) if (!catalogNames.has(c)) blueprintOk = false;
  }
  check("every page blueprint names only catalog entries", blueprintOk);
  const inspected = await callTool("inspect_page", { html: '<html><body><div style="color:red" class="bg-blue-500"><img src="a.png"><button></button></div></body></html>' });
  check("inspect_page fails a page with inline style, palette utility, missing theme, alt, and button name",
    inspected.payload.done === false && ["engine/no-inline-style", "engine/no-palette-utility", "engine/theme-attribute", "a11y/img-alt", "a11y/button-name"].every((r) => inspected.payload.findings.some((f) => f.rule === r)),
    inspected.payload.findings.map((f) => f.rule).join(","));
  const signals = await callTool("extract_css_signals", { css: ":root{--brand-primary:#1f3fbf}.btn{background:#1f3fbf;border-radius:8px;font-family:Inter,sans-serif}" });
  check("extract_css_signals ranks the brand token as the primary candidate", signals.payload.signals?.candidates?.primary === "#1f3fbf" && signals.payload.signals.candidates.sans === "Inter");
  const privateUrl = await callTool("extract_css_signals", { url: "http://127.0.0.1:1/" });
  check("extract_css_signals refuses a loopback URL", privateUrl.isError === true && /private or loopback/.test(privateUrl.payload.error));
  const imported = await callTool("import_daisyui_theme", { css: readFileSync(join(ROOT, "node_modules/daisyui/theme/light.css"), "utf8") + readFileSync(join(ROOT, "node_modules/daisyui/theme/dark.css"), "utf8") });
  check("import_daisyui_theme maps stock light and dark to the modes of one theme named default",
    imported.payload.brief?.id === "default" && imported.payload.schemes?.length === 2);

  /* static import scan: runtime purity (P10 static half; CI owns the
     empty-node_modules smoke start). The server must never import from
     node_modules or any bare specifier. */
  const serverSource = readFileSync(join(ROOT, "mcp/server.mjs"), "utf8");
  const importRe = /^\s*import\s+(?:[^"']*?\s+from\s+)?["']([^"']+)["']/gm;
  const specifiers = [];
  let m;
  while ((m = importRe.exec(serverSource)) !== null) specifiers.push(m[1]);
  const LOCAL = new Set(["./composition_core.mjs", "./validators.gen.mjs", "./compliance_core.mjs"]);
  const allowed = (s) => s.startsWith("node:") || LOCAL.has(s) || /^\.\.\/lib\/[a-z_]+\.mjs$/.test(s);
  check("import scan: only node:* plus the local cores, the generated validator, and ../lib/*.mjs",
    specifiers.length > 0 && specifiers.every(allowed),
    specifiers.join(", "));
  /* ../lib is part of the runtime, so its purity is asserted too: every
     module there imports only node:* builtins or a sibling lib module. */
  const libDir = join(ROOT, "lib");
  const libImports = readdirSync(libDir).filter((f) => f.endsWith(".mjs")).flatMap((f) =>
    [...readFileSync(join(libDir, f), "utf8").matchAll(/^\s*import\s[^;]*?from\s+["']([^"']+)["']/gm)].map((m) => `${f}:${m[1]}`));
  check("import scan: lib/*.mjs import only node:* builtins and sibling modules",
    libImports.length > 0 && libImports.every((x) => { const spec = x.slice(x.indexOf(":") + 1); return spec.startsWith("node:") || /^\.\/[a-z_]+(?:\.gen)?\.mjs$/.test(spec); }),
    libImports.join(", "));
  check("import scan: no node_modules or bare-package import",
    specifiers.every((s) => !s.includes("node_modules") && (s.startsWith("node:") || s.startsWith("./") || s.startsWith("../"))),
    specifiers.join(", "));

  /* R9/R10 language: identity and platform-agnostic wording in served text */
  const listedText = JSON.stringify(list.result.tools) + (init.result?.instructions ?? "");
  check("R9: no 'ScientixAI Design System' identity in tool descriptions or instructions",
    !/ScientixAI Design System/i.test(listedText));
  check("R10: no model-provider names in tool descriptions or instructions",
    !/\b(Claude|Anthropic|OpenAI|GPT|Gemini)\b/i.test(listedText));

  /* Per-theme suites: scripts/theme-tests/<id>.mjs runs only when theme <id>
     is served. The open core ships none; a customer layer adds its own. */
  const themeTestDir = join(ROOT, "scripts/theme-tests");
  const servedNow = new Set(servedIds);
  for (const file of existsSync(themeTestDir) ? readdirSync(themeTestDir).filter((f) => f.endsWith(".mjs")).sort() : []) {
    const id = file.slice(0, -4);
    if (!servedNow.has(id)) continue;
    const suite = await import(join(themeTestDir, file));
    await suite.default({ callTool, check, readJson, ROOT });
  }

  /* Security review, 2026-12-22: findings name the real line, and hostile
     text cannot stall the server. Before the fix the stall cases ran for
     minutes, so the ceiling is generous for a slow runner. */
  {
    const linesOf = async (source, rule, themeId = "default") => (await callTool("check_compliance", { source, themeId })).payload.findings.filter((f) => f.rule === rule).map((f) => f.line);
    const cssLines = await linesOf(":root {\n  --x: 1;\n}\n.btn {\n  height: 50px;\n}\n.input {\n  height: 20px;\n}\n", "control-height");
    check("check_compliance: control-height names the line of each declaration in CSS", cssLines.includes(5) && cssLines.includes(8) && !cssLines.includes(1), cssLines.join(","));
    const htmlLines = await linesOf("<html>\n<style>\n.btn {\n  height: 50px;\n}\n</style>\n</html>", "control-height");
    check("check_compliance: control-height names the line inside a style block", htmlLines.length > 0 && htmlLines.every((l) => l === 4), htmlLines.join(","));
    const page = await callTool("inspect_page", { html: "<html>\n<style>\n.btn {\n  height: 50px;\n}\n</style>\n</html>" });
    const pageLines = page.payload.findings.filter((f) => /control-height/.test(f.rule)).map((f) => f.line);
    check("inspect_page: control-height names the line inside a style block", pageLines.length > 0 && pageLines.every((l) => l === 4), pageLines.join(","));

    const fill = (s, n = 200000) => s.repeat(Math.ceil(n / s.length)).slice(0, n);
    const hostile = {
      "unclosed style tags": fill("<style>"),
      "radius declarations": fill("border-radius: 7px;\n"),
      "nested blocks": fill("a{border-radius:3px;height:9px}\n"),
      "buttons against fields": fill(".btn{height:9px}.input{height:8px}\n"),
      "unclosed comments": fill("/*"),
      "a repeated custom property in a style attribute": '<p style="' + fill("--value:"),
    };
    for (const [name, text] of Object.entries(hostile)) {
      const took = [];
      for (const [tool, args] of [["check_compliance", { source: text, themeId: "synthetic-precision" }], ["inspect_page", { html: text }], ["extract_css_signals", { css: text, html: text }]]) {
        const start = Date.now();
        let ok = true;
        try { await callTool(tool, args); } catch { ok = false; }
        took.push({ tool, ok, ms: Date.now() - start });
      }
      check(`hostile input: 200,000 characters of ${name} finish in every checker`, took.every((t) => t.ok && t.ms < 8000), took.map((t) => `${t.tool} ${t.ms}ms`).join(", "));
    }
    const huge = await callTool("check_compliance", { source: "a".repeat(2 * 1024 * 1024 + 1) });
    check("check_compliance: source over the size limit is refused with a reason", huge.isError && /larger than/.test(JSON.stringify(huge.payload)), JSON.stringify(huge.payload).slice(0, 200));
  }

  /* wrap up */
  child.stdin.end();
  const failed = cases.filter((c) => !c.pass);
  if (failed.length) {
    console.error(`\n${failed.length} MCP server case(s) failed.`);
    process.exit(1);
  }
  console.log(`\nAll ${cases.length} MCP server cases hold.`);
  process.exit(0);
}

main().catch((e) => {
  console.error(`SUITE ERROR: ${e.message}`);
  child.kill();
  process.exit(1);
});
