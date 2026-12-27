/* ============================================================
   Synthetic Precision diagram profile generator.

   Turns any SP theme manifest (themes/<id>.theme.json, or the
   theme.json of a brand kit written by build_brand_kit) into a
   diagram profile for the diagram-design skill: the semantic
   roles that skill's references use (paper, ink, muted, accent,
   ...), in light and dark, the theme's own fonts as local
   families, and the theme's own corner radius.

   Zero dependencies beyond lib/color.mjs. No network access.

   Color mapping (exact theme values unless noted):
     paper       s.background
     paper-2     s.surface-muted
     ink         s.on-surface
     muted       s.text-muted
     soft        s.text-body when it differs from ink and muted,
                 otherwise muted
     rule        s.border (decorative hairline)
     rule-solid  s.outline (decorative)
     accent      s.text-accent, the theme's ink tone for accent
                 text, so a label in accent clears 4.5:1
     accent-tint accent at 0.10 (light) or 0.12 (dark)
     link        accent (SP has one accent hue)
     ink-strong  s.text-on-accent, checked on accent at 0.85
   A text role that misses 4.5:1 on paper is moved in lightness
   only (ensureContrast) and the change is recorded in the
   profile's adjustments list. Translucent values are composited
   over paper before measuring.
   ============================================================ */

import { existsSync, readFileSync, readdirSync } from "node:fs";
import { basename, dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseColor, contrastRatio, compositeOver, ensureContrast, hexToRgb, roundRatio } from "./color.mjs";

export const ENGINE_ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
export const TEXT_MIN = 4.5;
/* Adjustments aim a little above the floor so rounding differences between
   contrast implementations (truncation versus rounding) cannot fail a gate. */
export const TEXT_TARGET = 4.6;
export const MARK_MIN = 3;
const MODES = ["light", "dark"];

export const SP_RULES = [
  "No eyebrow, kicker, or short accent dash above a headline or diagram title. Start with the title itself.",
  "Flat surfaces. No glow, drop shadow, blur, or gradient on nodes, including cyan glow on dark surfaces.",
  "Corner radius comes from the theme (radius.box). Never use the upstream 6px or 8px defaults.",
  "A card or node with an accent edge never also gets corner bracket marks.",
  "When a rounded element gets a bold or accent border on one side, the corners on that side are square so the line is straight.",
  "Local or self-hosted fonts only. No Google Fonts link, no @import, no CSS url() to a font file.",
  "One accent hue, on one or two focal elements per diagram.",
  "On Synthetic Precision materials the company is named \"Scientix.ai Inc.\", never \"ScientixAI\".",
  "US spelling, sentence case for titles and labels that are prose, no em or en dashes, no emoji.",
  "Never name any client under NDA or any private client, and never show which companies are being pursued.",
  "Keep phrases together on narrow layouts; avoid orphaned words in titles.",
];

/* ---------- theme loading ---------- */

export function resolveThemePath(idOrPath, root = ENGINE_ROOT) {
  const s = String(idOrPath ?? "synthetic-precision");
  if (/\.json$/i.test(s) || s.includes("/") || s.includes("\\")) return resolve(s);
  if (!/^[a-z0-9][a-z0-9-]*$/.test(s)) throw new Error(`Not a theme id or manifest path: ${s}`);
  return join(root, "themes", `${s}.theme.json`);
}

export function loadTheme(idOrPath, root = ENGINE_ROOT) {
  const path = resolveThemePath(idOrPath, root);
  if (!existsSync(path)) throw new Error(`Theme manifest not found: ${path}`);
  const manifest = JSON.parse(readFileSync(path, "utf8"));
  if (!manifest.modes?.light || !manifest.modes?.dark) throw new Error(`${path} has no light and dark modes`);
  return { path, manifest };
}

function resolveRef(manifest, value, depth = 0) {
  if (typeof value !== "string" || depth > 8) return value;
  const m = /^\{raw\.([^}]+)\}$/.exec(value.trim());
  if (!m) return value;
  return resolveRef(manifest, manifest.raw?.[m[1]], depth + 1);
}

function roleColor(manifest, mode, names, fallback) {
  const sem = manifest.modes[mode].semantic ?? {};
  const daisy = manifest.modes[mode].daisyui ?? {};
  for (const n of names) {
    const raw = n.startsWith("d.") ? daisy[n.slice(2)] : sem[n];
    if (raw === undefined) continue;
    const parsed = parseColor(resolveRef(manifest, raw));
    if (parsed) return parsed;
  }
  if (fallback) return fallback;
  throw new Error(`Theme ${manifest.name}: mode ${mode} has none of ${names.join(", ")}`);
}

