/* ============================================================
   Synthetic Precision theme law: authored or derived, with rule levels.

   The checker holds no opinions of its own. It enforces only what a theme
   declares, and offers everything else as advice. Every rule has a level:

     law      what the theme explicitly declares. The only level that can
              fail a check (severity error).
     derived  follows from the theme's data; comes back as a warning with
              its basis.
     hint     good practice the theme did not ask for. Never fails
              (severity info).
     off      does not run, and is reported in notChecked.

   A theme overrides any theme rule's level in its manifest:
   "ruleLevels": { "<ruleId>": "law" | "derived" | "hint" | "off" }.
   Engine rules are not overridable.

   A theme with hand-written law in themes/<id>.law.json (lib/knowledge.mjs) keeps
   it. Every other served theme gets law derived here from its record in
   mcp/theme.gen.json, the contrast matrix, daisyUI's radius roles
   (daisyui/radius-roles.gen.json), and, when present, its tokens/<id>.css
   (per-role font families the manifest cannot carry yet, R-009).

   What cannot be checked is listed, never passed silently: every law
   carries notChecked, built from the one source list mcp/known_gaps.json.

   No imports: the MCP server stays loadable with an empty node_modules.
   ============================================================ */

export const LEVELS = ["law", "derived", "hint", "off"];
export const SEVERITY_OF_LEVEL = { law: "error", derived: "warn", hint: "info" };
export const levelOfSeverity = (severity) => (severity === "error" ? "law" : severity === "info" ? "hint" : "derived");

const THRESHOLDS = { text: 4.5, ui: 3 };
const DAISY_ROLES = ["box", "field", "selector"];

const GENERIC_FAMILIES = [
  "system-ui", "ui-sans-serif", "ui-serif", "ui-monospace", "ui-rounded", "sans-serif", "serif", "monospace",
  "cursive", "fantasy", "-apple-system", "blinkmacsystemfont", "sf mono", "sfmono-regular", "menlo", "consolas",
  "inherit", "initial", "unset", "revert",
];

const gap = (id, extra) => ({ id, ...(extra ?? {}) });

/* ---------------- contrast (same WCAG math as scripts/generate_theme.mjs) ---------------- */

const hexToRgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
const lum = (hex) => {
  const [r, g, b] = hexToRgb(hex).map((c) => (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
export const contrastRatio = (a, b) => {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
const SOLID_HEX = /^#[0-9a-fA-F]{6}$/;
const round2 = (n) => Math.round(n * 100) / 100;

const roleValue = (resolved, ref) => {
  const [ns, role] = ref.split(".");
  return (ns === "s" ? resolved.semantic : resolved.daisyui)?.[role];
};

export function measureContrast(entry, matrix) {
  return matrix.pairs.map((p) => {
    const row = { pair: p.fg + " on " + p.bg, threshold: p.threshold, required: THRESHOLDS[p.threshold] };
    for (const mode of ["dark", "light"]) {
      const fg = roleValue(entry.modes[mode], p.fg);
      const bg = roleValue(entry.modes[mode], p.bg);
      row[mode] = SOLID_HEX.test(fg ?? "") && SOLID_HEX.test(bg ?? "") ? round2(contrastRatio(fg, bg)) : null;
    }
    return row;
  });
}

/* ---------------- tokens file ---------------- */

export function parseTokenVars(css) {
  const vars = {};
  const text = String(css ?? "").replace(/\/\*[\s\S]*?\*\//g, "");
  for (const m of text.matchAll(/(--[a-z0-9-]+)\s*:\s*([^;{}]+);/gi)) vars[m[1]] = m[2].trim();
  return vars;
}

const unique = (xs) => [...new Set(xs)];
const families = (stack) => String(stack ?? "").split(",").map((x) => x.trim().replace(/^["']|["']$/g, "").trim()).filter(Boolean);

/* ---------------- radius roles ---------------- */

/* role -> { token, value, appliesTo }. A manifest's radiusRoles wins; without
   one, the three daisyUI roles take their values from radius.*, and named
   radius tokens in the tokens file (--<prefix>-radius-<role>) add roles. */
export function radiusRolesOf(entry, vars = {}) {
  const roles = {};
  const declared = entry.radiusRoles;
  if (declared) {
    for (const [role, spec] of Object.entries(declared)) {
      roles[role] = { token: spec.token, value: spec.value ?? entry.radius?.[role] ?? null, appliesTo: spec.appliesTo ?? [], source: "manifest radiusRoles" };
    }
  } else {
    for (const role of DAISY_ROLES) roles[role] = { token: "--radius-" + role, value: entry.radius?.[role] ?? null, appliesTo: [], source: "manifest radius." + role };
    for (const [k, v] of Object.entries(vars)) {
      const m = /^--[a-z0-9]+-radius-([a-z0-9-]+)$/.exec(k);
      if (m && /^\d*\.?\d+(px|rem)$/i.test(v) && !roles[m[1]]) roles[m[1]] = { token: k, value: v, appliesTo: [], source: "tokens file " + k };
    }
  }
  return roles;
}

/* ---------------- derivation ---------------- */

export function deriveThemeLaw({ themeId, entry, matrix, tokensCss, radiusClassRoles }) {
  const vars = parseTokenVars(tokensCss);
  const hasTokens = Boolean(tokensCss);
  const manifestRef = "themes/" + themeId + ".theme.json";
  const tokensRef = "tokens/" + themeId + ".css";
  const typo = entry.typography ?? {};
  const radius = entry.radius ?? {};
  const elevation = entry.elevation ?? {};

  const byRole = {};
  for (const [role, spec] of Object.entries(typo.roles ?? {})) {
    const prefix = role.split("-")[0];
    const tokenVar = "--font-" + prefix;
    const fromTokens = vars[tokenVar];
    const stack = fromTokens ?? (prefix === "mono" ? typo.mono : typo.sans);
    byRole[role] = {
      family: families(stack)[0] ?? null,
      weight: spec.weight,
      size: spec.size,
      source: fromTokens ? tokensRef + " " + tokenVar : "manifest typography." + (prefix === "mono" ? "mono" : "sans"),
    };
  }
  const stacks = [typo.sans, typo.mono, ...Object.entries(vars).filter(([k]) => k.startsWith("--font-")).map(([, v]) => v)];
  const allFamilies = unique(stacks.flatMap(families));
  const genericSet = new Set(GENERIC_FAMILIES);
  const named = allFamilies.filter((f) => !genericSet.has(f.toLowerCase()));

  const roles = radiusRolesOf(entry, vars);
  const classRoles = { ...(radiusClassRoles ?? {}) };
  for (const [role, spec] of Object.entries(roles)) for (const cls of spec.appliesTo) classRoles[cls] = role;
  const rolesForRule = Object.fromEntries(Object.entries(roles).map(([r, s]) => [r, { token: s.token, value: s.value }]));

  const paletteHex = new Set();
  const collect = (v) => { if (typeof v === "string" && SOLID_HEX.test(v)) paletteHex.add(v.slice(1).toLowerCase()); };
  for (const mode of ["dark", "light"]) {
    Object.values(entry.modes[mode].semantic).forEach(collect);
    Object.values(entry.modes[mode].daisyui).forEach(collect);
  }
  paletteHex.delete("ffffff");
  paletteHex.delete("000000");

  const contrast = measureContrast(entry, matrix);
  const margin = (r) => Math.min(...["dark", "light"].map((m) => (r[m] === null ? Infinity : r[m] / r.required)));
  const tightest = [...contrast].sort((a, b) => margin(a) - margin(b)).slice(0, 5)
    .map((r) => ({ pair: r.pair, threshold: r.threshold, required: r.required, dark: r.dark, light: r.light }));

  const radiusText = Object.entries(roles).map(([r, s]) => r + " " + s.value + " (var(" + s.token + "))").join(", ");

  /* ---- rules ---- */
  const rules = [];
  rules.push({
    id: "theme-radius-role", level: "law", kind: "radius-role", check: "role",
    roles: rolesForRule, classRoles,
    message: "Radius does not match the element's role.",
    fix: "Use the role's token. " + themeId + " radius roles: " + radiusText + ".",
    basis: manifestRef + (entry.radiusRoles ? " radiusRoles and radius" : " radius") + "; daisyui/radius-roles.gen.json for which class has which role",
  });
  rules.push({
    id: "theme-radius-token", level: "derived", kind: "radius-role", check: "token",
    roles: rolesForRule, classRoles,
    message: "Radius should use its role's token.",
    fix: "Write the role's token instead of a raw value, so a theme change carries through. " + themeId + " radius roles: " + radiusText + ".",
    basis: manifestRef + " radius roles",
  });
  if (named.length) {
    rules.push({
      id: "theme-font-family", level: "law", kind: "font-family",
      allowed: unique([...allFamilies, ...GENERIC_FAMILIES].map((f) => f.toLowerCase())),
      message: "Typeface outside the " + themeId + " type set.",
      fix: "Use a declared family token (var(--font-sans), var(--font-mono)" + Object.keys(vars).filter((k) => /^--font-(display|headline|wordmark)$/.test(k)).map((k) => ", var(" + k + ")").join("") + ") or one of: " + named.join(", ") + ".",
      basis: manifestRef + " typography" + (hasTokens ? "; " + tokensRef + " --font-* tokens" : ""),
    });
  }
  if (paletteHex.size) {
    rules.push({
      id: "theme-raw-palette-hex", level: "derived", kind: "regex",
      pattern: "(?:color|background(?:-color)?|fill|border(?:-[a-z]+)?)\\s*:\\s*[^;]*#(?:" + [...paletteHex].sort().join("|") + ")\\b",
      flags: "gi",
      message: "Raw " + themeId + " palette hex used as a color.",
      fix: "Reference a semantic token (var(--background), var(--text-primary), var(--border-color)) or a daisyUI role (var(--color-primary)) so the value flips with the mode.",
      basis: manifestRef + " modes (daisyUI and semantic colors)",
    });
  }
  if (elevation.model === "flat") {
    rules.push({
      id: "theme-flat-no-shadow", level: "law", kind: "regex",
      pattern: "box-shadow\\s*:\\s*(?!\\s*(?:none|inherit|initial|unset|revert)\\b)[^;{}\\n]*\\S",
      flags: "gi",
      message: "Box shadow on a flat theme.",
      fix: "Build depth with a tonal surface or a 1px border (var(--border-color)), not a shadow. For a focus ring use outline.",
      basis: manifestRef + ' elevation.model "flat"',
    });
  }
  rules.push({
    id: "theme-daisy-role-as-text", level: "off", enableAs: "hint", kind: "regex",
    pattern: "(?:\\bcolor\\s*:\\s*var\\(--color-(?:primary|secondary|accent|neutral|info|success|warning|error)\\)|class\\s*=\\s*[\"'][^\"']*\\btext-(?:primary|secondary|accent|neutral|info|success|warning|error)(?![\\w-]))",
    flags: "gi",
    message: "A daisyUI color role used as text.",
    fix: "The contrast matrix protects fills and the Synthetic Precision text roles, not a daisyUI fill color used as text. Use a text role (var(--text-accent), var(--text-secondary), var(--text-primary)) or the role's -content color on its fill.",
    basis: "engine practice (themes/contrast-matrix.json does not cover daisyUI roles as text); off unless the theme enables it in ruleLevels",
  });

  const laws = [];
  laws.push('One theme id, "' + themeId + '", two modes. Select with data-theme="' + themeId + '" data-mode="dark|light|system". Every theme ships both modes.');
  laws.push("Color comes from semantic tokens and daisyUI roles. Raw palette hex never styles an element directly, because it does not flip with the mode.");
  if (named.length) {
    const byFamily = {};
    for (const [role, r] of Object.entries(byRole)) (byFamily[r.family] ??= []).push(role + " " + r.weight);
    laws.push("Typefaces: " + Object.entries(byFamily).map(([f, rs]) => f + " (" + rs.join(", ") + ")").join("; ") + ". Self-host them; no external font calls.");
  } else {
    laws.push("No typeface is prescribed. Type uses the system UI stack (" + (typo.sans ?? "system-ui") + ") and the engine's generic scale.");
  }
  laws.push("Radius by role: " + radiusText + ". Each element takes its role's token. " + (radius.full === "circles-only" ? "Only true circles are rounder." : "Pills and circles are allowed."));
  laws.push(elevation.model === "flat"
    ? "Elevation is flat: no drop shadows. Depth comes from tonal surfaces and " + (elevation.borderWidthPx ?? 1) + "px borders."
    : 'Elevation model "' + elevation.model + '", depth ' + elevation.depth + ", " + (elevation.borderWidthPx ?? 1) + "px borders.");
  laws.push("Motion: " + (entry.motion?.profile ?? "standard") + " profile, " + (entry.motion?.durationMs ?? "n/a") + "ms. Honor prefers-reduced-motion.");
  laws.push("Both modes pass the normative contrast matrix (text " + THRESHOLDS.text + ":1, control fill " + THRESHOLDS.ui + ":1). Tightest pairs: " + tightest.slice(0, 3).map((t) => t.pair + " " + t.dark + " dark, " + t.light + " light").join("; ") + ".");

  const brand = {
    modes: ["dark", "light"],
    daisyuiVersion: entry.daisyuiVersion,
    colors: { dark: entry.modes.dark, light: entry.modes.light },
    typography: { sans: typo.sans ?? null, mono: typo.mono ?? null, byRole },
    radius: {
      selector: radius.selector, field: radius.field, box: radius.box, full: radius.full,
      roles: Object.fromEntries(Object.entries(roles).map(([r, s]) => [r, { token: s.token, value: s.value, source: s.source }])),
    },
    elevation,
    motion: entry.motion,
    spacing: entry.spacing,
    contrast: { thresholds: THRESHOLDS, tightest, pairs: contrast, adjustments: entry.provenance?.adjustments ?? [] },
    ...(entry.provenance ? { provenance: { source: entry.provenance.source, schemes: entry.provenance.schemes } } : {}),
  };

  return {
    source: "derived",
    derivedFrom: [manifestRef, ...(hasTokens ? [tokensRef] : []), "themes/contrast-matrix.json", "daisyui/radius-roles.gen.json"],
    laws,
    brand,
    namedTypefaces: named,
    compliance: {
      note: "Derived from the " + themeId + " manifest" + (hasTokens ? " and its tokens file" : "") + ". law fails a check, derived warns, hint advises. Each rule's basis names the data it comes from. Engine rules run unconditionally.",
      rules,
    },
  };
}

/* ---------------- notChecked ---------------- */

export function explainNotChecked(list, knownGaps) {
  const byId = Object.fromEntries((knownGaps?.gaps ?? []).map((g) => [g.id, g]));
  return list.map((n) => ({ id: n.id, what: byId[n.id]?.what ?? null, why: byId[n.id]?.why ?? null, ...n }));
}

/* The gaps that apply to a theme before any source is read. */
export function staticNotChecked({ law, entry, knownGaps }) {
  const conditions = new Set(["always"]);
  if (!law) conditions.add("no-theme-law");
  else conditions.add(law.source === "authored" ? "authored-law" : "derived-law");
  if (law?.source === "derived" && !(law.namedTypefaces ?? []).length) conditions.add("no-typeface");
  if (law && !(entry?.provenance?.schemes ?? []).length) conditions.add("no-mode-provenance");
  if (law && !(entry?.provenance?.adjustments ?? []).length) conditions.add("no-contrast-provenance");
  if (/daisyui/i.test(entry?.provenance?.source ?? "")) conditions.add("daisyui-provenance");
  const out = (knownGaps?.gaps ?? []).filter((g) => conditions.has(g.appliesWhen)).map((g) => gap(g.id));
  for (const r of effectiveRules(law)) if (r.level === "off") out.push(gap("rule-off", { rule: r.id, ...(r.enableAs ? { enable: { ruleLevels: { [r.id]: r.enableAs } } } : {}) }));
  return explainNotChecked(out, knownGaps);
}

/* Theme rules with the theme's ruleLevels applied. */
export function effectiveRules(law) {
  const overrides = law?.ruleLevels ?? {};
  return (law?.compliance?.rules ?? []).map((r) => {
    const base = r.level ?? levelOfSeverity(r.severity);
    const hasOverride = Object.hasOwn(overrides, r.id) && LEVELS.includes(overrides[r.id]);
    return { ...r, level: hasOverride ? overrides[r.id] : base, levelFrom: hasOverride ? law.levelFile : "default" };
  });
}

/* ---------------- one entry point for every caller ---------------- */

/* readText(rel) returns a repo file's text or null. themes is the parsed
   mcp/theme.gen.json "themes" object. Returns null when the id is neither
   authored nor served. */
export function resolveThemeLaw({ themeId, knowledge, themes, matrix, readText, radiusRoles, knownGaps }) {
  const entry = themes && Object.hasOwn(themes, themeId) ? themes[themeId] : null;
  const authored = knowledge.themes && Object.hasOwn(knowledge.themes, themeId) ? knowledge.themes[themeId] : null;
  /* A law file with "extends": "derived" adds its laws and rules to the
     derived law instead of replacing it, so the theme keeps lawSource
     "derived" and every derived rule. */
  const additive = authored?.laws && authored.extends === "derived" ? authored : null;
  let law = null;
  if (authored?.laws && !additive) {
    law = { source: "authored", ...authored };
  } else if (entry) {
    law = deriveThemeLaw({ themeId, entry, matrix, tokensCss: readText("tokens/" + themeId + ".css"), radiusClassRoles: radiusRoles?.classes });
    if (additive) {
      const ref = "themes/" + themeId + ".law.json";
      law = {
        ...law,
        derivedFrom: [...law.derivedFrom, ref],
        laws: [...law.laws, ...additive.laws.map((l) => (typeof l === "string" ? l : l.rule))],
        compliance: { ...law.compliance, rules: [...law.compliance.rules, ...(additive.compliance?.rules ?? [])] },
      };
    }
  }
  if (!law) return null;
  law.ruleLevels = entry?.ruleLevels ?? {};
  law.levelFile = "themes/" + themeId + ".theme.json ruleLevels";
  const known = new Set(effectiveRules({ compliance: law.compliance }).map((r) => r.id));
  law.overrides = Object.entries(law.ruleLevels).map(([rule, level]) => ({
    rule, level, applied: known.has(rule) && LEVELS.includes(level),
    ...(known.has(rule) ? {} : { reason: "no theme rule has this id; engine rules are not overridable" }),
  }));
  law.notChecked = staticNotChecked({ law, entry, knownGaps });
  return law;
}
