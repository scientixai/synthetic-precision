/* ============================================================
   Synthetic Precision control rules shared by inspect_page:
   the engine control-height law and the Synthetic Precision
   highlighted-card rule. mcp/compliance_core.mjs carries the same
   checks for check_compliance and lint:compliance; it has no
   imports by design, and lib/*.mjs may import only sibling lib
   modules, so the code is kept in both places. Change both together.
   Zero dependencies.
   ============================================================ */

import { elementsIn, lineCounter, stripComments } from "./scan.mjs";

const finding = (rule, line, text) => ({
  rule: rule.id,
  severity: rule.severity,
  line,
  text: text.trim().slice(0, 160),
  message: rule.message,
  fix: rule.fix,
  ...(rule.level ? { level: rule.level, source: { origin: rule.origin, levelFrom: rule.levelFrom ?? "default" } } : {}),
  ...(rule.basis ? { basis: rule.basis } : {}),
});

/* ---------------- control height (engine law) ----------------
   A standard button and a standard input field share one height: 34px on
   desktop, 44px on mobile (viewports under 640px). Static source can show
   only what the source writes, so this rule flags:
     1. a --size-field declaration whose value is not the engine value for
        its viewport (3.4px or 4.4px; 0.25rem, daisyUI's stock value, is left
        alone because the generated theme bindings write it and the engine
        overrides it), or that uses !important, which beats the override;
     2. an explicit height or block-size on a standard .btn, .input, .select,
        or a bare single-line select, written as a fixed length other than
        34px (desktop) or 44px (mobile), or as a calculation that pins the
        daisyUI stock --size-field (0.25rem), which gives 40px;
     3. a standard button and a standard input or select in the same source
        whose explicit fixed heights differ.
   Size variants (btn-sm, input-lg, h-8 on a btn-xs, and so on) are not
   standard controls and are skipped. Heights that come from classes,
   padding, or the cascade are not visible here; notChecked says so. */

/* Leaf CSS rules with their start index and enclosing at-rule preludes. */
const cssBlocks = (css) => {
  const rules = [];
  const stack = [];
  let seg = 0;
  for (let i = 0; i < css.length; i++) {
    const ch = css.charCodeAt(i);
    if (ch === 59) seg = i + 1;
    else if (ch === 123) {
      if (stack.length) stack[stack.length - 1].child = true;
      stack.push({ prelude: css.slice(seg, i).trim(), start: seg, open: i, child: false });
      seg = i + 1;
    } else if (ch === 125) {
      const f = stack.pop();
      if (f && !f.child) rules.push({ selector: f.prelude, body: css.slice(f.open + 1, i), index: f.start, bodyStart: f.open + 1, context: stack.slice(-32).map((s) => s.prelude.slice(0, 500)) });
      seg = i + 1;
    }
  }
  return rules;
};

const lengthPx = (v) => {
  const m = /^(\d*\.?\d+)(px|rem)?$/i.exec(String(v).trim());
  if (!m) return null;
  return (m[2] ?? "px").toLowerCase() === "rem" ? Number(m[1]) * 16 : Number(m[1]);
};

/* "mobile" or "desktop" when a media query bounds the viewport to one side
   of 640px; null when it does not say. */
const viewportOf = (context) => {
  for (const c of context) {
    if (!/^@media\b/i.test(c)) continue;
    /* Tailwind compiles (width < 640px) to not all and (min-width: 640px). */
    const negated = /\bnot\s+all\s+and\s*\(\s*min-width\s*:\s*([^)]+)\)/i.exec(c);
    if (negated) { const px = lengthPx(negated[1].trim()); if (px !== null && px <= 640) return "mobile"; continue; }
    let m = /\(\s*(?:width|inline-size)\s*<\s*([^)]+)\)|\(\s*max-width\s*:\s*([^)]+)\)/i.exec(c);
    if (m) { const px = lengthPx((m[1] ?? m[2]).trim()); if (px !== null && px <= 640) return "mobile"; }
    m = /\(\s*(?:width|inline-size)\s*>=\s*([^)]+)\)|\(\s*min-width\s*:\s*([^)]+)\)/i.exec(c);
    if (m) { const px = lengthPx((m[1] ?? m[2]).trim()); if (px !== null && px >= 640) return "desktop"; }
  }
  return null;
};

