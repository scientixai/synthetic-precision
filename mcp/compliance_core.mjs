/* ============================================================
   Synthetic Precision compliance core: the single rule engine
   behind BOTH compliance surfaces (Req 8.3 / 8.4).

     - mcp/server.mjs  check_compliance  — lints one submitted
       snippet over the protocol.
     - scripts/lint_compliance.mjs       — enumerates the
       Scope_Matrix corpus and lints every file.

   Rule DEFINITIONS live in mcp/knowledge.json (engineCompliance
   plus themes.<id>.compliance) and are passed in by the caller;
   this module owns only the interpretation. Neither surface may
   define or duplicate a rule.

   Zero dependencies, zero imports: the module must be loadable
   by the MCP server with an empty node_modules (P10 purity).

   Every rule carries { id, severity, message, fix }; every
   finding carries { rule, severity, line, text, message, fix }.
   fix is the machine-usable repair instruction.
   ============================================================ */

/* ---------------- linear scanning ----------------
   Submitted text can be anything, so every scan takes time proportional to
   its input. These match lib/scan.mjs, which this module cannot import.
   Change both together. */
const lineCounter = (source) => {
  const breaks = [];
  for (let i = source.indexOf("\n"); i !== -1; i = source.indexOf("\n", i + 1)) breaks.push(i);
  return (index) => {
    let lo = 0;
    let hi = breaks.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (breaks[mid] < index) lo = mid + 1; else hi = mid; }
    return lo + 1;
  };
};

/* Comments blanked with their line breaks kept. An unclosed comment stays. */
const stripComments = (css) => {
  const out = [];
  let at = 0;
  for (;;) {
    const open = css.indexOf("/*", at);
    const close = open === -1 ? -1 : css.indexOf("*/", open + 2);
    if (close === -1) { out.push(css.slice(at)); return out.join(""); }
    out.push(css.slice(at, open), css.slice(open, close + 2).replace(/[^\n]/g, " "));
    at = close + 2;
  }
};

/* Every <name ...>body</name> element as { body, bodyStart }. */
function* elementsIn(source, name) {
  const open = new RegExp("<" + name + "\\b", "gi");
  const close = new RegExp("</" + name + ">", "gi");
  while (open.exec(source) !== null) {
    const end = source.indexOf(">", open.lastIndex);
    if (end === -1) return;
    close.lastIndex = end + 1;
    const c = close.exec(source);
    if (!c) return;
    yield { body: source.slice(end + 1, c.index), bodyStart: end + 1 };
    open.lastIndex = close.lastIndex;
  }
}

/* re.test(line), with a very long line read in overlapping windows. */
const WINDOW = 4000;
const OVERLAP = 1000;
const lineMatches = (re, line) => {
  re.lastIndex = 0;
  if (line.length <= WINDOW) return re.test(line);
  for (let start = 0; ; start += WINDOW - OVERLAP) {
    const part = line.slice(start, start + WINDOW);
    const last = start + WINDOW >= line.length;
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(part)) !== null) {
      if ((start === 0 || m.index > 0) && (last || m.index + m[0].length < part.length)) return true;
      if (m[0].length === 0) re.lastIndex += 1;
    }
    if (last) return false;
  }
};

const EMOJI_RE = /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}]/u;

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

const runRegexRule = (rule, lines) => {
  const re = new RegExp(rule.pattern, rule.flags.includes("g") ? rule.flags : rule.flags + "g");
  return lines.flatMap((line, i) => (lineMatches(re, line) ? [finding(rule, i + 1, line)] : []));
};

/* Like regex, but matched against the whole source so one finding can span
   a multi-line CSS rule block. The finding is reported on the line where
   the match ends (the offending declaration). */
const runSourceRegexRule = (rule, source, lines) => {
  const re = new RegExp(rule.pattern, rule.flags.includes("g") ? rule.flags : rule.flags + "g");
  const lineOf = lineCounter(source);
  const out = [];
  let m;
  while ((m = re.exec(source)) !== null) {
    const line = lineOf(m.index + m[0].length);
    out.push(finding(rule, line, lines[line - 1] || ""));
    if (m[0].length === 0) re.lastIndex += 1;
  }
  return out;
};

const runEmojiRule = (rule, lines) =>
  lines.flatMap((line, i) => (EMOJI_RE.test(line) ? [finding(rule, i + 1, line)] : []));

