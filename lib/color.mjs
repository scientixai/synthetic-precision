/* ============================================================
   Synthetic Precision color core. Zero dependencies, zero imports.

   Everything brand intake needs to reason about color:
     - parsing hex / rgb() / oklch() literals to sRGB
     - sRGB <-> OKLCH (Bjorn Ottosson's OKLab) with gamut clamping
     - WCAG 2.x relative luminance and contrast ratio (the same
       math scripts/generate_theme.mjs and mcp/server.mjs enforce)
     - ensureContrast: move a color's lightness, and only its
       lightness, until a pairing meets a threshold

   All functions are pure. Colors travel as 6-digit lowercase hex.
   ============================================================ */

const clamp01 = (x) => Math.min(1, Math.max(0, x));

/* ---------- parsing ---------- */

const HEX6 = /^#[0-9a-f]{6}$/i;
const HEX3 = /^#[0-9a-f]{3}$/i;
const HEX8 = /^#[0-9a-f]{8}$/i;

export const isHex6 = (v) => typeof v === "string" && HEX6.test(v);

const toHexByte = (n) => Math.round(clamp01(n) * 255).toString(16).padStart(2, "0");
export const rgbToHex = ([r, g, b]) => `#${toHexByte(r)}${toHexByte(g)}${toHexByte(b)}`;
export const hexToRgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);

const parseChannel = (token, scale) => {
  const t = token.trim();
  if (t.endsWith("%")) return parseFloat(t) / 100;
  return parseFloat(t) / scale;
};

/* Parse a CSS color literal to { hex, alpha }. Returns null when the value is
   not a literal this core understands (keywords, var(), color-mix(), ...). */
export function parseColor(input) {
  if (typeof input !== "string") return null;
  const v = input.trim().toLowerCase();
  if (HEX6.test(v)) return { hex: v, alpha: 1 };
  if (HEX3.test(v)) return { hex: `#${v[1]}${v[1]}${v[2]}${v[2]}${v[3]}${v[3]}`, alpha: 1 };
  if (HEX8.test(v)) return { hex: v.slice(0, 7), alpha: parseInt(v.slice(7, 9), 16) / 255 };

  const fn = /^(rgba?|oklch|hsla?)\(([^)]+)\)$/.exec(v);
  if (!fn) return null;
  const [body, alphaPart] = fn[2].split("/");
  const parts = body.trim().split(/[\s,]+/).filter(Boolean);
  let alpha = 1;
  if (alphaPart !== undefined) alpha = parseChannel(alphaPart, 1);
  else if (parts.length === 4) alpha = parseChannel(parts.pop(), 1);
  if (parts.length !== 3 || parts.some((p) => Number.isNaN(parseFloat(p)))) return null;

  if (fn[1].startsWith("rgb")) {
    return { hex: rgbToHex(parts.map((p) => parseChannel(p, 255))), alpha: clamp01(alpha) };
  }
  if (fn[1].startsWith("hsl")) {
    const h = ((parseFloat(parts[0]) % 360) + 360) % 360;
    const s = parseChannel(parts[1], 100);
    const l = parseChannel(parts[2], 100);
    const a = s * Math.min(l, 1 - l);
    const f = (n) => {
      const k = (n + h / 30) % 12;
      return l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    };
    return { hex: rgbToHex([f(0), f(8), f(4)]), alpha: clamp01(alpha) };
  }
  const L = parts[0].endsWith("%") ? parseFloat(parts[0]) / 100 : parseFloat(parts[0]);
  const C = parts[1].endsWith("%") ? (parseFloat(parts[1]) / 100) * 0.4 : parseFloat(parts[1]);
  const H = parseFloat(parts[2]);
  return { hex: oklchToHex({ l: L, c: C, h: H }), alpha: clamp01(alpha) };
}

/* Normalize any supported literal to 6-digit hex, or null. Alpha is dropped. */
export const toHex = (input) => parseColor(input)?.hex ?? null;

/* ---------- sRGB <-> OKLCH ---------- */

const toLinear = (c) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
const toGamma = (c) => (c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055);

