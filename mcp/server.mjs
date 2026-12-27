#!/usr/bin/env node
/* ============================================================
   Synthetic Precision, machine-first brand-expression engine.
   Protocol adapter: MCP (JSON-RPC 2.0) over newline-delimited
   stdio. MCP is one adapter; the same versioned JSON contracts
   (catalog, theme manifests, CompositionPlan, validation
   results) are usable through any other adapter.

   Surface (design.md, MCP query contracts):
     get_engine_contract          theme-agnostic grammar
     get_theme_laws({themeId})    theme-scoped law
     get_theme({themeId, mode})   resolved theme output (generated)
     list_themes()                available theme manifests
     get_theme_schema()           schema + role registry + contrast matrix
     validate_theme({manifest})   side-effect-free manifest validation
     validate_composition({plan}) the AI-native handshake
     list_catalog({...})          catalog discovery with optional theme context
     get_principles / get_writing / get_setup / check_compliance

   Brand intake and build surface (docs/brand-intake.md):
     get_brand_intake_guide       procedure + BrandBrief schema
     extract_css_signals          color/type/shape evidence from a site's CSS
     import_daisyui_theme         daisyUI theme block -> BrandBrief
     derive_theme({brief})        brief -> manifest + decision report
     build_brand_kit              writes the kit into the caller's project
     get_component({name})        one catalog entry, in full, with markup
     list_page_blueprints / get_page_blueprint
     inspect_page({html})         the final static check

   Brand runtime v1.1 (lib/brand_runtime.mjs):
     list_skills / get_skill      the modular skills catalog in skills/
     get_teammate_manifest        sovereign digital-teammate bootstrap
     list_merch_templates / get_merch_spec / plan_merch_asset / check_merch_asset
     export_dtcg                  W3C Design Tokens per mode
     resolve_brand_brief / check_expression_guards / check_portfolio_collision
     get_feedback_template        human-sent feedback email

   Every tool response carries a versions envelope
   { engine, catalog, theme, daisyui }; theme is { id, themeVersion }
   when a theme is in play and null for engine-only calls.

   Runtime purity: imports only node:* builtins plus local
   zero-dependency modules (the composition and compliance cores,
   the build-generated standalone validator, and ../lib/*).
   Starts and serves with an empty node_modules. Two tools reach
   outside the process, and only when called: extract_css_signals
   reads a public URL the caller names, and build_brand_kit writes
   files under the project root the caller names.
   ============================================================ */

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { createInterface } from "node:readline";
import { validateComposition, ENGINE_VERSION } from "./composition_core.mjs";
import { validateThemeManifest } from "./validators.gen.mjs";
import { checkCompliance } from "./compliance_core.mjs";
import { deriveTheme } from "../lib/derive_theme.mjs";
import { resolveThemeLaw as resolveLaw, effectiveRules, explainNotChecked, SEVERITY_OF_LEVEL } from "../lib/theme_laws.mjs";
import { extractCssSignals, stylesFromHtml } from "../lib/css_signals.mjs";
import { fetchSiteCss } from "../lib/fetch_site.mjs";
import { briefFromDaisyTheme } from "../lib/daisy_import.mjs";
import { assembleKit, writeKit } from "../lib/brand_kit.mjs";
import { slugOfEntry } from "../lib/kitchen_sink.mjs";
import { inspectPage } from "../lib/inspect_page.mjs";
import { existsSync, statSync } from "node:fs";
import { isAbsolute } from "node:path";
import { loadKnowledge } from "../lib/knowledge.mjs";
import { RUNTIME_VERSION, MERCH_STORE_HANDOFF, listSkills, getSkill, teammateManifest, lineageFor, loadMerchCatalog, listMerchTemplates, getMerchSpec, planMerchAsset, checkMerchAsset, exportDtcg, resolveBriefInheritance, checkExpressionGuards, checkPortfolioCollision, feedbackTemplate } from "../lib/brand_runtime.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = dirname(HERE); // mcp/ lives at the repo root
const PROTOCOL_VERSION = "2025-06-18";
const SERVER_INFO = { name: "synthetic-precision", version: ENGINE_VERSION };

const read = (rel) => readFileSync(join(ROOT, rel), "utf8");
const readJson = (rel) => JSON.parse(read(rel));
const knowledge = loadKnowledge(ROOT);
const DEFAULT_THEME_ID = "default";
const intake = readJson("mcp/brand_intake.json");
const loadBlueprints = () => readJson("mcp/blueprints.json");

/* Contracts are read per call so the server never drifts from disk. */
const loadCatalog = () => readJson("catalog.json");
const loadThemes = () => readJson("mcp/theme.gen.json");
const loadThemeSchema = () => readJson("themes/theme.schema.json");
const loadContrastMatrix = () => readJson("themes/contrast-matrix.json");

/* ---------- versions envelope (Req 6.4) ---------- */

function versionsEnvelope(themeRef) {
  const catalog = loadCatalog();
  return {
    engine: ENGINE_VERSION,
    catalog: catalog.catalogVersion,
    theme: themeRef ?? null,
    daisyui: catalog.daisyuiVersion,
  };
}

function themeRef(themeId) {
  if (!themeId) return null;
  const entry = loadThemes().themes?.[themeId];
  return { id: themeId, themeVersion: entry ? entry.themeVersion : null };
}

function requireTheme(themeId) {
  const themes = loadThemes().themes ?? {};
  const entry = themes[themeId];
  if (!entry) {
    throw new Error(`Unknown themeId "${themeId}". Served themes: ${Object.keys(themes).join(", ")}.`);
  }
  return entry;
}

/* ---------- theme law: authored, or derived from the theme's own data ----------
   lib/theme_laws.mjs resolves it: a theme with a themes/<id>.law.json file
   keeps that authored law (lib/knowledge.mjs); every other served theme gets law derived from its
   record in mcp/theme.gen.json, the contrast matrix, daisyUI's radius roles,
   and its tokens/<id>.css when present. The theme's ruleLevels are applied,
   and notChecked comes from mcp/known_gaps.json. Returns null when the id is
   neither authored nor served. */
const readThemeManifest = (themeId) => { const t = readOptional("themes/" + themeId + ".theme.json"); return t ? JSON.parse(t) : null; };
const readOptional = (rel) => { const abs = join(ROOT, rel); return existsSync(abs) ? readFileSync(abs, "utf8") : null; };
const loadKnownGaps = () => readJson("mcp/known_gaps.json");
const loadRadiusRoles = () => readJson("daisyui/radius-roles.gen.json");

