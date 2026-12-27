/* ============================================================
   Synthetic Precision text scanning shared by the brand intake
   and page inspection modules.

   The text these modules read can come from any website, so every
   scan here takes time proportional to its input. A pattern such
   as /<style[^>]*>([\s\S]*?)<\/style>/g rescans the rest of the
   text from every opening tag that is never closed; these helpers
   stop at the first one instead.

   mcp/compliance_core.mjs has no imports by design and carries its
   own copy of what it needs. Change both together.
   Zero dependencies. Pure.
   ============================================================ */

/* index -> 1-based line number, with one pass over the source. */
export function lineCounter(source) {
  const breaks = [];
  for (let i = source.indexOf("\n"); i !== -1; i = source.indexOf("\n", i + 1)) breaks.push(i);
  return (index) => {
    let lo = 0;
    let hi = breaks.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (breaks[mid] < index) lo = mid + 1; else hi = mid; }
    return lo + 1;
  };
}

/* CSS comments removed, or blanked with their line breaks kept so
   indexes and line numbers still hold. An unclosed comment stays. */
export function stripComments(css, { keepLength = false } = {}) {
  const out = [];
  let at = 0;
  for (;;) {
    const open = css.indexOf("/*", at);
    const close = open === -1 ? -1 : css.indexOf("*/", open + 2);
    if (close === -1) { out.push(css.slice(at)); return out.join(""); }
    out.push(css.slice(at, open));
    if (keepLength) out.push(css.slice(open, close + 2).replace(/[^\n]/g, " "));
    at = close + 2;
  }
}

/* Every <name ...> tag as { index, text, name, attrs }. name may be an
   alternation such as "input|select". */
export function* tagsIn(source, name) {
  const re = new RegExp(`<(${name})\\b`, "gi");
  let m;
  while ((m = re.exec(source)) !== null) {
    const end = source.indexOf(">", re.lastIndex);
    if (end === -1) return;
    yield { index: m.index, text: source.slice(m.index, end + 1), name: m[1], attrs: source.slice(re.lastIndex, end) };
    re.lastIndex = end + 1;
  }
}

/* Every <name ...>body</name> element as { index, text, attrs, body, bodyStart }. */
export function* elementsIn(source, name) {
  const open = new RegExp(`<${name}\\b`, "gi");
  const close = new RegExp(`</${name}>`, "gi");
  let m;
  while ((m = open.exec(source)) !== null) {
    const end = source.indexOf(">", open.lastIndex);
    if (end === -1) return;
    close.lastIndex = end + 1;
    const c = close.exec(source);
    if (!c) return;
    yield { index: m.index, text: source.slice(m.index, close.lastIndex), attrs: source.slice(open.lastIndex, end), body: source.slice(end + 1, c.index), bodyStart: end + 1 };
    open.lastIndex = close.lastIndex;
  }
}

/* The text with every <...> tag replaced. A "<" that never closes stays. */
export function stripTags(source, replacement = "") {
  const out = [];
  let at = 0;
  for (;;) {
    const open = source.indexOf("<", at);
    const close = open === -1 ? -1 : source.indexOf(">", open + 2);
    if (close === -1) { out.push(source.slice(at)); return out.join(""); }
    out.push(source.slice(at, open), replacement);
    at = close + 1;
  }
}

/* True when re matches the line. A very long line, such as minified CSS, is
   read in overlapping windows so a pattern that looks far ahead cannot
   rescan the whole line from every start. A match that touches a cut edge
   is left to the neighboring window, which sees it whole. */
const WINDOW = 4000;
const OVERLAP = 1000;
export function lineMatches(re, line) {
  if (line.length <= WINDOW) { re.lastIndex = 0; return re.test(line); }
  const g = new RegExp(re.source, re.flags.includes("g") ? re.flags : re.flags + "g");
  for (let start = 0; ; start += WINDOW - OVERLAP) {
    const part = line.slice(start, start + WINDOW);
    const last = start + WINDOW >= line.length;
    g.lastIndex = 0;
    let m;
    while ((m = g.exec(part)) !== null) {
      if ((start === 0 || m.index > 0) && (last || m.index + m[0].length < part.length)) return true;
      if (m[0].length === 0) g.lastIndex += 1;
    }
    if (last) return false;
  }
}
