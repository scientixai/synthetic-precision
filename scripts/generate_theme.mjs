#!/usr/bin/env node
/* Task 2.1: the theme generator. Zero runtime dependencies.
   Reads every themes/*.theme.json, enforces the Contrast_Matrix, and emits:
     tokens/colors.gen.css       theme palettes + semantic mode bindings
     daisyui/<theme>.gen.css     daisyUI variable bindings + structural vars
     app.gen.css                 the build partial app.css imports
     mcp/theme.gen.json          resolved theme output for the MCP server
     fixtures/scope/*.html       the four scope-resolution fixtures
   Deterministic: same manifests -> byte-identical output.
   Modes: dark | light | system; omitted data-mode = system (design.md R2).
   Scope resolution (normative, design.md §Exact Strings): palettes are
   inherited private vars set per theme scope; public vars bind to a palette
   per mode scope. Nearest theme ancestor supplies the palette; nearest mode
   ancestor (else :root system) supplies the binding. Exactly one
   (resolvedTheme, resolvedMode) tuple per element; no outer-theme leakage.
   Run: npm run generate   |   drift check: npm run generate -- --check */

import { readFileSync, readdirSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const CHECK = process.argv.includes("--check");
/* Test hook only: lets the refusal/determinism suite point at a fixture
   theme dir without touching production themes/. */
const THEMES_DIR = process.env.SP_THEMES_DIR ? process.env.SP_THEMES_DIR : join(ROOT, "themes");
const OUT_ROOT = process.env.SP_OUT_DIR ? process.env.SP_OUT_DIR : ROOT;

/* ---------------- load ---------------- */

const themeFiles = readdirSync(THEMES_DIR)
  .filter((f) => f.endsWith(".theme.json"))
  .sort();
if (themeFiles.length === 0) { console.error("no themes/*.theme.json found"); process.exit(1); }

const matrix = JSON.parse(readFileSync(join(ROOT, "themes/contrast-matrix.json"), "utf8"));
const themes = themeFiles.map((f) => ({
  file: `themes/${f}`,
  manifest: JSON.parse(readFileSync(join(THEMES_DIR, f), "utf8")),
}));

/* ---------------- resolve ---------------- */

const resolveValue = (theme, v) => {
  const m = /^\{raw\.(.+)\}$/.exec(v);
  if (!m) return v;
  const raw = theme.raw[m[1]];
  if (raw === undefined) throw new Error(`${theme.name}: unresolved raw ref ${v}`);
  return raw;
};

const resolveMode = (theme, mode) => {
  const src = theme.modes[mode];
  const out = { "color-scheme": src["color-scheme"], semantic: {}, daisyui: {} };
  for (const [k, v] of Object.entries(src.semantic)) out.semantic[k] = resolveValue(theme, v);
  for (const [k, v] of Object.entries(src.daisyui)) out.daisyui[k] = resolveValue(theme, v);
  return out;
};

/* ---------------- contrast ---------------- */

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

function enforceContrast(themeName, mode, resolved) {
  const pick = (ref) => {
    const [ns, role] = ref.split(".");
    const v = ns === "s" ? resolved.semantic[role] : resolved.daisyui[role];
    if (v === undefined) throw new Error(`${themeName}/${mode}: matrix references unknown role ${ref}`);
    return v;
  };
  const failures = [];
  for (const pair of matrix.pairs) {
    const fg = pick(pair.fg), bg = pick(pair.bg);
    if (!/^#[0-9a-fA-F]{6}$/.test(fg) || !/^#[0-9a-fA-F]{6}$/.test(bg)) {
      failures.push({ ...pair, mode, measured: null, required: THRESHOLDS[pair.threshold], reason: "matrix pair requires solid 6-digit hex values" });
      continue;
    }
    const r = ratio(fg, bg);
    if (r < THRESHOLDS[pair.threshold]) {
      failures.push({ ...pair, mode, measured: Math.round(r * 100) / 100, required: THRESHOLDS[pair.threshold] });
    }
  }
  return failures;
}

/* ---------------- emit helpers ---------------- */

const cssHeader = (src, v) =>
  `/* GENERATED from ${src} v${v}, do not edit. Run: npm run generate */\n`;
const htmlHeader = (src, v) =>
  `<!-- GENERATED from ${src} v${v}, do not edit. Run: npm run generate -->\n`;
const genMeta = (src, v) => ({ source: src, themeVersion: v, command: "npm run generate" });

const SEM_ROLES = Object.keys(themes[0].manifest.modes.dark.semantic).sort();
const DAISY_ROLES = Object.keys(themes[0].manifest.modes.dark.daisyui).sort();

/* Registry role -> public CSS custom property. The border role is emitted as
   --border-color because daisyUI v5 owns --border as a WIDTH variable
   (execution-log divergence 5). */
const semVar = (role) => (role === "border" ? "--border-color" : `--${role}`);
const privVar = (mode, ns, role) => `--_sp-${mode === "dark" ? "d" : "l"}-${ns}-${role}`;

/* ---------------- build tokens/colors.gen.css ---------------- */

function themePaletteBlock(theme) {
  const lines = [`[data-theme="${theme.name}"] {`];
  for (const mode of ["dark", "light"]) {
    const resolved = resolveMode(theme, mode);
    lines.push(`  /* ${mode} palette */`);
    for (const role of SEM_ROLES) lines.push(`  ${privVar(mode, "s", role)}: ${resolved.semantic[role]};`);
    for (const role of DAISY_ROLES) lines.push(`  ${privVar(mode, "d", role)}: ${resolved.daisyui[role]};`);
  }
  lines.push(`}`);
  return lines.join("\n");
}

function semanticBindings(mode) {
  return SEM_ROLES.map((r) => `  ${semVar(r)}: var(${privVar(mode, "s", r)});`).join("\n");
}

function buildColorsCss() {
  const out = [cssHeader("themes/*.theme.json", themes.map((t) => t.manifest.themeVersion).join("+"))];
  out.push(`/* Theme palettes: inherited private variables; the nearest data-theme ancestor wins. */`);
  for (const t of themes) out.push(themePaletteBlock({ name: t.manifest.name, ...t.manifest }));
  out.push(`
/* Mode bindings (theme-agnostic). Resolution order per element:
   nearest data-mode ancestor, else :root (= system preference). */
@media (prefers-color-scheme: dark) {
  :root, [data-mode="system"] {
    color-scheme: dark;
${semanticBindings("dark")}
  }
}
@media (prefers-color-scheme: light) {
  :root, [data-mode="system"] {
    color-scheme: light;
${semanticBindings("light")}
  }
}
[data-mode="dark"] {
  color-scheme: dark;
${semanticBindings("dark")}
}
[data-mode="light"] {
  color-scheme: light;
${semanticBindings("light")}
}`);
  return out.join("\n") + "\n";
}

/* ---------------- build daisyui/<theme>.gen.css ---------------- */

function daisyBindings(mode) {
  return DAISY_ROLES.map((r) => `  --color-${r}: var(${privVar(mode, "d", r)});`).join("\n");
}

function buildDaisyCss(theme) {
  const m = theme.manifest;
  const structural = [
    `  --radius-selector: ${m.radius.selector};`,
    `  --radius-field: ${m.radius.field};`,
    `  --radius-box: ${m.radius.box};`,
    `  --border: ${m.elevation.borderWidthPx ?? 1}px;`,
    `  --size-selector: 0.25rem;`,
    `  --size-field: 0.25rem;`,
    `  --depth: ${m.elevation.depth ?? 0};`,
    `  --noise: ${m.elevation.noise ?? 0};`,
  ].join("\n");
  return `${cssHeader(theme.file, m.themeVersion)}/* daisyUI variable bindings for theme "${m.name}" (daisyui@${m.daisyuiVersion}).
   Color bindings are mode-scoped; structural variables are mode-independent. */
[data-theme="${m.name}"] {
${structural}
}
@media (prefers-color-scheme: dark) {
  :root, [data-mode="system"] {
${daisyBindings("dark")}
  }
}
@media (prefers-color-scheme: light) {
  :root, [data-mode="system"] {
${daisyBindings("light")}
  }
}
[data-mode="dark"] {
${daisyBindings("dark")}
}
[data-mode="light"] {
${daisyBindings("light")}
}
`;
}

/* ---------------- build app.gen.css + mcp/theme.gen.json ---------------- */

/* Each theme may carry hand-authored companion tokens in tokens/<id>.css
   (fonts, per-role families, named radii). The partial imports the file
   only when it exists, so removing a theme removes its import too. */
const companionOf = (t) => (existsSync(join(ROOT, "tokens", `${t.manifest.name}.css`)) ? [`@import "./tokens/${t.manifest.name}.css";`] : []);
const buildAppPartial = () => `${cssHeader("themes/*.theme.json", themes.map((t) => t.manifest.themeVersion).join("+"))}@import "./tokens/colors.gen.css";
${themes.flatMap((t) => [`@import "./daisyui/${t.manifest.name}.gen.css";`, ...companionOf(t)]).join("\n")}
`;

function buildMcpJson() {
  const out = { _generated: genMeta("themes/*.theme.json", themes.map((t) => t.manifest.themeVersion).join("+")), themes: {} };
  for (const t of themes) {
    const m = t.manifest;
    out.themes[m.name] = {
      themeVersion: m.themeVersion,
      daisyuiVersion: m.daisyuiVersion,
      modes: { dark: resolveMode(m, "dark"), light: resolveMode(m, "light") },
      typography: m.typography, spacing: m.spacing, radius: m.radius,
      elevation: m.elevation, motion: m.motion, motifs: m.motifs, assets: m.assets,
      /* optional: role-bound radii, rule level overrides, and where values came from (served by get_theme_laws) */
      ...(m.radiusRoles ? { radiusRoles: m.radiusRoles } : {}),
      ...(m.ruleLevels ? { ruleLevels: m.ruleLevels } : {}),
      ...(m.provenance ? { provenance: m.provenance } : {}),
    };
  }
  return JSON.stringify(out, null, 2) + "\n";
}

/* ---------------- scope fixtures ---------------- */

function scopeFixture(title, body, theme) {
  const v = theme.manifest.themeVersion;
  return `${htmlHeader(theme.file, v)}<!doctype html>
<html lang="en" data-theme="${theme.manifest.name}">
<head>
<meta charset="utf-8">
<title>${title}</title>
<link rel="stylesheet" href="../../tokens/colors.gen.css">
</head>
<body>
${body}
</body>
</html>
`;
}

function buildScopeFixtures(theme) {
  const n = theme.manifest.name;
  const dark = resolveMode(theme.manifest, "dark");
  const light = resolveMode(theme.manifest, "light");
  const probe = (label, expectMode, expect) =>
    `<p class="probe" data-probe="${label}" data-expect-mode="${expectMode}" data-expect-background="${expect.semantic.background}" style="background: var(--background); color: var(--text-primary);">${label}</p>`;
  return {
    "01-descendant-mode-override.html": scopeFixture("scope: theme + descendant mode override",
`<div data-mode="dark">
  ${probe("outer-dark", "dark", dark)}
  <section data-mode="light">
    ${probe("inner-light", "light", light)}
  </section>
</div>`, theme),
    "02-nested-theme-inherited-mode.html": scopeFixture("scope: nested theme + inherited mode",
`<div data-mode="light">
  ${probe("outer-light", "light", light)}
  <section data-theme="${n}">
    ${probe("nested-theme-inherits-light", "light", light)}
  </section>
</div>`, theme),
    "03-nested-theme-nested-mode.html": scopeFixture("scope: nested theme + nested mode override",
`<div data-mode="light">
  <section data-theme="${n}">
    <article data-mode="dark">
      ${probe("nested-theme-nested-dark", "dark", dark)}
    </article>
  </section>
</div>`, theme),
    "04-system-under-forced-preference.html": scopeFixture("scope: system under both forced OS preferences",
`<div data-mode="system">
  <p class="probe" data-probe="system" data-expect-mode="system"
     data-expect-background-when-os-dark="${dark.semantic.background}"
     data-expect-background-when-os-light="${light.semantic.background}"
     style="background: var(--background); color: var(--text-primary);">system resolves per prefers-color-scheme; validate BOTH outcomes</p>
</div>`, theme),
  };
}

/* ---------------- run ---------------- */

const failures = [];
for (const t of themes) {
  for (const mode of ["dark", "light"]) {
    failures.push(...enforceContrast(t.manifest.name, mode, resolveMode(t.manifest, mode)).map((f) => ({ theme: t.manifest.name, ...f })));
  }
}
if (failures.length) {
  console.error("CONTRAST REFUSAL: generation refused. Failing pairs:");
  for (const f of failures) {
    console.error(`  theme=${f.theme} mode=${f.mode} pair=${f.fg} on ${f.bg} measured=${f.measured ?? "n/a"} required=${f.required}${f.reason ? ` (${f.reason})` : ""}`);
  }
  process.exit(2);
}

const outputs = { "tokens/colors.gen.css": buildColorsCss(), "app.gen.css": buildAppPartial(), "mcp/theme.gen.json": buildMcpJson() };
for (const t of themes) outputs[`daisyui/${t.manifest.name}.gen.css`] = buildDaisyCss(t);
for (const t of themes) {
  for (const [name, content] of Object.entries(buildScopeFixtures(t))) {
    outputs[`fixtures/scope/${name}`] = content;
  }
}

let drift = 0;
for (const [rel, content] of Object.entries(outputs)) {
  const abs = join(OUT_ROOT, rel);
  if (CHECK) {
    const current = existsSync(abs) ? readFileSync(abs, "utf8") : null;
    if (current !== content) { console.error(`DRIFT: ${rel}`); drift++; }
  } else {
    mkdirSync(dirname(abs), { recursive: true });
    writeFileSync(abs, content);
    console.log(`wrote ${rel}`);
  }
}
if (CHECK) {
  if (drift) { console.error(`${drift} artifact(s) drifted from a fresh generation.`); process.exit(3); }
  console.log("drift check: all generated artifacts match.");
}