const SIZE_VARIANT = /^(?:btn|input|select)-(?:xs|sm|lg|xl)$/;
const HEIGHT_UTILITY = /^(?:[\w-]+:)?(?:h|min-h|size)-/;
const HEIGHT_UTILITY_OK = /^(?:[\w-]+:)?(?:h|min-h|size)-(?:\[34px\]|\[44px\]|\[2\.125rem\]|\[2\.75rem\]|auto|full|fit|screen|dvh|svh|lvh|min|max)$/;

/* "button", "field", or null. classes: class tokens on the element or in
   the selector subject. */
const controlRole = (classes, tag) => {
  if (/::?[a-z-]+/i.test(tag ?? "")) return null;
  if (classes.some((c) => SIZE_VARIANT.test(c))) return null;
  if (classes.some((c) => HEIGHT_UTILITY.test(c) && !HEIGHT_UTILITY_OK.test(c))) return null;
  if (classes.includes("btn")) return "button";
  if (classes.includes("input") || classes.includes("select")) return "field";
  if ((tag === "select" || tag === "input") && !classes.some((c) => /^(?:input|select)-/.test(c))) return tag === "select" ? "field" : null;
  return null;
};

const selectorSubjects = (selector) => selector.split(",").map((part) => {
  const subject = part.trim().split(/\s+|>|\+|~/).filter(Boolean).pop() ?? "";
  const classes = [...subject.matchAll(/\.([a-zA-Z_][\w-]*)/g)].map((m) => m[1]);
  const tag = (/^([a-z][\w-]*)/i.exec(subject)?.[1]?.toLowerCase() ?? "") + (/::?[a-z-]+/i.exec(subject)?.[0] ?? "");
  return { classes, tag: tag || null, subject };
});

const tagAttrs = (tag) => {
  const name = /^<([a-z][\w-]*)/i.exec(tag)?.[1]?.toLowerCase() ?? null;
  const cls = /\bclass\s*=\s*["']([^"']*)["']/i.exec(tag)?.[1] ?? "";
  return { name, classes: cls.split(/\s+/).filter(Boolean), style: /\bstyle\s*=\s*["']([^"']*)["']/i.exec(tag)?.[1] ?? "" };
};

const decls = (body) => [...body.matchAll(/(?<![\w-])(--size-field|height|block-size)\s*:\s*([^;{}]+)/gi)]
  .map((m) => ({ prop: m[1].toLowerCase(), value: m[2].slice(0, 500).trim(), index: m.index }));

const STOCK_FIELD = /var\(\s*--size-field\s*,\s*0\.25rem\s*\)/i;

