/* ============================================================
   Synthetic Precision brand intake: BrandBrief -> ThemeManifest.

   A BrandBrief (brand-brief.schema.json) is what a model or a
   person extracts from a brand source: a guidelines PDF, a live
   website's CSS, a screenshot, a daisyUI theme. It records only
   what the source says. This module derives everything else the
   engine requires, deterministically:

     - both modes, always (engine law: nothing ships single-mode)
     - all 38 semantic roles and 20 daisyUI roles per mode
     - every pairing in the normative contrast matrix, repaired
       by moving lightness only, never hue

   The brand's own values are never silently changed. Each role
   carries a decision record saying whether its value came from
   the brief verbatim, was derived, or was adjusted for contrast
   (with the value it was adjusted from and the measured ratio).
   A human approves the adjustments; the engine only proposes.

   Zero dependencies. Pure: same brief -> identical manifest.
   ============================================================ */

import {
  toHex, parseColor, hexToOklch, oklchToHex, contrastRatio, roundRatio,
  ensureContrast, contentFor, rgbaLiteral,
} from "./color.mjs";

export const BRIEF_VERSION = 1;
const ID_RE = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/;
const MODE_SUFFIX_RE = /-(light|dark|system)$/;
const MODES = ["light", "dark"];
const LENGTH_RE = /^\d+(\.\d+)?(px|rem)$/;

const BRAND_ROLES = ["primary", "secondary", "accent", "neutral"];
const STATUS_ROLES = ["info", "success", "warning", "error"];
const DAISY_ROLES = [
  "base-100", "base-200", "base-300", "base-content",
  ...[...BRAND_ROLES, ...STATUS_ROLES].flatMap((r) => [r, `${r}-content`]),
];

/* Status defaults when the brand source names none: conventional hues at a
   chroma that stays inside sRGB at both mode lightnesses. */
const STATUS_DEFAULTS = {
  info: { h: 245, c: 0.13 },
  success: { h: 152, c: 0.14 },
  warning: { h: 78, c: 0.15 },
  error: { h: 25, c: 0.19 },
};

const RADIUS_PRESETS = {
  sharp: { selector: "0px", field: "0px", box: "0px", full: "circles-only" },
  subtle: { selector: "4px", field: "4px", box: "6px", full: "circles-only" },
  rounded: { selector: "8px", field: "8px", box: "12px", full: "allowed" },
  pill: { selector: "2rem", field: "2rem", box: "1rem", full: "allowed" },
};

/* Layout scale used when the source states none. Generic on purpose: whole
   rem multiples at a 16px root (72rem, 80rem, 42rem, 1rem, 4rem), taken
   from no customer theme. A source that is silent gets these and a gap. */
const DEFAULT_SPACING = { basePx: 4, containerPx: 1152, containerWidePx: 1280, measurePx: 672, gutterPx: 16, sectionPx: 64 };
/* [min, max] per field, the same bounds themes/theme.schema.json sets. */
const SPACING_BOUNDS = { basePx: [1, 8], containerPx: [320, Infinity], containerWidePx: [320, Infinity], measurePx: [320, Infinity], gutterPx: [0, Infinity], sectionPx: [0, Infinity] };

/* The engine's default type ramp, used when the source states no scale. */
const DEFAULT_TYPE_ROLES = {
  "display-lg": { size: "48px", mobileSize: "32px", weight: 700, lineHeight: 1.1, tracking: "-0.02em" },
  "headline-lg": { size: "32px", mobileSize: "24px", weight: 600, lineHeight: 1.2, tracking: "-0.01em" },
  "headline-md": { size: "24px", weight: 600, lineHeight: 1.2 },
  "body-lg": { size: "18px", weight: 400, lineHeight: 1.6 },
  "body-md": { size: "16px", weight: 400, lineHeight: 1.6 },
  "label-md": { size: "14px", weight: 500, lineHeight: 1.2 },
  "label-sm": { size: "12px", weight: 600, lineHeight: 1.2 },
};

/* ---------- brief validation (hand-rolled so the MCP server stays zero-dep;
   brand-brief.schema.json is the same contract for schema-aware clients) ---------- */

const finding = (pointer, message, repair) => ({ category: "brief", ruleCode: "brief-invalid", severity: "error", pointer, message, repair });

const colorAt = (value, mode) => {
  if (value === undefined || value === null) return undefined;
  if (typeof value === "string") return value;
  if (typeof value === "object") return value[mode];
  return undefined;
};

