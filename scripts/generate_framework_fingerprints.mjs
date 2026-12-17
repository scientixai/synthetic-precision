/* ============================================================
   Generate lib/framework_fingerprints.gen.mjs.

   Brand intake reads a website's CSS. Most sites ship a CSS
   framework, and a framework's stock palette is not the brand.
   This script reads each framework's published package at a
   pinned version and records what the framework ships by
   default: token values, every color literal, radii, shadows,
   and font stacks. lib/css_signals.mjs uses the result to label
   framework defaults apart from brand evidence.

   Sources: tailwindcss and daisyui at the versions this repo
   already depends on are read from node_modules. Every other
   package is fetched from the npm registry with `npm pack` and
   verified against the sha512 integrity pinned below before it
   is unpacked into a temporary folder. Package contents are
   read as text only; nothing from a package is executed.

   Usage:
     node scripts/generate_framework_fingerprints.mjs          write
     node scripts/generate_framework_fingerprints.mjs --check  fail if the file would change (network needed)

   The output is a generated file: never hand-edit it. To move a
   pin, change the version and integrity here and regenerate.
   ============================================================ */

import { readFileSync, writeFileSync, mkdtempSync, rmSync, readdirSync, existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { toHex } from "../lib/color.mjs";

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const OUT = join(ROOT, "lib/framework_fingerprints.gen.mjs");

/* The CSS reader imports the generated file, so a first run needs a stub. */
if (!existsSync(OUT)) writeFileSync(OUT, "export const FRAMEWORK_FINGERPRINTS = [];\n");
const { colorLiterals, cleanFontStack } = await import("../lib/css_signals.mjs");

const PINS = {
  "bootstrap@5.3.3": "sha512-8HLCdWgyoMguSO9o+aH+iuZ+aht+mzW0u3HIMzVu7Srrpv7EBBxTnrFlSCskwdY1+EOFQSm7uMJhNQHkdPcmjg==",
  "bootstrap@4.6.2": "sha512-51Bbp/Uxr9aTuy6ca/8FbFloBUJZLHwnhTcnjIeRn2suQWsWzcuJhGjKDB5eppVte/8oCdOL3VuwxvZDUggwGQ==",
  "tailwindcss@3.4.17": "sha512-w33E2aCvSDP0tW9RZuNXadXlkHXqFzSkQew/aIa2i/Sj8fThxwovwlXHSPXTbAHwEIhBFXAedUhP2tueAKP8Og==",
  "daisyui@4.12.24": "sha512-JYg9fhQHOfXyLadrBrEqCDM6D5dWCSSiM6eTNCRrBRzx/VlOCrLS8eDfIw9RVvs64v2mJdLooKXY8EwQzoszAA==",
  "@mui/material@5.16.14": "sha512-eSXQVCMKU2xc7EcTxe/X/rC9QsV2jUe8eLM3MUCPYbo6V52eCE436akRIvELq/AqZpxx2bwkq7HC0cRhLB+yaw==",
  "foundation-sites@6.9.0": "sha512-bZpjL6lxuGViy1UU/NuMddyAAJP0YgJYKNh+8ZtDWhQRtiY1yQISxHmgF4V8EFx7DWHDTdZC1fwFysnMAYkdQg==",
  "bulma@1.0.4": "sha512-Ffb6YGXDiZYX3cqvSbHWqQ8+LkX6tVoTcZuVB3lm93sbAVXlO0D6QlOTMnV6g18gILpAXqkG2z9hf9z4hCjz2g==",
  "@algolia/autocomplete-theme-classic@1.19.4": "sha512-/qE8BETNFbul4WrrUyBYgaaKcgFPk0Px9FDKADnr3HlIkXquRpcFHTxXK16jdwXb33yrcXaAVSQZRfUUSSnxVA==",
  "bulma@0.9.4": "sha512-86FlT5+1GrsgKbPLRRY7cGDg8fsJiP/jzTqXXVqiUZZ2aZT8uemEOHlU1CDU+TxklPEZ11HZNNWclRBBecP4CQ==",
};

const work = mkdtempSync(join(tmpdir(), "sp-fingerprints-"));

/* Fetch one pinned package, verify it, unpack it, return its folder. */
function fetchPackage(spec) {
  const dest = join(work, spec.replace(/[^\w.-]+/g, "_"));
  execFileSync("mkdir", ["-p", dest]);
  execFileSync("npm", ["pack", spec, "--pack-destination", dest, "--silent"], { cwd: work, stdio: ["ignore", "pipe", "inherit"] });
  const tarball = readdirSync(dest).find((f) => f.endsWith(".tgz"));
  if (!tarball) throw new Error(`npm pack produced no tarball for ${spec}`);
  const integrity = `sha512-${createHash("sha512").update(readFileSync(join(dest, tarball))).digest("base64")}`;
  if (integrity !== PINS[spec]) throw new Error(`${spec}: integrity ${integrity} does not match the pin. Refusing to read it.`);
  execFileSync("tar", ["-xzf", join(dest, tarball), "-C", dest]);
  return join(dest, "package");
}
const local = (name) => join(ROOT, "node_modules", name);
const versionOf = (dir) => JSON.parse(readFileSync(join(dir, "package.json"), "utf8")).version;
const text = (dir, rel) => readFileSync(join(dir, rel), "utf8");

/* ---------- reading stock values out of CSS text ---------- */

const BARE_OKLCH = /^[\d.]+%?\s+[\d.]+\s+[\d.]+$/;
const hexOf = (value) => toHex(BARE_OKLCH.test(value.trim()) ? `oklch(${value.trim()})` : value.trim());
const norm = (v) => v.trim().replace(/\s+/g, " ").replace(/\s*!important$/i, "").toLowerCase().replace(/(^|[^\d.])0+\./g, "$1.");
const sorted = (set) => [...set].sort();

function readCss(css) {
  const clean = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const tokens = new Map();
  const colors = new Set();
  const radii = new Set();
  const shadows = new Set();
  const fontStacks = new Set();
  for (const m of clean.matchAll(/(?<![\w-])(--[\w-]+|[a-z][a-z-]*)\s*:\s*([^;{}]+)/gi)) {
    const prop = m[1].toLowerCase();
    const value = m[2].trim();
    for (const hex of colorLiterals(value)) colors.add(hex);
    if (prop.startsWith("--")) {
      const hex = hexOf(value);
      if (hex) { colors.add(hex); if (!tokens.has(prop)) tokens.set(prop, new Set()); tokens.get(prop).add(hex); }
      if (/radius/.test(prop) && /^[\d.]+(px|rem|em)$/.test(value)) radii.add(norm(value));
      if (/shadow/.test(prop) && /\d/.test(value) && !value.startsWith("var(")) shadows.add(norm(value));
      if (/font/.test(prop) && /,/.test(value) && !/^[\d.]/.test(value)) { const s = cleanFontStack(value).map((f) => f.toLowerCase()); if (s.length > 1) fontStacks.add(s.join(", ")); }
    }
    if (/^border(-[a-z]+)*-radius$/.test(prop)) for (const r of value.split(/[\s/]+/)) if (/^[\d.]+(px|rem|em)$/.test(r)) radii.add(norm(r));
    if (prop === "box-shadow" && value !== "none" && !value.startsWith("var(")) shadows.add(norm(value));
    if (prop === "font-family") { const s = cleanFontStack(value).map((f) => f.toLowerCase()); if (s.length > 1) fontStacks.add(s.join(", ")); }
  }
  return { tokens, colors, radii, shadows, fontStacks };
}

function merge(...parts) {
  const out = { tokens: new Map(), colors: new Set(), radii: new Set(), shadows: new Set(), fontStacks: new Set() };
  for (const p of parts) {
    for (const [k, v] of p.tokens) { if (!out.tokens.has(k)) out.tokens.set(k, new Set()); for (const h of v) out.tokens.get(k).add(h); }
    for (const key of ["colors", "radii", "shadows", "fontStacks"]) for (const v of p[key] ?? []) out[key].add(v);
  }
  return out;
}

const entry = (meta, stock) => ({
  ...meta,
  tokens: Object.fromEntries([...stock.tokens.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => [k, sorted(v)])),
  colors: sorted(stock.colors),
  radii: sorted(stock.radii),
  shadows: sorted(stock.shadows),
  fontStacks: sorted(stock.fontStacks),
});

/* ---------- one reader per framework ---------- */

function bootstrap5() {
  const dir = fetchPackage("bootstrap@5.3.3");
  return entry({
    id: "bootstrap@5", framework: "bootstrap", version: versionOf(dir), source: "bootstrap/dist/css/bootstrap.css",
    propPrefixes: ["--bs-"], banner: "Bootstrap\\s+v5\\.", urlPattern: "bootstrap", selectors: ["[data-bs-theme", ".navbar-expand-lg", ".btn-outline-primary", ".form-control", ".dropdown-menu", ".offcanvas"],
    shipsDarkRules: true, darkSelectors: ["[data-bs-theme=dark]"], utilityPalette: false,
  }, readCss(text(dir, "dist/css/bootstrap.css")));
}

function bootstrap4() {
  const dir = fetchPackage("bootstrap@4.6.2");
  return entry({
    id: "bootstrap@4", framework: "bootstrap", version: versionOf(dir), source: "bootstrap/dist/css/bootstrap.css",
    propPrefixes: [], banner: "Bootstrap\\s+v4\\.", urlPattern: "bootstrap", selectors: ["--breakpoint-xl", "--font-family-sans-serif", ".custom-control", ".form-group", ".badge-pill", ".navbar-expand-lg"],
    shipsDarkRules: false, darkSelectors: [], utilityPalette: false,
  }, readCss(text(dir, "dist/css/bootstrap.css")));
}

/* Tailwind 3 ships no palette stylesheet; the palette is a JS object and the
   radius and shadow scales live in the stub config. Both are read as text. */
function tailwind3() {
  const dir = fetchPackage("tailwindcss@3.4.17");
  const stock = readCss(text(dir, "lib/css/preflight.css"));
  const colorsJs = text(dir, "lib/public/colors.js");
  for (const m of colorsJs.matchAll(/["']?([a-z]+)["']?:\s*\{([^{}]*)\}/g)) {
    for (const s of m[2].matchAll(/["']?(\d{2,3})["']?:\s*["'](#[0-9a-f]{3,8})["']/gi)) {
      const hex = toHex(s[2]);
      if (!hex) continue;
      stock.colors.add(hex);
      const name = `--color-${m[1]}-${s[1]}`; /* the name Tailwind gives the same value from v4 on; a label for readers */
      if (!stock.tokens.has(name)) stock.tokens.set(name, new Set());
      stock.tokens.get(name).add(hex);
    }
  }
  const config = text(dir, "stubs/config.full.js");
  const block = (key) => new RegExp(`\\b${key}:\\s*\\{([^{}]*)\\}`).exec(config)?.[1] ?? "";
  for (const m of block("borderRadius").matchAll(/:\s*'([\d.]+(?:px|rem))'/g)) stock.radii.add(m[1]);
  for (const m of block("boxShadow").matchAll(/:\s*'([^']+)'/g)) if (m[1] !== "none") stock.shadows.add(norm(m[1]));
  return entry({
    id: "tailwind@3", framework: "tailwind", version: versionOf(dir), source: "tailwindcss/lib/public/colors.js, lib/css/preflight.css, stubs/config.full.js",
    propPrefixes: ["--tw-"], banner: "tailwindcss\\s+v3\\.", urlPattern: "tailwind", selectors: ["--tw-bg-opacity", "--tw-text-opacity", "--tw-ring-offset-shadow"],
    shipsDarkRules: false, darkSelectors: [], utilityPalette: true, tokensAreLabels: true,
  }, stock);
}

function tailwind4() {
  const dir = local("tailwindcss");
  return entry({
    id: "tailwind@4", framework: "tailwind", version: versionOf(dir), source: "tailwindcss/theme.css, preflight.css",
    propPrefixes: ["--tw-"], banner: "tailwindcss\\s+v4\\.", urlPattern: "tailwind", selectors: ["@layer theme", "@property --tw-", "--default-transition-duration", "--spacing:"],
    shipsDarkRules: false, darkSelectors: [], utilityPalette: true,
  }, merge(readCss(text(dir, "theme.css")), readCss(text(dir, "preflight.css"))));
}

function daisy5() {
  const dir = local("daisyui");
  return entry({
    id: "daisyui@5", framework: "daisyui", version: versionOf(dir), source: "daisyui/daisyui.css, themes.css",
    propPrefixes: [], banner: "daisyUI\\s+5\\.", urlPattern: "daisyui", selectors: ["--color-base-100", "--color-primary-content", "--radius-selector", "--radius-field", ".btn-primary", ".card-body"],
    shipsDarkRules: true, darkSelectors: ["[data-theme=dark]", "(prefers-color-scheme: dark)"], utilityPalette: false,
  }, merge(readCss(text(dir, "daisyui.css")), readCss(text(dir, "themes.css"))));
}

function daisy4() {
  const dir = fetchPackage("daisyui@4.12.24");
  return entry({
    id: "daisyui@4", framework: "daisyui", version: versionOf(dir), source: "daisyui/dist/full.css",
    propPrefixes: [], banner: "daisyUI\\s+4\\.", urlPattern: "daisyui", selectors: ["--rounded-box", "--rounded-btn", "--animation-btn", "--b1:", "--bc:", ".btn-primary", ".card-body"],
    shipsDarkRules: true, darkSelectors: ["[data-theme=dark]", "(prefers-color-scheme: dark)"], utilityPalette: false,
  }, readCss(text(dir, "dist/full.css")));
}

/* MUI ships no stylesheet. Its color scales are one small module per hue and
   the default palette picks from them in createPalette.js. */
function mui5() {
  const dir = fetchPackage("@mui/material@5.16.14");
  const stock = { tokens: new Map(), colors: new Set(), radii: new Set(["4px"]), shadows: new Set(), fontStacks: new Set(['roboto, helvetica, arial']) };
  const scales = {};
  for (const f of readdirSync(join(dir, "colors")).filter((n) => n.endsWith(".js") && n !== "index.js")) {
    const name = f.replace(/\.js$/, "");
    scales[name] = {};
    for (const m of text(dir, `colors/${f}`).matchAll(/["']?(A?\d{2,3}|black|white)["']?:\s*["'](#[0-9a-f]{3,8})["']/gi)) {
      const hex = toHex(m[2]);
      if (hex) { scales[name][m[1]] = hex; stock.colors.add(hex); }
    }
  }
  const add = (token, hex) => { if (!hex) return; if (!stock.tokens.has(token)) stock.tokens.set(token, new Set()); stock.tokens.get(token).add(hex); stock.colors.add(hex); };
  const palette = text(dir, "styles/createPalette.js");
  for (const fn of palette.matchAll(/function getDefault(\w+)\(mode = 'light'\) \{([\s\S]*?)\n\}/g)) {
    const role = fn[1].toLowerCase();
    for (const m of fn[2].matchAll(/\b(main|light|dark):\s*(?:_?(\w+?)(?:\.default)?\[(\w+)\]|'(#[0-9a-f]{3,8})')/gi)) {
      add(`--mui-palette-${role}-${m[1]}`, m[4] ? toHex(m[4]) : scales[m[2]]?.[m[3]]);
    }
  }
  if (stock.tokens.size < 12) throw new Error("@mui/material: the default palette could not be read; createPalette.js changed shape.");
  return entry({
    id: "mui@5", framework: "mui", version: versionOf(dir), source: "@mui/material/colors/*.js, styles/createPalette.js",
    propPrefixes: ["--mui-"], banner: null, urlPattern: null, selectors: [".MuiButton-root", ".MuiTypography-root", ".MuiPaper-root", ".MuiButtonBase-root"],
    shipsDarkRules: true, darkSelectors: ["[data-mui-color-scheme=dark]"], utilityPalette: false,
  }, stock);
}

function foundation6() {
  const dir = fetchPackage("foundation-sites@6.9.0");
  return entry({
    id: "foundation@6", framework: "foundation", version: versionOf(dir), source: "foundation-sites/dist/css/foundation.css",
    propPrefixes: [], banner: "Foundation for Sites", urlPattern: "foundation", selectors: [".foundation-mq", ".grid-x", ".top-bar", ".callout", ".off-canvas", ".reveal-overlay"],
    shipsDarkRules: false, darkSelectors: [], utilityPalette: false,
  }, readCss(text(dir, "dist/css/foundation.css")));
}

function bulma(spec, id, extra) {
  const dir = fetchPackage(spec);
  return entry({
    id, framework: "bulma", version: versionOf(dir), source: "bulma/css/bulma.css",
    urlPattern: "bulma", utilityPalette: false, ...extra,
  }, readCss(text(dir, "css/bulma.css")));
}

/* Not a CSS framework, but a widget theme many sites ship whole, with its own
   stock palette and stock dark rules. */
function algoliaAutocomplete() {
  const dir = fetchPackage("@algolia/autocomplete-theme-classic@1.19.4");
  return entry({
    id: "algolia-autocomplete@1", framework: "algolia-autocomplete", version: versionOf(dir), source: "@algolia/autocomplete-theme-classic/dist/theme.css",
    propPrefixes: ["--aa-"], banner: "autocomplete-theme-classic", urlPattern: null, selectors: [".aa-Autocomplete", ".aa-Panel", ".aa-Item", ".aa-DetachedOverlay"],
    shipsDarkRules: true, darkSelectors: ["body.dark", "body[data-theme=dark]"], utilityPalette: false,
  }, readCss(text(dir, "dist/theme.css")));
}

/* ---------- write ---------- */

try {
  const frameworks = [
    bootstrap5(), bootstrap4(), tailwind3(), tailwind4(), daisy4(), daisy5(), mui5(), foundation6(), algoliaAutocomplete(),
    bulma("bulma@1.0.4", "bulma@1", { propPrefixes: ["--bulma-"], banner: "bulma\\.io\\s+v1\\.", selectors: [".navbar-burger", ".is-primary", ".columns", ".has-text-centered"], shipsDarkRules: true, darkSelectors: ["[data-theme=dark]", ".theme-dark", "(prefers-color-scheme: dark)"] }),
    bulma("bulma@0.9.4", "bulma@0.9", { propPrefixes: [], banner: "bulma\\.io\\s+v0\\.", selectors: [".navbar-burger", ".is-primary", ".columns", ".has-text-centered", ".is-fullheight"], shipsDarkRules: false, darkSelectors: [] }),
  ];
  for (const f of frameworks) if (f.colors.length < 5) throw new Error(`${f.id}: only ${f.colors.length} stock colors read; the package layout changed.`);
  const body = `/* GENERATED by scripts/generate_framework_fingerprints.mjs. Never hand-edit.
   What each CSS framework ships by default, read from its published package
   at a pinned version. Used by lib/css_signals.mjs to tell framework
   defaults from brand evidence. */

export const FRAMEWORK_FINGERPRINTS = ${JSON.stringify(frameworks, null, 1)};
`;
  if (process.argv.includes("--check")) {
    if (!existsSync(OUT) || readFileSync(OUT, "utf8") !== body) { console.error("framework fingerprints are stale: run node scripts/generate_framework_fingerprints.mjs"); process.exit(1); }
    console.log("framework fingerprints are current.");
  } else {
    writeFileSync(OUT, body);
    console.log(`wrote lib/framework_fingerprints.gen.mjs: ${frameworks.map((f) => `${f.id} (${f.version}; ${Object.keys(f.tokens).length} tokens, ${f.colors.length} colors)`).join(", ")}`);
  }
} finally {
  rmSync(work, { recursive: true, force: true });
}