function resolveThemeLaw(themeId) {
  return resolveLaw({
    themeId,
    knowledge,
    themes: loadThemes().themes ?? {},
    matrix: loadContrastMatrix(),
    readText: readOptional,
    radiusRoles: loadRadiusRoles(),
    knownGaps: loadKnownGaps(),
  });
}

const summarizeRules = (law) =>
  effectiveRules(law).map((r) => ({
    id: r.id, level: r.level, severity: SEVERITY_OF_LEVEL[r.level] ?? null, levelFrom: r.levelFrom,
    message: r.message, fix: r.fix, ...(r.basis ? { basis: r.basis } : {}), ...(r.enableAs ? { enableAs: r.enableAs } : {}),
  }));

/* ---------- role registry (from the frozen theme schema) ---------- */

function roleRegistry() {
  const schema = loadThemeSchema();
  const modeMap = schema.$defs.modeMap.properties;
  return {
    semantic: modeMap.semantic.required,
    daisyui: modeMap.daisyui.required,
  };
}

/* ---------- WCAG contrast (same math as scripts/generate_theme.mjs) ---------- */

const hexToRgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
const lum = (hex) => {
  const [r, g, b] = hexToRgb(hex).map((c) => (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const ratio = (a, b) => {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
const THRESHOLDS = { text: 4.5, ui: 3 };

/* ---------- validate_theme (side-effect-free, Req 12.4) ---------- */

const resolveRawRef = (manifest, v) => {
  const m = /^\{raw\.(.+)\}$/.exec(String(v));
  if (!m) return v;
  return manifest.raw?.[m[1]];
};

function contrastFindings(manifest) {
  const findings = [];
  const matrix = loadContrastMatrix();
  for (const mode of ["dark", "light"]) {
    const modeMap = manifest.modes?.[mode];
    if (!modeMap || typeof modeMap !== "object") continue;
    const pick = (ref) => {
      const [ns, role] = ref.split(".");
      const table = ns === "s" ? modeMap.semantic : modeMap.daisyui;
      if (!table || table[role] === undefined) return { value: undefined, pointer: null };
      return {
        value: resolveRawRef(manifest, table[role]),
        pointer: `/modes/${mode}/${ns === "s" ? "semantic" : "daisyui"}/${role}`,
      };
    };
    for (const pair of matrix.pairs) {
      const fg = pick(pair.fg);
      const bg = pick(pair.bg);
      if (fg.value === undefined || bg.value === undefined) continue; // schema findings cover missing roles
      const required = THRESHOLDS[pair.threshold];
      if (!/^#[0-9a-fA-F]{6}$/.test(fg.value) || !/^#[0-9a-fA-F]{6}$/.test(bg.value)) {
        findings.push({
          category: "contrast", ruleCode: "contrast-unresolvable", severity: "error",
          pointer: fg.pointer,
          repair: `Matrix pair ${pair.fg} on ${pair.bg} (${mode}) requires solid 6-digit hex values to verify the ${required}:1 threshold.`,
        });
        continue;
      }
      const measured = Math.round(ratio(fg.value, bg.value) * 100) / 100;
      if (measured < required) {
        findings.push({
          category: "contrast", ruleCode: "contrast-threshold", severity: "error",
          pointer: fg.pointer,
          repair: `${pair.fg} on ${pair.bg} (${mode}) measures ${measured}:1; the ${pair.threshold} threshold requires ${required}:1. Supply a compliant ${mode}-mode value.`,
        });
      }
    }
  }
  return findings;
}

function validateTheme(manifest) {
  const findings = [];
  if (manifest === null || typeof manifest !== "object" || Array.isArray(manifest)) {
    findings.push({
      category: "schema", ruleCode: "theme-schema", severity: "error", pointer: "/",
      repair: "The manifest must be a JSON object conforming to themes/theme.schema.json.",
    });
    return { valid: false, findings };
  }

  /* 1. schema (compiled standalone module; ajv stays a devDependency) */
  if (!validateThemeManifest(manifest)) {
    for (const e of validateThemeManifest.errors ?? []) {
      findings.push({
        category: "schema", ruleCode: "theme-schema", severity: "error",
        pointer: e.instancePath || "/",
        repair: `Fix schema violation: ${e.message ?? "invalid"}${e.params ? ` ${JSON.stringify(e.params)}` : ""}`,
      });
    }
  }

  /* 2. R8 naming rules, reported explicitly even though the schema also rejects them */
  const name = manifest.name;
  if (typeof name === "string" && (["light", "dark", "system"].includes(name) || /-(light|dark|system)$/.test(name))) {
    findings.push({
      category: "naming", ruleCode: "r8-flattened-identifier", severity: "error", pointer: "/name",
      repair: `"${name}" encodes a mode. Theme ids never equal light/dark/system and never end in -light/-dark/-system; name the customer, not the mode.`,
    });
  }

  /* 3. contrast matrix (same math and thresholds the generator enforces) */
  findings.push(...contrastFindings(manifest));

  return { valid: findings.length === 0, findings };
}

/* ---------- compliance linter (engine law + theme law, Req 8.3/8.4) ----------
   The rule engine lives in ./compliance_core.mjs, shared verbatim with
   scripts/lint_compliance.mjs; rule definitions live in mcp/knowledge.json.
   This server contributes only the protocol surface. */

/* ---------- catalog discovery ---------- */

function resolveTokenRef(theme, ref) {
  if (ref.startsWith("s.")) {
    const role = ref.slice(2);
    return { dark: theme.modes.dark.semantic[role] ?? null, light: theme.modes.light.semantic[role] ?? null };
  }
  if (ref.startsWith("d.")) {
    const role = ref.slice(2);
    return { dark: theme.modes.dark.daisyui[role] ?? null, light: theme.modes.light.daisyui[role] ?? null };
  }
  const radiusMap = { "--radius-selector": "selector", "--radius-field": "field", "--radius-box": "box" };
  if (radiusMap[ref]) {
    const v = theme.radius?.[radiusMap[ref]] ?? null;
    return { dark: v, light: v };
  }
  return null;
}

function listCatalog(args) {
  const catalog = loadCatalog();
  let entries = catalog.components;
  if (args.layer) entries = entries.filter((c) => c.layer === args.layer);
  if (args.supportStatus) entries = entries.filter((c) => c.supportStatus === args.supportStatus);

  const theme = args.themeId ? requireTheme(args.themeId) : null;
  const mapped = entries.map((c) => {
    const out = { id: c.id, name: c.name, version: c.version, layer: c.layer, supportStatus: c.supportStatus };
    if (c.restrictionReason) out.restrictionReason = c.restrictionReason;
    if (theme) {
      out.tokenContext = Object.fromEntries(
        (c.tokenMapping ?? []).map((ref) => [ref, resolveTokenRef(theme, ref)]),
      );
    }
    return out;
  });
  return {
    catalogVersion: catalog.catalogVersion,
    daisyuiVersion: catalog.daisyuiVersion,
    count: mapped.length,
    entries: mapped,
  };
}

/* ---------- tools ---------- */

/* Text arguments are capped so one oversized call cannot stall the server. */
const MAX_TEXT_ARG = 2 * 1024 * 1024;
const MAX_PNG_ARG = 4 * 1024 * 1024;
const textArg = (value, name, max = MAX_TEXT_ARG) => {
  const s = String(value ?? "");
  if (s.length > max) throw new Error(`${name} is larger than ${max} characters; send a smaller excerpt.`);
  return s;
};

const withVersions = (themeIdOrNull, payload) => ({
  versions: versionsEnvelope(themeIdOrNull ? themeRef(themeIdOrNull) : null),
  ...payload,
});

/* Components whose open state locks page scroll (daisyUI sets overflow
   hidden on the root while a modal or a non-persistent drawer is open). */
const SCROLL_LOCK_SLUGS = new Set(["modal", "drawer", "side-panel"]);
const SCROLL_LOCK_NOTE = "While this component is open (modal-open, a .modal dialog with the open attribute, a checked modal-toggle, or a checked drawer-toggle on a drawer without drawer-open) daisyUI locks page scroll on the root element by design. Ship it closed and let the user open it. The example draws its open modals with the kitchen sink's own ks-modal-static wrapper, which exists only on that page: in your page use <dialog class=\"modal\"> opened with showModal(), or the modal-toggle checkbox pattern.";

const TOOLS = {
  get_engine_contract: {
    description:
      "Get the Synthetic Precision engine contract: the theme-agnostic grammar every theme and composition obeys. Covers semantic-token-only styling, the required theme roles (frozen registry), mode behavior including system, contrast thresholds, focus and reduced-motion and accessibility rules, and the composition constraints. Call this first; it names no customer.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    handler: () => {
      const matrix = loadContrastMatrix();
      return withVersions(null, {
        grammar: knowledge.engine,
        requiredThemeRoles: roleRegistry(),
        contrast: { thresholds: THRESHOLDS, matrixVersion: matrix.matrixVersion, pairs: matrix.pairs, exemptions: matrix.exemptions },
        principles: knowledge.principles,
      });
    },
  },
  get_theme_laws: {
    description:
      "Get the theme-scoped law for one served theme by id (list_themes names them). A theme that ships a hand-written law file serves that authored law. Every other theme's law, including the built-in default and synthetic-precision themes, is derived from its own manifest: typefaces by role, radii, elevation, motion, both modes' colors, and the measured contrast of every matrix pair with the tightest called out. Radius is bound to role: each daisyUI component role (box, field, selector) and any theme role (for example a logo mark) has its token. The response says lawSource (authored or derived), lists complianceRules with each rule's level (law fails a check, derived warns, hint advises, off does not run) and the fix, any ruleLevels overrides from the theme file, the contrast adjustments the theme records, and notChecked: what the checker cannot check for this theme and why. Theme law is never engine law: another theme carries different expression.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["themeId"],
      properties: { themeId: { type: "string", description: "Theme id from list_themes, e.g. default or synthetic-precision." } },
    },
    handler: (args) => {
      const themeId = String(args?.themeId ?? "");
      requireTheme(themeId);
      const law = resolveThemeLaw(themeId);
      if (!law) throw new Error(`No theme law is registered for "${themeId}".`);
      return withVersions(themeId, {
        themeId,
        lawSource: law.source,
        laws: law.laws,
        brand: law.brand,
        writing: law.writing,
        complianceRules: summarizeRules(law),
        derivedFrom: law.derivedFrom,
        ...(law.overrides.length ? { overrides: law.overrides } : {}),
        notChecked: law.notChecked,
      });
    },
  },
  get_theme: {
    description:
      "Get a theme's resolved output from the generated mcp/theme.gen.json (single source of truth; never an independent copy). mode dark|light returns that resolved output; mode system or omitted returns BOTH resolved outputs keyed dark and light, and the caller resolves the preference.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["themeId"],
      properties: {
        themeId: { type: "string", description: "Theme id, e.g. default." },
        mode: { type: "string", enum: ["dark", "light", "system"], description: "dark|light returns that mode; system or omitted returns both." },
      },
    },
    handler: (args) => {
      const themeId = String(args?.themeId ?? "");
      const entry = requireTheme(themeId);
      const mode = args?.mode;
      const modes = mode === "dark" || mode === "light"
        ? { [mode]: entry.modes[mode] }
        : { dark: entry.modes.dark, light: entry.modes.light };
      return withVersions(themeId, {
        themeId,
        themeVersion: entry.themeVersion,
        daisyuiVersion: entry.daisyuiVersion,
        requestedMode: mode ?? "system",
        modes,
        typography: entry.typography,
        spacing: entry.spacing,
        radius: entry.radius,
        elevation: entry.elevation,
        motion: entry.motion,
        motifs: entry.motifs,
        assets: entry.assets,
      });
    },
  },
  list_themes: {
    description:
      "Enumerate the served theme manifests: id, themeVersion, the daisyUI version each was validated against, and lawSource (authored or derived) with the number of check_compliance rules each theme carries. Engine-only call; the versions envelope carries theme null.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    handler: () => {
      const themes = loadThemes().themes ?? {};
      return withVersions(null, {
        themes: Object.entries(themes).map(([id, t]) => {
          const law = resolveThemeLaw(id);
          return {
            id, themeVersion: t.themeVersion, daisyuiVersion: t.daisyuiVersion,
            lawSource: law?.source ?? null,
            complianceRuleCount: law ? effectiveRules(law).filter((r) => r.level !== "off").length : 0,
          };
        }),
      });
    },
  },
  get_theme_schema: {
    description:
      "Get themes/theme.schema.json verbatim plus the frozen semantic role registry and the normative contrast matrix. This is everything a theme-authoring client (for example a Theme Roller) needs to build a candidate manifest for validate_theme.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    handler: () => withVersions(null, {
      schema: loadThemeSchema(),
      roleRegistry: roleRegistry(),
      contrastMatrix: loadContrastMatrix(),
    }),
  },
  validate_theme: {
    description:
      "Validate a candidate theme manifest, side-effect-free: schema (compiled validator), R8 naming rules (no light/dark/system ids, no flattened theme-mode identifiers), and the contrast matrix with the same WCAG math generation enforces. Returns valid|invalid with machine-addressable findings { ruleCode, severity, pointer, repair }. Nothing is written.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["manifest"],
      properties: { manifest: { type: "object", description: "A candidate ThemeManifest document." } },
    },
    handler: (args) => withVersions(null, validateTheme(args?.manifest)),
  },
  validate_composition: {
    description:
      "Validate a CompositionPlan (composition.schema.json) against the serving contract: schema, expected-version alignment, component and recipe resolution, slot structure, class inventories, accessibility obligations, and governance (restricted components need a per-instance rationale). Returns valid|invalid with typed machine-addressable findings, the resolved theme/token context, and the versions envelope. Never throws on an invalid plan.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["plan"],
      properties: { plan: { type: "object", description: "The CompositionPlan to validate." } },
    },
    handler: (args) => validateComposition(args?.plan ?? {}),
  },
  list_catalog: {
    description:
      "Enumerate catalog entries (catalog.json, catalogVersion 2): id, name, version, layer (daisyui-inventory | sp-overlay | sp-extension), and supportStatus (pass-through | brand-governed | enhanced | restricted, with restrictionReason where restricted). Optional filters: layer, supportStatus. Pass themeId to add each entry's theme-resolved token context per mode.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        layer: { type: "string", enum: ["daisyui-inventory", "sp-overlay", "sp-extension"], description: "Optional layer filter." },
        supportStatus: { type: "string", enum: ["pass-through", "brand-governed", "enhanced", "restricted"], description: "Optional support-status filter." },
        themeId: { type: "string", description: "Optional: resolve each entry's tokenMapping against this theme." },
      },
    },
    handler: (args) => withVersions(args?.themeId ?? null, listCatalog(args ?? {})),
  },
  get_principles: {
    description:
      "Get the Synthetic Precision design principles: the 'why' above the engine grammar and the theme laws. Use them to decide anything the served rules do not yet cover. Engine-level; names no customer.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    handler: () => withVersions(null, { principles: knowledge.principles, designWorkflow: knowledge.designWorkflow }),
  },
  get_writing: {
    description:
      "Get a theme's writing guidelines (verbal identity is THEME law, not engine law): voice and tone, controlled lexicon, mechanics, microcopy patterns, and claims discipline, when the theme declares them. Query before writing copy under a theme. A theme that declares no writing guidelines returns writing: null and a note; the built-in themes declare none.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: { themeId: { type: "string", description: "Theme id from list_themes. Default default." } },
    },
    handler: (args) => {
      const themeId = String(args?.themeId ?? DEFAULT_THEME_ID);
      const writing = knowledge.themes?.[themeId]?.writing ?? null;
      return withVersions(themeId, writing
        ? { themeId, writing }
        : { themeId, writing: null, note: 'Theme "' + themeId + '" declares no writing guidelines. Write plain, specific copy and follow the engine principles (get_principles).' });
    },
  },
  get_setup: {
    description:
      "Get the setup contract for wiring Synthetic Precision into an application: install with npx synthetic-precision init, the built-in themes (default, synthetic-precision) and the --theme flag, fonts (copied into sp/fonts/ only with --theme synthetic-precision), the CSS entry, where the per-interface record lives (sp/records/<id>.record.json), and the two-attribute consumer contract (data-theme=\"<theme id>\", for example default, data-mode=\"dark|light|system\"; omitted mode defaults to system; subtree overrides via nested data-mode).",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    handler: () => withVersions(null, { setup: knowledge.setup, designWorkflow: knowledge.designWorkflow }),
  },
  check_compliance: {
    description:
      "Lint a CSS / HTML / copy snippet. Engine law is checked unconditionally (no external font/CDN calls); theme law is checked for the named theme, any served theme (default: default). A theme with a hand-written law file applies that authored law. Every other theme carries rules derived from its own data: role-bound radii (the right token for a card, a button, a badge), named typefaces, raw palette hex, and shadows on a flat theme. Only level law fails a check; derived warns, hint advises, and a theme can change any theme rule's level. get_theme_laws lists the rules for a theme before you write. Returns { compliant, errors, warnings, hints, findings, notChecked, scope } with line numbers; every finding names its rule, its level, where the rule and the level came from, the message, the fix, and for derived rules the basis in the theme data. notChecked lists what could not be checked and why; nothing unchecked is reported as a pass.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["source"],
      properties: {
        source: { type: "string", description: "The CSS, HTML, or copy to check." },
        themeId: { type: "string", description: "Theme whose law to apply: any id from list_themes. Default default." },
      },
    },
    handler: (args) => {
      const themeId = String(args?.themeId ?? DEFAULT_THEME_ID);
      const result = checkCompliance(textArg(args?.source, "source"), themeId, knowledge, resolveThemeLaw(themeId) ?? undefined);
      return withVersions(themeId, { ...result, notChecked: explainNotChecked(result.notChecked, loadKnownGaps()) });
    },
  },
  /* ---------- brand intake and build ---------- */
  get_brand_intake_guide: {
    description:
      "Start here to turn a brand source into a theme: a brand guidelines PDF, an agency deck, a website, an image, or a daisyUI theme. Returns the intake procedure, the extraction rules, the BrandBrief schema, and a worked example. The reader of the source writes the brief; the engine derives both modes and every role, enforces contrast, and reports each value it adjusted for a person to approve.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    handler: () => withVersions(null, { ...intake, briefSchema: readJson("brand-brief.schema.json") }),
  },
  extract_css_signals: {
    description:
      "Read a website's CSS and report the evidence a brand brief is built from: the CSS frameworks detected (signals.frameworks), colors ranked by use (fill, text, edge) and labeled by origin (framework-default for a detected framework's stock value, framework-overridden for a framework token the site changed, site for the rest), brand-like custom properties, font families and @font-face files, corner radii, shadows, whether a dark mode exists, and ranked candidates for primary, secondary, backgrounds, typeface, and radius. Framework defaults are never offered as a brand candidate; they are listed under candidates.excludedAsFrameworkDefault. Pass url to have the server fetch the page and the stylesheets it links (public http or https only), or pass css or html you already have. With url, source.citation is a ready sources entry for the brief: it carries retrievedAt and a contentSha256 of the HTML and CSS as fetched. Candidates are evidence, not decisions.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        url: { type: "string", description: "Public page URL to read." },
        css: { type: "string", description: "CSS text to analyze instead of fetching." },
        html: { type: "string", description: "HTML whose inline <style> blocks should be analyzed." },
      },
    },
    handler: async (args) => {
      if (args?.url) {
        const site = await fetchSiteCss(String(args.url));
        const urls = [site.source.url, ...site.source.stylesheetsRead.map((s) => s.url)];
        return withVersions(null, { source: site.source, signals: extractCssSignals(site.css, { urls }) });
      }
      const css = [textArg(args?.css, "css"), args?.html ? stylesFromHtml(textArg(args.html, "html"), "http://localhost/").inline : ""].join("\n");
      if (!css.trim()) throw new Error("Pass url, css, or html.");
      return withVersions(null, { source: { inline: true }, signals: extractCssSignals(css) });
    },
  },
  import_daisyui_theme: {
    description:
      "Convert a daisyUI theme into a BrandBrief. Accepts one or two theme blocks in daisyUI's own syntax (the theme generator's export, or stock theme CSS): one light, one dark, or just one. The theme's own role values become exact per-mode overrides. A theme that ships one color scheme yields one stated mode; derive_theme supplies the other and flags it for a human decision.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["css"],
      properties: {
        css: { type: "string", description: "The daisyUI theme block or blocks." },
        id: { type: "string", description: "Theme id to use. Defaults to the theme's name." },
        name: { type: "string", description: "Brand display name." },
      },
    },
    handler: (args) => withVersions(null, briefFromDaisyTheme(textArg(args?.css, "css"), { id: args?.id, name: args?.name })),
  },
  derive_theme: {
    description:
      "Derive a complete theme manifest from a BrandBrief, side-effect-free. Produces both modes, all semantic and daisyUI roles, and typography, radius, and elevation; every pairing in the contrast matrix is met by moving lightness only, never hue. Returns the manifest, its validation result, and a report: each role's source (brief, derived, or adjusted), the adjustments with the value they replaced and the measured ratio, the gaps in the source, and a plain-language list for human review. Nothing is written.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["brief"],
      properties: { brief: { type: "object", description: "A BrandBrief; see get_brand_intake_guide." } },
    },
    handler: (args) => {
      const out = deriveTheme(args?.brief);
      if (!out.valid) return withVersions(null, { valid: false, findings: out.findings });
      return withVersions(null, { valid: true, manifest: out.manifest, validation: validateTheme(out.manifest), report: out.report });
    },
  },
  build_brand_kit: {
    description:
      "Build a brand's whole kit from a BrandBrief and write it into a project: design.md (the agent-facing brief with provenance, status draft), theme.json, theme.css, the engine stylesheet, kitchen-sink.html (every catalog component rendered in the brand, both modes, with the list of decisions that need a person), the brief, and the derivation report, plus the logo and font files the brief points at. Also refreshes DESIGN.md at the project root so a project with several brands lists them all. Writes only under projectRoot; default folder sp/themes/<id>/. Returns the paths written and the review list, never the file contents.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["brief", "projectRoot"],
      properties: {
        brief: { type: "object", description: "A BrandBrief." },
        projectRoot: { type: "string", description: "Absolute path of the project to write into." },
        outDir: { type: "string", description: "Folder inside the project. Default sp/themes/<id>." },
        sourceDir: { type: "string", description: "Folder that logo, font, and source paths in the brief resolve against, and must stay inside. Default projectRoot." },
        writeIndex: { type: "boolean", description: "Refresh the root DESIGN.md index. Default true." },
        overwriteApproved: { type: "boolean", description: "Replace a kit whose design.md records a person's approval. Default false: the build is refused so an approval is never silently replaced by a draft. Set only when the person asked for it." },
        generatedAt: { type: "string", description: "ISO 8601 timestamp to record. Default now." },
        extractionModel: { type: "string", description: "Identifier of the model that read the source, recorded as provenance." },
      },
    },
    handler: (args) => {
      const projectRoot = String(args?.projectRoot ?? "");
      if (!isAbsolute(projectRoot) || !existsSync(projectRoot) || !statSync(projectRoot).isDirectory()) {
        throw new Error("projectRoot must be the absolute path of an existing directory.");
      }
      const generatedAt = args?.generatedAt ?? new Date().toISOString();
      const kit = assembleKit(args?.brief, { sourceDir: args?.sourceDir ?? projectRoot, generatedAt, actor: "mcp/build_brand_kit", extractionModel: args?.extractionModel, validateManifest: (m) => validateTheme(m).findings });
      if (!kit.valid) return withVersions(null, { written: false, findings: kit.findings });
      const result = writeKit(kit, { projectRoot, outDir: args?.outDir, writeIndex: args?.writeIndex, generatedAt, overwriteApproved: args?.overwriteApproved === true });
      return withVersions(null, {
        written: true,
        themeId: kit.themeId,
        folder: result.outDir,
        files: result.written,
        index: result.index,
        kitchenSink: { path: `${result.outDir}/kitchen-sink.html`, components: kit.kitchenSink.componentCount, catalogEntriesWithoutSection: kit.kitchenSink.missing },
        status: "draft",
        summary: kit.report.summary,
        humanReview: kit.report.humanReview,
        next: "Show the person kitchen-sink.html and the humanReview list. The theme stays a draft until a named person approves it.",
      });
    },
  },

  /* ---------- building with a theme ---------- */
  get_component: {
    description:
      "Get one catalog component in full: its classes, structured markup skeleton and slots, accessibility obligations, behavior boundary, token mapping, support status, and a ready example fragment written with tokens only (the same fragment the kitchen sink renders). Look up by name (Button), urn, or slug (table-shell). Call this before writing a component's markup instead of recalling it.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["name"],
      properties: {
        name: { type: "string", description: "Entry name, urn id, or slug." },
        themeId: { type: "string", description: "Optional: resolve the entry's token mapping against this theme." },
      },
    },
    handler: (args) => {
      const key = String(args?.name ?? "").trim().toLowerCase();
      const catalog = loadCatalog();
      const entry = catalog.components.find((c) => c.name.toLowerCase() === key || c.id.toLowerCase() === key || slugOfEntry(c) === key);
      if (!entry) throw new Error(`No catalog entry matches "${args?.name}". Call list_catalog for the names.`);
      const slug = slugOfEntry(entry);
      let example = null;
      try { example = read(`kitchen-sink/components/${slug}.html`); } catch { /* an entry without a kitchen-sink fragment still answers */ }
      const out = { component: entry, slug, example, exampleNote: "The example uses {{brand}} where a company name appears and prefixes ids with ks-; replace both in your page." };
      if (SCROLL_LOCK_SLUGS.has(slug)) out.scrollLockNote = SCROLL_LOCK_NOTE;
      if (args?.themeId) {
        const theme = requireTheme(String(args.themeId));
        out.tokenContext = Object.fromEntries((entry.tokenMapping ?? []).map((ref) => [ref, resolveTokenRef(theme, ref)]));
      }
      return withVersions(args?.themeId ?? null, out);
    },
  },
  list_page_blueprints: {
    description:
      "List the page blueprints: section-by-section outlines for common pages (product landing, pricing, dashboard, settings, sign-in, article, list and detail, guided setup), each built only from catalog entries. Choose one by intent, then call get_page_blueprint.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    handler: () => {
      const doc = loadBlueprints();
      return withVersions(null, { note: doc.note, blueprints: doc.blueprints.map((b) => ({ id: b.id, intent: b.intent, sections: b.sections.length })) });
    },
  },
  get_page_blueprint: {
    description:
      "Get one page blueprint: its sections in order, the catalog components each section uses, and the content rule for each. A blueprint is a structure to fill with the brand's own content, then validate with validate_composition and check with inspect_page.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["id"],
      properties: { id: { type: "string", description: "Blueprint id from list_page_blueprints." } },
    },
    handler: (args) => {
      const doc = loadBlueprints();
      const blueprint = doc.blueprints.find((b) => b.id === String(args?.id ?? ""));
      if (!blueprint) throw new Error(`Unknown blueprint "${args?.id}". Available: ${doc.blueprints.map((b) => b.id).join(", ")}.`);
      return withVersions(null, { blueprint });
    },
  },
  inspect_page: {
    description:
      "Inspect a finished HTML page before calling it done. Static checks: theme and mode attributes, inline styles, color literals and palette utilities that bypass the theme, external requests, image alt text, button names, control labels, focus suppression, and document language, title, and viewport. Optionally checks copy against words the brand does not write. Returns done (no errors), a score out of 100, and findings with line numbers and repairs, plus what a static check cannot see.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["html"],
      properties: {
        html: { type: "string", description: "The page source." },
        bannedWords: { type: "array", items: { type: "string" }, description: "Words from the theme's voice rules to flag in copy." },
      },
    },
    handler: (args) => withVersions(null, inspectPage(textArg(args?.html, "html"), { bannedWords: Array.isArray(args?.bannedWords) ? args.bannedWords.filter((w) => typeof w === "string").slice(0, 200) : [] })),
  },

  /* ---------- brand runtime v1.1: skills, teammate, merch, tokens, governance ---------- */
  list_skills: {
    description:
      "List the brand skills this server serves, read from skills/<id>/SKILL.md: id, title, surface, pack, version, description, path, and any receipt disclaimer. A harness loads skills on demand with get_skill instead of from memory. Optional surface filter (for example web, print, documents, social, governance, identity, intake).",
    inputSchema: { type: "object", additionalProperties: false, properties: { surface: { type: "string", description: "Only skills for this surface." } } },
    handler: (args) => {
      const skills = listSkills(ROOT, { surface: args?.surface ? String(args.surface) : undefined });
      return withVersions(null, { runtimeVersion: RUNTIME_VERSION, count: skills.length, skills });
    },
  },
  get_skill: {
    description:
      "Get one brand skill in full: the SKILL.md text, its parsed metadata, and a sha256 of the text to cite in a receipt as the skill version you followed.",
    inputSchema: { type: "object", additionalProperties: false, required: ["skillId"], properties: { skillId: { type: "string", description: "Skill id from list_skills." } } },
    handler: (args) => withVersions(null, { skill: getSkill(ROOT, args?.skillId) }),
  },
  get_teammate_manifest: {
    description:
      "Bootstrap a sovereign digital teammate for brand expression and governance. Returns the teammate role and scope, the contract for agents and the promise to human owners, sovereignty guarantees, the boot sequence, the full skills catalog, decision-receipt rules (record.json fields, lineage fields, the five-point human review checklist, pack disclaimers), escalation triggers, and the feedback route. With themeId, adds the active brand summary and its lineage values. A record approves nothing. It gives a human proof to approve.",
    inputSchema: { type: "object", additionalProperties: false, properties: { themeId: { type: "string", description: "Optional served theme id to summarize as the active brand." } } },
    handler: (args) => {
      const themeId = args?.themeId ? String(args.themeId) : null;
      let activeBrand = null;
      if (themeId) {
        const theme = requireTheme(themeId);
        activeBrand = { themeId, name: readThemeManifest(themeId)?.name ?? themeId, themeVersion: theme.themeVersion, typography: { sans: theme.typography?.sans ?? null, mono: theme.typography?.mono ?? null }, radius: theme.radius, elevation: theme.elevation?.model ?? null, primary: { light: theme.modes.light.daisyui.primary, dark: theme.modes.dark.daisyui.primary }, lineage: lineageFor({ themeId, theme }) };
      }
      return withVersions(themeId, teammateManifest(ROOT, { activeBrand }));
    },
  },
  list_merch_templates: {
    description:
      "List print and merch templates from merch/templates.json: id, vendor, canvas size in px, print size in inches, and products. Filter by vendor or by product text (for example hoodie, mug, poster). Facts only; no vendor file is bundled. For store setup, ask whether the person is setting up or selling through a Shopify store; if yes, the agent follows Shopify's official setup guide at https://www.shopify.com/SKILL.md. This server returns that guidance as storeHandoff and makes no outbound network request.",
    inputSchema: { type: "object", additionalProperties: false, properties: { vendor: { type: "string" }, product: { type: "string" } } },
    handler: (args) => withVersions(null, { ...listMerchTemplates(loadMerchCatalog(ROOT), { vendor: args?.vendor, product: args?.product }), storeHandoff: MERCH_STORE_HANDOFF }),
  },
  get_merch_spec: {
    description:
      "Get one merch template in full: canvas, resolution tag, print size, file rules (PNG, transparency, sRGB, size limit), substrate classes, keep-outs, the collar gap for a product side when the template labels one, the Synthetic Precision safe box, and minimum logo and text sizes in px at the template resolution. For store setup, ask whether the person is setting up or selling through a Shopify store; if yes, the agent follows Shopify's official setup guide at https://www.shopify.com/SKILL.md. This server returns that guidance as storeHandoff and makes no outbound network request.",
    inputSchema: { type: "object", additionalProperties: false, required: ["templateId"], properties: { templateId: { type: "string" }, product: { type: "string" }, side: { type: "string", description: "front, back, or a named panel." } } },
    handler: (args) => withVersions(null, { ...getMerchSpec(loadMerchCatalog(ROOT), { templateId: args?.templateId, product: args?.product, side: args?.side }), storeHandoff: MERCH_STORE_HANDOFF }),
  },
  plan_merch_asset: {
    description:
      "Plan one merch asset deterministically: choose the logo lockup (full-color, one-color-dark, one-color-reversed) for the substrate, measure each lockup's contrast against the substrate (Synthetic Precision floor 3:1), and return the safe-zone placement box, collar offset, keep-outs, and physical minimum sizes. substrate is a hex color or light, dark, heather. printProfile overrides the lockup colors from the brief's logo.print. For store setup, ask whether the person is setting up or selling through a Shopify store; if yes, the agent follows Shopify's official setup guide at https://www.shopify.com/SKILL.md. This server returns that guidance as storeHandoff and makes no outbound network request.",
    inputSchema: {
      type: "object", additionalProperties: false, required: ["themeId", "templateId", "substrate"],
      properties: {
        themeId: { type: "string" }, templateId: { type: "string" }, substrate: { type: "string" },
        lockup: { enum: ["full-color", "one-color-dark", "one-color-reversed"] },
        product: { type: "string" }, side: { type: "string" },
        printProfile: { type: "object", description: "{ oneColorDark, oneColorReversed, fullColor: { light, dark } } hex values from the brief's logo.print." },
      },
    },
    handler: (args) => {
      const themeId = String(args?.themeId ?? "");
      const theme = requireTheme(themeId);
      return withVersions(themeId, { ...planMerchAsset(loadMerchCatalog(ROOT), { theme, themeId, templateId: args?.templateId, substrate: args?.substrate, lockup: args?.lockup, product: args?.product, side: args?.side, printProfile: args?.printProfile ?? {} }), storeHandoff: MERCH_STORE_HANDOFF });
    },
  },
  check_merch_asset: {
    description:
      "Check finished merch artwork against its template before upload. Reads the PNG itself (signature, chunk CRCs, IHDR size, bit depth, alpha, sRGB or ICC profile, pHYs resolution tag, file size) with no external library, decodes 8-bit pixels to measure the share of art below the substrate contrast floor and whether art passes the safe inset, and checks an optional tagline against the brand's banned words and the house characters. Give file (a path), pngBase64, or a metadata object. Returns passed, findings with repairs, measured values, and notChecked. For store setup, ask whether the person is setting up or selling through a Shopify store; if yes, the agent follows Shopify's official setup guide at https://www.shopify.com/SKILL.md. This server returns that guidance as storeHandoff and makes no outbound network request.",
    inputSchema: {
      type: "object", additionalProperties: false, required: ["templateId"],
      properties: {
        templateId: { type: "string" },
        file: { type: "string", description: "Path to the PNG, read only." },
        pngBase64: { type: "string" },
        metadata: { type: "object", description: "{ widthPx, heightPx, bytes, hasAlpha, colorProfile, dpi, bitDepth } when the file is not available." },
        substrate: { type: "string" },
        tagline: { type: "string" },
        bannedWords: { type: "array", items: { type: "string" } },
        bannedCharacters: { type: "array", items: { type: "string" } },
      },
    },
    handler: (args) => {
      let bytes = null;
      if (args?.file) {
        const p = String(args.file);
        if (!existsSync(p) || !statSync(p).isFile()) throw new Error("File not found: " + p);
        if (statSync(p).size > 64 * 1024 * 1024) throw new Error("The file is larger than 64 MB; no merch template accepts it.");
        bytes = readFileSync(p);
      } else if (args?.pngBase64) bytes = Buffer.from(textArg(args.pngBase64, "pngBase64", MAX_PNG_ARG), "base64");
      return withVersions(null, { ...checkMerchAsset(loadMerchCatalog(ROOT), { bytes, metadata: args?.metadata, templateId: args?.templateId, substrate: args?.substrate, tagline: args?.tagline, bannedWords: Array.isArray(args?.bannedWords) ? args.bannedWords.slice(0, 200) : [], bannedCharacters: Array.isArray(args?.bannedCharacters) ? args.bannedCharacters.slice(0, 50) : [] }), storeHandoff: MERCH_STORE_HANDOFF });
    },
  },
  export_dtcg: {
    description:
      "Export a served theme as W3C Design Tokens (DTCG 2025.10) JSON, one token file per mode, for Figma variables and other token tools. Every semantic and daisyUI role is a color token; roles keep their aliases to the palette ({color.raw.<name>}) so the link survives import. Adds font family, radius, spacing, and motion duration tokens.",
    inputSchema: { type: "object", additionalProperties: false, required: ["themeId"], properties: { themeId: { type: "string" }, mode: { enum: ["light", "dark", "both"] } } },
    handler: (args) => {
      const themeId = String(args?.themeId ?? "");
      const generated = requireTheme(themeId);
      return withVersions(themeId, exportDtcg({ themeId, manifest: readThemeManifest(themeId), generated, mode: args?.mode }));
    },
  },
  resolve_brand_brief: {
    description:
      "Resolve hierarchical BrandBrief inheritance (master, division, product, locale). Each brief may name extends and locks (JSON pointers the children may not change). Returns the merged brief, the chain, the locks, and a finding for every child override of a locked value.",
    inputSchema: { type: "object", additionalProperties: false, required: ["briefs", "briefId"], properties: { briefs: { type: "array", items: { type: "object" } }, briefId: { type: "string" } } },
    handler: (args) => withVersions(null, resolveBriefInheritance({ briefs: args?.briefs, briefId: String(args?.briefId ?? "") })),
  },
  check_expression_guards: {
    description:
      "Check an artifact's structure against brand guard rules: required pairings (an element type that must ship with another, in the same frame or the artifact), lifecycle mode locks (non-promotional blocks calls to action and claims), and the audience voice register. Elements are { id, type, frame, text }. Structure only; claim truth is a human check.",
    inputSchema: {
      type: "object", additionalProperties: false, required: ["elements"],
      properties: {
        elements: { type: "array", items: { type: "object" } },
        requiredPairings: { type: "array", items: { type: "object" } },
        lifecycleMode: { type: "string" },
        promotionalTypes: { type: "array", items: { type: "string" } },
        audience: { type: "string" },
        registers: { type: "object" },
        bannedWords: { type: "array", items: { type: "string" } },
      },
    },
    handler: (args) => withVersions(null, checkExpressionGuards(args ?? {})),
  },
  check_portfolio_collision: {
    description:
      "Compare sibling brands for visual collision: primary, secondary, and accent in both modes, measured as OKLab distance. Give two or more served themeIds. Flags pairs closer than the threshold so sister brands stay distinguishable inside one family.",
    inputSchema: { type: "object", additionalProperties: false, required: ["themeIds"], properties: { themeIds: { type: "array", items: { type: "string" }, minItems: 2 }, threshold: { type: "number" } } },
    handler: (args) => {
      const ids = (Array.isArray(args?.themeIds) ? args.themeIds : []).map(String);
      const themes = Object.fromEntries(ids.map((id) => [id, requireTheme(id)]));
      return withVersions(null, checkPortfolioCollision({ themes, threshold: typeof args?.threshold === "number" ? args.threshold : undefined }));
    },
  },
  get_feedback_template: {
    description:
      "Get an email template for a bug report, feature request, skill gap, or documentation issue about Synthetic Precision, addressed to hello@syntheticprecision.design with a machine-readable block. The harness fills it and hands it to the human owner, who reviews and sends it. This server sends nothing.",
    inputSchema: { type: "object", additionalProperties: false, properties: { kind: { enum: ["bug", "feature", "skill-gap", "docs"] }, skillId: { type: "string" }, toolName: { type: "string" } } },
    handler: (args) => withVersions(null, feedbackTemplate({ kind: args?.kind ?? "bug", engineVersion: ENGINE_VERSION, skillId: args?.skillId, toolName: args?.toolName })),
  },
};

