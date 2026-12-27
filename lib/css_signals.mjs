/* ============================================================
   Synthetic Precision brand intake: read a website's CSS.

   Given CSS text (and optionally the HTML that links it), report
   the signals a brand brief is built from: which colors appear
   and how they are used, the custom properties a site declares,
   font families, corner radii, and shadows. The output is
   evidence with counts, not a decision: the model or person
   doing intake reads it and writes the brief.

   Most sites ship a CSS framework, and a framework's stock
   palette is not the brand. Frameworks are detected against the
   generated fingerprints, and every color, radius, shadow, and
   font carries an origin:
     framework-default     a detected framework's stock value
     framework-overridden  a framework token the site gave a new
                           value: the strongest brand evidence
     site                  anything else
   Nothing is dropped. Defaults rank last and are never offered
   as a brand candidate.

   Zero dependencies. Pure. Fetching is the caller's job.
   ============================================================ */

import { parseColor, hexToOklch } from "./color.mjs";
import { elementsIn, stripComments, tagsIn } from "./scan.mjs";
import { FRAMEWORK_FINGERPRINTS } from "./framework_fingerprints.gen.mjs";

const COLOR_RE = /#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3})\b|(?:rgba?|hsla?|oklch)\([^()]*\)/gi;
const GENERIC = new Set(["inherit", "initial", "unset", "revert", "sans-serif", "serif", "monospace", "system-ui", "ui-sans-serif", "ui-serif", "ui-monospace", "ui-rounded", "-apple-system", "blinkmacsystemfont", "emoji", "math", "fangsong", "cursive", "fantasy"]);
const EMOJI_FONT = /emoji|symbol/i;

/* Inputs come from arbitrary sites; anything past this is ignored. */
export const MAX_INPUT = 8 * 1024 * 1024;

const MONO_NAME = /mono|code|courier|consolas|menlo|monaco/i;
const BRAND_NAME = /brand|primary|secondary|accent|theme|main|highlight|cta|link/i;
const TINT_NAME = /(?:text-emphasis|bg-subtle|border-subtle|-rgb|-light|-dark|-hover|-active|-focus|-contrast(?:-text)?|-channel)$/i;
const FONT_PROP = /font-family|font-(?:sans|serif|mono|display|body|heading)(?:-|$)|^--font$/i;
const UNIVERSAL = new Set(["#ffffff", "#000000"]);
const BARE_OKLCH = /^[\d.]+%?\s+[\d.]+\s+[\d.]+$/;

const usageOf = (prop) => {
  if (/^background(-color)?$|^fill$/.test(prop)) return "fill";
  if (/^color$|text-decoration-color|caret-color/.test(prop)) return "text";
  if (/border|outline|stroke|box-shadow|ring/.test(prop)) return "edge";
  if (prop.startsWith("--")) return "token";
  return "other";
};

const bump = (map, key, by = 1) => map.set(key, (map.get(key) ?? 0) + by);
const top = (map, n) => [...map.entries()].sort((a, b) => b[1] - a[1]).slice(0, n);
const noLeadingZero = (v) => v.replace(/(^|[^\d.])0+\./g, "$1.");
const lengthKey = (v) => noLeadingZero(v.trim().toLowerCase());
const shadowKey = (v) => noLeadingZero(v.toLowerCase().replace(/\s*!important$/, "").replace(/\s+/g, " ").replace(/\s*([,()/])\s*/g, "$1").trim());

/* Every color literal in a declaration value, as 6-digit hex. Tailwind 3
   writes rgb(R G B / var(--tw-bg-opacity)); the opacity variable is dropped
   so the color itself is read. */
export function colorLiterals(value, minAlpha = 0) {
  const out = [];
  const flat = String(value).replace(/\/\s*var\(--tw-[\w-]+(?:\s*,\s*[\d.]+)?\)/g, "");
  for (const lit of flat.match(COLOR_RE) ?? []) {
    const parsed = parseColor(lit);
    if (parsed && parsed.alpha >= minAlpha) out.push(parsed.hex);
  }
  return out;
}

