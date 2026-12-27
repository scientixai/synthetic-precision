/* ============================================================
   Synthetic Precision page inspection: the last check before a
   page built with the engine is called done.

   Reads finished HTML (and any CSS in it) and reports what
   would stop it rendering correctly under another theme or the
   other mode, plus the accessibility obligations that can be
   read statically. Each finding names the line, the rule, and
   the repair. The score is a summary, never a gate on its own:
   any error means the page is not done.

   Static only: it cannot see rendered contrast, focus order, or
   layout. Zero dependencies. Pure.
   ============================================================ */

import { cssRules, MAX_INPUT } from "./css_signals.mjs";
import { elementsIn, lineCounter, lineMatches, stripComments, stripTags, tagsIn } from "./scan.mjs";
import { controlHeightFindings, highlightBracketFindings } from "./control_rules.mjs";

const PALETTE = "slate|gray|zinc|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose";

const LINE_RULES = [
  { id: "engine/no-inline-style", severity: "error", weight: 4, re: /\sstyle\s*=\s*"(?!\s*(?:--(?:value|size|thickness)\s*:[^;"]*(?:;\s*|(?=")))+")[^"]*"/i, message: "Inline style attribute.", fix: "Move the styling to component classes or theme-role utilities; inline styles bypass the theme." },
  { id: "engine/tokens-only-color", severity: "error", weight: 5, re: /(?:^|[^&\w/"=])#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3})\b(?![^<]*<\/(?:code|pre|kbd)>)|\b(?:rgba?|hsla?|oklch)\(\s*\d/i, message: "Color literal outside a theme file.", fix: "Use a theme role: a daisyUI semantic class (bg-primary, text-base-content) or var(--role)." },
  { id: "engine/no-palette-utility", severity: "error", weight: 5, re: new RegExp(`\\b(?:bg|text|border|ring|fill|stroke|from|to|via|outline|divide|decoration)-(?:(?:${PALETTE})-\\d{2,3}|neutral-\\d{2,3}|white|black)\\b`), message: "Tailwind palette utility.", fix: "Palette utilities ignore the theme and the mode. Use bg-base-100/200/300, text-base-content, bg-primary, text-primary-content, and the other role utilities." },
  { id: "engine/no-arbitrary-visual", severity: "error", weight: 3, re: /\b(?:bg|text|border|rounded|shadow|ring)-\[[^\]]{0,300}?(?:#|rgb|hsl|oklch|\dpx|\drem)[^\]]{0,300}\]/, message: "Arbitrary color, radius, or shadow value.", fix: "Use rounded-box, rounded-field, rounded-selector, and role colors so the theme decides." },
  { id: "engine/no-external-request", severity: "error", weight: 5, re: /(?:src|href|srcset)\s*=\s*["']\s*(?:https?:)?\/\/[^"']+\.(?:css|js|mjs|woff2?|ttf|otf)\b|@import\s+(?:url\()?["']?(?:https?:)?\/\/|fonts\.googleapis\.com|cdn\.jsdelivr\.net|unpkg\.com|cdnjs\.cloudflare\.com/i, message: "External stylesheet, script, or font request.", fix: "Self-host or inline it. A page built with the engine renders fully offline." },
];

/* html -> { done, score, errors, warnings, findings, checked } */
export function inspectPage(html, options = {}) {
  const source = String(html ?? "").slice(0, MAX_INPUT);
  const lines = source.split(/\r?\n/);
  const lineOf = lineCounter(source);
  const findings = [];
  const add = (rule, line, text, extra = {}) => findings.push({ rule: rule.id, severity: rule.severity, line, text: String(text).trim().slice(0, 160), message: extra.message ?? rule.message, fix: extra.fix ?? rule.fix, weight: rule.weight });

  /* Markup is scanned with <style> contents blanked (line numbers kept).
     Color literals are looked for where they style something: in style,
     class, and presentation attributes. A hex value printed as text is
     documentation, not styling. */
  const styles = [...elementsIn(source, "style")];
  let markup = "";
  let copied = 0;
  for (const s of styles) { markup += source.slice(copied, s.bodyStart) + s.body.replace(/[^\n]/g, ""); copied = s.bodyStart + s.body.length; }
  markup += source.slice(copied);
  const COLOR_ATTR = /\s(?:style|class|fill|stroke|color|bgcolor|stop-color|flood-color)\s*=\s*"([^"]*)"/gi;
  const COLOR_LITERAL = /#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3})\b|\b(?:rgba?|hsla?|oklch)\(/i;
  const colorRule = LINE_RULES.find((r) => r.id === "engine/tokens-only-color");
  markup.split(/\r?\n/).forEach((line, i) => {
    for (const rule of LINE_RULES) {
      if (rule === colorRule) {
        for (const m of line.matchAll(COLOR_ATTR)) if (COLOR_LITERAL.test(m[1])) { add(rule, i + 1, m[0]); break; }
      } else if (lineMatches(rule.re, line)) add(rule, i + 1, line);
    }
  });

  /* Style blocks: a rule scoped to a theme or mode (or :root) is theme
     content and may hold literals. Any other rule may not. The engine's own
     compiled stylesheet is recognized by its banner and skipped. */
  for (const { body: css, bodyStart } of styles) {
    if (/tailwindcss v\d|daisyUI \d/.test(css.slice(0, 400))) continue;
    const clean = stripComments(css, { keepLength: true });
    for (const rule of cssRules(clean)) {
      const selector = rule.selector;
      if (/data-theme|data-mode|:root|@font-face/.test(selector)) continue;
      if (COLOR_LITERAL.test(rule.body)) add(colorRule, lineOf(bodyStart + rule.index), `${selector.slice(0, 60)} { ${rule.body.trim().slice(0, 80)} }`);
      if (/url\(\s*["']?(?:https?:)?\/\//i.test(rule.body)) add(LINE_RULES.find((r) => r.id === "engine/no-external-request"), lineOf(bodyStart + rule.index), selector.slice(0, 60));
    }
    const imp = /@import\s+(?:url\()?["']?(?:https?:)?\/\//i.exec(clean);
    if (imp) add(LINE_RULES.find((r) => r.id === "engine/no-external-request"), lineOf(bodyStart + imp.index), imp[0]);
  }

  const isDocument = /<html\b/i.test(source);
  if (isDocument) {
    const htmlTag = tagsIn(source, "html").next().value?.text ?? "";
    if (!/data-theme\s*=\s*"[a-z][a-z0-9-]*"/.test(source)) {
      add({ id: "engine/theme-attribute", severity: "error", weight: 8, message: "No data-theme attribute.", fix: "Set data-theme=\"<theme id>\" on <html> or the page root." }, 1, htmlTag);
    }
    const flattened = /data-theme\s*=\s*"(?:light|dark|system|[a-z0-9-]+-(?:light|dark))"/i.exec(source);
    if (flattened) add({ id: "engine/no-flattened-theme", severity: "error", weight: 8, message: "data-theme names a mode.", fix: "data-theme takes the brand's theme id; the mode goes in data-mode=\"light|dark|system\"." }, lineOf(flattened.index), flattened[0]);
    const badMode = /data-mode\s*=\s*"(?!light"|dark"|system")[^"]*"/i.exec(source);
    if (badMode) add({ id: "engine/mode-value", severity: "error", weight: 5, message: "data-mode has a value other than light, dark, or system.", fix: "Use light, dark, or system, or leave it off for system." }, lineOf(badMode.index), badMode[0]);
    if (!/\blang\s*=/i.test(htmlTag)) add({ id: "a11y/lang", severity: "error", weight: 3, message: "The page declares no language.", fix: "Add lang to <html>." }, 1, htmlTag);
    if (!/<title>[^<]+<\/title>/i.test(source)) add({ id: "a11y/title", severity: "warn", weight: 1, message: "The page has no title.", fix: "Add a <title>." }, 1, "<head>");
    if (![...tagsIn(source, "meta")].some((t) => /name\s*=\s*["']viewport["']/i.test(t.attrs))) add({ id: "responsive/viewport", severity: "warn", weight: 2, message: "No viewport meta tag.", fix: "Add <meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">." }, 1, "<head>");
    if ((source.match(/<h1\b/gi) ?? []).length > 1) add({ id: "a11y/single-h1", severity: "warn", weight: 1, message: "More than one h1.", fix: "Keep one h1 that names the page." }, 1, "<h1>");
  }

  for (const m of tagsIn(source, "img")) {
    if (!/\salt\s*=/.test(m.text)) add({ id: "a11y/img-alt", severity: "error", weight: 3, message: "Image without alt text.", fix: "Add alt text, or alt=\"\" when the image is decorative." }, lineOf(m.index), m.text);
  }
  for (const m of elementsIn(source, "button")) {
    const text = stripTags([...elementsIn(m.body, "svg")].reduceRight((t, s) => t.slice(0, s.index) + t.slice(s.index + s.text.length), m.body)).trim();
    if (!text && !/aria-label(ledby)?\s*=/.test(m.attrs)) add({ id: "a11y/button-name", severity: "error", weight: 3, message: "Button with no accessible name.", fix: "Add visible text or an aria-label." }, lineOf(m.index), m.text);
  }
  const labelled = new Set([...tagsIn(source, "label")].map((t) => /\bfor\s*=\s*"([^"]+)"/i.exec(t.attrs)?.[1]).filter(Boolean));
  for (const m of tagsIn(source, "input|select|textarea")) {
    const attrs = m.attrs;
    if (/type\s*=\s*"(?:hidden|submit|button|reset)"/i.test(attrs)) continue;
    const id = /\bid\s*=\s*"([^"]+)"/.exec(attrs)?.[1];
    if (/aria-label(ledby)?\s*=/.test(attrs) || (id && labelled.has(id))) continue;
    const before = source.slice(Math.max(0, m.index - 600), m.index);
    const open = before.lastIndexOf("<label");
    if (open !== -1 && before.indexOf("</label>", open) === -1) continue; /* wrapped by a label */
    add({ id: "a11y/control-label", severity: "error", weight: 3, message: `${m.name} with no label.`, fix: "Bind a <label for> to the control's id, wrap it in a label, or add aria-label." }, lineOf(m.index), m.text);
  }
  if (/outline\s*:\s*(?:none|0)\b|\boutline-none\b/.test(source) && !/focus-visible/.test(source)) {
    const idx = source.search(/outline\s*:\s*(?:none|0)\b|\boutline-none\b/);
    add({ id: "a11y/focus-visible", severity: "error", weight: 4, message: "Focus outline removed with no focus-visible replacement.", fix: "Keep the theme's focus ring; never suppress focus." }, lineOf(idx), lines[lineOf(idx) - 1] ?? "");
  }
  const copy = options.bannedWords?.length ? lines.map((line) => stripTags(line, " ")) : [];
  for (const banned of options.bannedWords ?? []) {
    const re = new RegExp(`\\b${String(banned).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i");
    lines.forEach((line, i) => { if (re.test(copy[i])) add({ id: "brand/voice", severity: "warn", weight: 1, message: `Copy uses "${banned}", which this brand does not write.`, fix: "Rewrite the sentence without it." }, i + 1, line); });
  }

  /* Engine law: standard buttons and inputs share one height, 34px on
     desktop and 44px on mobile. Same check as check_compliance. */
  const HEIGHT_RULE = { id: "engine/control-height", severity: "error", weight: 4, message: "Standard button and standard input heights disagree or miss the engine height.", fix: "Leave --size-field to the engine and remove fixed heights on standard .btn, .input, and .select: both are 34px on desktop and 44px on mobile (viewports under 640px)." };
  for (const f of controlHeightFindings(HEIGHT_RULE, source)) add(HEIGHT_RULE, f.line, f.text, { message: f.message });

  /* Synthetic Precision theme law: a highlighted card (accent edge) never
     also gets corner brackets. Only for pages on that theme, or with no
     theme named. */
  const pageTheme = /\bdata-theme\s*=\s*["']([^"']+)["']/i.exec(tagsIn(source, "html").next().value?.attrs ?? "")?.[1] ?? null;
  if (pageTheme === null || pageTheme === "synthetic-precision") {
    const BRACKET_RULE = { id: "theme/highlight-card-no-corner-brackets", severity: "error", weight: 3, message: "Highlighted card with corner bracket marks.", fix: "Keep one treatment: remove sp-hud (the corner brackets) from the card with the accent edge, or remove the accent edge. The corners on an accent side stay square." };
    for (const f of highlightBracketFindings(BRACKET_RULE, source)) add(BRACKET_RULE, f.line, f.text, { message: f.message });
  }

  findings.sort((a, b) => a.line - b.line);
  const errors = findings.filter((f) => f.severity === "error").length;
  const warnings = findings.length - errors;
  const penalty = findings.reduce((n, f) => n + f.weight, 0);
  return {
    done: errors === 0,
    score: Math.max(0, 100 - penalty),
    errors,
    warnings,
    findings: findings.map(({ weight, ...f }) => f),
    checked: {
      static: ["theme and mode attributes", "inline styles", "color literals and palette utilities", "external requests", "image alt text", "button names", "control labels", "focus suppression", "document language, title, viewport", "explicit standard button and input heights", "highlighted cards that also carry corner brackets"],
      notChecked: ["rendered heights of buttons and inputs set by classes, padding, or the cascade", "accent edges that reach a bracketed card through another class or the cascade", "rendered contrast of composed elements", "keyboard order and focus management", "layout at each breakpoint", "both modes as rendered"],
      note: "A clean result means nothing statically wrong was found. Render the page in light and dark before calling it done.",
    },
  };
}