function linearToOklab([r, g, b]) {
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

function oklabToLinear([L, a, b]) {
  const l = Math.pow(L + 0.3963377774 * a + 0.2158037573 * b, 3);
  const m = Math.pow(L - 0.1055613458 * a - 0.0638541728 * b, 3);
  const s = Math.pow(L - 0.0894841775 * a - 1.291485548 * b, 3);
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
}

export function hexToOklch(hex) {
  const [L, a, b] = linearToOklab(hexToRgb(hex).map(toLinear));
  const c = Math.hypot(a, b);
  const h = c < 1e-5 ? 0 : ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360;
  return { l: L, c, h };
}

const inGamut = (rgb) => rgb.every((c) => c >= -1e-4 && c <= 1 + 1e-4);

const oklchToLinear = ({ l, c, h }) => {
  const rad = (h * Math.PI) / 180;
  return oklabToLinear([l, c * Math.cos(rad), c * Math.sin(rad)]);
};

/* OKLCH to hex. Out-of-gamut colors keep lightness and hue and give up chroma
   (binary search), which is the least surprising way to land in sRGB. */
export function oklchToHex({ l, c, h }) {
  const L = clamp01(l);
  let lin = oklchToLinear({ l: L, c, h });
  if (!inGamut(lin)) {
    let lo = 0;
    let hi = c;
    for (let i = 0; i < 24; i++) {
      const mid = (lo + hi) / 2;
      if (inGamut(oklchToLinear({ l: L, c: mid, h }))) lo = mid;
      else hi = mid;
    }
    lin = oklchToLinear({ l: L, c: lo, h });
  }
  return rgbToHex(lin.map((x) => toGamma(clamp01(x))));
}

/* ---------- WCAG contrast ---------- */

export const luminance = (hex) => {
  const [r, g, b] = hexToRgb(hex).map((c) => (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

export const contrastRatio = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

export const roundRatio = (r) => Math.round(r * 100) / 100;

/* ---------- derivation helpers ---------- */

/* Return a copy of hex with a new OKLCH lightness (and optionally chroma). */
export const withLightness = (hex, l, c) => {
  const o = hexToOklch(hex);
  return oklchToHex({ l, c: c ?? o.c, h: o.h });
};

/* Composite a foreground at alpha over an opaque background. */
export const compositeOver = (fgHex, alpha, bgHex) => {
  const f = hexToRgb(fgHex);
  const b = hexToRgb(bgHex);
  return rgbToHex(f.map((v, i) => v * alpha + b[i] * (1 - alpha)));
};

/* Move `fg` away from the backgrounds in lightness only, keeping hue and as
   much chroma as the gamut allows, until every pairing meets `target`.
   Direction is chosen by which side can reach the target with the smaller
   move; `prefer` ("lighter" | "darker") forces a side when it can succeed.
   Returns { hex, changed, ratio } where ratio is the worst pairing. If no
   lightness satisfies the target on either side the closest extreme (black
   or white) is returned, which always satisfies 4.5:1 against one of them. */
export function ensureContrast(fg, backgrounds, target, prefer) {
  const bgs = Array.isArray(backgrounds) ? backgrounds : [backgrounds];
  const worst = (hex) => Math.min(...bgs.map((bg) => contrastRatio(hex, bg)));
  const start = worst(fg);
  if (start >= target) return { hex: fg, changed: false, ratio: roundRatio(start) };

  const o = hexToOklch(fg);
  const search = (toward) => {
    /* Smallest lightness move toward 0 or 1 that passes. */
    let lo = o.l;
    let hi = toward;
    if (worst(oklchToHex({ ...o, l: hi })) < target) return null;
    for (let i = 0; i < 28; i++) {
      const mid = (lo + hi) / 2;
      if (worst(oklchToHex({ ...o, l: mid })) >= target) hi = mid;
      else lo = mid;
    }
    return { hex: oklchToHex({ ...o, l: hi }), delta: Math.abs(hi - o.l) };
  };

  const darker = search(0);
  const lighter = search(1);
  let pick = null;
  if (prefer === "darker" && darker) pick = darker;
  else if (prefer === "lighter" && lighter) pick = lighter;
  else if (darker && lighter) pick = darker.delta <= lighter.delta ? darker : lighter;
  else pick = darker ?? lighter;

  if (!pick) {
    const black = worst("#000000");
    const white = worst("#ffffff");
    const hex = black >= white ? "#000000" : "#ffffff";
    return { hex, changed: true, ratio: roundRatio(worst(hex)) };
  }
  return { hex: pick.hex, changed: true, ratio: roundRatio(worst(pick.hex)) };
}

/* Readable content color for a fill. White when it passes; otherwise a deep
   ink carrying the fill's own hue; otherwise whichever extreme reads best.
   One of white/black always clears 4.5:1 because their ratios against any
   color multiply to 21. */
export function contentFor(fill, target = 4.5) {
  if (contrastRatio("#ffffff", fill) >= target) return "#ffffff";
  const o = hexToOklch(fill);
  const ink = oklchToHex({ l: 0.2, c: Math.min(o.c, 0.06), h: o.h });
  if (contrastRatio(ink, fill) >= target) return ink;
  const adjusted = ensureContrast(ink, fill, target, "darker");
  if (adjusted.ratio >= target) return adjusted.hex;
  return contrastRatio("#000000", fill) >= contrastRatio("#ffffff", fill) ? "#000000" : "#ffffff";
}

/* rgba() literal in the space-separated form the theme schema accepts. */
export const rgbaLiteral = (hex, alpha) => {
  const [r, g, b] = hexToRgb(hex).map((c) => Math.round(c * 255));
  return `rgba(${r} ${g} ${b} / ${alpha})`;
};