export function validateBrief(brief) {
  const findings = [];
  if (brief === null || typeof brief !== "object" || Array.isArray(brief)) {
    return { valid: false, findings: [finding("/", "The brief must be a JSON object.", "Send a BrandBrief object; see get_brand_intake_guide for the shape.")] };
  }
  if (typeof brief.id !== "string" || !ID_RE.test(brief.id)) {
    findings.push(finding("/id", "id must be a lowercase kebab-case theme id.", "Use the brand's name in kebab case, for example \"example-biotech\"."));
  } else if (["light", "dark", "system"].includes(brief.id) || MODE_SUFFIX_RE.test(brief.id)) {
    findings.push(finding("/id", `"${brief.id}" encodes a mode.`, "Name the brand, not the mode. Light and dark are modes of every theme, never themes."));
  }
  if (typeof brief.name !== "string" || brief.name.trim() === "") {
    findings.push(finding("/name", "name is required: the brand's display name.", "Give the brand name as it is written in the source."));
  } else if (brief.name.length > 80 || /[\r\n\u2028\u2029<>|`]/.test(brief.name)) {
    findings.push(finding("/name", "name must be one line of at most 80 characters with no markup characters.", "Give only the brand name."));
  }
  /* container shapes: wrong types are findings, never exceptions */
  const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
  const strList = (v) => Array.isArray(v) && v.every((x) => typeof x === "string");
  for (const k of ["typography", "shape", "spacing", "motion", "logo", "voice", "extraction"]) {
    if (brief[k] !== undefined && !isObj(brief[k])) findings.push(finding(`/${k}`, `${k} must be an object.`, "See the BrandBrief schema."));
  }
  if (brief.sources !== undefined && !(Array.isArray(brief.sources) && brief.sources.every(isObj))) findings.push(finding("/sources", "sources must be a list of objects.", "One object per source document: id, title, kind."));
  if (brief.rules !== undefined && !(Array.isArray(brief.rules) && brief.rules.every((r) => isObj(r) && typeof r.text === "string"))) findings.push(finding("/rules", "rules must be a list of { text, source }.", "Each rule is a short sentence with an optional citation."));
  if (isObj(brief.voice)) {
    for (const k of ["tone", "bannedWords", "bannedCharacters"]) if (brief.voice[k] !== undefined && !strList(brief.voice[k])) findings.push(finding(`/voice/${k}`, `voice.${k} must be a list of strings.`, "List each word separately."));
    if (brief.voice.emoji !== undefined && !["forbidden", "allowed"].includes(brief.voice.emoji)) findings.push(finding("/voice/emoji", "voice.emoji must be forbidden or allowed.", "Use one of the two values."));
    if (brief.voice.notes !== undefined && typeof brief.voice.notes !== "string") findings.push(finding("/voice/notes", "voice.notes must be text.", "Write one or two sentences."));
  }
  const fileList = (v) => Array.isArray(v) && v.every((f) => typeof f === "string" || (isObj(f) && typeof f.path === "string"));
  if (isObj(brief.logo) && brief.logo.files !== undefined && !fileList(brief.logo.files)) findings.push(finding("/logo/files", "logo.files must be a list of paths or { path, variant }.", "Point at the logo files the person supplied."));
  if (isObj(brief.logo) && brief.logo.favicon !== undefined && typeof brief.logo.favicon !== "string") findings.push(finding("/logo/favicon", "logo.favicon must be a path.", "Point at the favicon file."));
  if (isObj(brief.typography) && brief.typography.fontFiles !== undefined && !fileList(brief.typography.fontFiles)) findings.push(finding("/typography/fontFiles", "typography.fontFiles must be a list of paths or { path, family, weight, style }.", "Point at licensed .woff2 files."));
  if (findings.length) return { valid: false, findings };
  const colors = brief.colors;
  if (!colors || typeof colors !== "object" || Array.isArray(colors)) {
    findings.push(finding("/colors", "colors is required.", "Provide at least colors.primary."));
    return { valid: false, findings };
  }
  const readable = (v) => {
    const parsed = typeof v === "string" ? parseColor(v) : null;
    if (!parsed) return "unreadable";
    return parsed.alpha < 1 ? "translucent" : "ok";
  };
  const colorFinding = (p, v) => {
    const state = readable(v);
    if (state === "unreadable") findings.push(finding(p, `"${String(v).slice(0, 40)}" is not a color literal this engine can read.`, "Use 6-digit hex, rgb(), hsl(), or oklch()."));
    if (state === "translucent") findings.push(finding(p, `"${String(v).slice(0, 40)}" is translucent.`, "Role colors must be opaque so contrast can be measured. Give the solid color."));
  };
  const checkColor = (value, pointer) => {
    if (value === undefined) return;
    if (value === null || (typeof value !== "string" && (typeof value !== "object" || Array.isArray(value)))) {
      findings.push(finding(pointer, "A color is a string or { light, dark }.", "Use a color string, or { \"light\": \"#...\", \"dark\": \"#...\" }."));
      return;
    }
    const entries = typeof value === "string" ? [[pointer, value]] : MODES.filter((m) => value[m] !== undefined).map((m) => [`${pointer}/${m}`, value[m]]);
    if (typeof value === "object" && entries.length === 0) {
      findings.push(finding(pointer, "A per-mode color needs a light or dark value.", "Use a color string, or { \"light\": \"#...\", \"dark\": \"#...\" }."));
    }
    for (const [p, v] of entries) colorFinding(p, v);
  };
  if (colors.primary === undefined || colors.primary === null) {
    findings.push(finding("/colors/primary", "colors.primary is required: the brand's main color.", "Take it from the source's primary brand color."));
  }
  for (const role of [...BRAND_ROLES, ...STATUS_ROLES, "background", "text"]) checkColor(colors[role], `/colors/${role}`);
  if (colors.modes !== undefined && !isObj(colors.modes)) findings.push(finding("/colors/modes", "colors.modes must be an object with light and/or dark.", "See the BrandBrief schema."));
  for (const mode of MODES) {
    const overrides = isObj(colors.modes) ? colors.modes[mode] : undefined;
    if (overrides === undefined) continue;
    if (!isObj(overrides)) { findings.push(finding(`/colors/modes/${mode}`, "Mode overrides must be an object of role: color.", "See the BrandBrief schema.")); continue; }
    for (const [role, v] of Object.entries(overrides)) {
      if (!DAISY_ROLES.includes(role)) findings.push(finding(`/colors/modes/${mode}/${role}`, `"${role.slice(0, 40)}" is not a daisyUI role.`, `Use one of: ${DAISY_ROLES.join(", ")}.`));
      else colorFinding(`/colors/modes/${mode}/${role}`, v);
    }
  }
  if (colors.palette !== undefined && !isObj(colors.palette)) findings.push(finding("/colors/palette", "colors.palette must be an object of name: color.", "See the BrandBrief schema."));
  for (const [name, v] of Object.entries(isObj(colors.palette) ? colors.palette : {})) {
    if (!ID_RE.test(name)) findings.push(finding(`/colors/palette/${name.slice(0, 40)}`, "Palette names are lowercase kebab case.", "Rename the entry, for example \"royal-blue\"."));
    if (typeof v !== "string" || toHex(v) === null) findings.push(finding(`/colors/palette/${name.slice(0, 40)}`, "Not a readable color literal.", "Use 6-digit hex, rgb(), hsl(), or oklch()."));
  }
  const radius = brief.shape?.radius;
  if (radius !== undefined && typeof radius !== "object" && !(typeof radius === "string" && Object.hasOwn(RADIUS_PRESETS, radius))) {
    findings.push(finding("/shape/radius", "Unknown radius preset.", `Use ${Object.keys(RADIUS_PRESETS).join(", ")}, or { selector, field, box } lengths in px or rem.`));
  }
  if (radius && typeof radius === "object") {
    for (const k of ["selector", "field", "box"]) {
      if (typeof radius[k] !== "string" || !LENGTH_RE.test(radius[k])) findings.push(finding(`/shape/radius/${k}`, `radius.${k} must be a length in px or rem.`, "For example \"8px\" or \"0.5rem\"."));
    }
    if (radius.full !== undefined && !["circles-only", "allowed"].includes(radius.full)) findings.push(finding("/shape/radius/full", "radius.full must be circles-only or allowed.", "Use one of the two values."));
  }
  const shape = brief.shape ?? {};
  if (shape.elevation !== undefined && !["flat", "shadow", "border+glow"].includes(shape.elevation)) findings.push(finding("/shape/elevation", "Unknown elevation model.", "Use flat, shadow, or border+glow."));
  if (shape.borderWidthPx !== undefined && !(Number.isInteger(shape.borderWidthPx) && shape.borderWidthPx >= 0 && shape.borderWidthPx <= 4)) findings.push(finding("/shape/borderWidthPx", "borderWidthPx must be an integer from 0 to 4.", "Use 1 for a hairline."));
  for (const k of ["depth", "noise"]) if (shape[k] !== undefined && shape[k] !== 0 && shape[k] !== 1) findings.push(finding(`/shape/${k}`, `${k} must be 0 or 1.`, "Use 0 or 1."));
  const typo = brief.typography ?? {};
  for (const k of ["sans", "display", "mono"]) if (typo[k] !== undefined && (typeof typo[k] !== "string" || /[;{}<>]/.test(typo[k]))) findings.push(finding(`/typography/${k}`, `typography.${k} must be a font family name or stack.`, "Give the family name as the source writes it, for example \"Inter\"."));
  if (typo.roles !== undefined) {
    const ok = typo.roles && typeof typo.roles === "object" && Object.keys(typo.roles).length > 0 && Object.entries(typo.roles).every(([name, r]) =>
      /^[a-z][a-z0-9-]*$/.test(name) && r && typeof r === "object" && typeof r.size === "string" && LENGTH_RE.test(r.size)
      && (r.mobileSize === undefined || LENGTH_RE.test(String(r.mobileSize))) && (r.weight === undefined || (Number.isInteger(r.weight) && r.weight >= 100 && r.weight <= 900))
      && (r.lineHeight === undefined || /^[\d.]+(px|rem|em)?$/.test(String(r.lineHeight))) && (r.tracking === undefined || /^-?[\d.]+(px|rem|em)$/.test(String(r.tracking)))
      && (r.transform === undefined || ["none", "uppercase"].includes(r.transform))
      && Object.keys(r).every((k) => ["size", "mobileSize", "weight", "lineHeight", "tracking", "transform"].includes(k)));
    if (!ok) findings.push(finding("/typography/roles", "typography.roles must follow the theme manifest's role shape.", "Each role needs a size in px or rem; weight is an integer 100 to 900; see get_theme_schema."));
  }
  const density = brief.spacing?.density;
  if (density !== undefined && !["compact", "default", "comfortable"].includes(density)) findings.push(finding("/spacing/density", "Unknown density.", "Use compact, default, or comfortable."));
  for (const [k, [min, max]] of Object.entries(SPACING_BOUNDS)) {
    const v = brief.spacing?.[k];
    if (v !== undefined && !(Number.isInteger(v) && v >= min && v <= max)) findings.push(finding(`/spacing/${k}`, `${k} must be a whole number of pixels${max === Infinity ? `, at least ${min}` : ` from ${min} to ${max}`}.`, "State the value the source gives, in pixels, or leave the field out."));
  }
  const profile = brief.motion?.profile;
  if (profile !== undefined && !["calm", "standard", "expressive"].includes(profile)) findings.push(finding("/motion/profile", "Unknown motion profile.", "Use calm, standard, or expressive."));
  const dur = brief.motion?.durationMs;
  if (dur !== undefined && !(Number.isInteger(dur) && dur >= 0 && dur <= 1000)) findings.push(finding("/motion/durationMs", "durationMs must be an integer from 0 to 1000.", "Use 200 for a standard transition."));
  return { valid: findings.length === 0, findings };
}

/* ---------- derivation ---------- */

const neutralOf = (hue, chroma, l) => oklchToHex({ l, c: chroma, h: hue });

function deriveMode(brief, mode, record) {
  const colors = brief.colors;
  const isLight = mode === "light";
  const overrides = colors.modes?.[mode] ?? {};
  const given = (role) => {
    if (overrides[role] !== undefined) return { hex: toHex(overrides[role]), pointer: `/colors/modes/${mode}/${role}` };
    const v = colorAt(colors[role], mode);
    if (v !== undefined) return { hex: toHex(v), pointer: typeof colors[role] === "string" ? `/colors/${role}` : `/colors/${role}/${mode}` };
    return null;
  };
  const note = (ns, role, value, source, extra = {}) => record({ mode, ns, role, value, source, ...extra });

  const brandPrimary = toHex(colorAt(colors.primary, mode) ?? colorAt(colors.primary, isLight ? "dark" : "light"));
  const primaryLch = hexToOklch(brandPrimary);

  /* Neutral tint: the brand's stated neutral hue if there is one, else the
     primary hue at a chroma low enough to read as gray. */
  const neutralSeed = toHex(colorAt(colors.neutral, mode) ?? colorAt(colors.neutral, isLight ? "dark" : "light") ?? "");
  const tint = neutralSeed ? hexToOklch(neutralSeed) : primaryLch;
  const tintC = neutralSeed ? Math.min(tint.c, 0.02) : Math.min(primaryLch.c, 0.008);
  const n = (l, c = tintC) => neutralOf(tint.h, c, l);

  const semantic = {};
  const daisy = {};

  /* --- surfaces --- */
  const bgGiven = given("base-100") ?? (colorAt(colors.background, mode) !== undefined
    ? { hex: toHex(colorAt(colors.background, mode)), pointer: `/colors/background/${mode}` } : null);
  const base100 = bgGiven ? bgGiven.hex : (isLight ? n(1, 0) : n(0.185));
  const bgLch = hexToOklch(base100);
  /* Elevation ramp around the page tone. Light steps darker; dark steps
     lighter. A given background keeps its own hue and chroma. */
  const step = (delta) => oklchToHex({ l: Math.min(1, Math.max(0, bgLch.l + (isLight ? -delta : delta))), c: bgGiven ? bgLch.c : tintC, h: bgGiven ? bgLch.h : tint.h });
  const ramp = {
    lowest: isLight ? base100 : step(-0.03),
    low: step(0.022),
    container: step(0.04),
    high: step(0.06),
    highest: step(0.085),
    bright: isLight ? base100 : step(0.12),
  };
  const b200 = given("base-200");
  const b300 = given("base-300");
  const surfaces = {
    "base-100": { value: base100, given: bgGiven },
    "base-200": { value: b200 ? b200.hex : ramp.low, given: b200 },
    "base-300": { value: b300 ? b300.hex : ramp.container, given: b300 },
  };

  /* --- text ---
     One content color must read on every surface. It is fitted first; if the
     page tone is a mid tone that no text color can serve across the whole
     ramp, the surfaces then move away from the text (never the reverse), and
     each moved surface is reported. */
  const textGiven = given("base-content") ?? (colorAt(colors.text, mode) !== undefined
    ? { hex: toHex(colorAt(colors.text, mode)), pointer: `/colors/text/${mode}` } : null);
  const textSeed = textGiven ? textGiven.hex : n(isLight ? 0.21 : 0.93, Math.max(tintC, 0.006));
  const everySurface = () => [...new Set([...Object.values(surfaces).map((x) => x.value), ...Object.values(ramp)])];
  const contentFit = ensureContrast(textSeed, everySurface(), 4.5, isLight ? "darker" : "lighter");
  const content = contentFit.hex;
  if (contentFit.changed) note("s", "text-primary", content, "adjusted", { from: textGiven?.pointer, adjustedFrom: textSeed, ratio: contentFit.ratio, reason: `${textSeed} did not reach 4.5:1 on every ${mode} surface; lightness moved, hue kept.` });
  else note("s", "text-primary", content, textGiven ? "brief" : "derived", textGiven ? { from: textGiven.pointer, ratio: contentFit.ratio } : { ratio: contentFit.ratio, reason: "Neutral text tone for this mode." });

  /* Direction that increases contrast against the page for this mode's
     actual polarity (a brand may state a dark page for its light mode). */
  const textIsDarker = hexToOklch(content).l < bgLch.l;
  const away = textIsDarker ? "darker" : "lighter";
  const surfaceAway = textIsDarker ? "lighter" : "darker";
  const settle = (hex) => ensureContrast(hex, [content], 4.5, surfaceAway);
  for (const [role, s] of Object.entries(surfaces)) {
    const fit = settle(s.value);
    if (fit.changed) {
      note("d", role, fit.hex, "adjusted", { from: s.given?.pointer, adjustedFrom: s.value, ratio: fit.ratio, reason: `Text measures ${roundRatio(contrastRatio(content, s.value))}:1 on ${s.value}; body text needs 4.5:1 on every surface. The surface moved, hue kept.` });
    } else {
      note("d", role, s.value, s.given ? "brief" : "derived", s.given ? { from: s.given.pointer, ratio: fit.ratio } : { ratio: fit.ratio, reason: role === "base-100" ? `Default ${mode} page tone, tinted toward the brand hue.` : "An elevation step from the page tone." });
    }
    daisy[role] = fit.hex;
  }
  for (const key of Object.keys(ramp)) ramp[key] = settle(ramp[key]).hex;
  const page = daisy["base-100"];

  Object.assign(semantic, {
    background: page,
    surface: page,
    "surface-raised": isLight ? page : ramp.container,
    "surface-muted": ramp.high,
    "surface-secondary": ramp.low,
    "surface-bright": isLight ? page : ramp.bright,
    "surface-container-lowest": isLight ? page : ramp.lowest,
    "surface-container-low": ramp.low,
    "surface-container": ramp.container,
    "surface-container-high": ramp.high,
    "surface-container-highest": ramp.highest,
  });

  const fitText = (role, seed, backgrounds) => {
    const fit = ensureContrast(seed, backgrounds, 4.5, away);
    const value = fit.ratio >= 4.5 ? fit.hex : content;
    note("s", role, value, "derived", { ratio: roundRatio(Math.min(...backgrounds.map((b) => contrastRatio(value, b)))), reason: "Neutral text tone for this mode." });
    return value;
  };
  daisy["base-content"] = content;
  semantic["on-surface"] = content;
  semantic["text-primary"] = content;
  semantic["text-strong"] = fitText("text-strong", n(textIsDarker ? 0.13 : 0.99, Math.max(tintC, 0.004)), [page]);
  const body = fitText("text-body", n(textIsDarker ? 0.37 : 0.83, Math.max(tintC, 0.008)), [page, semantic["surface-raised"]]);
  semantic["text-body"] = body;
  semantic["on-surface-variant"] = body;
  semantic["text-muted"] = fitText("text-muted", n(textIsDarker ? 0.5 : 0.7, Math.max(tintC, 0.008)), [page]);
  semantic["text-faint"] = rgbaLiteral(content, textIsDarker ? 0.45 : 0.5);

  /* --- borders --- */
  const pageL = hexToOklch(page).l;
  const edge = (delta) => oklchToHex({ l: Math.min(1, Math.max(0, pageL + (textIsDarker ? -delta : delta))), c: bgGiven ? bgLch.c : tintC, h: bgGiven ? bgLch.h : tint.h });
  semantic.outline = ensureContrast(edge(0.42), page, 3, away).hex;
  semantic["outline-variant"] = edge(0.16);
  semantic.border = edge(0.14);
  semantic["border-subtle"] = rgbaLiteral(content, textIsDarker ? 0.14 : 0.1);
  semantic["border-faint"] = rgbaLiteral(content, textIsDarker ? 0.07 : 0.06);

  /* --- brand fills --- */
  const fill = (role, fallbackHex, fallbackReason, uiAgainst) => {
    const g = given(role);
    const seed = g ? g.hex : fallbackHex;
    let value = seed;
    let source = g ? "brief" : "derived";
    const extra = g ? { from: g.pointer } : { reason: fallbackReason };
    if (uiAgainst) {
      const fit = ensureContrast(seed, uiAgainst, 3, away);
      if (fit.changed) {
        value = fit.hex;
        source = "adjusted";
        Object.assign(extra, { adjustedFrom: seed, ratio: fit.ratio, reason: `${seed} measures ${roundRatio(contrastRatio(seed, uiAgainst[0]))}:1 against the ${mode} page tone; a control fill needs 3:1. Lightness moved, hue kept.` });
      } else {
        extra.ratio = fit.ratio;
      }
    }
    daisy[role] = value;
    note("d", role, value, source, extra);

    const cg = given(`${role}-content`);
    let cValue = cg && contrastRatio(cg.hex, value) >= 4.5 ? cg.hex : contentFor(value);
    const cExtra = { ratio: roundRatio(contrastRatio(cValue, value)) };
    if (cg && cValue === cg.hex) note("d", `${role}-content`, cValue, "brief", { ...cExtra, from: cg.pointer });
    else if (cg) note("d", `${role}-content`, cValue, "adjusted", { ...cExtra, from: cg.pointer, adjustedFrom: cg.hex, reason: `${cg.hex} on ${value} measures ${roundRatio(contrastRatio(cg.hex, value))}:1; text on a fill needs 4.5:1.` });
    else note("d", `${role}-content`, cValue, "derived", { ...cExtra, reason: "Readable content color for this fill." });
    daisy[`${role}-content`] = cValue;
    return { seed, value };
  };

  const primary = fill("primary", brandPrimary, `The source gives no ${mode}-mode primary; the brand primary from the other mode stands in.`, [page]);
  const quietSecondary = oklchToHex({ l: isLight ? 0.42 : 0.74, c: Math.min(primaryLch.c, 0.05), h: primaryLch.h });
  const secondary = fill("secondary", quietSecondary, "No secondary color in the source; a quiet tone of the primary hue stands in.");
  const accent = fill("accent", primary.value, "No accent color in the source; accent mirrors primary.");
  fill("neutral", n(isLight ? 0.25 : 0.32, Math.max(tintC, 0.012)), "Neutral fill for this mode, tinted toward the brand hue.");
  for (const role of STATUS_ROLES) {
    const d = STATUS_DEFAULTS[role];
    const l = role === "warning" ? (isLight ? 0.8 : 0.84) : (isLight ? 0.56 : 0.78);
    fill(role, oklchToHex({ l, c: d.c, h: d.h }), `No ${role} color in the source; conventional ${role} hue at this mode's tone.`);
  }

  /* --- accent semantics --- */
  const accentFill = ensureContrast(primary.value, [page], 3, away).hex;
  semantic.accent = accentFill;
  semantic.primary = accentFill;
  semantic["border-accent"] = accentFill;
  semantic.ring = accentFill;
  const onAccent = daisy.primary === accentFill ? daisy["primary-content"] : contentFor(accentFill);
  semantic["accent-foreground"] = onAccent;
  semantic["text-on-accent"] = onAccent;
  semantic["primary-foreground"] = onAccent;

  const ink = (role, seed) => {
    const fit = ensureContrast(seed, [page, semantic.surface], 4.5, away);
    note("s", role, fit.hex, fit.changed ? "adjusted" : "brief", fit.changed
      ? { adjustedFrom: seed, ratio: fit.ratio, reason: `${seed} as text measures ${roundRatio(contrastRatio(seed, page))}:1 on the ${mode} page tone; text needs 4.5:1. This ink tone carries the brand hue for text and links.` }
      : { ratio: fit.ratio });
    return fit.hex;
  };
  const accentInk = ink("text-accent", primary.seed);
  semantic["text-accent"] = accentInk;
  semantic["accent-ink"] = accentInk;
  const secondaryInk = ink("text-secondary", secondary.seed);
  semantic["text-secondary"] = secondaryInk;
  semantic["secondary-ink"] = secondaryInk;

  semantic.error = daisy.error;
  semantic["on-error"] = daisy["error-content"];
  semantic.success = daisy.success;
  semantic.warning = daisy.warning;

  return { "color-scheme": mode, semantic, daisyui: daisy, _accent: accent };
}

function deriveRadius(shape, gaps) {
  const r = shape?.radius;
  if (r && typeof r === "object") return { selector: r.selector, field: r.field, box: r.box, full: r.full ?? "allowed" };
  if (typeof r === "string" && Object.hasOwn(RADIUS_PRESETS, r)) return { ...RADIUS_PRESETS[r] };
  gaps.push({ field: "shape.radius", note: "No corner radius in the source; the subtle preset (4px) stands in." });
  return { ...RADIUS_PRESETS.subtle };
}

/* Layout numbers the source states are kept; the rest come from the
   generic scale, and the gap names which ones stood in. */
function deriveSpacing(spacing, gaps) {
  const s = spacing ?? {};
  const keys = Object.keys(DEFAULT_SPACING);
  const missing = keys.filter((k) => s[k] === undefined);
  if (missing.length) gaps.push({ field: "spacing", note: `The source states no ${missing.join(", ")}. The engine's generic layout scale stands in (${missing.map((k) => `${k} ${DEFAULT_SPACING[k]}`).join(", ")}); it is not the brand's.` });
  return { ...Object.fromEntries(keys.map((k) => [k, s[k] ?? DEFAULT_SPACING[k]])), density: s.density ?? "default" };
}

function deriveTypography(typography, gaps) {
  const t = typography ?? {};
  if (!t.sans) gaps.push({ field: "typography.sans", note: "No typeface in the source; the system UI stack stands in." });
  if (!t.roles) gaps.push({ field: "typography.roles", note: `The source states no type scale. The engine's default ramp stands in (${Object.entries(DEFAULT_TYPE_ROLES).map(([k, r]) => `${k} ${r.size}`).join(", ")}); it is not the brand's.` });
  const roles = structuredClone(t.roles ?? DEFAULT_TYPE_ROLES);
  if (!t.roles) {
    if (Number.isInteger(t.headingWeight)) for (const k of ["display-lg", "headline-lg", "headline-md"]) roles[k].weight = t.headingWeight;
    if (t.uppercaseLabels) for (const k of ["label-md", "label-sm"]) Object.assign(roles[k], { transform: "uppercase", tracking: "0.08em" });
  }
  const out = { sans: t.sans || "system-ui", roles };
  if (t.mono) out.mono = t.mono;
  const woff2 = (t.fontFiles ?? []).map((f) => (typeof f === "string" ? f : f.path)).filter((p) => typeof p === "string" && /\.woff2$/i.test(p) && !/^https?:/i.test(p));
  if (woff2.length) out.assets = woff2;
  else if (t.sans) gaps.push({ field: "typography.fontFiles", note: `No self-hosted .woff2 files for "${t.sans}". The engine forbids remote font calls, so the page falls back to the system stack until licensed font files are added.` });
  if (t.display) gaps.push({ field: "typography.display", note: `Display face "${t.display}" is recorded in DESIGN.md and applied by the theme stylesheet, but the theme manifest carries one sans family for every role until per-role font families are supported.` });
  return out;
}

/* Replace a literal with a {raw.<name>} reference when it equals a named raw
   value exactly, so the manifest shows which roles are the brand's own. */
function aliasRaw(modeMap, raw) {
  const byValue = new Map();
  for (const [name, value] of Object.entries(raw)) if (!byValue.has(value)) byValue.set(value, name);
  const alias = (table) => Object.fromEntries(Object.entries(table).map(([k, v]) => [k, byValue.has(v) ? `{raw.${byValue.get(v)}}` : v]));
  return { "color-scheme": modeMap["color-scheme"], semantic: alias(modeMap.semantic), daisyui: alias(modeMap.daisyui) };
}

/* brief -> { valid, findings, manifest, report }. Never throws on a bad brief. */
export function deriveTheme(brief, options = {}) {
  const check = validateBrief(brief);
  if (!check.valid) return { valid: false, findings: check.findings, manifest: null, report: null };

  const decisions = [];
  const gaps = [];
  const record = (d) => decisions.push(d);

  if (brief.colors.secondary === undefined && !brief.colors.modes?.light?.secondary && !brief.colors.modes?.dark?.secondary) {
    gaps.push({ field: "colors.secondary", note: "No secondary color in the source." });
  }
  if (brief.colors.accent === undefined && !brief.colors.modes?.light?.accent && !brief.colors.modes?.dark?.accent) {
    gaps.push({ field: "colors.accent", note: "No accent color in the source; accent mirrors primary." });
  }
  const statedModes = MODES.filter((m) => brief.colors.modes?.[m] || colorAt(brief.colors.background, m) !== undefined);
  for (const m of MODES) {
    if (statedModes.length && !statedModes.includes(m)) {
      gaps.push({ field: `colors.modes.${m}`, note: `The source defines no ${m} mode. This ${m} mode is derived in full and needs a human decision before it is treated as the brand's.` });
    }
  }
  if (!statedModes.length) gaps.push({ field: "colors.background", note: "The source states no page background for either mode; both are derived." });

  /* The brand's own values, verbatim. The source's names win; a role name
     (brand-primary) is added only for a value the palette did not name. */
  const raw = {};
  const addRaw = (name, value, unique) => {
    const hex = toHex(value);
    if (!hex || raw[name] !== undefined) return;
    if (unique && Object.values(raw).includes(hex)) return;
    raw[name] = hex;
  };
  for (const [name, v] of Object.entries(brief.colors.palette ?? {})) addRaw(name, v, false);
  for (const role of [...BRAND_ROLES, ...STATUS_ROLES]) {
    const v = brief.colors[role];
    if (typeof v === "string") addRaw(`brand-${role}`, v, true);
    else if (v && typeof v === "object") for (const m of MODES) if (v[m] !== undefined) addRaw(`brand-${role}-${m === "light" ? "on-light" : "on-dark"}`, v[m], true);
  }

  const modes = {};
  for (const mode of MODES) {
    const derived = deriveMode(brief, mode, record);
    delete derived._accent;
    modes[mode] = aliasRaw(derived, raw);
  }

  const shape = brief.shape ?? {};
  const elevationModel = shape.elevation ?? "flat";
  const manifest = {
    themeVersion: options.themeVersion ?? 1,
    name: brief.id,
    daisyuiVersion: options.daisyuiVersion ?? "5.7.16",
    raw,
    modes,
    typography: deriveTypography(brief.typography, gaps),
    spacing: deriveSpacing(brief.spacing, gaps),
    radius: deriveRadius(shape, gaps),
    elevation: {
      model: elevationModel,
      borderWidthPx: Number.isInteger(shape.borderWidthPx) ? shape.borderWidthPx : 1,
      depth: shape.depth ?? (elevationModel === "shadow" ? 1 : 0),
      noise: shape.noise ?? 0,
    },
    motion: { profile: brief.motion?.profile ?? "standard", durationMs: brief.motion?.durationMs ?? 200, scaleOnPress: false },
    motifs: {},
    assets: { logos: "assets/logos/" },
  };
  if (brief.logo?.favicon && !/^https?:/i.test(brief.logo.favicon)) manifest.assets.favicon = brief.logo.favicon;
  if (shape.elevation === undefined) gaps.push({ field: "shape.elevation", note: "No elevation model in the source; flat (borders, no shadow) stands in." });
  if (!brief.logo?.files?.length) gaps.push({ field: "logo.files", note: "No logo files were supplied. The engine never redraws a logo; add the approved files to assets/logos/." });

  const adjusted = decisions.filter((d) => d.source === "adjusted");
  return {
    valid: true,
    findings: [],
    manifest,
    report: {
      briefVersion: BRIEF_VERSION,
      themeId: brief.id,
      summary: {
        fromBrief: decisions.filter((d) => d.source === "brief").length,
        derived: decisions.filter((d) => d.source === "derived").length,
        adjusted: adjusted.length,
        gaps: gaps.length,
      },
      adjustments: adjusted,
      gaps,
      decisions,
      humanReview: [
        ...adjusted.map((d) => `${d.mode} ${d.ns === "d" ? "daisyUI" : "semantic"} role ${d.role}: ${d.adjustedFrom} became ${d.value}. ${d.reason}`),
        ...gaps.map((g) => `${g.field}: ${g.note}`),
      ],
    },
  };
}

export { RADIUS_PRESETS, DEFAULT_TYPE_ROLES, DAISY_ROLES };