/* A font-family value as a list of family names. var() wrappers are opened
   so their fallback list is read, and no name keeps a stray parenthesis. */
export function cleanFontStack(value) {
  return String(value)
    .replace(/\s+/g, " ")
    .replace(/ ?!important ?$/i, "")
    .replace(/var\(\s*--[\w-]+\s*,?/g, "")
    .replace(/[()]/g, "")
    .split(",")
    .map((f) => f.trim().replace(/^['"]|['"]$/g, "").trim())
    .filter((f) => f && !/^\d/.test(f) && !f.startsWith("--"));
}
export const fontStackKey = (value) => cleanFontStack(value).map((f) => f.toLowerCase()).join(", ");

/* Absolute URLs of the stylesheets a piece of CSS pulls in with @import.
   Both forms are read: @import "a.css" and @import url(a.css). */
export function importsFromCss(input, baseUrl) {
  const css = stripComments(String(input).slice(0, MAX_INPUT));
  const out = [];
  for (const m of css.matchAll(/@import\s+(?:url\(\s*)?(?:"([^"]+)"|'([^']+)'|([^\s"'();]+))/gi)) {
    const ref = m[1] ?? m[2] ?? m[3];
    if (!ref || /^data:/i.test(ref)) continue;
    try { const u = new URL(ref, baseUrl); if (/^https?:$/.test(u.protocol)) out.push(u.href); } catch { /* unresolvable: skip */ }
  }
  return [...new Set(out)];
}

/* Pull stylesheet URLs and inline <style> text out of an HTML document. */
export function stylesFromHtml(input, baseUrl) {
  const html = String(input).slice(0, MAX_INPUT);
  const links = [];
  for (const m of html.matchAll(/<link\b[^<>]{0,2000}>/gi)) {
    if (!/rel\s*=\s*["']?[^"'=>]*stylesheet/i.test(m[0])) continue;
    const h = /(?<![\w-])href\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s"'<>]+))/i.exec(m[0]);
    const href = h?.[1] ?? h?.[2] ?? h?.[3];
    if (!href) continue;
    try { links.push(new URL(href, baseUrl).href); } catch { /* unresolvable href: skip */ }
  }
  const inline = [...elementsIn(html, "style")].map((e) => e.body).join("\n");
  const titleElement = elementsIn(html, "title").next().value;
  const title = titleElement && !titleElement.body.includes("<") ? titleElement.body.trim() : null;
  let themeColor = null;
  for (const { attrs } of tagsIn(html, "meta")) {
    if (attrs.length > 2000 || !/(?<![\w-])name\s*=\s*["']theme-color["']/i.test(attrs)) continue;
    themeColor = /(?<![\w-])content\s*=\s*["']([^"']+)["']/i.exec(attrs)?.[1] ?? null;
    if (themeColor) break;
  }
  return { links: [...new Set(links)], inline, title, themeColor };
}

/* ---------- framework detection ---------- */

/* --bs-red is a plainer name for a stock color than --bs-btn-hover-bg. */
const plainer = (a, b) => { const sa = a.split("-").length, sb = b.split("-").length; return sa < sb || (sa === sb && a.length < b.length); };
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const versionRank = (id) => Number(/@([\d.]+)/.exec(id)?.[1] ?? 0);

/* Which frameworks the CSS was built with. Signals are independent: the
   framework's custom-property prefix, its banner comment, its name in a
   stylesheet URL, and its signature selectors. Confidence is the share of
   the signals a framework defines that matched. One version per framework
   is reported: the one with the most matching signals. */
export function detectFrameworks(rawCss, urls = []) {
  const raw = String(rawCss).slice(0, MAX_INPUT);
  const found = [];
  for (const fp of FRAMEWORK_FINGERPRINTS) {
    const evidence = [];
    let kinds = 0;
    let defined = 1; /* selectors are always defined */
    let strong = false;
    if (fp.propPrefixes.length) {
      defined++;
      const count = fp.propPrefixes.reduce((n, p) => n + (raw.match(new RegExp(`${escapeRe(p)}[\\w-]{1,200}\\s*:`, "g"))?.length ?? 0), 0);
      if (count >= 5) { kinds++; strong = true; evidence.push(`${count} custom properties with the ${fp.propPrefixes.join(" or ")} prefix`); }
    }
    if (fp.banner) {
      defined++;
      const m = new RegExp(`${fp.banner}[\\d.]*`, "i").exec(raw);
      if (m) { kinds++; strong = true; evidence.push(`banner comment "${m[0].trim()}"`); }
    }
    if (fp.urlPattern) {
      defined++;
      const re = new RegExp(`(?:^|[/._@-])${escapeRe(fp.urlPattern)}(?:[/._@-]|$)`, "i");
      const hit = urls.find((u) => re.test(String(u)));
      if (hit) { kinds++; evidence.push(`stylesheet URL ${hit}`); }
    }
    const matched = fp.selectors.filter((sel) => raw.includes(sel));
    const selectorsHit = matched.length >= Math.max(3, Math.ceil(fp.selectors.length * 0.6));
    if (selectorsHit) { kinds++; evidence.push(`signature selectors ${matched.join(", ")}`); }
    const detected = strong || kinds >= 2 || (selectorsHit && matched.length === fp.selectors.length);
    if (detected) found.push({ fp, kinds, selectorCount: matched.length, entry: { id: fp.id, version: fp.version, confidence: Math.round((kinds / defined) * 100) / 100, evidence } });
  }
  const best = new Map();
  for (const f of found) {
    const cur = best.get(f.fp.framework);
    const better = !cur || f.kinds > cur.kinds || (f.kinds === cur.kinds && (f.selectorCount > cur.selectorCount || (f.selectorCount === cur.selectorCount && versionRank(f.fp.id) > versionRank(cur.fp.id))));
    if (better) best.set(f.fp.framework, f);
  }
  return [...best.values()].map((f) => ({ ...f.entry, fingerprint: f.fp }));
}

/* Rules with the at-rule preludes they sit inside, in one linear pass.
   Only innermost blocks are returned. */
export function cssRulesWithContext(css) {
  const text = String(css).slice(0, MAX_INPUT);
  const rules = [];
  const stack = [];
  let segmentStart = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text.charCodeAt(i);
    if (ch === 59) segmentStart = i + 1; /* ; */
    else if (ch === 123) { /* { */
      if (stack.length) stack[stack.length - 1].hadChild = true;
      stack.push({ prelude: text.slice(segmentStart, i).trim(), open: i, hadChild: false });
      segmentStart = i + 1;
    } else if (ch === 125) { /* } */
      const frame = stack.pop();
      if (frame && !frame.hadChild) rules.push({ selector: frame.prelude, body: text.slice(frame.open + 1, i), context: stack.slice(-32).map((f) => f.prelude.slice(0, 500)) });
      segmentStart = i + 1;
    }
  }
  return rules;
}

const DARK_SELECTOR = /\[data-(?:theme|mode|bs-theme|color-scheme|mui-color-scheme)[^\]]*dark|\.dark\b|\.theme-dark\b/i;
const DARK_MEDIA = /prefers-color-scheme\s*:\s*dark/i;

function readDarkMode(clean, detected) {
  const darkRules = cssRulesWithContext(clean).filter((r) => DARK_SELECTOR.test(r.selector) || DARK_MEDIA.test(r.selector) || r.context.some((c) => DARK_MEDIA.test(c) || DARK_SELECTOR.test(c)));
  if (darkRules.length === 0) return { evidence: false, note: "No dark-mode rules found; a dark mode will be derived and needs a human decision." };
  const shippers = detected.filter((d) => d.fingerprint.shipsDarkRules);
  if (shippers.length === 0) return { evidence: true, note: "The CSS contains a dark color-scheme rule or dark-scoped selectors; read them for the brand's own dark values." };
  const stock = new Set(shippers.flatMap((d) => d.fingerprint.colors));
  let values = 0;
  const own = new Set();
  for (const r of darkRules) {
    for (const m of r.body.matchAll(/(?<![\w-])(--[\w-]+|[a-z][a-z-]*)\s*:\s*([^;{}]+)/gi)) {
      const value = m[2].trim();
      const hexes = colorLiterals(value);
      if (BARE_OKLCH.test(value)) { const p = parseColor(`oklch(${value})`); if (p) hexes.push(p.hex); }
      for (const hex of hexes) { values++; if (!stock.has(hex)) own.add(hex); }
    }
  }
  const names = shippers.map((d) => d.id).join(", ");
  if (own.size > 0) return { evidence: true, ownValues: [...own].slice(0, 24), note: `Dark-scoped rules carry values that are not ${names} stock; read them for the brand's own dark values.` };
  if (values > 0) return { evidence: false, frameworkStockOnly: true, note: `The only dark-scoped rules are ${names} stock rules with stock values. They hold no brand values; a dark mode will be derived and needs a human decision.` };
  return { evidence: false, note: "Dark-scoped rules exist but state no color values; a dark mode will be derived and needs a human decision." };
}

export function extractCssSignals(css, options = {}) {
  const limit = options.limit ?? 60;
  const raw = String(css).slice(0, MAX_INPUT);
  const clean = stripComments(raw);
  const detected = detectFrameworks(raw, options.urls ?? []);

  /* stock lookups for the detected frameworks only */
  const stockColor = new Map(); /* hex -> { framework, token } */
  const stockToken = new Map(); /* token name -> { framework, values:Set } */
  const stockRadii = new Map();
  const stockShadows = new Map();
  const stockFonts = new Map();
  for (const d of detected) {
    const fp = d.fingerprint;
    for (const hex of fp.colors) if (!stockColor.has(hex)) stockColor.set(hex, { framework: fp.id, token: null });
    for (const [token, values] of Object.entries(fp.tokens)) {
      for (const hex of values) { const e = stockColor.get(hex); if (e && e.framework === fp.id && (!e.token || plainer(token, e.token))) e.token = token; }
      if (!fp.tokensAreLabels && !stockToken.has(token)) stockToken.set(token, { framework: fp.id, values: new Set(values) });
    }
    for (const r of fp.radii) if (!stockRadii.has(lengthKey(r))) stockRadii.set(lengthKey(r), fp.id);
    for (const s of fp.shadows) if (!stockShadows.has(shadowKey(s))) stockShadows.set(shadowKey(s), fp.id);
    for (const f of fp.fontStacks) if (!stockFonts.has(f)) stockFonts.set(f, fp.id);
  }

  const colors = new Map();
  const customProps = new Map();
  const fonts = new Map();
  const radii = new Map();
  const shadows = new Map();
  const fontFaces = [];
  const colorOf = (hex) => {
    if (!colors.has(hex)) colors.set(hex, { hex, count: 0, fill: 0, text: 0, edge: 0, token: 0, other: 0, _overrides: [], _siteBrandToken: false, _stockUse: false });
    return colors.get(hex);
  };

  for (const m of clean.matchAll(/@font-face\s*\{([^{}]{0,4000})\}/gi)) {
    const family = /font-family\s*:\s*([^;]+)/i.exec(m[1])?.[1]?.trim().replace(/^['"]|['"]$/g, "");
    const weight = /font-weight\s*:\s*([^;]+)/i.exec(m[1])?.[1]?.trim();
    const src = /url\(\s*['"]?([^'")]+)['"]?\s*\)/i.exec(m[1])?.[1];
    if (family && !/fallback$/i.test(family)) fontFaces.push({ family, weight: weight ?? "400", src: src ?? null });
  }

  for (const m of clean.matchAll(/(?<![\w-])(--[\w-]+|[a-z][a-z-]*)\s*:\s*([^;{}]+)/gi)) {
    const prop = m[1].toLowerCase();
    const value = m[2].trim();
    const isCustom = prop.startsWith("--");
    const stock = isCustom ? stockToken.get(prop) : undefined;
    let tokenHex = null;
    if (isCustom) {
      const parsed = parseColor(value) ?? (stock && BARE_OKLCH.test(value) ? parseColor(`oklch(${value})`) : null);
      tokenHex = parsed?.hex ?? null;
      if (parsed || /^[\d.]+(px|rem|em|%)$/.test(value) || /^['"]?[A-Za-z][^;]*$/.test(value)) {
        if (!customProps.has(prop)) customProps.set(prop, { value, hex: tokenHex, count: 0, framework: stock?.framework ?? null, overridden: false });
        const cp = customProps.get(prop);
        cp.count++;
        if (stock && tokenHex && !stock.values.has(tokenHex)) { cp.overridden = true; cp.value = value; cp.hex = tokenHex; }
      }
    }
    const literals = colorLiterals(value, 0.5);
    if (tokenHex && !literals.includes(tokenHex)) literals.push(tokenHex);
    for (const hex of literals) {
      const c = colorOf(hex);
      c.count++;
      c[usageOf(prop)]++;
      if (stock && hex === tokenHex) {
        if (stock.values.has(hex)) c._stockUse = true;
        else if (!c._overrides.some((o) => o.token === prop)) c._overrides.push({ token: prop, framework: stock.framework, tint: TINT_NAME.test(prop) });
      } else if (isCustom && !stock && BRAND_NAME.test(prop)) c._siteBrandToken = true;
    }
    if (prop === "font-family" || (isCustom && FONT_PROP.test(prop))) {
      const names = cleanFontStack(value);
      const family = names.find((n) => !GENERIC.has(n.toLowerCase()) && !/fallback$/i.test(n) && !EMOJI_FONT.test(n));
      if (family && (prop === "font-family" || names.length > 1 || /['"]/.test(value))) {
        if (!fonts.has(family)) fonts.set(family, { family, count: 0, stock: 0, stack: names.join(", "), framework: null });
        const f = fonts.get(family);
        f.count++;
        const fw = stockFonts.get(names.map((n) => n.toLowerCase()).join(", "));
        if (fw) { f.stock++; f.framework = fw; }
      }
    }
    if (/^border(-[a-z]+)*-radius$/.test(prop)) for (const r of value.split(/[\s/]+/)) if (/^[\d.]+(px|rem|em|%)$/.test(r)) bump(radii, r);
    if (prop === "box-shadow" && value !== "none" && !value.startsWith("var(")) bump(shadows, value.replace(/\s+/g, " "));
  }

  /* origin per color */
  const originOf = (c) => {
    if (c._overrides.length) return "framework-overridden";
    if (c._siteBrandToken || UNIVERSAL.has(c.hex)) return "site";
    return stockColor.has(c.hex) ? "framework-default" : "site";
  };
  const ORIGIN_RANK = { "framework-overridden": 0, site: 1, "framework-default": 2 };
  const byUse = (a, b) => (b.fill + b.text) - (a.fill + a.text) || b.edge - a.edge || b.count - a.count;
  const ranked = [...colors.values()].map((c) => {
    const o = hexToOklch(c.hex);
    const origin = originOf(c);
    const { _overrides, _siteBrandToken, _stockUse, ...rest } = c;
    const out = { ...rest, origin, lightness: Math.round(o.l * 100) / 100, chroma: Math.round(o.c * 1000) / 1000, hue: Math.round(o.h), neutral: o.c < 0.03 };
    if (origin === "framework-overridden") { out.tokens = _overrides.map((t) => t.token); out.framework = _overrides[0].framework; out.tintOnly = _overrides.every((t) => t.tint); }
    if (origin === "framework-default") { const s = stockColor.get(c.hex); out.framework = s.framework; if (s.token) out.token = s.token; }
    return out;
  }).sort((a, b) => ORIGIN_RANK[a.origin] - ORIGIN_RANK[b.origin] || byUse(a, b));

  const chromatic = ranked.filter((c) => !c.neutral);
  const neutrals = ranked.filter((c) => c.neutral);
  const originByHex = new Map(ranked.map((c) => [c.hex, c.origin]));
  const tokenList = [...customProps.entries()].filter(([, v]) => v.hex).map(([name, v]) => ({
    name, value: v.value, hex: v.hex,
    origin: v.framework ? (v.overridden ? "framework-overridden" : "framework-default") : "site",
    ...(v.framework ? { framework: v.framework } : {}),
  }));
  const brandTokens = tokenList.filter((t) => BRAND_NAME.test(t.name) && t.origin !== "framework-default" && !TINT_NAME.test(t.name))
    .sort((a, b) => ORIGIN_RANK[a.origin] - ORIGIN_RANK[b.origin]);

  /* Candidates come only from values the site chose. The reader decides. */
  const pool = chromatic.filter((c) => c.origin !== "framework-default" && !c.tintOnly);
  const pick = (re) => brandTokens.find((t) => re.test(t.name));
  const primaryToken = pick(/primary|brand|main/i);
  const primary = primaryToken?.hex ?? pool[0]?.hex ?? null;
  const primaryHue = primary ? hexToOklch(primary).h : null;
  const hueApart = (c) => { const d = Math.abs(c.hue - primaryHue); return Math.min(d, 360 - d) > 25; };
  const secondaryToken = pick(/secondary/i);
  const secondary = secondaryToken?.hex ?? (primary ? pool.find((c) => c.hex !== primary && hueApart(c))?.hex : null) ?? null;
  const accentToken = pick(/accent|highlight/i);
  const accent = accentToken?.hex ?? null;
  const status = {};
  for (const [role, re] of [["info", /(?:^|-)info$/i], ["success", /(?:^|-)success$/i], ["warning", /(?:^|-)warning$/i], ["error", /(?:^|-)(?:danger|error)$/i]]) {
    const t = tokenList.filter((x) => re.test(x.name)).sort((a, b) => ORIGIN_RANK[a.origin] - ORIGIN_RANK[b.origin])[0];
    if (t) status[role] = { hex: t.hex, token: t.name, origin: t.origin };
  }
  const excluded = chromatic.filter((c) => c.origin === "framework-default").sort(byUse)
    .map((c) => ({ hex: c.hex, token: c.token ?? null, framework: c.framework, count: c.count, fill: c.fill, text: c.text }));

  const lightBg = neutrals.filter((c) => c.lightness > 0.9).sort((a, b) => b.fill - a.fill)[0];
  const darkBg = neutrals.filter((c) => c.lightness < 0.3).sort((a, b) => b.fill - a.fill)[0];
  const radiusAll = [...radii.entries()].map(([value, count]) => ({ value, count, origin: stockRadii.has(lengthKey(value)) ? "framework-default" : "site" }))
    .sort((a, b) => ORIGIN_RANK[a.origin] - ORIGIN_RANK[b.origin] || b.count - a.count);
  const shadowAll = [...shadows.entries()].map(([value, count]) => ({ value, count, origin: stockShadows.has(shadowKey(value)) ? "framework-default" : "site" }))
    .sort((a, b) => ORIGIN_RANK[a.origin] - ORIGIN_RANK[b.origin] || b.count - a.count);
  const fontAll = [...fonts.values()].map((f) => ({ family: f.family, count: f.count, stack: f.stack, origin: f.stock > 0 && f.stock === f.count ? "framework-default" : "site", ...(f.stock > 0 && f.stock === f.count ? { framework: f.framework } : {}) }))
    .sort((a, b) => ORIGIN_RANK[a.origin] - ORIGIN_RANK[b.origin] || b.count - a.count);
  const usableRadius = (r) => !/%$/.test(r.value) && !/^(9999|999|100)/.test(r.value);
  const radiusPick = radiusAll.find((r) => r.origin === "site" && usableRadius(r)) ?? radiusAll.find(usableRadius);
  const ownFonts = fontAll.filter((f) => f.origin !== "framework-default");
  const utility = detected.filter((d) => d.fingerprint.utilityPalette).map((d) => d.id);

  return {
    frameworks: detected.map(({ fingerprint, ...d }) => d),
    colors: { chromatic: chromatic.slice(0, limit), neutrals: neutrals.slice(0, limit), distinct: ranked.length, notShown: Math.max(0, chromatic.length - limit) + Math.max(0, neutrals.length - limit) },
    customProperties: {
      brandLike: brandTokens.slice(0, limit),
      colorTokens: [...tokenList].sort((a, b) => ORIGIN_RANK[a.origin] - ORIGIN_RANK[b.origin]).slice(0, limit * 2),
    },
    fonts: { families: fontAll.slice(0, 8), fontFaces: fontFaces.slice(0, 24) },
    radii: radiusAll.slice(0, 8),
    shadows: shadowAll.slice(0, 6),
    darkMode: readDarkMode(clean, detected),
    candidates: {
      primary, secondary, accent,
      origin: { primary: primary ? originByHex.get(primary) ?? null : null, secondary: secondary ? originByHex.get(secondary) ?? null : null, accent: accent ? originByHex.get(accent) ?? null : null },
      status,
      backgroundLight: lightBg?.hex ?? null,
      backgroundDark: darkBg?.hex ?? null,
      sans: ownFonts.find((f) => !MONO_NAME.test(f.family))?.family ?? null,
      mono: ownFonts.find((f) => MONO_NAME.test(f.family))?.family ?? null,
      radius: radiusPick?.value ?? null,
      radiusOrigin: radiusPick?.origin ?? null,
      excludedAsFrameworkDefault: excluded.slice(0, 60),
      note: "Candidates are ranked by use in the CSS: fills and text first, edges second. They are evidence for the brief, not the brief: confirm each against the rendered site before using it."
        + (detected.length ? ` Values labeled framework-default are ${detected.map((d) => d.id).join(", ")} stock, not brand colors, and are listed under excludedAsFrameworkDefault; a status role may still use one.` : "")
        + (utility.length ? ` ${utility.join(", ")} is a utility framework: a site picks its colors from the stock palette, so a heavily used excluded color may be the brand's own choice. Check it against the rendered site.` : ""),
    },
  };
}

/* Flat list of { selector, body, index } for every innermost rule, found
   in one linear pass (no backtracking on input without braces). Nested
   at-rules contribute their inner rules; the at-rule prelude is dropped. */
export function cssRules(css) {
  const text = String(css).slice(0, MAX_INPUT);
  const rules = [];
  let segmentStart = 0;
  let lastOpen = -1;
  for (let i = 0; i < text.length; i++) {
    const ch = text.charCodeAt(i);
    if (ch === 123) { /* { */
      if (lastOpen !== -1) segmentStart = lastOpen + 1; /* the previous brace opened an at-rule */
      lastOpen = i;
    } else if (ch === 125) { /* } */
      if (lastOpen !== -1) rules.push({ selector: text.slice(segmentStart, lastOpen).trim(), body: text.slice(lastOpen + 1, i), index: segmentStart });
      lastOpen = -1;
      segmentStart = i + 1;
    }
  }
  return rules;
}
