/* ============================================================
   Synthetic Precision: ThemeManifest -> one standalone theme
   stylesheet. Zero dependencies. Pure and deterministic.

   scripts/generate_theme.mjs emits the same bindings for the
   themes that live in this repository (split across
   tokens/colors.gen.css and daisyui/<id>.gen.css, and compiled
   into dist/synthetic-precision.css). This module emits them
   for ONE manifest as a single file, so a theme derived in a
   customer project needs no build: link the prebuilt engine
   stylesheet (dist/synthetic-precision-engine.css, components
   only, no theme) and this file, then write the two-attribute
   contract. scripts/test_brand_intake.mjs proves declaration
   parity with the generator.

   Scope resolution is the engine's (design.md, Exact Strings):
   palettes are private variables set per theme scope; public
   variables bind to a palette per mode scope.
   ============================================================ */

const semVar = (role) => (role === "border" ? "--border-color" : `--${role}`);
const privVar = (mode, ns, role) => `--_sp-${mode === "dark" ? "d" : "l"}-${ns}-${role}`;

const resolveValue = (manifest, v) => {
  const m = /^\{raw\.(.+)\}$/.exec(v);
  if (!m) return v;
  const raw = manifest.raw[m[1]];
  if (raw === undefined) throw new Error(`${manifest.name}: unresolved raw ref ${v}`);
  return raw;
};

export function resolveMode(manifest, mode) {
  const src = manifest.modes[mode];
  const out = { "color-scheme": src["color-scheme"], semantic: {}, daisyui: {} };
  for (const [k, v] of Object.entries(src.semantic)) out.semantic[k] = resolveValue(manifest, v);
  for (const [k, v] of Object.entries(src.daisyui)) out.daisyui[k] = resolveValue(manifest, v);
  return out;
}

/* Every manifest value written into CSS passes through here. A value can
   never close its declaration, its rule, or the <style> element the file
   may be inlined into. */