export function controlHeightFindings(rule, source) {
  const css = stripComments(source, { keepLength: true });
  const lines = source.split(/\r?\n/);
  const lineOf = lineCounter(source);
  const out = [];
  const seen = new Set();
  const emit = (i, detail) => {
    const line = lineOf(i);
    const key = line + "|" + detail;
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ ...finding(rule, line, lines[line - 1] || ""), message: rule.message + " (" + detail + ")" });
  };
  const explicit = { button: [], field: [] };

  const judgeHeight = (role, value, viewport, at, where) => {
    const v = value.replace(/\s*!important$/i, "").trim();
    if (STOCK_FIELD.test(v)) { emit(at, where + " pins daisyUI's stock --size-field, which gives 40px"); return; }
    const px = lengthPx(v);
    if (px === null) return;
    explicit[role].push({ px, at, where, viewport });
    const ok = viewport === "mobile" ? [44] : viewport === "desktop" ? [34] : [34, 44];
    if (!ok.includes(px)) {
      const want = viewport === "mobile" ? "44px on mobile" : viewport === "desktop" ? "34px on desktop" : "34px on desktop and 44px on mobile";
      emit(at, where + " is " + v + "; a standard " + (role === "button" ? "button" : "input") + " is " + want);
    }
  };

  const judgeSizeField = (value, viewport, at) => {
    const important = /!important/i.test(value);
    const v = value.replace(/\s*!important$/i, "").trim().toLowerCase();
    if (v === "0.25rem") {
      if (important) emit(at, "--size-field: 0.25rem !important beats the engine override and gives 40px");
      return;
    }
    const px = lengthPx(v);
    const allowed = viewport === "mobile" ? [4.4] : viewport === "desktop" ? [3.4] : [3.4, 4.4];
    if (px === null || !allowed.some((a) => Math.abs(a - px) < 0.01)) {
      emit(at, "--size-field: " + v + " gives " + (px === null ? "another height" : Math.round(px * 100) / 10 + "px") + "; the engine sets 3.4px on desktop and 4.4px on mobile");
    } else if (important) {
      emit(at, "--size-field with !important overrides the engine's mobile switch");
    }
  };

  /* CSS rules in <style> blocks or in a CSS source. */
  const styleRanges = [];
  if (/<style\b/i.test(css)) {
    for (const e of elementsIn(css, "style")) styleRanges.push({ start: e.bodyStart, text: e.body });
  } else if (!/<[a-z!/]/i.test(css)) {
    styleRanges.push({ start: 0, text: css });
  }
  for (const range of styleRanges) {
    for (const block of cssBlocks(range.text)) {
      const viewport = viewportOf(block.context);
      const subjects = selectorSubjects(block.selector);
      for (const d of decls(block.body)) {
        const declAt = range.start + block.bodyStart + d.index;
        if (d.prop === "--size-field") { judgeSizeField(d.value, viewport, declAt); continue; }
        const roles = new Set(subjects.map((s) => controlRole(s.classes, s.tag)).filter(Boolean));
        if (roles.size !== 1) continue;
        judgeHeight([...roles][0], d.value, viewport, declAt, block.selector.replace(/\s+/g, " ").slice(0, 60));
      }
    }
  }

  /* Inline styles on elements. */
  for (const m of css.matchAll(/<[a-z][^<>]*>/gi)) {
    const { name, classes, style } = tagAttrs(m[0]);
    if (!style) continue;
    const role = controlRole(classes, name);
    for (const d of decls(style)) {
      const at = m.index + m[0].indexOf(style) + d.index;
      if (d.prop === "--size-field") { judgeSizeField(d.value, null, at); continue; }
      if (role) judgeHeight(role, d.value, null, at, "<" + name + "> inline style");
    }
  }

  /* Buttons and inputs in one source with different explicit heights. Each
     control is reported once, against the first control it disagrees with. */
  const firstOther = (list) => {
    const byViewport = new Map();
    for (const c of list) {
      const e = byViewport.get(c.viewport);
      if (!e) byViewport.set(c.viewport, { first: c, second: null });
      else if (!e.second && c.px !== e.first.px) e.second = c;
    }
    return (c) => { const e = byViewport.get(c.viewport); return !e ? null : e.first.px !== c.px ? e.first : e.second; };
  };
  const fieldAgainst = firstOther(explicit.field);
  const buttonAgainst = firstOther(explicit.button);
  for (const b of explicit.button) {
    const f = fieldAgainst(b);
    if (f) emit(b.at, "button " + b.where + " is " + b.px + "px but input " + f.where + " is " + f.px + "px; they share one height");
  }
  for (const f of explicit.field) {
    const b = buttonAgainst(f);
    if (b) emit(f.at, "input " + f.where + " is " + f.px + "px but button " + b.where + " is " + b.px + "px; they share one height");
  }
  return out;
}

/* ---------------- highlighted card with corner brackets (SP theme law) ----------------
   A highlighted card, one with an accent edge such as a colored left
   border, never also gets corner bracket marks (sp-hud), because the two
   compete. Detected on one element or one selector:
     brackets: the class sp-hud, or a background built from --sp-bracket;
     accent edge: a border on one side only (border-left and the other
       sides, logical or physical), a border-left-* width or color utility
       (border-l-2, border-s-4, border-l-primary), or an inline accent
       edge.
   An edge that reaches the card through another class or the cascade is
   not visible here; notChecked says so. */
const BRACKET_CLASS = "sp-hud";
const SIDE_BORDER = /(?<![\w-])border-(?:left|right|top|bottom|inline-start|inline-end|block-start|block-end|inline|block)\s*:\s*([^;{}]+)/gi;
const SIDE_UTILITY = /^(?:[\w-]+:)?border-(?:l|r|t|b|s|e)(?:-(.+))?$/;