const solid = (c, over) => (c.alpha >= 1 ? c.hex : compositeOver(c.hex, c.alpha, over));

const rgbaComma = (hex, alpha) => {
  const [r, g, b] = hexToRgb(hex).map((c) => Math.round(c * 255));
  return `rgba(${r},${g},${b},${alpha})`;
};

/* ---------- colors ---------- */

export function profileColors(manifest) {
  const out = { light: {}, dark: {} };
  const adjustments = [];
  for (const mode of MODES) {
    const paperC = roleColor(manifest, mode, ["background", "d.base-100"]);
    const paper = solid(paperC, "#ffffff");
    const pick = (names, fb) => solid(roleColor(manifest, mode, names, fb), paper);
    const ink = pick(["on-surface", "text-primary", "d.base-content"]);
    const muted = pick(["text-muted", "on-surface-variant"], { hex: ink, alpha: 1 });
    let soft = pick(["text-body"], { hex: muted, alpha: 1 });
    if (soft === ink) soft = muted;
    const accentBase = roleColor(manifest, mode, ["text-accent", "accent-ink", "accent", "primary", "d.primary"]);
    let accent = solid(accentBase, paper);
    const onAccent = roleColor(manifest, mode, ["text-on-accent", "accent-foreground", "primary-foreground", "d.primary-content"], null);

    const roles = {
      paper,
      "paper-2": (() => {
        const surf = pick(["surface", "d.base-200"], { hex: paper, alpha: 1 });
        return surf !== paper ? surf : pick(["surface-muted", "d.base-200"], { hex: paper, alpha: 1 });
      })(),
      ink,
      muted,
      soft,
      rule: pick(["border", "outline-variant"], { hex: muted, alpha: 1 }),
      "rule-solid": pick(["outline", "border"], { hex: muted, alpha: 1 }),
      accent,
    };

    for (const role of ["ink", "muted", "soft", "accent"]) {
      const ratio = contrastRatio(roles[role], paper);
      if (ratio < TEXT_MIN) {
        const fixed = ensureContrast(roles[role], paper, TEXT_MIN);
        adjustments.push({ mode, role, from: roles[role], to: fixed.hex, ratioBefore: roundRatio(ratio), ratioAfter: roundRatio(contrastRatio(fixed.hex, paper)), required: TEXT_MIN });
        roles[role] = fixed.hex;
      }
    }
    accent = roles.accent;
    roles.link = accent;
    roles["accent-tint"] = rgbaComma(accent, mode === "light" ? 0.10 : 0.12);

    const dense = compositeOver(accent, 0.85, paper);
    let strong = onAccent ? solid(onAccent, dense) : null;
    if (!strong || contrastRatio(strong, dense) < TEXT_TARGET) {
      const before = strong;
      strong = contrastRatio(paper, dense) >= contrastRatio(ink, dense) ? paper : ink;
      if (contrastRatio(strong, dense) < TEXT_TARGET) strong = ensureContrast(strong, dense, TEXT_TARGET).hex;
      adjustments.push({ mode, role: "ink-strong", from: before, to: strong, ratioAfter: roundRatio(contrastRatio(strong, dense)), required: TEXT_MIN });
    }
    roles["ink-strong"] = strong;
    out[mode] = roles;
  }
  return { colors: out, adjustments };
}

export const CONTRAST_USES = {
  ink: TEXT_MIN, muted: TEXT_MIN, soft: TEXT_MIN, accent: TEXT_MIN, link: TEXT_MIN,
};

export function contrastReport(colors) {
  const rows = [];
  for (const mode of MODES) {
    const c = colors[mode];
    for (const [role, min] of Object.entries(CONTRAST_USES)) {
      const p = parseColor(c[role]);
      const fg = solid(p, c.paper);
      const ratio = contrastRatio(fg, c.paper);
      rows.push({ mode, role, fg: c[role], bg: c.paper, ratio: roundRatio(ratio), required: min, pass: ratio >= min - 1e-9 });
    }
    const dense = compositeOver(c.accent, 0.85, c.paper);
    const r = contrastRatio(c["ink-strong"], dense);
    rows.push({ mode, role: "ink-strong", fg: c["ink-strong"], bg: `${c.accent} at 0.85 over paper`, ratio: roundRatio(r), required: TEXT_MIN, pass: r >= TEXT_MIN - 1e-9 });
    const m = contrastRatio(c.muted, c.paper);
    rows.push({ mode, role: "muted (arrow stroke)", fg: c.muted, bg: c.paper, ratio: roundRatio(m), required: MARK_MIN, pass: m >= MARK_MIN });
  }
  return rows;
}

