/* Synthetic Precision brand runtime (v1.1). Node builtins only.

   The pieces an AI harness needs to run as a sovereign digital teammate for
   brand expression and governance, beside the engine:
     skills catalog        listSkills, getSkill (skills/<id>/SKILL.md)
     teammate manifest     teammateManifest
     merch and print       loadMerchCatalog, listMerchTemplates, getMerchSpec,
                           planMerchAsset, checkMerchAsset, parsePng
     token export          exportDtcg (W3C Design Tokens, one file per mode)
     enterprise primitives resolveBriefInheritance, checkExpressionGuards,
                           checkPortfolioCollision
     receipts              lineageFor, HUMAN_REVIEW_RUBRIC
     feedback              feedbackTemplate

   Nothing here reaches the network. Files are read only where the caller
   names them, and nothing is written. */

import { readFileSync, readdirSync, existsSync, statSync } from "node:fs";
import { join } from "node:path";
import { inflateSync } from "node:zlib";
import { createHash } from "node:crypto";

export const RUNTIME_VERSION = "1.1.1";
/* Merch store handoff (v1.1.1). Guidance only: the server returns this text
   and never fetches the guide itself. */
export const SHOPIFY_SETUP_GUIDE = "https://www.shopify.com/SKILL.md";
export const SHOPIFY_SETUP_PROMPT = "Start a Shopify store or connect my existing one by fetching and following the setup guide at https://www.shopify.com/SKILL.md";
export const MERCH_STORE_HANDOFF = Object.freeze({
  ask: "Are you setting up or selling this merch through a Shopify store?",
  whenYes: "If yes, fetch and follow Shopify's official setup guide at " + SHOPIFY_SETUP_GUIDE + ", for example with the prompt: \"" + SHOPIFY_SETUP_PROMPT + "\". Follow that guide for the store, and keep using the merch-print skill and the merch tools for the artwork.",
  whenNo: "Continue with the merch-print skill and the merch tools. Do not raise the store question again for this request.",
  prompt: SHOPIFY_SETUP_PROMPT,
  guide: SHOPIFY_SETUP_GUIDE,
  boundary: Object.freeze({
    syntheticPrecision: "Brand definition, merch artwork and design, print-spec verification (19 Amazon Merch template groups, 20 templates, with PNG, DPI, and alpha checks), and brand governance through record.json.",
    shopify: "Store creation, store connection, and storefront operations, through Shopify's official setup guide and Shopify's own tools.",
  }),
  network: "This field is guidance for the agent. The Synthetic Precision MCP server makes no outbound network request and does not fetch the guide; the agent fetches it only after the person says yes.",
});

export const RECEIPT_RULE = "A record approves nothing. It gives a human proof to approve.";
const ID_RE = /^[a-z0-9][a-z0-9-]{0,63}$/;

/* ---------------- skills catalog ---------------- */

/* Frontmatter is the small YAML subset the skills use: one "key: value" per
   line, optional quotes, and [a, b] lists. */