const safe = (v) => String(v ?? "").replace(/[;{}<>\\\r\n]/g, "").replace(/\/\*|\*\//g, "").trim();
const safeUrl = (v) => safe(v).replace(/['"()\s]/g, "");

const GENERIC_FAMILIES = new Set(["system-ui", "sans-serif", "serif", "monospace", "ui-sans-serif", "ui-serif", "ui-monospace", "ui-rounded"]);

/* A manifest carries a family name or a full stack. Quote a bare name and
   give it a system fallback; pass a stack through untouched. */
const fontStack = (value, fallback) => {
  const v = safe(value);
  if (!v) return fallback;
  if (v.includes(",")) return v;
  if (GENERIC_FAMILIES.has(v.toLowerCase())) return v === fallback.split(",")[0] ? fallback : `${v}, ${fallback}`;
  return `'${v.replace(/['"]/g, "")}', ${fallback}`;
};

const WEIGHT_WORDS = [
  [/thin|hairline/i, 100], [/extra-?light|ultra-?light/i, 200], [/semi-?bold|demi-?bold/i, 600],
  [/extra-?bold|ultra-?bold/i, 800], [/black|heavy/i, 900], [/light/i, 300], [/medium/i, 500],
  [/bold/i, 700], [/regular|normal|book|roman/i, 400],
];

/* Infer @font-face descriptors from a conventional file name
   (Family-SemiBoldItalic.woff2) when the caller supplies none. */
function inferFace(path, family) {
  const file = path.split("/").pop().replace(/\.woff2$/i, "");
  const variant = file.includes("-") ? file.slice(file.lastIndexOf("-") + 1) : file;
  const variable = /variable|\[wght\]|-vf$/i.test(file);
  const weight = variable ? "100 900" : (WEIGHT_WORDS.find(([re]) => re.test(variant))?.[1] ?? 400);
  return { family, path, weight, style: /italic|oblique/i.test(variant) ? "italic" : "normal" };
}

/* manifest -> CSS text.
   options.fontFaces   [{ family, path, weight, style }] overrides inference
   options.assetBase   prefix for font urls relative to the emitted file ("" by default)
   options.display     display family (kept outside the manifest until the
                       schema carries per-role families)
   options.header      false to omit the generated-file banner */
export function buildThemeCss(manifest, options = {}) {
  const m = manifest;
  const semRoles = Object.keys(m.modes.dark.semantic).sort();
  const daisyRoles = Object.keys(m.modes.dark.daisyui).sort();
  const base = options.assetBase ?? "";
  const out = [];

  if (options.header !== false) {
    out.push(`/* GENERATED from the "${m.name}" theme manifest v${m.themeVersion} by Synthetic Precision, do not edit.\n   Regenerate from the manifest instead. Requires the engine stylesheet (daisyUI ${m.daisyuiVersion} components, no theme). */`);
  }

  /* fonts: self-hosted only; the engine forbids remote font calls */
  const sansFamily = String(m.typography.sans).split(",")[0].trim().replace(/['"]/g, "");
  const faces = options.fontFaces ?? (m.typography.assets ?? []).map((p) => inferFace(p, sansFamily));
  for (const f of faces) {
    out.push(`@font-face { font-family: '${safe(f.family).replace(/['"]/g, "")}'; font-style: ${f.style === "italic" ? "italic" : "normal"}; font-weight: ${/^\d{3}( \d{3})?$/.test(String(f.weight)) ? f.weight : 400}; font-display: swap; src: url('${safeUrl(base)}${safeUrl(f.path)}') format('woff2'); }`);
  }

  /* theme scope: palettes, structure, type, space, motion, motifs */
  const lines = [`[data-theme="${String(m.name).replace(/[^a-z0-9-]/g, "")}"] {`];
  for (const mode of ["dark", "light"]) {
    const resolved = resolveMode(m, mode);
    lines.push(`  /* ${mode} palette */`);
    for (const role of semRoles) lines.push(`  ${privVar(mode, "s", role)}: ${safe(resolved.semantic[role])};`);
    for (const role of daisyRoles) lines.push(`  ${privVar(mode, "d", role)}: ${safe(resolved.daisyui[role])};`);
  }
  /* the brand's source palette, verbatim, for specimen pages; components
     never reference these */
  for (const [name, value] of Object.entries(m.raw)) if (/^[a-z][a-z0-9-]*$/.test(name)) lines.push(`  --_sp-raw-${name}: ${safe(value)};`);
  lines.push(`  /* structure */`);
  lines.push(`  --radius-selector: ${safe(m.radius.selector)};`);
  lines.push(`  --radius-field: ${safe(m.radius.field)};`);
  lines.push(`  --radius-box: ${safe(m.radius.box)};`);
  lines.push(`  --border: ${Number(m.elevation.borderWidthPx ?? 1) || 0}px;`);
  lines.push(`  --size-selector: 0.25rem;`);
  lines.push(`  --size-field: 0.25rem;`);
  lines.push(`  --depth: ${Number(m.elevation.depth ?? 0) || 0};`);
  lines.push(`  --noise: ${Number(m.elevation.noise ?? 0) || 0};`);
  lines.push(`  /* typography */`);
  const sans = fontStack(m.typography.sans, "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif");
  lines.push(`  --font-sans: ${sans};`);
  lines.push(`  --font-display: ${options.display ? fontStack(options.display, sans) : "var(--font-sans)"};`);
  lines.push(`  --font-mono: ${fontStack(m.typography.mono, "ui-monospace, 'SF Mono', SFMono-Regular, Menlo, Consolas, monospace")};`);
  for (const [role, t] of Object.entries(m.typography.roles)) {
    if (!/^[a-z][a-z0-9-]*$/.test(role)) continue;
    lines.push(`  --${role}: ${safe(t.size)};`);
    if (t.mobileSize) lines.push(`  --${role}-mobile: ${safe(t.mobileSize)};`);
    if (t.weight !== undefined) lines.push(`  --${role}-weight: ${safe(t.weight)};`);
    if (t.lineHeight !== undefined) lines.push(`  --${role}-leading: ${safe(t.lineHeight)};`);
    if (t.tracking) lines.push(`  --${role}-tracking: ${safe(t.tracking)};`);
    if (t.transform) lines.push(`  --${role}-transform: ${safe(t.transform)};`);
  }
  lines.push(`  /* spacing */`);
  const sp = m.spacing;
  lines.push(`  --space-base: ${Number(sp.basePx) || 0}px;`);
  if (sp.containerPx) lines.push(`  --container: ${Number(sp.containerPx) || 0}px;`);
  if (sp.containerWidePx) lines.push(`  --container-wide: ${Number(sp.containerWidePx) || 0}px;`);
  if (sp.measurePx) lines.push(`  --measure: ${Number(sp.measurePx) || 0}px;`);
  if (sp.gutterPx !== undefined) lines.push(`  --gutter: ${Number(sp.gutterPx) || 0}px;`);
  if (sp.sectionPx !== undefined) lines.push(`  --section: ${Number(sp.sectionPx) || 0}px;`);
  lines.push(`  /* motion */`);
  lines.push(`  --duration-fast: ${Number(m.motion.durationMs ?? 200) || 0}ms;`);
  if (m.motion.easing) lines.push(`  --ease-out: ${safe(m.motion.easing)};`);
  const motifs = Object.entries(m.motifs ?? {});
  if (motifs.length) lines.push(`  /* motifs */`);
  for (const [name, motif] of motifs) {
    lines.push(`  --motif-${name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`).replace(/[^a-z0-9-]/gi, "")}: ${safe(motif.css)};`);
  }
  lines.push(`  font-family: var(--font-sans);`);
  lines.push(`}`);
  out.push(lines.join("\n"));

  /* mode bindings: identical for every theme, repeated here so the file
     stands alone */
  const sem = (mode) => semRoles.map((r) => `  ${semVar(r)}: var(${privVar(mode, "s", r)});`).join("\n");
  const daisy = (mode) => daisyRoles.map((r) => `  --color-${r}: var(${privVar(mode, "d", r)});`).join("\n");
  const block = (mode, indent) => `${indent}color-scheme: ${mode};\n${[sem(mode), daisy(mode)].join("\n").replace(/^ {2}/gm, indent)}`;
  out.push(`/* Mode bindings. Resolution per element: nearest data-mode ancestor, else :root (system preference). */
@media (prefers-color-scheme: dark) {
  :root, [data-mode="system"] {
${block("dark", "    ")}
  }
}
@media (prefers-color-scheme: light) {
  :root, [data-mode="system"] {
${block("light", "    ")}
  }
}
[data-mode="dark"] {
${block("dark", "  ")}
}
[data-mode="light"] {
${block("light", "  ")}
}
@media (prefers-reduced-motion: reduce) {
  :root,
  [data-theme="${String(m.name).replace(/[^a-z0-9-]/g, "")}"] {
    --duration-fast: 0ms;
    --duration-base: 0ms;
    --duration-slow: 0ms;
  }
  *,
  *::before,
  *::after {
    transition-duration: 0.01ms !important;
    transition-delay: 0ms !important;
    animation-duration: 0.01ms !important;
    animation-delay: 0ms !important;
    animation-iteration-count: 1 !important;
    scroll-behavior: auto !important;
  }
}`);
  return out.join("\n\n") + "\n";
}

/* Parse the declarations a stylesheet makes, keyed "selector|property", for
   the generator-parity test. Media queries are folded into the key. */
export function declarationsOf(css) {
  const map = new Map();
  const clean = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const walk = (text, prefix) => {
    let i = 0;
    while (i < text.length) {
      const open = text.indexOf("{", i);
      if (open === -1) break;
      const selector = text.slice(i, open).trim();
      let depth = 1;
      let j = open + 1;
      while (j < text.length && depth > 0) { if (text[j] === "{") depth++; else if (text[j] === "}") depth--; j++; }
      const body = text.slice(open + 1, j - 1);
      if (selector.startsWith("@media")) walk(body, `${prefix}${selector} `);
      else if (!selector.startsWith("@")) {
        for (const decl of body.split(";")) {
          const c = decl.indexOf(":");
          if (c === -1) continue;
          map.set(`${prefix}${selector.replace(/\s+/g, " ")}|${decl.slice(0, c).trim()}`, decl.slice(c + 1).trim());
        }
      }
      i = j;
    }
  };
  walk(clean, "");
  return map;
}