/* ---------- fonts ---------- */

const genericOr = (stack, fallback) => {
  const first = typeof stack === "string" ? stack.split(",")[0].trim().replace(/^['"]|['"]$/g, "") : "";
  return first && !first.startsWith("var(") ? first : fallback;
};
const isGeneric = (f) => GENERIC.has(String(f).toLowerCase());
const GENERIC = new Set(["serif", "sans-serif", "monospace", "system-ui", "ui-monospace", "ui-sans-serif", "ui-serif", "-apple-system", "blinkmacsystemfont", "sf mono", "sfmono-regular", "menlo", "consolas", "segoe ui", "roboto", "cursive", "fantasy"]);

function firstNamed(stack) {
  if (typeof stack !== "string") return null;
  for (const part of stack.split(",")) {
    const f = part.trim().replace(/^['"]|['"]$/g, "");
    if (f && !GENERIC.has(f.toLowerCase()) && !f.startsWith("var(")) return f;
  }
  return null;
}

function companionCss(themePath, manifest, root) {
  const candidates = [
    join(dirname(themePath), "theme.css"),
    join(root, "tokens", `${manifest.name}.css`),
  ];
  return candidates.find((p) => existsSync(p)) ?? null;
}

function cssVar(css, name) {
  const m = new RegExp(`${name}\\s*:\\s*([^;]+);`).exec(css);
  return m ? m[1].trim() : null;
}

export function profileFonts(manifest, themePath, root = ENGINE_ROOT) {
  const typo = manifest.typography ?? {};
  const sans = firstNamed(typo.sans) ?? "system-ui";
  const mono = firstNamed(typo.mono) ?? (typeof typo.mono === "string" && typo.mono.trim() ? genericOr(typo.mono, null) : null);
  let display = null;
  const cssPath = companionCss(themePath, manifest, root);
  if (cssPath) display = firstNamed(cssVar(readFileSync(cssPath, "utf8"), "--font-display"));
  if (!display) display = firstNamed(typo.display) ?? sans;

  const files = [];
  const declared = Array.isArray(typo.assets) ? typo.assets : [];
  for (const f of declared) files.push(f);
  const famDirs = [join(root, "assets", "fonts", manifest.name ?? ""), join(dirname(themePath), "assets", "fonts")];
  for (const d of famDirs) {
    if (!existsSync(d)) continue;
    const walk = (dir) => {
      for (const e of readdirSync(dir, { withFileTypes: true })) {
        const p = join(dir, e.name);
        if (e.isDirectory()) walk(p);
        else if (/\.(ttf|otf|woff2?)$/i.test(e.name)) files.push(relative(root, p).startsWith("..") ? p : relative(root, p));
      }
    };
    walk(d);
  }
  const q = (f) => (/\s/.test(f) && !isGeneric(f) ? `'${f}'` : f);
  const sansStack = isGeneric(sans) ? `${sans}, sans-serif` : `${q(sans)}, system-ui, sans-serif`;
  const monoStack = mono === null ? sansStack : isGeneric(mono) ? `${mono}, monospace` : `${q(mono)}, ui-monospace, monospace`;
  const displayStack = isGeneric(display) ? `${display}, sans-serif` : `${q(display)}, system-ui, sans-serif`;
  return {
    source: "local",
    display,
    sans,
    mono: mono ?? sans,
    stacks: {
      title: displayStack,
      "node-name": sansStack,
      body: sansStack,
      sublabel: monoStack,
      "arrow-label": monoStack,
      callout: sansStack,
    },
    files: [...new Set(files)].sort(),
    companionCss: cssPath ? (relative(root, cssPath).startsWith("..") ? cssPath : relative(root, cssPath)) : null,
  };
}

/* ---------- radius ---------- */

export function profileRadius(manifest) {
  const r = manifest.radius ?? {};
  const box = typeof r.box === "string" && r.box.trim() ? r.box.trim() : "0px";
  const px = (v) => {
    const m = /^([\d.]+)(px|rem)$/.exec(v ?? "");
    if (!m) return null;
    return m[2] === "rem" ? parseFloat(m[1]) * 16 : parseFloat(m[1]);
  };
  const boxPx = px(box);
  return {
    box,
    field: r.field ?? box,
    selector: r.selector ?? box,
    boxPx,
    svgRx: boxPx ?? 0,
    tag: boxPx === null ? box : `${Math.min(boxPx, 2)}px`,
  };
}

/* ---------- profile ---------- */

export function buildDiagramProfile(idOrPath, { root = ENGINE_ROOT } = {}) {
  const { path, manifest } = loadTheme(idOrPath, root);
  const { colors, adjustments } = profileColors(manifest);
  const fonts = profileFonts(manifest, path, root);
  const radius = profileRadius(manifest);
  const contrast = contrastReport(colors);
  const elevation = manifest.elevation?.model ?? "flat";
  return {
    profileVersion: 1,
    themeId: manifest.name ?? basename(path).replace(/\.theme\.json$|\.json$/g, ""),
    themePath: relative(root, path).startsWith("..") ? path : relative(root, path),
    colors,
    adjustments,
    fonts,
    radius,
    elevation,
    rules: SP_RULES,
    contrast,
    contrastPass: contrast.every((r) => r.pass),
  };
}

/* ---------- rendering ---------- */

const ROLE_PURPOSE = {
  paper: "Page background, default node fill",
  "paper-2": "Secondary fill, zones, container background",
  ink: "Primary text, primary stroke",
  "ink-strong": "Text on dense accent fills",
  muted: "Secondary text, default arrow stroke",
  soft: "Sublabels, boundary labels",
  rule: "Hairline borders",
  "rule-solid": "Stronger borders, baselines",
  accent: "Focal elements, 1 or 2 per diagram",
  "accent-tint": "Fill for accent-bordered boxes",
  link: "HTTP/API calls, external arrows",
};
const ROLE_ORDER = Object.keys(ROLE_PURPOSE);

export function renderProfileMarkdown(p) {
  const L = [];
  L.push(`# Diagram profile: ${p.themeId}`, "");
  L.push(`Generated by \`node scripts/diagram_profile.mjs ${p.themeId}\` from \`${p.themePath}\`. Do not hand-edit; regenerate when the theme changes. This profile replaces the diagram-design default skin and its presets for this theme.`, "");
  L.push("## Tokens", "", "### Semantic roles", "");
  L.push("| Role | Purpose | Light | Dark |", "|---|---|---|---|");
  for (const role of ROLE_ORDER) L.push(`| \`${role}\` | ${ROLE_PURPOSE[role]} | \`${p.colors.light[role]}\` | \`${p.colors.dark[role]}\` |`);
  L.push("");
  if (p.adjustments.length) {
    L.push("### Adjustments", "");
    for (const a of p.adjustments) L.push(`- ${a.mode} \`${a.role}\`: ${a.from ?? "none"} to \`${a.to}\` to meet ${a.required}:1.`);
  } else {
    L.push("Every text role is an exact theme value; no contrast adjustment was needed.", "");
  }
  L.push("### Contrast (WCAG 2.x)", "", "| Mode | Role | Foreground | Background | Ratio | Required | Result |", "|---|---|---|---|---|---|---|");
  for (const r of p.contrast) L.push(`| ${r.mode} | \`${r.role}\` | \`${r.fg}\` | \`${r.bg}\` | ${r.ratio}:1 | ${r.required}:1 | ${r.pass ? "pass" : "FAIL"} |`);
  L.push("", "## Typography", "");
  L.push("Font source: `local`. Use the families below by name. They resolve when installed on the machine or self-hosted by the host page. Never add a Google Fonts `<link>`, an `@import`, or a CSS `url()` to a font file: `self_check.py` rejects non-fragment `url()`, and the engine forbids external font calls.", "");
  L.push("| Role | Family stack |", "|---|---|");
  for (const [role, stack] of Object.entries(p.fonts.stacks)) L.push(`| \`${role}\` | \`${stack}\` |`);
  L.push("");
  if (p.fonts.files.length) {
    L.push("Local font files shipped with the theme:", "");
    for (const f of p.fonts.files) L.push(`- \`${f}\``);
    L.push("");
  }
  L.push("Mono is for technical content only: ports, commands, URLs, field types, short type tags, and arrow labels. Node names use the sans family.", "");
  L.push("The `eyebrow` role in upstream references is a small mono type tag inside a node or on an axis. It is never a kicker above the diagram title.", "");
  L.push("## Stroke, radius, spacing", "", "| Token | Value | Use |", "|---|---|---|");
  L.push(`| \`stroke-thin\` | 0.8 | Tag outlines, leaf nodes |`);
  L.push(`| \`stroke-default\` | 1 | Most strokes |`);
  L.push(`| \`stroke-strong\` | 1.2 | Emphasis strokes |`);
  L.push(`| \`radius-node\` | ${p.radius.box} | Node boxes (SVG \`rx="${p.radius.svgRx}\"\`) |`);
  L.push(`| \`radius-container\` | ${p.radius.box} | Containers, zones, summary cards |`);
  L.push(`| \`radius-tag\` | ${p.radius.tag} | Small type tags |`);
  L.push(`| \`grid\` | 4 | Every coordinate, size, and gap divides by 4 |`, "");
  L.push(`Elevation model of this theme: \`${p.elevation}\`. Diagrams stay flat regardless: borders, never shadows or glow.`, "");
  L.push("## Synthetic Precision rules for diagrams", "");
  for (const r of p.rules) L.push(`- ${r}`);
  L.push("");
  return L.join("\n");
}

export function renderTemplate(p, mode) {
  const c = p.colors[mode];
  return `<!DOCTYPE html>
<html lang="en" data-theme="${p.themeId}" data-mode="${mode}">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>[Diagram title]</title>
  <!-- Font source: local. No Google Fonts link. Families: ${p.fonts.display}, ${p.fonts.sans}, ${p.fonts.mono}. -->
  <style>
    *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }
    :root {
      --color-paper: ${c.paper};
      --color-paper-2: ${c["paper-2"]};
      --color-ink: ${c.ink};
      --color-muted: ${c.muted};
      --color-soft: ${c.soft};
      --color-rule: ${c.rule};
      --color-accent: ${c.accent};
      --color-accent-tint: ${c["accent-tint"]};
      --radius-node: ${p.radius.box};
      --font-title: ${p.fonts.stacks.title};
      --font-sans: ${p.fonts.stacks["node-name"]};
      --font-mono: ${p.fonts.stacks.sublabel};
    }
    body {
      font-family: var(--font-sans);
      background: var(--color-paper);
      color: var(--color-ink);
      min-height: 100vh;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 3rem 2rem;
    }
    .frame { max-width: 1200px; width: 100%; }
    /* The SVG keeps its readable width (min-width equals the viewBox width).
       This wrapper lets a narrow screen scroll the diagram, not the page. */
    .diagram-container { width: 100%; overflow-x: auto; }
    /* No eyebrow or accent dash above the title. */
    h1 {
      font-family: var(--font-title);
      font-size: clamp(1.5rem, 2.4vw + 0.75rem, 2.125rem);
      font-weight: 700;
      letter-spacing: -0.01em;
      line-height: 1.15;
      color: var(--color-ink);
      margin-bottom: 1.5rem;
      text-wrap: balance;
    }
    svg { width: 100%; min-width: 1000px; display: block; }
    @media print {
      .diagram-container { overflow-x: visible; }
      svg { min-width: 0; }
    }
  </style>
</head>
<body>
  <div class="frame">
    <h1>[Diagram title]</h1>

    <!-- Replace [diagram-slug] with a unique slug for this diagram. -->
    <div class="diagram-container">
      <svg viewBox="0 0 1000 600" xmlns="http://www.w3.org/2000/svg" role="img" aria-labelledby="[diagram-slug]-title [diagram-slug]-desc">
        <title id="[diagram-slug]-title">[Diagram title]</title>
        <desc id="[diagram-slug]-desc">[One sentence describing what the diagram shows]</desc>
        <defs>
          <marker id="arrow" markerWidth="8" markerHeight="6" refX="7" refY="3" orient="auto"><polygon points="0 0, 8 3, 0 6" fill="${c.muted}"/></marker>
          <marker id="arrow-accent" markerWidth="8" markerHeight="6" refX="7" refY="3" orient="auto"><polygon points="0 0, 8 3, 0 6" fill="${c.accent}"/></marker>
          <marker id="arrow-link" markerWidth="8" markerHeight="6" refX="7" refY="3" orient="auto"><polygon points="0 0, 8 3, 0 6" fill="${c.link}"/></marker>
        </defs>

        <rect width="100%" height="100%" fill="${c.paper}"/>

        <!-- Draw arrows first, then nodes. Node boxes use rx="${p.radius.svgRx}". Replace with your content. -->

      </svg>
    </div>
  </div>
</body>
</html>
`;
}

export function renderProfileFiles(p) {
  return {
    [`${p.themeId}-diagram-profile.md`]: renderProfileMarkdown(p),
    [`${p.themeId}-diagram-profile.json`]: JSON.stringify(p, null, 2) + "\n",
    [`${p.themeId}-template-light.html`]: renderTemplate(p, "light"),
    [`${p.themeId}-template-dark.html`]: renderTemplate(p, "dark"),
  };
}