/* ---------- MCP / JSON-RPC plumbing ---------- */

function send(msg) {
  process.stdout.write(JSON.stringify(msg) + "\n");
}

function result(id, value) {
  send({ jsonrpc: "2.0", id, result: value });
}

function error(id, code, message) {
  send({ jsonrpc: "2.0", id, error: { code, message } });
}

function handle(msg) {
  const { id, method, params } = msg;
  const isNotification = id === undefined || id === null;

  switch (method) {
    case "initialize":
      return result(id, {
        protocolVersion: params?.protocolVersion || PROTOCOL_VERSION,
        capabilities: { tools: {} },
        serverInfo: SERVER_INFO,
        instructions:
          "Synthetic Precision: a machine-first brand-expression engine served to any AI client through this protocol adapter. The engine owns the semantic grammar; themes own brand expression. Built in: default (daisyUI's stock light and dark) and synthetic-precision; any other theme comes from brand intake. Workflow: get_engine_contract, then get_theme_laws and get_theme for the chosen theme/mode, then list_catalog, then validate_composition on the proposed plan, then render. validate_theme checks candidate manifests; check_compliance lints snippets against engine law plus a named theme's law. To create a theme from a brand source (a guidelines PDF, a website, an image, or a daisyUI theme): get_brand_intake_guide, then derive_theme, then build_brand_kit, which writes the theme, its design brief, and a kitchen-sink page of every component into the caller's project. When building pages: get_component for markup, list_page_blueprints for structure, inspect_page before calling a page done. To run as a sovereign digital teammate for brand expression and governance: get_teammate_manifest, then list_skills and get_skill for the surface at hand; every artifact gets a record.json receipt. A record approves nothing. It gives a human proof to approve. Every response carries a versions envelope. This server knows only the design system, never any product built with it.",
      });

    case "notifications/initialized":
      return; // no response to notifications

    case "ping":
      return result(id, {});

    case "tools/list":
      return result(id, {
        tools: Object.entries(TOOLS).map(([name, t]) => ({
          name,
          description: t.description,
          inputSchema: t.inputSchema,
        })),
      });

    case "tools/call": {
      const name = params?.name;
      const tool = TOOLS[name];
      if (!tool) return error(id, -32602, `Unknown tool: ${name}`);
      const fail = (e) => {
        const payload = { error: e.message, versions: versionsEnvelope(null) };
        return result(id, { content: [{ type: "text", text: JSON.stringify(payload, null, 2) }], isError: true });
      };
      try {
        const value = tool.handler(params?.arguments || {});
        if (value && typeof value.then === "function") {
          return value.then((v) => result(id, { content: [{ type: "text", text: JSON.stringify(v, null, 2) }] })).catch(fail);
        }
        return result(id, { content: [{ type: "text", text: JSON.stringify(value, null, 2) }] });
      } catch (e) {
        return fail(e);
      }
    }

    default:
      if (!isNotification) error(id, -32601, `Method not found: ${method}`);
      return;
  }
}

const rl = createInterface({ input: process.stdin, crlfDelay: Infinity });
rl.on("line", (line) => {
  const trimmed = line.trim();
  if (!trimmed) return;
  let msg;
  try {
    msg = JSON.parse(trimmed);
  } catch {
    return; // ignore non-JSON lines
  }
  try {
    handle(msg);
  } catch (e) {
    if (msg && msg.id !== undefined && msg.id !== null) error(msg.id, -32603, `Internal error: ${e.message}`);
  }
});
