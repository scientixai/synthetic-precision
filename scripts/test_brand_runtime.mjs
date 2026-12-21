#!/usr/bin/env node
/* Brand runtime v1.1 suite: skills catalog, teammate manifest, merch catalog,
   planner and PNG checker, DTCG export, enterprise primitives, feedback
   template, schema backward compatibility, the MCP tools over stdio, and
   the CLI. Builds its PNG fixtures in memory with node:zlib; no image files
   are committed. Run: npm run test:brand-runtime */

import { spawn, execFileSync } from "node:child_process";
import { readFileSync, readdirSync, writeFileSync, mkdtempSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { deflateSync } from "node:zlib";
import { createRequire } from "node:module";
import * as rt from "../lib/brand_runtime.mjs";
import { validateInterfaceRecord } from "../mcp/validators.gen.mjs";

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const readJson = (rel) => JSON.parse(readFileSync(join(ROOT, rel), "utf8"));
const require = createRequire(import.meta.url);
const themeGen = readJson("mcp/theme.gen.json");
const spTheme = themeGen.themes["synthetic-precision"];
const defTheme = themeGen.themes["default"];
const cat = rt.loadMerchCatalog(ROOT);

let passed = 0;
const failures = [];
const check = (label, ok, detail) => {
  if (ok) passed++; else failures.push(label);
  console.log((ok ? "PASS  " : "FAIL  ") + label + (ok || detail === undefined ? "" : "  [" + String(detail).slice(0, 300) + "]"));
};
const throws = (fn, re) => { try { fn(); return false; } catch (e) { return re ? re.test(e.message) : true; } };
const DASH = /[\u2013\u2014]/;

/* ---------- PNG fixtures ---------- */
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = (b) => { let c = 0xffffffff; for (const x of b) c = CRC[(c ^ x) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type, "latin1"), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc32(td)); return Buffer.concat([len, td, c]); };
function makePng({ w, h, colorType = 6, pixel, srgb = true, iccp = null, dpi = 300 }) {
  const ch = colorType === 6 ? 4 : colorType === 2 ? 3 : colorType === 4 ? 2 : 1;
  const rows = [];
  for (let y = 0; y < h; y++) { const row = Buffer.alloc(1 + w * ch); row[0] = y % 5; /* exercise every filter type */
    const vals = Buffer.alloc(w * ch);
    for (let x = 0; x < w; x++) vals.set(pixel(x, y).slice(0, ch), x * ch);
    const prev = rows.length ? rows[rows.length - 1].raw : Buffer.alloc(w * ch);
    for (let i = 0; i < w * ch; i++) { const a = i >= ch ? vals[i - ch] : 0, b = prev[i], c = i >= ch ? prev[i - ch] : 0; let pr = 0;
      if (row[0] === 1) pr = a; else if (row[0] === 2) pr = b; else if (row[0] === 3) pr = (a + b) >> 1; else if (row[0] === 4) { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); pr = pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
      row[1 + i] = (vals[i] - pr) & 0xff; }
    rows.push({ row, raw: vals }); }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = colorType;
  const parts = [Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", ihdr)];
  if (srgb) parts.push(chunk("sRGB", Buffer.from([0])));
  if (iccp) parts.push(chunk("iCCP", Buffer.concat([Buffer.from(iccp + "\0\0", "latin1"), deflateSync(Buffer.from("x"))])));
  if (dpi) { const p = Buffer.alloc(9); const ppm = Math.round(dpi / 0.0254); p.writeUInt32BE(ppm, 0); p.writeUInt32BE(ppm, 4); p[8] = 1; parts.push(chunk("pHYs", p)); }
  parts.push(chunk("IDAT", deflateSync(Buffer.concat(rows.map((r) => r.row)))), chunk("IEND", Buffer.alloc(0)));
  return Buffer.concat(parts);
}
const POP = "amazon-merch-485x485";
const centered = (rgb) => (x, y) => (x > 60 && x < 425 && y > 60 && y < 425 ? [...rgb, 255] : [0, 0, 0, 0]);
const whiteArt = makePng({ w: 485, h: 485, pixel: centered([255, 255, 255]) });

/* ---------- skills ---------- */
const skills = rt.listSkills(ROOT);
const CORE = ["brand-intake", "brand-identity", "web-ui", "merch-print", "brand-docs", "social-creative", "brand-governance"];
check("list_skills: every core skill is present", CORE.every((id) => skills.some((s) => s.id === id)), skills.map((s) => s.id).join(","));
check("skills: each SKILL.md names itself, a title, a surface, a version, and a description", skills.every((s) => { const g = rt.getSkill(ROOT, s.id); return g.meta.name === s.id && s.title && s.surface && /^\d+\.\d+\.\d+$/.test(s.version) && s.description.length > 40; }));
check("skills: no em or en dash, no emoji, in any skill", skills.every((s) => { const c = rt.getSkill(ROOT, s.id).content; return !DASH.test(c) && !/\p{Extended_Pictographic}/u.test(c); }));
check("skills: every skill states required inputs, a receipt, and the record rule", skills.filter((s) => s.id !== "brand-intake").every((s) => { const c = rt.getSkill(ROOT, s.id).content; return /## Required inputs/.test(c) && /## Receipt/.test(c) && c.includes(rt.RECEIPT_RULE); }));
check("skills: headings carry no trailing period", skills.every((s) => rt.getSkill(ROOT, s.id).content.split("\n").filter((l) => /^#{1,4} /.test(l)).every((l) => !/\.\s*$/.test(l))));
const g = rt.getSkill(ROOT, "merch-print");
check("get_skill: returns content, body, metadata, and a sha256", g.content.startsWith("---") && g.body.includes("# Merch and print") && g.meta.surface === "print" && /^[0-9a-f]{64}$/.test(g.sha256));
check("get_skill: unknown and malformed ids fail clearly", throws(() => rt.getSkill(ROOT, "nope"), /Unknown skill/) && throws(() => rt.getSkill(ROOT, "../etc"), /kebab-case/));
check("list_skills: surface filter", rt.listSkills(ROOT, { surface: "print" }).map((s) => s.id).join() === "merch-print");
check("social-creative: four anti-slop guardrails and no copywriting", (() => { const c = rt.getSkill(ROOT, "social-creative").content; return /No headline baked onto editorial figures/.test(c) && /No decorative crutches/.test(c) && /Surface-aware grounds/.test(c) && /Visual variety matched to the claim/.test(c) && /9:16/.test(c) && /does not write the post/.test(c); })());
check("brand-docs: distribution mode is mandatory and modes never collide", (() => { const c = rt.getSkill(ROOT, "brand-docs").content; return /Confidential \/ NDA/.test(c) && /Public CC BY 4.0/.test(c) && /never appear together/.test(c) && /No orphan headings/.test(c); })());
const regulated = skills.filter((s) => s.pack === "regulated-optional");
check("regulated packs: each carries a receipt disclaimer that approves nothing", regulated.every((s) => typeof s.receiptDisclaimer === "string" && s.receiptDisclaimer.startsWith("A record approves nothing.")));

/* ---------- teammate manifest ---------- */
const tm = rt.teammateManifest(ROOT, {});
check("teammate: positioning names the protocol and the sovereign digital teammate", /protocol that turns any AI harness into a sovereign digital teammate for brand expression and governance/.test(tm.teammate.positioning));
check("teammate: two audiences, owner promise and agent contract", /keep approval authority/.test(tm.teammate.forHumanOwners) && tm.teammate.forAgents.length >= 5);
check("teammate: never calls itself a bot, copilot, or design generator", !/\b(bot|copilot|design generator)\b/i.test(JSON.stringify({ p: tm.teammate.positioning, o: tm.teammate.forHumanOwners, a: tm.teammate.forAgents })));
check("teammate: sovereignty is zero telemetry and builtins only", tm.sovereignty.telemetry === "none" && /builtins only/.test(tm.sovereignty.runtimeDependencies));
check("teammate: scope is brand definition, expression, governance; marketing is out", tm.teammate.scope.length === 3 && tm.teammate.outOfScope.includes("ad buying") && tm.teammate.outOfScope.includes("attribution measurement"));
check("teammate: catalog equals list_skills", tm.skills.length === skills.length);
check("teammate: receipts carry the rule, the lineage fields, and five pending rubric items", tm.decisionReceipts.rule === rt.RECEIPT_RULE && tm.decisionReceipts.lineageFields.includes("tokenHash") && tm.decisionReceipts.humanReviewChecklist.length === 5 && tm.decisionReceipts.humanReviewChecklist.every((i) => i.result === "pending"));
check("teammate: pack disclaimers come from skill metadata", tm.decisionReceipts.packDisclaimers.length === regulated.length);
check("teammate: no em or en dash anywhere", !DASH.test(JSON.stringify(tm)));

/* ---------- merch catalog ---------- */
const Ajv = require("ajv/dist/2020").default;
const ajv = new Ajv({ allErrors: true, strict: false });
check("merch: templates.json validates against templates.schema.json", ajv.validate(readJson("merch/templates.schema.json"), cat), JSON.stringify(ajv.errors));
check("merch: 19 vendor template groups across 20 canvases", cat.sources[0].templateGroups === 19 && new Set(cat.templates.map((t) => t.section)).size === 19 && cat.templates.length === 20);
check("merch: cites the source URL and retrieval date", cat.sources[0].url === "https://merch.amazon.com/resource/Y28FFE5NLRYJG4V" && cat.sources[0].retrievedAt === "2026-12-21");
check("merch: no vendor file is bundled (only the catalog and its schema)", readdirSync(join(ROOT, "merch")).sort().join() === "templates.json,templates.schema.json");
const dims = Object.fromEntries(cat.templates.map((t) => [t.id, t.widthPx + "x" + t.heightPx]));
check("merch: verified canvases", dims["amazon-merch-4500x5400"] === "4500x5400" && dims["amazon-merch-1500x675"] === "1500x675" && dims["amazon-merch-850x75"] === "850x75" && dims["amazon-merch-7950x9450-sherpa"] === "7950x9450" && dims["amazon-merch-3213x1571"] === "3213x1571");
check("merch: file rules are PNG, transparent, sRGB, under 25 MB", cat.templates.every((t) => t.fileRules.format === "png" && t.fileRules.transparency === "required" && t.fileRules.colorSpace === "sRGB" && t.fileRules.maxBytes === 26214400));
check("merch: print size is pixels over the template tag (15 by 18 in for tees)", cat.templates[0].printSizeIn.width === 15 && cat.templates[0].printSizeIn.height === 18);
check("list_merch_templates: product filter", rt.listMerchTemplates(cat, { product: "mug" }).templates.map((t) => t.id).join() === "amazon-merch-2700x1050");
check("list_merch_templates: vendor filter", rt.listMerchTemplates(cat, { vendor: "amazon-merch" }).count === 20 && rt.listMerchTemplates(cat, { vendor: "none" }).count === 0);
const spec = rt.getMerchSpec(cat, { templateId: "amazon-merch-4500x5400", product: "classic-t-shirt", side: "back" });
check("get_merch_spec: collar gap, safe box, minimums", spec.side.collarGapIn === 3 && spec.derived.safeBox.x === 225 && spec.derived.minLogoWidthPx === 300 && spec.derived.minTextHeightPx === 75);
check("get_merch_spec: unmeasured keep-outs are reported as not checked", rt.getMerchSpec(cat, { templateId: "amazon-merch-2700x1050" }).notChecked.some((n) => n.id === "keep-out-handle"));
check("get_merch_spec: unknown template, product, and side fail clearly", throws(() => rt.getMerchSpec(cat, { templateId: "x" }), /Unknown merch template/) && throws(() => rt.getMerchSpec(cat, { templateId: POP, product: "mug" }), /no product/) && throws(() => rt.getMerchSpec(cat, { templateId: "amazon-merch-4500x5400", product: "hoodie-back", side: "front" }), /no side/));

/* ---------- planner ---------- */
const planDark = rt.planMerchAsset(cat, { theme: spTheme, themeId: "synthetic-precision", templateId: "amazon-merch-4500x5400", substrate: "dark", product: "classic-t-shirt", side: "back" });
check("plan_merch_asset: dark ground selects a dark-ground lockup that clears 3:1", ["full-color-dark", "one-color-reversed"].includes(planDark.selected.lockup) && planDark.selected.contrast >= 3 && planDark.findings.length === 0);
check("plan_merch_asset: collar placement in px at the template tag", planDark.placement.collar.collarGapPx === 900);
const planLight = rt.planMerchAsset(cat, { theme: spTheme, templateId: "amazon-merch-2700x1050", substrate: "light" });
check("plan_merch_asset: light ground selects a light-ground lockup", ["full-color-light", "one-color-dark"].includes(planLight.selected.lockup) && planLight.selected.passes);
const forced = rt.planMerchAsset(cat, { theme: spTheme, templateId: POP, substrate: "#000000", lockup: "one-color-dark" });
check("plan_merch_asset: a requested lockup under the floor is an error with a recommendation", forced.findings.some((f) => f.ruleCode === "substrate-contrast" && f.severity === "error") && forced.recommended.passes);
check("plan_merch_asset: a print profile overrides lockup inks", rt.planMerchAsset(cat, { theme: spTheme, templateId: POP, substrate: "light", lockup: "one-color-dark", printProfile: { oneColorDark: "#123456" } }).selected.colorHex === "#123456");
check("plan_merch_asset: a colored ground needs a hex; unlisted classes fail", throws(() => rt.planMerchAsset(cat, { theme: spTheme, templateId: POP, substrate: "colored" }), /exact hex/) && throws(() => rt.planMerchAsset(cat, { theme: spTheme, templateId: "amazon-merch-1200x1200", substrate: "light" }), /does not list/));
const grey = rt.planMerchAsset(cat, { theme: { modes: { light: { semantic: { "text-primary": "#777777" }, daisyui: { primary: "#808080" } }, dark: { semantic: { "text-primary": "#888888" }, daisyui: { primary: "#7a7a7a" } } } }, templateId: POP, substrate: "#808080" });
check("plan_merch_asset: no lockup reaching the floor is reported", grey.recommended === null && grey.findings.some((f) => /No lockup reaches/.test(f.message)));

/* ---------- PNG reader and asset check ---------- */
const parsed = rt.parsePng(whiteArt);
check("parsePng: reads IHDR, alpha, sRGB, and pHYs dpi", parsed.isPng && parsed.ihdr.width === 485 && parsed.hasAlpha && parsed.isSrgb && parsed.phys.dpiX === 300 && parsed.errors.length === 0);
const okDark = rt.checkMerchAsset(cat, { bytes: whiteArt, templateId: POP, substrate: "dark" });
check("check_merch_asset: white art on a dark ground passes", okDark.passed && okDark.measured.substrateContrast.belowFloorShare === 0, JSON.stringify(okDark.findings));
check("check_merch_asset: art bounds are measured inside the safe inset", okDark.measured.artBounds && !okDark.findings.some((f) => f.ruleCode === "safe-zone"));
const badLight = rt.checkMerchAsset(cat, { bytes: whiteArt, templateId: POP, substrate: "light" });
check("check_merch_asset: white art on a light ground fails substrate contrast", !badLight.passed && badLight.findings.some((f) => f.ruleCode === "substrate-contrast" && f.severity === "error"));
const rgb = rt.checkMerchAsset(cat, { bytes: makePng({ w: 485, h: 485, colorType: 2, pixel: () => [255, 255, 255] }), templateId: POP });
check("check_merch_asset: no alpha fails transparency", rgb.findings.some((f) => f.ruleCode === "transparency"));
const noProfile = rt.checkMerchAsset(cat, { bytes: makePng({ w: 485, h: 485, pixel: centered([255, 255, 255]), srgb: false, dpi: 0 }), templateId: POP });
check("check_merch_asset: no embedded profile fails; no dpi tag warns", noProfile.findings.some((f) => f.ruleCode === "color-profile" && f.severity === "error") && noProfile.findings.some((f) => f.ruleCode === "dpi-tag" && f.severity === "warn"));
const iccOk = rt.checkMerchAsset(cat, { bytes: makePng({ w: 485, h: 485, pixel: centered([255, 255, 255]), srgb: false, iccp: "sRGB IEC61966-2.1" }), templateId: POP });
const iccBad = rt.checkMerchAsset(cat, { bytes: makePng({ w: 485, h: 485, pixel: centered([255, 255, 255]), srgb: false, iccp: "Adobe RGB (1998)" }), templateId: POP });
check("check_merch_asset: an sRGB ICC profile passes; another profile fails", !iccOk.findings.some((f) => f.ruleCode === "color-profile") && iccBad.findings.some((f) => f.ruleCode === "color-profile"));
check("check_merch_asset: wrong canvas fails dimensions", rt.checkMerchAsset(cat, { bytes: makePng({ w: 100, h: 50, pixel: () => [0, 0, 0, 255] }), templateId: POP }).findings.some((f) => f.ruleCode === "dimensions"));
const corrupt = Buffer.from(whiteArt); corrupt[30] ^= 0xff;
check("check_merch_asset: a corrupted chunk fails its CRC", rt.checkMerchAsset(cat, { bytes: corrupt, templateId: POP }).findings.some((f) => f.ruleCode === "png-structure" && /CRC/.test(f.message)));
check("check_merch_asset: a non-PNG fails format", rt.checkMerchAsset(cat, { bytes: Buffer.from("GIF89a"), templateId: POP }).findings.some((f) => f.ruleCode === "file-format"));
check("check_merch_asset: metadata path checks size limit and reports file bytes not checked", (() => { const r = rt.checkMerchAsset(cat, { metadata: { widthPx: 485, heightPx: 485, bytes: 30000000, hasAlpha: true, colorProfile: "sRGB", dpi: 300 }, templateId: POP }); return r.findings.some((f) => f.ruleCode === "file-size") && r.notChecked.some((n) => n.id === "file-bytes"); })());
const tag = rt.checkMerchAsset(cat, { bytes: whiteArt, templateId: POP, substrate: "dark", tagline: "Unleash precision \u2014 now \u{1F680}", bannedWords: ["unleash"] });
check("check_merch_asset: tagline voice flags banned word, dash, and emoji", ["voice-banned-word", "voice-banned-character", "voice-emoji"].every((c) => tag.findings.some((f) => f.ruleCode === c && f.pointer === "/tagline")));
check("check_merch_asset: always lists what it cannot check", okDark.notChecked.some((n) => n.id === "print-color-accuracy") && okDark.notChecked.some((n) => n.id === "artwork-rights"));
const big = makePng({ w: 1200, h: 1200, pixel: (x, y) => (x < 40 ? [255, 255, 255, 255] : [0, 0, 0, 0]) });
check("check_merch_asset: art past the safe inset warns", rt.checkMerchAsset(cat, { bytes: big, templateId: "amazon-merch-1200x1200", substrate: "dark" }).findings.some((f) => f.ruleCode === "safe-zone" && f.severity === "warn"));

/* ---------- DTCG ---------- */
const spManifest = readJson("themes/synthetic-precision.theme.json");
const dt = rt.exportDtcg({ themeId: "synthetic-precision", manifest: spManifest, generated: spTheme });
check("export_dtcg: 116 role tokens across both modes (58 per mode)", dt.totalRoleTokens === 116 && dt.modes.light.roleCount === 58 && dt.modes.dark.roleCount === 58, dt.totalRoleTokens);
const darkTok = dt.modes.dark.tokens;
check("export_dtcg: roles keep palette aliases", darkTok.color.semantic.background.$value === "{color.raw.d-surface}");
const aliases = JSON.stringify(dt).match(/\{color\.(raw|semantic|daisyui)\.[A-Za-z0-9_-]+\}/g) ?? [];
const resolves = (m, a) => { const [, grp, name] = /\{color\.(\w+)\.([^}]+)\}/.exec(a); return !!dt.modes[m].tokens.color[grp]?.[name]; };
check("export_dtcg: every alias resolves inside its mode file", ["light", "dark"].every((m) => (JSON.stringify(dt.modes[m]).match(/\{color\.[a-z]+\.[A-Za-z0-9_-]+\}/g) ?? []).every((a) => resolves(m, a))) && aliases.length > 0);
const walk = (o, f, p = []) => { for (const [k, v] of Object.entries(o)) { f(k, v, p); if (v && typeof v === "object" && !k.startsWith("$")) walk(v, f, [...p, k]); } };
let badName = null, badType = null;
for (const m of ["light", "dark"]) walk(dt.modes[m].tokens, (k, v) => { if (!k.startsWith("$") && /[.{}$]/.test(k)) badName = k; if (v && typeof v === "object" && "$value" in v && !["color", "dimension", "fontFamily", "duration"].includes(v.$type)) badType = k; });
check("export_dtcg: token names are DTCG-legal and every token has a known $type", badName === null && badType === null, badName ?? badType);
check("export_dtcg: literal colors use the 2025.10 color object", (() => { const v = darkTok.color.raw["d-surface"].$value; return v.colorSpace === "srgb" && v.hex === "#060d14" && v.components.length === 3; })());
check("export_dtcg: translucent palette values carry alpha", Object.values(darkTok.color.raw).some((t) => typeof t.$value.alpha === "number"));
check("export_dtcg: font, radius, spacing, and motion tokens", darkTok.font.family.sans.$value[0] === "Titillium Web" && darkTok.radius.box.$value.unit === "px" && darkTok.spacing.base.$value.value === 4 && darkTok.motion.duration.$value.unit === "ms");
check("export_dtcg: single mode and the default theme", Object.keys(rt.exportDtcg({ themeId: "default", manifest: readJson("themes/default.theme.json"), generated: defTheme, mode: "light" }).modes).join() === "light" && throws(() => rt.exportDtcg({ themeId: "default", generated: defTheme, mode: "dim" }), /mode/));

/* ---------- enterprise primitives ---------- */
const master = { id: "acme", name: "Acme", colors: { primary: "#0044aa" }, voice: { bannedWords: ["cure"] }, locks: ["/colors/primary"], requiredPairings: [{ when: "efficacy-claim", require: ["safety-info"] }] };
const division = { id: "acme-health", name: "Acme Health", extends: "acme", voice: { bannedWords: ["miracle"] } };
const product = { id: "acme-product", name: "Acme Product", extends: "acme-health", colors: { primary: "#ff0000", accent: "#00aa55" } };
const res = rt.resolveBriefInheritance({ briefs: [master, division, product], briefId: "acme-product" });
check("resolve_brand_brief: chain runs master to product", res.chain.join(">") === "acme>acme-health>acme-product");
check("resolve_brand_brief: a locked value holds and the override is a finding", res.brief.colors.primary === "#0044aa" && res.brief.colors.accent === "#00aa55" && res.findings.some((f) => f.ruleCode === "inheritance-locked" && f.pointer === "/colors/primary"));
check("resolve_brand_brief: banned words accumulate down the chain", res.brief.voice.bannedWords.join() === "cure,miracle");
check("resolve_brand_brief: cycles and missing parents fail", throws(() => rt.resolveBriefInheritance({ briefs: [{ id: "a", extends: "b" }, { id: "b", extends: "a" }], briefId: "a" }), /cycle/) && throws(() => rt.resolveBriefInheritance({ briefs: [{ id: "a", extends: "zz" }], briefId: "a" }), /not given/));
const pair = rt.checkExpressionGuards({ elements: [{ id: "c1", type: "efficacy-claim", frame: 1 }, { id: "s1", type: "safety-info", frame: 2 }], requiredPairings: master.requiredPairings });
check("check_expression_guards: a claim without its pairing in the same frame fails", !pair.passed && pair.findings[0].ruleCode === "required-pairing");
check("check_expression_guards: the pairing in the same frame passes", rt.checkExpressionGuards({ elements: [{ type: "efficacy-claim", frame: 1 }, { type: "safety-info", frame: 1 }], requiredPairings: master.requiredPairings }).passed);
check("check_expression_guards: artifact scope accepts the pairing anywhere", rt.checkExpressionGuards({ elements: [{ type: "efficacy-claim", frame: 1 }, { type: "safety-info", frame: 9 }], requiredPairings: [{ when: "efficacy-claim", require: ["safety-info"], scope: "artifact" }] }).passed);
check("check_expression_guards: non-promotional mode blocks a call to action", rt.checkExpressionGuards({ elements: [{ id: "b", type: "cta" }], lifecycleMode: "non-promotional" }).findings.some((f) => f.ruleCode === "lifecycle-mode-lock"));
const reg = rt.checkExpressionGuards({ elements: [{ id: "t", type: "body", text: "This sentence is far too long for the patient register because it keeps going on and on." }], audience: "patient", registers: { patient: { maxSentenceWords: 8, bannedWords: ["going"] } } });
check("check_expression_guards: the audience register checks length and banned words", reg.findings.some((f) => f.ruleCode === "audience-register") && reg.findings.some((f) => f.ruleCode === "voice-banned-word"));
check("check_expression_guards: a missing register is an error", rt.checkExpressionGuards({ elements: [], audience: "hcp", registers: {} }).findings.some((f) => f.ruleCode === "audience-register"));
const col = rt.checkPortfolioCollision({ themes: { a: spTheme, b: JSON.parse(JSON.stringify(spTheme)), c: defTheme } });
check("check_portfolio_collision: identical siblings collide; distinct themes report distance", col.collisions.some((p) => p.a === "a" && p.b === "b") && col.pairs.some((p) => p.a === "a" && p.b === "c" && p.deltaE > 0));
check("check_portfolio_collision: needs two themes", throws(() => rt.checkPortfolioCollision({ themes: { a: spTheme } }), /two/));
const fb = rt.feedbackTemplate({ kind: "skill-gap", skillId: "merch-print" });
check("get_feedback_template: addressed to the project inbox with a machine block, sent by the human", fb.to === "hello@syntheticprecision.design" && /--- sp-feedback v1 ---/.test(fb.body) && /skill: merch-print/.test(fb.body) && fb.rules.some((r) => /sends nothing/.test(r)) && throws(() => rt.feedbackTemplate({ kind: "spam" })));

/* ---------- schema backward compatibility ---------- */
const briefSchema = readJson("brand-brief.schema.json");
const vb = ajv.compile(briefSchema);
const exDir = join(ROOT, "examples/briefs");
const examples = readdirSync(exDir).filter((f) => f.endsWith(".json"));
check("brief schema: every existing example brief still validates", examples.length > 0 && examples.every((f) => vb(JSON.parse(readFileSync(join(exDir, f), "utf8")))), JSON.stringify(vb.errors));
const extended = { id: "acme-product", name: "Acme Product", colors: { primary: "#0044aa" }, extends: "acme", locks: ["/colors/primary"], logo: { print: { oneColorDark: "#111111", oneColorReversed: "#ffffff", clearSpace: { value: 1, unit: "mark-height" }, minSize: { widthIn: 1 } } }, voice: { registers: { hcp: { tone: ["precise"] }, patient: { maxSentenceWords: 18 } } }, artDirection: { motifs: ["grid"], bannedTropes: ["glowing brain"] }, audiences: [{ id: "hcp", register: "hcp" }], lifecycleMode: "non-promotional", requiredPairings: [{ when: "efficacy-claim", require: ["safety-info"], scope: "frame" }], locales: [{ id: "de-DE", expansionTolerance: 0.3 }], merch: { allowedSubstrates: ["dark"], substrateContrastMin: 4.5 } };
check("brief schema: the v1.1 fields validate", vb(extended), JSON.stringify(vb.errors));
check("brief schema: unknown lifecycle mode and bad lockup ink are rejected", !vb({ ...extended, lifecycleMode: "viral" }) && !vb({ ...extended, logo: { print: { oneColorDark: "black" } } }));
const validRecord = readJson("record-tests/valid.record.json");
check("record schema: the existing valid record still validates", validateInterfaceRecord(validRecord) === true);
const withLineage = { ...validRecord, lineage: rt.lineageFor({ themeId: "synthetic-precision", theme: spTheme, skill: rt.listSkills(ROOT).find((s) => s.id === "merch-print"), locale: "en-US", claimIds: ["C-1"] }), humanReviewChecklist: rt.HUMAN_REVIEW_RUBRIC.map((r) => ({ id: r.id, result: "pending" })) };
check("record schema: lineage and the five-point checklist validate", validateInterfaceRecord(withLineage) === true, JSON.stringify(validateInterfaceRecord.errors));
check("record schema: an unknown rubric item is rejected", validateInterfaceRecord({ ...withLineage, humanReviewChecklist: [{ id: "vibes", result: "pass" }] }) === false);
check("record schema: a malformed token hash is rejected", validateInterfaceRecord({ ...withLineage, lineage: { tokenHash: "md5:abc" } }) === false);
check("lineage: token hash is stable for the same theme", rt.tokenHashOf(spTheme) === rt.tokenHashOf(JSON.parse(JSON.stringify(spTheme))));

/* ---------- Shopify merch handoff (v1.1.1) ---------- */
const HANDOFF_PROMPT = "Start a Shopify store or connect my existing one by fetching and following the setup guide at https://www.shopify.com/SKILL.md";
const merchSkill = rt.getSkill(ROOT, "merch-print").content;
check("merch-print skill: asks whether the person is setting up or selling through a Shopify store", merchSkill.includes("Are you setting up or selling this merch through a Shopify store?"));
check("merch-print skill: hands a yes to Shopify's official setup guide with the exact prompt", merchSkill.includes("https://www.shopify.com/SKILL.md") && merchSkill.includes(HANDOFF_PROMPT));
check("merch-print skill: states the scope boundary with Shopify", /Synthetic Precision owns brand definition, merch artwork and design, print-spec verification/.test(merchSkill) && /Shopify's official setup guide and Shopify's own tools own store creation, store connection, and storefront operations/.test(merchSkill));
check("merch-print skill: the handoff comes before the required inputs", merchSkill.indexOf("## Store handoff: ask about Shopify first") > 0 && merchSkill.indexOf("## Store handoff: ask about Shopify first") < merchSkill.indexOf("## Required inputs"));
const rootSkill = readFileSync(join(ROOT, "SKILL.md"), "utf8");
check("root SKILL.md: points merch requests at the Shopify store question and guide", /Shopify store/.test(rootSkill) && rootSkill.includes(HANDOFF_PROMPT) && rootSkill.includes("skills/merch-print/SKILL.md"));
const ho = rt.MERCH_STORE_HANDOFF;
check("storeHandoff: question, guide, and exact Shopify prompt", ho.ask === "Are you setting up or selling this merch through a Shopify store?" && ho.guide === "https://www.shopify.com/SKILL.md" && ho.prompt === HANDOFF_PROMPT && ho.whenYes.includes(HANDOFF_PROMPT));
check("storeHandoff: boundary names both owners", /record\.json/.test(ho.boundary.syntheticPrecision) && /storefront operations/.test(ho.boundary.shopify));
check("storeHandoff: says the server makes no outbound network request", /no outbound network request/.test(ho.network));
check("storeHandoff: no em or en dash, no emoji", !DASH.test(JSON.stringify(ho)) && !/\p{Extended_Pictographic}/u.test(JSON.stringify(ho)));

/* ---------- runtime purity ---------- */
const src = readFileSync(join(ROOT, "lib/brand_runtime.mjs"), "utf8");
const imports = [...src.matchAll(/^import .* from "([^"]+)";/gm)].map((m) => m[1]);
check("lib/brand_runtime.mjs imports only node: builtins", imports.length > 0 && imports.every((s) => s.startsWith("node:")), imports.join(","));
check("lib/brand_runtime.mjs has no network call", !/\bfetch\(|node:https?|node:net|node:dgram/.test(src));

/* ---------- MCP over stdio ---------- */
var listedNames = [];
const NEW_TOOLS = ["list_skills", "get_skill", "get_teammate_manifest", "list_merch_templates", "get_merch_spec", "plan_merch_asset", "check_merch_asset", "export_dtcg", "resolve_brand_brief", "check_expression_guards", "check_portfolio_collision", "get_feedback_template"];
async function mcp() {
  const child = spawn(process.execPath, [join(ROOT, "mcp/server.mjs")], { cwd: ROOT, stdio: ["pipe", "pipe", "inherit"] });
  const pending = new Map(); let buf = ""; let id = 0;
  child.stdout.on("data", (c) => { buf += c; let nl; while ((nl = buf.indexOf("\n")) !== -1) { const line = buf.slice(0, nl); buf = buf.slice(nl + 1); try { const m = JSON.parse(line); pending.get(m.id)?.(m); pending.delete(m.id); } catch {} } });
  const rpc = (method, params) => new Promise((resolve, reject) => { const n = ++id; const tm = setTimeout(() => reject(new Error("timeout " + method)), 20000); pending.set(n, (m) => { clearTimeout(tm); resolve(m); }); child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: n, method, params }) + "\n"); });
  const call = async (name, args) => { const m = await rpc("tools/call", { name, arguments: args }); return { isError: m.result?.isError === true, payload: JSON.parse(m.result.content[0].text) }; };
  const init = await rpc("initialize", { protocolVersion: "2025-06-18", capabilities: {} });
  check("mcp: initialize instructions point a harness at the teammate manifest", /get_teammate_manifest/.test(init.result.instructions) && init.result.instructions.includes(rt.RECEIPT_RULE));
  const list = await rpc("tools/list", {});
  listedNames = list.result.tools.map((t) => t.name);
  for (const t of NEW_TOOLS) check("mcp: tools/list includes " + t, listedNames.includes(t));
  const newDescs = list.result.tools.filter((t) => NEW_TOOLS.includes(t.name)).map((t) => t.description).join("\n");
  check("mcp: new tool descriptions use no em or en dash and no hype words", !DASH.test(newDescs) && !/\b(copilot|magic|revolutionary|seamless)\b/i.test(newDescs));
  const ls = await call("list_skills", {});
  check("mcp: list_skills returns the catalog with a versions envelope", !ls.isError && ls.payload.count === skills.length && ls.payload.versions.engine);
  const gs = await call("get_skill", { skillId: "brand-governance" });
  check("mcp: get_skill returns the full skill", !gs.isError && /Five-point human review rubric/.test(gs.payload.skill.content));
  check("mcp: get_skill with an unknown id is an error result", (await call("get_skill", { skillId: "nope" })).isError);
  const man = await call("get_teammate_manifest", { themeId: "synthetic-precision" });
  check("mcp: get_teammate_manifest adds the active brand and its lineage", !man.isError && man.payload.activeBrand.themeId === "synthetic-precision" && /^sha256:[0-9a-f]{64}$/.test(man.payload.activeBrand.lineage.tokenHash) && man.payload.versions.theme.id === "synthetic-precision");
  check("mcp: get_teammate_manifest with an unknown theme is an error result", (await call("get_teammate_manifest", { themeId: "no-such" })).isError);
  check("mcp: list_merch_templates", (await call("list_merch_templates", { product: "poster" })).payload.templates[0].id === "amazon-merch-4800x6000");
  check("mcp: get_merch_spec", (await call("get_merch_spec", { templateId: "amazon-merch-3330x2997", product: "youth-hoodie-front", side: "front" })).payload.side.collarGapIn === 1.5);
  const pl = await call("plan_merch_asset", { themeId: "default", templateId: POP, substrate: "dark" });
  check("mcp: plan_merch_asset", !pl.isError && pl.payload.selected.passes && pl.payload.versions.theme.id === "default");
  const tmp = mkdtempSync(join(tmpdir(), "sp-merch-"));
  const pngPath = join(tmp, "art.png"); writeFileSync(pngPath, whiteArt);
  const cf = await call("check_merch_asset", { templateId: POP, file: pngPath, substrate: "dark" });
  check("mcp: check_merch_asset reads a file path", !cf.isError && cf.payload.passed && cf.payload.measured.widthPx === 485);
  const cb = await call("check_merch_asset", { templateId: POP, pngBase64: whiteArt.toString("base64"), substrate: "light" });
  check("mcp: check_merch_asset reads base64 and fails contrast on a light ground", !cb.isError && cb.payload.passed === false);
  check("mcp: check_merch_asset with a missing file is an error result", (await call("check_merch_asset", { templateId: POP, file: join(tmp, "missing.png") })).isError);
  const merchCalls = [
    ["list_merch_templates", { product: "mug" }],
    ["get_merch_spec", { templateId: POP }],
    ["plan_merch_asset", { themeId: "default", templateId: POP, substrate: "dark" }],
    ["check_merch_asset", { templateId: POP, file: pngPath, substrate: "dark" }],
  ];
  for (const [name, args] of merchCalls) {
    const r = await call(name, args);
    check("mcp: " + name + " returns the Shopify storeHandoff guidance", !r.isError && r.payload.storeHandoff?.ask === "Are you setting up or selling this merch through a Shopify store?" && r.payload.storeHandoff?.prompt === HANDOFF_PROMPT && r.payload.storeHandoff?.guide === "https://www.shopify.com/SKILL.md");
  }
  const merchDescs = list.result.tools.filter((t) => merchCalls.some(([n]) => n === t.name));
  check("mcp: every merch tool description asks about a Shopify store and names the Shopify guide", merchDescs.length === 4 && merchDescs.every((t) => /Shopify store/.test(t.description) && t.description.includes("https://www.shopify.com/SKILL.md") && /storeHandoff/.test(t.description)));
  const gsMerch = await call("get_skill", { skillId: "merch-print" });
  check("mcp: get_skill merch-print carries the Shopify handoff", !gsMerch.isError && gsMerch.payload.skill.content.includes(HANDOFF_PROMPT));
  const ex = await call("export_dtcg", { themeId: "synthetic-precision", mode: "both" });
  check("mcp: export_dtcg", !ex.isError && ex.payload.totalRoleTokens === 116);
  check("mcp: resolve_brand_brief", (await call("resolve_brand_brief", { briefs: [master, division, product], briefId: "acme-product" })).payload.findings.length === 1);
  check("mcp: check_expression_guards", (await call("check_expression_guards", { elements: [{ type: "cta" }], lifecycleMode: "non-promotional" })).payload.passed === false);
  check("mcp: check_portfolio_collision", (await call("check_portfolio_collision", { themeIds: ["default", "synthetic-precision"] })).payload.pairs.length === 6);
  check("mcp: get_feedback_template", (await call("get_feedback_template", { kind: "bug", toolName: "check_merch_asset" })).payload.body.includes("tool: check_merch_asset"));
  child.stdin.end();
  return tmp;
}

const tmp = await mcp();
/* re-run the tool-coverage check now that tools/list is known */
check("skills: every tool a skill names is served (after tools/list)", skills.every((s) => s.tools.every((t) => listedNames.includes(t))), skills.flatMap((s) => s.tools.filter((t) => !listedNames.includes(t))).join(","));

/* ---------- CLI ---------- */
const sp = (args) => { try { return { code: 0, out: execFileSync(process.execPath, [join(ROOT, "bin/sp.mjs"), ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }) }; } catch (e) { return { code: e.status, out: String(e.stdout ?? "") }; } };
check("cli: sp skills list", (() => { const r = sp(["skills", "list"]); return r.code === 0 && CORE.every((id) => r.out.includes(id)); })());
check("cli: sp skills show", sp(["skills", "show", "web-ui"]).out.includes("# Web interface"));
check("cli: sp merch spec", JSON.parse(sp(["merch", "spec", "amazon-merch-850x75"]).out).template.widthPx === 850);
check("cli: sp merch plan", JSON.parse(sp(["merch", "plan", POP, "--theme", "synthetic-precision", "--substrate", "dark"]).out).selected.passes === true);
const pngPath2 = join(tmp, "art.png");
check("cli: sp merch check exits 0 on a pass and 2 on a fail", sp(["merch", "check", pngPath2, "--template", POP, "--substrate", "dark"]).code === 0 && sp(["merch", "check", pngPath2, "--template", POP, "--substrate", "light"]).code === 2);
check("cli: sp export dtcg", JSON.parse(sp(["export", "dtcg", "--theme", "synthetic-precision", "--mode", "dark"]).out).modes.dark.roleCount === 58);
rmSync(tmp, { recursive: true, force: true });

console.log("\n" + passed + " passed, " + failures.length + " failed");
process.exit(failures.length ? 1 : 0);