const utilityIsAccentEdge = (cls) => {
  const m = SIDE_UTILITY.exec(cls);
  if (!m) return false;
  const v = m[1];
  if (v === undefined) return true; /* border-l is 1px on one side */
  if (/^(?:0|transparent)$/.test(v)) return false;
  return true;
};

const sideBorderIsEdge = (value) => {
  const v = value.replace(/!important/i, "").trim().toLowerCase();
  if (/^(?:none|0|0px|hidden)\b/.test(v) || /\btransparent\b/.test(v)) return false;
  return true;
};

const bracketsInBody = (body) => /--sp-bracket\b/.test(body) && /background/i.test(body);
const accentInBody = (body) => {
  SIDE_BORDER.lastIndex = 0;
  let m;
  while ((m = SIDE_BORDER.exec(body)) !== null) if (sideBorderIsEdge(m[1])) return m[0].trim();
  return null;
};

export function highlightBracketFindings(rule, source) {
  const css = stripComments(source, { keepLength: true });
  const lines = source.split(/\r?\n/);
  const lineOf = lineCounter(source);
  const out = [];
  const flaggedLines = new Set();
  const emit = (i, detail) => {
    const line = lineOf(i);
    if (flaggedLines.has(line)) return;
    flaggedLines.add(line);
    out.push({ ...finding(rule, line, lines[line - 1] || ""), message: rule.message + " (" + detail + ")" });
  };

  /* CSS rules: collect per selector what its rules give it. */
  const styleRanges = [];
  if (/<style\b/i.test(css)) {
    for (const e of elementsIn(css, "style")) styleRanges.push({ start: e.bodyStart, text: e.body });
  } else if (!/<[a-z!/]/i.test(css)) {
    styleRanges.push({ start: 0, text: css });
  }
  const bySelector = new Map();
  const classBrackets = new Set();
  const classEdge = new Map();
  for (const range of styleRanges) {
    for (const block of cssBlocks(range.text)) {
      const at = range.start + block.bodyStart;
      for (const part of block.selector.split(",").map((s) => s.trim()).filter(Boolean)) {
        const key = part.replace(/::?(?:after|before)\b/g, "").trim();
        const rec = bySelector.get(key) ?? { brackets: false, edge: null, at };
        if (bracketsInBody(block.body)) rec.brackets = true;
        const edge = accentInBody(block.body);
        if (edge) rec.edge = edge;
        bySelector.set(key, rec);
        /* A compound subject such as .card.sp-hud still styles elements
           that carry each of its classes. */
        const subject = key.split(/\s+|>|\+|~/).filter(Boolean).pop() ?? "";
        const subjectClasses = [...subject.matchAll(/\.([a-zA-Z_][\w-]*)/g)].map((m) => m[1]);
        if (!/[#\[:]/.test(subject)) {
          for (const c of subjectClasses) {
            if (rec.brackets) classBrackets.add(c);
            if (rec.edge && subjectClasses.includes(BRACKET_CLASS)) classEdge.set(c, rec.edge);
            else if (rec.edge && subjectClasses.length === 1) classEdge.set(c, rec.edge);
          }
        }
      }
    }
  }
  for (const [sel, rec] of bySelector) {
    const namesBrackets = new RegExp("\\." + BRACKET_CLASS + "(?![\\w-])").test(sel);
    if ((rec.brackets || namesBrackets) && rec.edge) emit(rec.at, sel + " draws corner brackets and " + rec.edge);
  }

  /* Elements: classes and inline style on one tag. */
  for (const m of css.matchAll(/<[a-z][^<>]*>/gi)) {
    const { classes, style } = tagAttrs(m[0]);
    const brackets = classes.includes(BRACKET_CLASS) || classes.some((c) => classBrackets.has(c)) || bracketsInBody(style);
    if (!brackets) continue;
    let edge = classes.find((c) => utilityIsAccentEdge(c)) ?? null;
    if (!edge) { const c = classes.find((c) => classEdge.has(c)); if (c) edge = "." + c + " " + classEdge.get(c); }
    if (!edge) edge = accentInBody(style);
    if (edge) emit(m.index, "corner brackets with accent edge " + edge);
  }
  return out;
}
