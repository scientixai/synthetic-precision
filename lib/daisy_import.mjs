/* ============================================================
   Synthetic Precision brand intake: daisyUI theme -> BrandBrief.

   Reads one or two daisyUI theme blocks (the @plugin
   "daisyui/theme" { ... } form the daisyUI theme generator
   exports, or a stock theme file such as theme/light.css) and
   produces a brief whose per-mode overrides are the theme's own
   values. A theme that ships one color scheme yields a brief
   with one mode stated; derivation supplies the other and
   reports it as needing a human decision.

   Zero dependencies. Pure.
   ============================================================ */

import { toHex } from "./color.mjs";
import { cssRules } from "./css_signals.mjs";
import { stripComments } from "./scan.mjs";

const ROLE_RE = /--color-([a-z0-9-]{1,64})\s*:\s*([^;]{1,500});/gi;

/* Parse every theme block in the text. */
export function parseDaisyThemes(css) {
  const clean = stripComments(String(css));
  const blocks = [];
  for (const rule of cssRules(clean)) {
    const body = rule.body;
    const m = [null, rule.selector];
    if (!/--color-base-100\s*:/.test(body)) continue;
    const roles = {};
    for (const r of body.matchAll(ROLE_RE)) {
      const hex = toHex(r[2].trim());
      if (hex) roles[r[1]] = hex;
    }
    const scheme = /color-scheme\s*:\s*["']?(light|dark)/i.exec(body)?.[1]?.toLowerCase() ?? null;
    const name = /(?:^|[;\s])name\s*:\s*["']?([a-z0-9-]+)/i.exec(body)?.[1] ?? /\[data-theme=["']?([a-z0-9-]+)/i.exec(m[1])?.[1] ?? null;
    const length = (prop) => new RegExp(`--${prop}\\s*:\\s*([^;]{1,500});`, "i").exec(body)?.[1]?.trim() ?? null;
    blocks.push({
      name, scheme, roles,
      radius: { selector: length("radius-selector"), field: length("radius-field"), box: length("radius-box") },
      border: length("border"), depth: length("depth"), noise: length("noise"),
      size: { selector: length("size-selector"), field: length("size-field") },
    });
  }
  return blocks;
}

const okLength = (v) => (typeof v === "string" && /^\d+(\.\d+)?(px|rem)$/.test(v) ? v : null);

/* css -> { brief, notes }. options: { id, name, source } */
export function briefFromDaisyTheme(css, options = {}) {
  const blocks = parseDaisyThemes(css);
  if (blocks.length === 0) throw new Error("No daisyUI theme block found: expected a block that declares --color-base-100.");
  const notes = [];
  const byScheme = {};
  for (const b of blocks) {
    const scheme = b.scheme ?? "light";
    if (!b.scheme) notes.push(`Theme block "${b.name ?? "unnamed"}" declares no color-scheme; treated as light.`);
    if (byScheme[scheme]) { notes.push(`More than one ${scheme} block; kept the first ("${byScheme[scheme].name ?? "unnamed"}").`); continue; }
    byScheme[scheme] = b;
  }
  const first = byScheme.light ?? byScheme.dark;
  const rawName = options.id ?? first.name ?? "imported";
  const id = ["light", "dark", "system"].includes(rawName) ? "default" : rawName.replace(/-(light|dark|system)$/, "");
  if (id !== rawName) notes.push(`"${rawName}" names a mode; the theme id is "${id}". Light and dark are modes of a theme, never themes.`);

  const modes = {};
  for (const [scheme, b] of Object.entries(byScheme)) modes[scheme] = { ...b.roles };
  const primary = byScheme.light?.roles.primary && byScheme.dark?.roles.primary
    ? { light: byScheme.light.roles.primary, dark: byScheme.dark.roles.primary }
    : first.roles.primary;

  const radius = { selector: okLength(first.radius.selector), field: okLength(first.radius.field), box: okLength(first.radius.box) };
  const shape = {};
  if (radius.selector && radius.field && radius.box) shape.radius = { ...radius, full: "allowed" };
  else notes.push("The theme's radius values are not px or rem lengths the manifest accepts; the default radius stands in.");
  /* The engine fixes --size-selector and --size-field at 0.25rem, daisyUI's own default. A theme that sets another value loses it. */
  for (const [key, value] of Object.entries(first.size ?? {})) {
    if (value && value !== "0.25rem") notes.push(`The theme sets --size-${key} to ${value}. The engine fixes it at 0.25rem, so this value is not carried over.`);
  }
  const border = /^(\d+)px$/.exec(first.border ?? "");
  if (border) shape.borderWidthPx = Math.min(4, Number(border[1]));
  if (first.depth === "1") { shape.depth = 1; shape.elevation = "shadow"; } else { shape.depth = 0; shape.elevation = "flat"; }
  if (first.noise === "1") shape.noise = 1;

  const brief = {
    briefVersion: 1,
    id,
    name: options.name ?? id.replace(/(^|-)([a-z])/g, (_, d, c) => (d ? " " : "") + c.toUpperCase()),
    sources: [options.source ?? { id: "S1", title: `daisyUI theme "${rawName}"`, kind: "daisyui-theme" }],
    colors: { primary, modes },
    shape,
  };
  return { brief, notes, schemes: Object.keys(byScheme) };
}