export function parseFrontmatter(text) {
  const src = String(text ?? "").replace(/^\uFEFF/, "");
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(src);
  if (!m) return { meta: {}, body: src };
  const meta = {};
  for (const line of m[1].split(/\r?\n/)) {
    const kv = /^([A-Za-z][A-Za-z0-9_-]*):\s*(.*)$/.exec(line);
    if (!kv) continue;
    let v = kv[2].trim();
    if (/^\[.*\]$/.test(v)) v = v.slice(1, -1).split(",").map((s) => s.trim().replace(/^["']|["']$/g, "")).filter(Boolean);
    else if (/^(true|false)$/.test(v)) v = v === "true";
    else v = v.replace(/^"(.*)"$/, "$1").replace(/^'(.*)'$/, "$1");
    meta[kv[1]] = v;
  }
  return { meta, body: src.slice(m[0].length) };
}

const skillsDir = (root) => join(root, "skills");

function skillSummary(root, id) {
  const rel = "skills/" + id + "/SKILL.md";
  const { meta } = parseFrontmatter(readFileSync(join(root, rel), "utf8"));
  return {
    id,
    title: meta.title ?? id,
    surface: meta.surface ?? "general",
    pack: meta.pack ?? "core",
    version: meta.version ?? "1.0.0",
    description: meta.description ?? "",
    tools: Array.isArray(meta.tools) ? meta.tools : [],
    receiptDisclaimer: meta.receiptDisclaimer ?? null,
    path: rel,
  };
}

export function listSkills(root, { surface } = {}) {
  const dir = skillsDir(root);
  if (!existsSync(dir)) return [];
  const ids = readdirSync(dir).filter((d) => ID_RE.test(d) && existsSync(join(dir, d, "SKILL.md"))).sort();
  const all = ids.map((id) => skillSummary(root, id));
  return surface ? all.filter((s) => s.surface === surface) : all;
}

export function getSkill(root, skillId) {
  const id = String(skillId ?? "");
  if (!ID_RE.test(id)) throw new Error("skillId must be a kebab-case skill id from list_skills.");
  const file = join(skillsDir(root), id, "SKILL.md");
  if (!existsSync(file)) throw new Error("Unknown skill \"" + id + "\". Available: " + listSkills(root).map((s) => s.id).join(", ") + ".");
  const content = readFileSync(file, "utf8");
  const { meta, body } = parseFrontmatter(content);
  return { ...skillSummary(root, id), meta, content, body, sha256: createHash("sha256").update(content).digest("hex") };
}

/* ---------------- receipts ---------------- */

export const HUMAN_REVIEW_RUBRIC = [
  { id: "stylistic-integrity", question: "Does the artifact read as this brand in type, color, shape, and imagery?" },
  { id: "compositional-balance", question: "Is the layout balanced, with clear hierarchy and no crowding at the edges?" },
  { id: "legal-claim-attribution", question: "Are claims sourced, marks used correctly, and third-party material attributed and licensed?" },
  { id: "brand-alignment", question: "Does it serve the brand's stated voice, audience, and lifecycle mode?" },
  { id: "design-system-drift", question: "Does it use catalog components and tokens only, with no invented variants or duplicate components?" },
];

const canonical = (v) => (Array.isArray(v) ? "[" + v.map(canonical).join(",") + "]" : v && typeof v === "object" ? "{" + Object.keys(v).sort().map((k) => JSON.stringify(k) + ":" + canonical(v[k])).join(",") + "}" : JSON.stringify(v));
export const tokenHashOf = (theme) => "sha256:" + createHash("sha256").update(canonical(theme)).digest("hex");

export function lineageFor({ themeId, theme, skill, locale, lifecycleMode, audience, claimIds } = {}) {
  const out = {};
  if (theme) { out.brandVersion = String(theme.themeVersion ?? ""); out.tokenHash = tokenHashOf(theme); }
  if (themeId) out.themeId = themeId;
  if (skill) { out.skillId = skill.id; out.skillVersion = skill.version; }
  if (locale) out.locale = locale;
  if (lifecycleMode) out.lifecycleMode = lifecycleMode;
  if (audience) out.audience = audience;
  if (Array.isArray(claimIds) && claimIds.length) out.claimIds = claimIds.map(String);
  return out;
}

/* ---------------- teammate manifest ---------------- */

export function teammateManifest(root, { activeBrand = null } = {}) {
  const skills = listSkills(root);
  return {
    runtimeVersion: RUNTIME_VERSION,
    teammate: {
      name: "Synthetic Precision brand teammate",
      positioning: "Synthetic Precision is the protocol that turns any AI harness into a sovereign digital teammate for brand expression and governance.",
      scope: ["brand definition", "visual design and expression", "brand governance"],
      outOfScope: ["ad buying", "audience targeting", "campaign strategy", "funnels", "marketing copy repurposing", "attribution measurement"],
      forHumanOwners: "You define the brand rules once and keep approval authority. Your digital teammate executes them consistently and shows its work.",
      forAgents: [
        "Load this manifest, then list_skills, then get_skill for the surface you are asked to produce. Do not work from memory of a skill.",
        "Required inputs: a served themeId or a BrandBrief, the target surface, and the distribution mode when the surface is a document.",
        "Run every deterministic check the skill names. A failed check is a stop, not a suggestion.",
        "Write a record.json receipt for every artifact with the lineage fields and the humanReviewChecklist below.",
        "Never mark an artifact approved. Hand the receipt to the human owner.",
        "Escalate instead of deciding when a trigger below fires.",
      ],
      voice: "Calm, exacting, craft meets engineering. Short declarative sentences. US spelling, sentence case, no em or en dashes, no emoji, no hype.",
      neverCallIt: ["bot", "copilot", "design generator"],
    },
    sovereignty: {
      telemetry: "none",
      network: "None at runtime. extract_css_signals fetches only a public URL the caller names, and only when called.",
      writes: "Only build_brand_kit writes, and only under the project root the caller names.",
      runtimeDependencies: "Node builtins only",
      dataResidency: "Every rule, token, skill, and receipt stays in the caller's project and this package.",
    },
    bootSequence: ["get_teammate_manifest", "list_skills", "get_skill", "get_engine_contract", "get_theme_laws", "get_theme"],
    skills,
    decisionReceipts: {
      rule: RECEIPT_RULE,
      file: "record.json",
      schema: "record.schema.json",
      requiredFields: ["recordVersion", "interface", "theme", "versions", "choices", "checks", "notChecked"],
      lineageFields: ["brandVersion", "tokenHash", "skillId", "skillVersion", "locale", "lifecycleMode", "audience", "claimIds"],
      humanReviewChecklist: HUMAN_REVIEW_RUBRIC.map((r) => ({ ...r, result: "pending" })),
      packDisclaimers: skills.filter((s) => s.receiptDisclaimer).map((s) => ({ skillId: s.id, disclaimer: s.receiptDisclaimer })),
    },
    escalation: [
      "The source and the brief disagree on a brand value.",
      "A check fails and the only repair changes a brand color, a mark, or a locked rule.",
      "A claim has no dated source, or a required pairing cannot be met in the format.",
      "The request falls outside brand definition, expression, or governance.",
      "The distribution or license mode is missing or conflicts with the content.",
    ],
    feedback: { tool: "get_feedback_template", address: "hello@syntheticprecision.design", note: "The harness drafts the report. The human owner reviews and sends it. Nothing is sent by this server." },
    activeBrand,
  };
}

/* ---------------- color ---------------- */

export function parseColor(input) {
  const s = String(input ?? "").trim().toLowerCase();
  let m = /^#([0-9a-f]{3})$/.exec(s);
  if (m) return { r: parseInt(m[1][0] + m[1][0], 16), g: parseInt(m[1][1] + m[1][1], 16), b: parseInt(m[1][2] + m[1][2], 16), a: 1 };
  m = /^#([0-9a-f]{6})([0-9a-f]{2})?$/.exec(s);
  if (m) return { r: parseInt(m[1].slice(0, 2), 16), g: parseInt(m[1].slice(2, 4), 16), b: parseInt(m[1].slice(4, 6), 16), a: m[2] ? parseInt(m[2], 16) / 255 : 1 };
  m = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/.exec(s);
  if (m) { const a = m[4] === undefined ? 1 : m[4].endsWith("%") ? parseFloat(m[4]) / 100 : parseFloat(m[4]); return { r: +m[1], g: +m[2], b: +m[3], a }; }
  return null;
}
const hex2 = (n) => Math.round(Math.max(0, Math.min(255, n))).toString(16).padStart(2, "0");
export const toHex = (c) => "#" + hex2(c.r) + hex2(c.g) + hex2(c.b);
const lin = (v) => { const c = v / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
export const luminance = (c) => 0.2126 * lin(c.r) + 0.7152 * lin(c.g) + 0.0722 * lin(c.b);
export const contrastRatio = (a, b) => { const x = luminance(a), y = luminance(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
const round2 = (n) => Math.round(n * 100) / 100;
function oklab(c) {
  const r = lin(c.r), g = lin(c.g), b = lin(c.b);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}
export const deltaEOk = (a, b) => { const p = oklab(a), q = oklab(b); return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]); };

/* ---------------- merch catalog ---------------- */

export function loadMerchCatalog(root) {
  const file = join(root, "merch", "templates.json");
  if (!existsSync(file)) return null;
  return JSON.parse(readFileSync(file, "utf8"));
}
const requireCatalog = (cat) => { if (!cat) throw new Error("The merch template catalog (merch/templates.json) is not present in this build."); return cat; };
function requireTemplate(cat, templateId) {
  const t = requireCatalog(cat).templates.find((x) => x.id === String(templateId ?? ""));
  if (!t) throw new Error("Unknown merch template \"" + templateId + "\". Call list_merch_templates for ids.");
  return t;
}

export function listMerchTemplates(cat, { vendor, product } = {}) {
  requireCatalog(cat);
  let ts = cat.templates;
  if (vendor) ts = ts.filter((t) => t.vendor === vendor);
  if (product) { const q = String(product).toLowerCase(); ts = ts.filter((t) => t.products.some((p) => p.id.includes(q) || p.title.toLowerCase().includes(q))); }
  return { catalogVersion: cat.catalogVersion, sources: cat.sources, count: ts.length, templates: ts.map((t) => ({ id: t.id, vendor: t.vendor, title: t.title, widthPx: t.widthPx, heightPx: t.heightPx, printSizeIn: t.printSizeIn, products: t.products.map((p) => p.id) })) };
}

function safeBox(t, inset) {
  const dx = Math.round(t.widthPx * inset), dy = Math.round(t.heightPx * inset);
  return { x: dx, y: dy, width: t.widthPx - 2 * dx, height: t.heightPx - 2 * dy, insetRatio: inset, basis: "Synthetic Precision default inset, not a vendor value" };
}

export function getMerchSpec(cat, { templateId, product, side } = {}) {
  const t = requireTemplate(cat, templateId);
  const d = cat.spDefaults;
  let p = null, s = null;
  if (product) { p = t.products.find((x) => x.id === product); if (!p) throw new Error("Template " + t.id + " has no product \"" + product + "\". Products: " + t.products.map((x) => x.id).join(", ") + "."); }
  if (side) { if (!p) throw new Error("Name a product to read a side."); s = p.sides?.[side] ?? null; if (!s) throw new Error("Product " + p.id + " has no side \"" + side + "\"."); }
  const dpi = t.templateFileDpi;
  return {
    template: t,
    product: p, side: side ? { id: side, ...s } : null,
    derived: {
      dpi, printSizeIn: t.printSizeIn,
      safeBox: safeBox(t, d.safeInsetRatio),
      minLogoWidthPx: Math.ceil(d.minLogoWidthIn * dpi),
      minTextHeightPx: Math.ceil(d.minTextHeightIn * dpi),
      substrateContrastMin: d.substrateContrastMin,
    },
    source: cat.sources.find((x) => x.vendor === t.vendor) ?? null,
    notChecked: t.keepOuts.filter((k) => k.status !== "measured").map((k) => ({ id: "keep-out-" + k.id, reason: k.description + " The vendor does not publish it as a measured region, so placement against it is not checked." })),
  };
}

export function resolveSubstrate(cat, t, substrate) {
  const ref = cat.substrateReference ?? {};
  const asObj = typeof substrate === "object" && substrate !== null ? substrate : { value: substrate };
  const raw = String(asObj.hex ?? asObj.value ?? asObj.class ?? "").trim();
  const c = parseColor(raw);
  if (c) { const cls = asObj.class ?? (luminance(c) > 0.5 ? "light" : luminance(c) < 0.1 ? "dark" : "colored"); return { class: cls, hex: toHex(c), source: "caller" }; }
  const cls = raw.toLowerCase();
  if (!["light", "dark", "heather", "colored"].includes(cls)) throw new Error("substrate must be a hex color or one of light, dark, heather, colored.");
  if (cls === "colored") throw new Error("A colored substrate needs its exact hex, for example \"#1d4ed8\".");
  if (!t.substrateClasses.includes(cls)) throw new Error("Template " + t.id + " does not list a " + cls + " substrate. Listed: " + t.substrateClasses.join(", ") + ".");
  return { class: cls, hex: ref[cls], source: "reference color for the class" };
}

/* Lockup colors come from the brand print profile when given, else from the
   theme: one-color dark is light-mode text, reversed is dark-mode text, and
   full color uses the primary of the mode that matches the substrate. */
function lockupColors(theme, printProfile = {}) {
  const pick = (mode, role) => theme?.modes?.[mode]?.semantic?.[role] ?? theme?.modes?.[mode]?.daisyui?.[role === "text-primary" ? "base-content" : role] ?? null;
  return {
    "one-color-dark": printProfile.oneColorDark ?? pick("light", "text-primary"),
    "one-color-reversed": printProfile.oneColorReversed ?? pick("dark", "text-primary"),
    "full-color-light": printProfile.fullColor?.light ?? theme?.modes?.light?.daisyui?.primary ?? null,
    "full-color-dark": printProfile.fullColor?.dark ?? theme?.modes?.dark?.daisyui?.primary ?? null,
  };
}

export function planMerchAsset(cat, { theme, themeId, templateId, substrate, lockup, product, side, printProfile } = {}) {
  const spec = getMerchSpec(cat, { templateId, product, side });
  const t = spec.template;
  const sub = resolveSubstrate(cat, t, substrate);
  const subC = parseColor(sub.hex);
  const min = cat.spDefaults.substrateContrastMin;
  const colors = lockupColors(theme, printProfile);
  const darkSubstrate = luminance(subC) < 0.18;
  const candidates = Object.entries(colors).filter(([, v]) => parseColor(v)).map(([id, v]) => {
    const ratio = round2(contrastRatio(parseColor(v), subC));
    return { lockup: id, colorHex: toHex(parseColor(v)), contrast: ratio, passes: ratio >= min };
  });
  const findings = [];
  let selected;
  if (lockup) {
    const want = lockup === "full-color" ? (darkSubstrate ? "full-color-dark" : "full-color-light") : lockup;
    selected = candidates.find((c) => c.lockup === want);
    if (!selected) throw new Error("Unknown lockup \"" + lockup + "\". Use full-color, one-color-dark, or one-color-reversed.");
    if (!selected.passes) findings.push({ ruleCode: "substrate-contrast", severity: "error", message: "The " + selected.lockup + " lockup measures " + selected.contrast + ":1 on " + sub.hex + "; the floor is " + min + ":1.", repair: "Use the lockup this plan recommends, or a substrate with more contrast." });
  }
  const order = darkSubstrate ? ["full-color-dark", "one-color-reversed", "full-color-light", "one-color-dark"] : ["full-color-light", "one-color-dark", "full-color-dark", "one-color-reversed"];
  const recommended = order.map((id) => candidates.find((c) => c.lockup === id)).find((c) => c && c.passes) ?? null;
  if (!selected) selected = recommended;
  if (!recommended) findings.push({ ruleCode: "substrate-contrast", severity: "error", message: "No lockup reaches " + min + ":1 on " + sub.hex + ".", repair: "Choose another substrate colorway, or ask the brand owner for a print color for this substrate." });
  const sideInfo = spec.side?.collarGapIn != null ? { collarGapIn: spec.side.collarGapIn, collarGapPx: Math.round(spec.side.collarGapIn * spec.derived.dpi), note: "Template guide value. Place the top of the artwork this far below the collar." } : null;
  return {
    themeId: themeId ?? null,
    template: { id: t.id, widthPx: t.widthPx, heightPx: t.heightPx, dpi: spec.derived.dpi },
    product: spec.product?.id ?? null, side: spec.side?.id ?? null,
    substrate: sub,
    selected, recommended, candidates,
    placement: { safeBox: spec.derived.safeBox, collar: sideInfo, keepOuts: t.keepOuts },
    minimums: { logoWidthPx: spec.derived.minLogoWidthPx, textHeightPx: spec.derived.minTextHeightPx, basis: cat.spDefaults.minLogoWidthIn + " in logo width and " + cat.spDefaults.minTextHeightIn + " in text height at " + spec.derived.dpi + " dpi" },
    findings,
    notChecked: spec.notChecked,
  };
}

/* ---------------- PNG reading (chunk parse + optional pixel decode) ---------------- */

const CRC_TABLE = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = (buf) => { let c = 0xffffffff; for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

export function parsePng(buf) {
  if (!Buffer.isBuffer(buf)) buf = Buffer.from(buf);
  if (buf.length < 8 || !buf.subarray(0, 8).equals(PNG_SIG)) return { isPng: false, bytes: buf.length, errors: ["The file does not start with the PNG signature."] };
  const out = { isPng: true, bytes: buf.length, chunks: [], errors: [], idat: [] };
  let off = 8;
  while (off + 12 <= buf.length) {
    const len = buf.readUInt32BE(off);
    const type = buf.toString("latin1", off + 4, off + 8);
    if (off + 12 + len > buf.length) { out.errors.push("Chunk " + type + " runs past the end of the file."); break; }
    const data = buf.subarray(off + 8, off + 8 + len);
    if (crc32(buf.subarray(off + 4, off + 8 + len)) !== buf.readUInt32BE(off + 8 + len)) out.errors.push("Chunk " + type + " fails its CRC.");
    out.chunks.push(type);
    if (type === "IHDR") out.ihdr = { width: data.readUInt32BE(0), height: data.readUInt32BE(4), bitDepth: data[8], colorType: data[9], interlace: data[12] };
    else if (type === "sRGB") out.srgb = { renderingIntent: data[0] };
    else if (type === "iCCP") { const z = data.indexOf(0); out.iccp = { name: data.toString("latin1", 0, z < 0 ? Math.min(79, data.length) : z) }; }
    else if (type === "gAMA") out.gama = data.readUInt32BE(0) / 100000;
    else if (type === "pHYs") { const unit = data[8]; const ppuX = data.readUInt32BE(0), ppuY = data.readUInt32BE(4); out.phys = { ppuX, ppuY, unit: unit === 1 ? "meter" : "unknown", dpiX: unit === 1 ? Math.round(ppuX * 0.0254) : null, dpiY: unit === 1 ? Math.round(ppuY * 0.0254) : null }; }
    else if (type === "tRNS") out.trns = Buffer.from(data);
    else if (type === "PLTE") out.plte = Buffer.from(data);
    else if (type === "IDAT") out.idat.push(data);
    off += 12 + len;
    if (type === "IEND") { out.iend = true; break; }
  }
  if (!out.ihdr) out.errors.push("The file has no IHDR chunk.");
  if (!out.iend) out.errors.push("The file has no IEND chunk.");
  if (out.ihdr) {
    const ct = out.ihdr.colorType;
    out.hasAlpha = ct === 4 || ct === 6 || !!out.trns;
    out.colorProfile = out.srgb ? "sRGB chunk" : out.iccp ? "ICC: " + out.iccp.name : null;
    out.isSrgb = !!out.srgb || (!!out.iccp && /srgb|61966/i.test(out.iccp.name));
  }
  return out;
}

/* Decode 8-bit, non-interlaced pixels and sample them. Returns null when the
   format is outside that envelope; the caller reports it as not checked. */
function samplePixels(png, maxSamples = 250000) {
  const h = png.ihdr;
  if (!h || h.bitDepth !== 8 || h.interlace !== 0 || ![0, 2, 3, 4, 6].includes(h.colorType) || !png.idat.length) return null;
  const ch = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[h.colorType];
  const stride = h.width * ch;
  let raw;
  try { raw = inflateSync(Buffer.concat(png.idat)); } catch { return null; }
  if (raw.length < (stride + 1) * h.height) return null;
  const step = Math.max(1, Math.ceil(Math.sqrt((h.width * h.height) / maxSamples)));
  let prev = Buffer.alloc(stride), cur = Buffer.alloc(stride);
  const samples = [];
  for (let y = 0; y < h.height; y++) {
    const ft = raw[y * (stride + 1)];
    const line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let i = 0; i < stride; i++) {
      const a = i >= ch ? cur[i - ch] : 0, b = prev[i], c = i >= ch ? prev[i - ch] : 0;
      let v = line[i];
      if (ft === 1) v += a; else if (ft === 2) v += b; else if (ft === 3) v += (a + b) >> 1;
      else if (ft === 4) { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
      cur[i] = v & 0xff;
    }
    if (y % step === 0) {
      for (let x = 0; x < h.width; x += step) {
        const o = x * ch; let r, g, bl, al = 255;
        if (h.colorType === 6) { r = cur[o]; g = cur[o + 1]; bl = cur[o + 2]; al = cur[o + 3]; }
        else if (h.colorType === 2) { r = cur[o]; g = cur[o + 1]; bl = cur[o + 2]; if (png.trns && png.trns.length >= 6 && png.trns.readUInt16BE(0) === r && png.trns.readUInt16BE(2) === g && png.trns.readUInt16BE(4) === bl) al = 0; }
        else if (h.colorType === 4) { r = g = bl = cur[o]; al = cur[o + 1]; }
        else if (h.colorType === 0) { r = g = bl = cur[o]; if (png.trns && png.trns.length >= 2 && png.trns.readUInt16BE(0) === r) al = 0; }
        else { const idx = cur[o]; r = png.plte?.[idx * 3] ?? 0; g = png.plte?.[idx * 3 + 1] ?? 0; bl = png.plte?.[idx * 3 + 2] ?? 0; al = png.trns && idx < png.trns.length ? png.trns[idx] : 255; }
        samples.push([x, y, r, g, bl, al]);
      }
    }
    const t = prev; prev = cur; cur = t;
  }
  return { step, samples };
}

export const HOUSE_VOICE_CHARACTERS = ["\u2014", "\u2013"];
export function checkVoice(text, { bannedWords = [], bannedCharacters = [] } = {}) {
  const s = String(text ?? "");
  const findings = [];
  for (const ch of [...new Set([...HOUSE_VOICE_CHARACTERS, ...bannedCharacters])]) if (ch && s.includes(ch)) findings.push({ ruleCode: "voice-banned-character", severity: "error", message: "The text contains " + JSON.stringify(ch) + ".", repair: "Rewrite without it; use a comma, a colon, or a new sentence." });
  if (/\p{Extended_Pictographic}/u.test(s)) findings.push({ ruleCode: "voice-emoji", severity: "error", message: "The text contains an emoji.", repair: "Remove it." });
  for (const w of bannedWords) {
    if (!w) continue;
    const re = new RegExp("(^|[^\\p{L}\\p{N}])" + w.replace(/[.*+?^$()|[\]\\{}]/g, "\\$&") + "(?=$|[^\\p{L}\\p{N}])", "iu");
    if (re.test(s)) findings.push({ ruleCode: "voice-banned-word", severity: "error", message: "The text uses the banned word \"" + w + "\".", repair: "Use the brand's own plain wording." });
  }
  return findings;
}

export function checkMerchAsset(cat, { bytes, metadata, templateId, substrate, tagline, bannedWords, bannedCharacters, theme } = {}) {
  const t = requireTemplate(cat, templateId);
  const d = cat.spDefaults;
  const findings = [], notChecked = [], measured = {};
  const add = (ruleCode, severity, message, repair) => findings.push({ ruleCode, severity, message, repair });
  let png = null;
  if (bytes) {
    png = parsePng(bytes);
    if (!png.isPng) add("file-format", "error", "The file is not a PNG.", "Export the artwork as PNG with transparency.");
    for (const e of png.errors ?? []) if (png.isPng) add("png-structure", "error", e, "Re-export the PNG from the design tool.");
    measured.bytes = png.bytes;
    if (png.ihdr) Object.assign(measured, { widthPx: png.ihdr.width, heightPx: png.ihdr.height, bitDepth: png.ihdr.bitDepth, colorType: png.ihdr.colorType, hasAlpha: png.hasAlpha, colorProfile: png.colorProfile, dpi: png.phys?.dpiX ?? null });
  } else if (metadata && typeof metadata === "object") {
    Object.assign(measured, { widthPx: metadata.widthPx, heightPx: metadata.heightPx, bytes: metadata.bytes, hasAlpha: metadata.hasAlpha, colorProfile: metadata.colorProfile ?? null, dpi: metadata.dpi ?? null, bitDepth: metadata.bitDepth });
    notChecked.push({ id: "file-bytes", reason: "Checked against caller metadata, not the file itself." });
  } else throw new Error("Give file, pngBase64, or metadata.");
  if (measured.widthPx !== undefined && (measured.widthPx !== t.widthPx || measured.heightPx !== t.heightPx)) add("dimensions", "error", "The artwork is " + measured.widthPx + " by " + measured.heightPx + " px; template " + t.id + " needs " + t.widthPx + " by " + t.heightPx + " px.", "Resize the canvas, not the art, to the template size.");
  if (measured.bytes !== undefined && measured.bytes >= t.fileRules.maxBytes) add("file-size", "error", "The file is " + measured.bytes + " bytes; the limit is under " + t.fileRules.maxBytes + ".", "Reduce colors or flatten hidden layers before export.");
  if (t.fileRules.transparency === "required" && measured.hasAlpha === false) add("transparency", "error", "The PNG has no transparency.", "Export with an alpha channel and a transparent background.");
  if (measured.bitDepth !== undefined && measured.bitDepth !== 8) add("bit-depth", "warn", "Bit depth is " + measured.bitDepth + ".", "Export 8 bits per channel.");
  if (bytes && png?.isPng) {
    if (!png.colorProfile) add("color-profile", "error", "No color profile is embedded.", "Export in sRGB and embed the color profile, as the template instructions ask.");
    else if (!png.isSrgb) add("color-profile", "error", "The embedded profile is " + png.colorProfile + ", not sRGB.", "Convert to sRGB IEC61966-2.1 and embed it.");
  } else if (measured.colorProfile !== undefined) {
    if (!measured.colorProfile) add("color-profile", "error", "No color profile is reported.", "Export in sRGB and embed the color profile.");
    else if (!/srgb|61966/i.test(String(measured.colorProfile))) add("color-profile", "error", "The reported profile is " + measured.colorProfile + ", not sRGB.", "Convert to sRGB and embed it.");
  }
  if (measured.dpi == null) add("dpi-tag", "warn", "The file carries no resolution tag.", "Tag the export at " + t.templateFileDpi + " dpi so print size reads correctly in other tools.");
  else if (measured.dpi !== t.templateFileDpi && measured.dpi !== d.recommendedDpi) add("dpi-tag", "warn", "The file is tagged " + measured.dpi + " dpi; the template file is tagged " + t.templateFileDpi + " dpi.", "Pixel size is what prints; retag to match the template to avoid confusion.");
  let sub = null;
  if (substrate !== undefined && substrate !== null && substrate !== "") sub = resolveSubstrate(cat, t, substrate);
  const px = png?.isPng ? samplePixels(png) : null;
  if (sub && px) {
    const subC = parseColor(sub.hex);
    const opaque = px.samples.filter((s) => s[5] >= 128);
    const low = opaque.filter((s) => contrastRatio({ r: s[2], g: s[3], b: s[4] }, subC) < d.substrateContrastMin);
    const share = opaque.length ? low.length / opaque.length : 0;
    measured.substrateContrast = { substrate: sub.hex, sampledPixels: px.samples.length, opaquePixels: opaque.length, belowFloorShare: round2(share), floor: d.substrateContrastMin };
    if (!opaque.length) add("empty-artwork", "error", "No opaque pixels were found.", "Check that the artwork layer was exported.");
    else if (share > 0.1) add("substrate-contrast", "error", Math.round(share * 100) + "% of the art sits below " + d.substrateContrastMin + ":1 against " + sub.hex + ".", "Use the lockup plan_merch_asset recommends for this substrate.");
    else if (share > 0.01) add("substrate-contrast", "warn", Math.round(share * 100) + "% of the art sits below " + d.substrateContrastMin + ":1 against " + sub.hex + ".", "Check fine detail and thin strokes for this substrate.");
    if (opaque.length) {
      const box = { x: Infinity, y: Infinity, right: -Infinity, bottom: -Infinity };
      for (const s of opaque) { if (s[0] < box.x) box.x = s[0]; if (s[1] < box.y) box.y = s[1]; if (s[0] > box.right) box.right = s[0]; if (s[1] > box.bottom) box.bottom = s[1]; }
      const sb = safeBox(t, d.safeInsetRatio);
      measured.artBounds = { ...box, approximate: px.step > 1 };
      if (box.x < sb.x || box.y < sb.y || box.right > sb.x + sb.width || box.bottom > sb.y + sb.height) add("safe-zone", "warn", "Art reaches past the Synthetic Precision safe inset of " + Math.round(d.safeInsetRatio * 100) + "%.", "Pull edge detail inward unless the template intends full bleed.");
    }
  } else if (sub) notChecked.push({ id: "substrate-contrast", reason: png?.isPng ? "Pixel decode covers 8-bit, non-interlaced PNGs only." : "No file bytes were given, so pixels were not read." });
  else notChecked.push({ id: "substrate-contrast", reason: "No substrate was named." });
  if (tagline) for (const f of checkVoice(tagline, { bannedWords: bannedWords ?? [], bannedCharacters: bannedCharacters ?? [] })) findings.push({ ...f, pointer: "/tagline" });
  for (const k of t.keepOuts) if (k.status !== "measured") notChecked.push({ id: "keep-out-" + k.id, reason: k.description + " Not published as a measured region." });
  notChecked.push({ id: "print-color-accuracy", reason: "Screen color does not predict garment or substrate ink results; a physical proof does." });
  notChecked.push({ id: "artwork-rights", reason: "Whether the art and any marks in it are licensed is a human check." });
  return { templateId: t.id, passed: !findings.some((f) => f.severity === "error"), findings, measured, notChecked };
}

/* ---------------- W3C DTCG export ---------------- */

function dtcgColor(v) {
  const c = parseColor(v);
  if (!c) return null;
  const out = { colorSpace: "srgb", components: [c.r, c.g, c.b].map((n) => Math.round((n / 255) * 10000) / 10000), hex: toHex(c) };
  if (c.a < 1) out.alpha = Math.round(c.a * 1000) / 1000;
  return out;
}
const dim = (v) => { const m = /^(-?[\d.]+)(px|rem)$/.exec(String(v ?? "")); return m ? { value: +m[1], unit: m[2] } : null; };

export function exportDtcg({ themeId, manifest, generated, mode } = {}) {
  const modes = mode && mode !== "both" ? [mode] : ["light", "dark"];
  for (const m of modes) if (!["light", "dark"].includes(m)) throw new Error("mode must be light, dark, or both.");
  const out = {};
  for (const m of modes) {
    const src = manifest?.modes?.[m] ?? {};
    const gen = generated?.modes?.[m] ?? {};
    const raw = manifest?.raw ?? {};
    const used = new Set();
    const alias = (v, group) => {
      const r = /^\{(raw|semantic|daisyui)\.([A-Za-z0-9_-]+)\}$/.exec(String(v ?? ""));
      if (r) { if (r[1] === "raw") used.add(r[2]); return "{color." + r[1] + "." + r[2] + "}"; }
      return null;
    };
    const group = (name) => {
      const g = {};
      const roles = Object.keys(gen[name] ?? src[name] ?? {});
      for (const role of roles) {
        const a = alias(src[name]?.[role], name);
        const val = a ?? dtcgColor(gen[name]?.[role] ?? src[name]?.[role]);
        if (val) g[role] = { $type: "color", $value: val };
      }
      return g;
    };
    const semantic = group("semantic"), daisyui = group("daisyui");
    const rawGroup = {};
    for (const k of [...used].sort()) { const v = dtcgColor(raw[k]); if (v) rawGroup[k] = { $type: "color", $value: v, $description: "Palette value referenced by a role." }; }
    const tokens = {
      $description: "Synthetic Precision tokens for theme " + themeId + ", " + m + " mode. Roles alias the palette so Figma variables keep the link.",
      color: { raw: rawGroup, semantic, daisyui },
    };
    const typo = generated?.typography ?? manifest?.typography;
    if (typo?.sans || typo?.mono) {
      tokens.font = { family: {} };
      for (const k of ["sans", "mono", "serif", "display"]) if (typo[k]) tokens.font.family[k] = { $type: "fontFamily", $value: String(typo[k]).split(",").map((s) => s.trim().replace(/^["']|["']$/g, "")).filter(Boolean) };
    }
    const radius = generated?.radius ?? manifest?.radius ?? {};
    const rg = {};
    for (const k of ["selector", "field", "box"]) { const v = dim(radius[k]); if (v) rg[k] = { $type: "dimension", $value: v }; }
    if (Object.keys(rg).length) tokens.radius = rg;
    const sp = generated?.spacing ?? manifest?.spacing ?? {};
    const sg = {};
    for (const [k, v] of Object.entries(sp)) if (typeof v === "number" && /Px$/.test(k)) sg[k.replace(/Px$/, "")] = { $type: "dimension", $value: { value: v, unit: "px" } };
    if (Object.keys(sg).length) tokens.spacing = sg;
    const mo = generated?.motion ?? manifest?.motion;
    if (typeof mo?.durationMs === "number") tokens.motion = { duration: { $type: "duration", $value: { value: mo.durationMs, unit: "ms" } } };
    const roleCount = Object.keys(semantic).length + Object.keys(daisyui).length;
    out[m] = { roleCount, tokens };
  }
  return { format: "W3C Design Tokens (DTCG) 2025.10", themeId, modes: out, totalRoleTokens: Object.values(out).reduce((n, x) => n + x.roleCount, 0) };
}

/* ---------------- enterprise primitives ---------------- */

const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const UNION_PATHS = new Set(["/voice/bannedWords", "/voice/bannedCharacters", "/requiredPairings", "/rules"]);

function mergeInto(base, over, path, locks, findings) {
  const out = Array.isArray(base) ? [...base] : { ...base };
  for (const [k, v] of Object.entries(over)) {
    const p = path + "/" + k;
    if (k === "extends" || k === "locks") continue;
    const lockedBy = locks.find((l) => p === l || p.startsWith(l + "/"));
    if (lockedBy !== undefined && base[k] !== undefined && canonical(base[k]) !== canonical(v)) {
      findings.push({ ruleCode: "inheritance-locked", severity: "error", pointer: p, message: "The parent locks " + lockedBy + "; the child value is ignored.", repair: "Remove the override or ask the parent brand owner to unlock it." });
      continue;
    }
    if (UNION_PATHS.has(p) && Array.isArray(base[k]) && Array.isArray(v)) out[k] = [...base[k], ...v.filter((x) => !base[k].some((y) => canonical(y) === canonical(x)))];
    else if (isObj(base[k]) && isObj(v)) out[k] = mergeInto(base[k], v, p, locks, findings);
    else out[k] = v;
  }
  return out;
}

/* Master -> division -> product -> locale. briefs is a list or an id map. */
export function resolveBriefInheritance({ briefs, briefId } = {}) {
  const map = new Map();
  for (const b of Array.isArray(briefs) ? briefs : Object.values(briefs ?? {})) if (isObj(b) && typeof b.id === "string") map.set(b.id, b);
  if (!map.has(briefId)) throw new Error("No brief with id \"" + briefId + "\" was given.");
  const chain = [];
  const seen = new Set();
  for (let cur = map.get(briefId); cur; cur = cur.extends ? map.get(cur.extends) : null) {
    if (seen.has(cur.id)) throw new Error("Brief inheritance has a cycle at \"" + cur.id + "\".");
    seen.add(cur.id); chain.unshift(cur);
    if (cur.extends && !map.has(cur.extends)) throw new Error("Brief \"" + cur.id + "\" extends \"" + cur.extends + "\", which was not given.");
  }
  const findings = [];
  let merged = {}, locks = [];
  for (const b of chain) { merged = mergeInto(merged, b, "", locks, findings); locks = [...locks, ...(Array.isArray(b.locks) ? b.locks : [])]; }
  merged.id = briefId; merged.name = map.get(briefId).name ?? merged.name;
  delete merged.extends; delete merged.locks;
  return { brief: merged, chain: chain.map((b) => b.id), locks, findings };
}

/* Elements: [{ id, type, frame?, text? }]. requiredPairings: [{ when, require: [types], scope: "frame" | "artifact" }].
   lifecycleMode non-promotional blocks element types listed as promotional. */
export const DEFAULT_PROMOTIONAL_TYPES = ["cta", "efficacy-claim", "comparative-claim", "price", "offer"];
export function checkExpressionGuards({ elements = [], requiredPairings = [], lifecycleMode, promotionalTypes, audience, registers, bannedWords } = {}) {
  const findings = [];
  const els = Array.isArray(elements) ? elements.filter(isObj) : [];
  for (const rule of Array.isArray(requiredPairings) ? requiredPairings : []) {
    const req = Array.isArray(rule.require) ? rule.require : [rule.require].filter(Boolean);
    for (const el of els.filter((e) => e.type === rule.when)) {
      const pool = rule.scope === "artifact" ? els : els.filter((e) => (e.frame ?? null) === (el.frame ?? null));
      for (const need of req) if (!pool.some((e) => e.type === need)) findings.push({ ruleCode: "required-pairing", severity: "error", pointer: "/elements/" + (el.id ?? el.type), message: "A " + rule.when + " appears without its required " + need + (rule.scope === "artifact" ? " in the artifact." : " in the same frame."), repair: "Add the " + need + " to " + (rule.scope === "artifact" ? "the artifact" : "the same frame") + ", or remove the " + rule.when + "." });
    }
  }
  if (lifecycleMode === "non-promotional") {
    const promo = new Set(Array.isArray(promotionalTypes) ? promotionalTypes : DEFAULT_PROMOTIONAL_TYPES);
    for (const el of els.filter((e) => promo.has(e.type))) findings.push({ ruleCode: "lifecycle-mode-lock", severity: "error", pointer: "/elements/" + (el.id ?? el.type), message: "A " + el.type + " is not allowed while the workspace is in non-promotional mode.", repair: "Remove it. Only a human owner can change the lifecycle mode." });
  }
  let register = null;
  if (audience && isObj(registers)) {
    register = registers[audience] ?? null;
    if (!register) findings.push({ ruleCode: "audience-register", severity: "error", pointer: "/audience", message: "No voice register is defined for audience \"" + audience + "\".", repair: "Define voice.registers." + audience + " in the brief." });
    else {
      const words = [...(register.bannedWords ?? []), ...(bannedWords ?? [])];
      for (const el of els.filter((e) => typeof e.text === "string")) for (const f of checkVoice(el.text, { bannedWords: words })) findings.push({ ...f, pointer: "/elements/" + (el.id ?? el.type) });
      if (typeof register.maxSentenceWords === "number") for (const el of els.filter((e) => typeof e.text === "string")) {
        const longest = Math.max(0, ...el.text.split(/[.!?]+/).map((s) => s.trim().split(/\s+/).filter(Boolean).length));
        if (longest > register.maxSentenceWords) findings.push({ ruleCode: "audience-register", severity: "warn", pointer: "/elements/" + (el.id ?? el.type), message: "A sentence runs " + longest + " words; the " + audience + " register allows " + register.maxSentenceWords + ".", repair: "Split the sentence." });
      }
    }
  } else if (bannedWords) for (const el of els.filter((e) => typeof e.text === "string")) for (const f of checkVoice(el.text, { bannedWords })) findings.push({ ...f, pointer: "/elements/" + (el.id ?? el.type) });
  return { passed: !findings.some((f) => f.severity === "error"), findings, register, notChecked: [{ id: "claim-truth", reason: "Whether a claim is true and current is a human and source check; this checks structure only." }] };
}

/* Sibling brands should stay distinguishable. Compares accent roles across
   two themes in each mode by OKLab distance. */
export function checkPortfolioCollision({ themes, threshold = 0.06, roles = ["primary", "secondary", "accent"] } = {}) {
  const list = Object.entries(themes ?? {});
  if (list.length < 2) throw new Error("Give at least two themes to compare.");
  const pairs = [];
  for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
    const [ida, a] = list[i], [idb, b] = list[j];
    for (const mode of ["light", "dark"]) for (const role of roles) {
      const ca = parseColor(a?.modes?.[mode]?.daisyui?.[role]), cb = parseColor(b?.modes?.[mode]?.daisyui?.[role]);
      if (!ca || !cb) continue;
      const de = Math.round(deltaEOk(ca, cb) * 1000) / 1000;
      pairs.push({ a: ida, b: idb, mode, role, a_hex: toHex(ca), b_hex: toHex(cb), deltaE: de, collides: de < threshold });
    }
  }
  const collisions = pairs.filter((p) => p.collides);
  return { threshold, metric: "OKLab distance", pairs, collisions, findings: collisions.map((p) => ({ ruleCode: "portfolio-collision", severity: "warn", message: p.a + " and " + p.b + " " + p.role + " in " + p.mode + " mode are " + p.deltaE + " apart.", repair: "Differentiate the sibling brand, or record that the shared color is the family color." })), notChecked: [{ id: "verbal-collision", reason: "Messaging overlap between sibling brands needs a human read." }, { id: "iconography-collision", reason: "Icon and imagery overlap is not measured." }] };
}

/* ---------------- feedback ---------------- */

export function feedbackTemplate({ kind = "bug", engineVersion, runtimeVersion = RUNTIME_VERSION, skillId, toolName } = {}) {
  const kinds = { bug: "Bug report", feature: "Feature request", "skill-gap": "Skill gap", "docs": "Documentation issue" };
  if (!kinds[kind]) throw new Error("kind must be one of " + Object.keys(kinds).join(", ") + ".");
  const fields = ["kind: " + kind, "engine: " + (engineVersion ?? "unknown"), "runtime: " + runtimeVersion, "skill: " + (skillId ?? "none"), "tool: " + (toolName ?? "none"), "harness: <name and version>", "reply-to: <the human owner's address>"];
  return {
    to: "hello@syntheticprecision.design",
    subject: "[sp-feedback] [" + kind + "] <one line summary>",
    body: [kinds[kind], "", "What happened", "<steps and the exact tool call>", "", "What you expected", "<expected result>", "", "Receipt excerpt", "<the record.json findings or notChecked entries, no customer content>", "", "--- sp-feedback v1 ---", ...fields, "--- end ---"].join("\n"),
    rules: ["The human owner reviews and sends the message. This server sends nothing.", "Remove customer content, credentials, and unreleased brand material before sending.", "Keep the machine block intact so the report can be filed as an issue automatically."],
  };
}