const runLogoPairingRule = (rule, source, lines) => {
  /* The theme's rule names its own mark and wordmark files; a rule that
     names neither cannot match anything. */
  if (!rule.markPattern || !rule.wordmarkPattern) return [];
  const markRe = new RegExp(rule.markPattern, "i");
  const wordmarkRe = new RegExp(rule.wordmarkPattern, "i");
  if (!(markRe.test(source) && wordmarkRe.test(source))) return [];
  const markLine = lines.findIndex((l) => markRe.test(l));
  return [finding(rule, markLine + 1, lines[markLine] || "")];
};

const runRadiusRule = (rule, lines) => {
  const allowed = new Set((rule.allowed ?? []).map((v) => v.toLowerCase()));
  /* Inline style declarations may end at a quote or tag boundary rather
     than a semicolon. Stop there so a valid declared token is evaluated as
     the value, not together with the following markup. */
  const re = /border-radius\s*:\s*([^;}\n"'<>]+)/gi;
  return lines.flatMap((line, i) => {
    const out = [];
    let m;
    re.lastIndex = 0;
    while ((m = re.exec(line)) !== null) {
      const values = m[1].trim().split(/\s+/);
      if (values.some((v) => !allowed.has(v.toLowerCase()))) {
        out.push({ ...finding(rule, i + 1, line), message: `${rule.message} (${m[1].trim()})` });
      }
    }
    return out;
  });
};

/* font-family declarations: every named family must be in rule.allowed
   (lowercase; generic keywords included). var(...) and other functions are
   references to a token, not a family name, and pass. */
const cutAtStrayQuote = (value) => {
  let open = null;
  let start = -1;
  for (let i = 0; i < value.length; i++) {
    const c = value[i];
    if (c !== '"' && c !== "'") continue;
    if (open === null) { open = c; start = i; }
    else if (c === open) { open = null; start = -1; }
  }
  return open === null ? value : value.slice(0, start);
};

const runFontFamilyRule = (rule, lines) => {
  const allowed = new Set((rule.allowed ?? []).map((v) => v.toLowerCase()));
  const re = /font-family\s*:\s*([^;}\n<>]+)/gi;
  return lines.flatMap((line, i) => {
    const out = [];
    let m;
    re.lastIndex = 0;
    while ((m = re.exec(line)) !== null) {
      const value = cutAtStrayQuote(m[1]);
      const bad = value
        .split(",")
        .map((f) => f.replace(/!important/i, "").trim().replace(/^["']|["']$/g, "").trim())
        .filter((f) => f && !f.includes("(") && !allowed.has(f.toLowerCase()));
      if (bad.length) out.push({ ...finding(rule, i + 1, line), message: `${rule.message} (${bad.join(", ")})` });
    }
    return out;
  });
};

/* ---------------- role-bound radii ----------------
   rule.roles: { <role>: { token, value } }; rule.classRoles: { <class>: <role> }.
   For every border radius declaration the element's role comes from its
   classes (the CSS rule's selector, or the class attribute of the tag an
   inline style sits on). check "role" (law) asks whether the value or token
   fits that role; check "token" (derived) asks for a token instead of a raw
   value. A token on an element with no mappable role is reported as not
   checked, never passed silently. */
const RADIUS_DECL = /border(?:-(?:top|bottom|start|end)-(?:left|right|start|end))?-radius\s*:\s*([^;}\n"'<>]+)/gi;
const FREE_RADIUS = new Set(["inherit", "initial", "unset", "revert", "9999px", "50%", "100%", "var(--radius-full)"]);

const toPx = (v) => {
  const m = /^(\d*\.?\d+)(px|rem)?$/i.exec(v);
  if (!m) return null;
  const n = Number(m[1]);
  return (m[2] ?? "px").toLowerCase() === "rem" ? n * 16 : n;
};

/* index -> the classes in scope there. Indexes must not decrease: the
   position of the nearest tag and block is carried forward, so the source is
   read once however many declarations it holds. */
const classContext = (source) => {
  let at = 0;
  let lt = -1;
  let gt = -1;
  let open = -1;
  let close = -1;
  let boundary = -1;
  let selectorStart = 0;
  let cachedAt = -1;
  let cached = [];
  const remember = (key, read) => { if (cachedAt !== key) { cached = read(); cachedAt = key; } return cached; };
  const classesIn = (s) => [...s.matchAll(/\.([a-zA-Z][a-zA-Z0-9_-]*)/g)].map((m) => m[1]);
  return (index) => {
    for (; at < index; at++) {
      const ch = source.charCodeAt(at);
      if (ch === 60) lt = at;
      else if (ch === 62) gt = at;
      else if (ch === 123) { selectorStart = boundary + 1; open = at; boundary = at; }
      else if (ch === 125) { close = at; boundary = at; }
      else if (ch === 59) boundary = at;
    }
    if (lt > gt) {
      return remember(lt, () => {
        const end = source.indexOf(">", index);
        const m = /\bclass\s*=\s*["']([^"']*)["']/i.exec(source.slice(lt, end === -1 ? undefined : end));
        return m ? m[1].split(/\s+/).filter(Boolean) : [];
      });
    }
    if (open === -1 || close > open) return [];
    return remember(open, () => {
      const selector = source.slice(selectorStart, open).trim();
      const subjects = selector.split(",").map((part) => part.trim().split(/\s+|>|\+|~/).filter(Boolean).pop() ?? "");
      return unique([...subjects.flatMap(classesIn), ...classesIn(selector)]);
    });
  };
};
const unique = (xs) => [...new Set(xs)];

const runRadiusRoleRule = (rule, source, lines, ctx) => {
  const roles = rule.roles ?? {};
  const tokenRole = Object.fromEntries(Object.entries(roles).map(([r, s]) => [s.token, r]));
  const out = [];
  const lineOf = lineCounter(source);
  const emit = (i, detail) => {
    const line = lineOf(i);
    out.push({ ...finding(rule, line, lines[line - 1] || ""), message: rule.message + " (" + detail + ")" });
  };
  const classesAt = classContext(source);
  RADIUS_DECL.lastIndex = 0;
  let m;
  while ((m = RADIUS_DECL.exec(source)) !== null) {
    const raw = m[1].slice(0, 500).trim().replace(/\s*!important$/i, "");
    const classes = classesAt(m.index);
    const cls = classes.find((c) => Object.hasOwn(rule.classRoles ?? {}, c));
    const role = cls ? rule.classRoles[cls] : null;
    const spec = role ? roles[role] : null;
    const values = raw.replace(/\s*\/\s*/g, " ").split(/\s+(?![^(]*\))/).filter(Boolean);
    for (const v0 of values) {
      const v = v0.toLowerCase();
      if (FREE_RADIUS.has(v)) continue;
      const tok = /^var\(\s*(--[a-z0-9-]+)/.exec(v);
      if (tok) {
        const t = tok[1];
        if (!spec) {
          if (rule.check === "token") ctx.notChecked.push({ id: "radius-role-unmapped", rule: rule.id, line: lineOf(m.index), value: v0 });
          continue;
        }
        if (t === spec.token) continue;
        const other = tokenRole[t] ? roles[tokenRole[t]] : null;
        const samePx = other && toPx(other.value ?? "") !== null && toPx(other.value) === toPx(spec.value ?? "");
        if (rule.check === "token" && (samePx || !other)) emit(m.index, "." + cls + " is a " + role + "; use var(" + spec.token + ") instead of " + v0);
        if (rule.check === "role" && other && !samePx) emit(m.index, "." + cls + " is a " + role + " (" + spec.value + ", var(" + spec.token + ")); " + v0 + " is the " + tokenRole[t] + " radius");
        continue;
      }
      const px = toPx(v);
      if (px === null) {
        if (rule.check === "token") ctx.notChecked.push({ id: "radius-role-unmapped", rule: rule.id, line: lineOf(m.index), value: v0 });
        continue;
      }
      if (spec) {
        const rolePx = toPx(spec.value ?? "");
        if (rolePx === px) { if (rule.check === "token") emit(m.index, "." + cls + " is a " + role + "; use var(" + spec.token + ") instead of " + v0); }
        else if (rule.check === "role") emit(m.index, "." + cls + " is a " + role + ", which the theme sets to " + spec.value + " (var(" + spec.token + ")); found " + v0);
        continue;
      }
      if (px === 0) continue;
      if (rule.check === "token") {
        const matches = Object.values(roles).filter((s) => toPx(s.value ?? "") === px).map((s) => "var(" + s.token + ")");
        emit(m.index, matches.length ? "use " + unique(matches).join(" or ") + " instead of " + v0 : v0 + " is not one of the theme's radii; use a radius token");
      }
    }
  }
  return out;
};

/* ---------------- control height (engine law) ----------------
   The same checks live in lib/control_rules.mjs for inspect_page.
   Change both together.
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
  const css = stripComments(source);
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
  const css = stripComments(source);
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

export const runRuleSet = (rules, source, lines, ctx = { notChecked: [] }) =>
  rules.flatMap((rule) => {
    if (rule.kind === "regex") return runRegexRule(rule, lines);
    if (rule.kind === "source-regex") return runSourceRegexRule(rule, source, lines);
    if (rule.kind === "emoji") return runEmojiRule(rule, lines);
    if (rule.kind === "logo-pairing") return runLogoPairingRule(rule, source, lines);
    if (rule.kind === "radius") return runRadiusRule(rule, lines);
    if (rule.kind === "font-family") return runFontFamilyRule(rule, lines);
    if (rule.kind === "radius-role") return runRadiusRoleRule(rule, source, lines, ctx);
    if (rule.kind === "control-height") return controlHeightFindings(rule, source);
    if (rule.kind === "highlight-brackets") return highlightBracketFindings(rule, source);
    return [];
  });

/* ---------------- levels ----------------
   law fails a check (severity error), derived warns, hint advises (severity
   info), off does not run. A rule without a level takes it from its
   severity (error is law, warn is derived), which is how authored
   theme law (themes/<id>.law.json) and the engine rules keep their meaning. */
const LEVELS = ["law", "derived", "hint", "off"];
const SEVERITY_OF_LEVEL = { law: "error", derived: "warn", hint: "info" };
const levelOf = (r) => r.level ?? (r.severity === "error" ? "law" : r.severity === "info" ? "hint" : "derived");

/* Engine law unconditionally, plus the named theme's law (Req 8.4).
   knowledge is the parsed mcp/knowledge.json document. A caller that has
   resolved the theme's law (lib/theme_laws.mjs resolveThemeLaw) passes it as
   resolvedLaw: { source, compliance: { rules }, ruleLevels, levelFile,
   notChecked }. Without it the authored law in knowledge.themes is used. */
export function checkCompliance(source, themeId, knowledge, resolvedLaw) {
  const lines = source.split(/\r?\n/);
  const authored = knowledge.themes && Object.hasOwn(knowledge.themes, themeId) ? knowledge.themes[themeId] : null;
  const law = resolvedLaw ?? (authored?.compliance ? { source: "authored", compliance: authored.compliance } : null);
  const overrides = law?.ruleLevels ?? {};

  const engineRules = knowledge.engineCompliance.rules.map((r) => ({ ...r, level: levelOf(r), origin: "engine", levelFrom: "default" }));
  const themeRules = (law?.compliance?.rules ?? []).map((r) => {
    const hasOverride = Object.hasOwn(overrides, r.id) && LEVELS.includes(overrides[r.id]);
    return {
      ...r,
      level: hasOverride ? overrides[r.id] : levelOf(r),
      origin: "theme-" + law.source,
      levelFrom: hasOverride ? law.levelFile ?? "theme ruleLevels" : "default",
    };
  });
  const active = [...engineRules, ...themeRules].filter((r) => r.level !== "off").map((r) => ({ ...r, severity: SEVERITY_OF_LEVEL[r.level] }));

  const ctx = { notChecked: [] };
  const rank = { error: 0, warn: 1, info: 2 };
  const findings = runRuleSet(active, source, lines, ctx).sort((a, b) => a.line - b.line || rank[a.severity] - rank[b.severity]);

  const staticGaps = law?.notChecked ?? (law ? [] : [{ id: "theme-law-missing" }]);
  const dynamic = [];
  for (const n of ctx.notChecked) {
    const same = dynamic.find((d) => d.id === n.id && d.rule === n.rule);
    if (same) same.lines = unique([...same.lines, n.line]);
    else dynamic.push({ id: n.id, rule: n.rule, lines: [n.line] });
  }

  const errors = findings.filter((f) => f.severity === "error").length;
  const warnings = findings.filter((f) => f.severity === "warn").length;
  const hints = findings.filter((f) => f.severity === "info").length;
  return {
    compliant: errors === 0,
    errors,
    warnings,
    hints,
    findings,
    notChecked: [...staticGaps, ...dynamic],
    scope: {
      engineLaw: "checked unconditionally",
      themeLaw: law ? `checked against theme "${themeId}"` : `no theme law is registered for "${themeId}"; only engine law was checked`,
      themeLawSource: law?.source ?? null,
      levels: "law fails (error); derived warns; hint advises (info); off does not run",
      ...(law?.overrides?.length ? { overrides: law.overrides } : {}),
    },
  };
}
