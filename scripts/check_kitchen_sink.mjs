#!/usr/bin/env node
/* Kitchen-sink fragment checker. Validates, never authors.
   Scope_Matrix row:
     corpus: kitchen-sink/components/*.html
     excludes: nothing
     required failing fixture: kitchen-sink/tests/known-bad.html (one
       violation per rule family; the run fails if it ever passes)
     pass condition: every catalog entry has exactly one fragment, every
       fragment obeys kitchen-sink/AUTHORING.md, and no id repeats across
       the assembled page
   Run: npm run check:kitchen-sink */

import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { slugOfEntry, EXTRA_SLUGS, CATEGORIES } from "../lib/kitchen_sink.mjs";

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const DIR = join(ROOT, "kitchen-sink/components");
const catalog = JSON.parse(readFileSync(join(ROOT, "catalog.json"), "utf8"));

const PALETTE = "slate|gray|zinc|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose";
const RULES = [
  ["document-tag", /<(?:html|head|body|style|script|link)[\s>]/i, "Fragments carry no document, style, script, or link tags."],
  ["html-comment", /<!--/, "Fragments carry no HTML comments."],
  ["color-literal", /(?:^|[^&\w])#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3})\b|\b(?:rgba?|hsla?|oklch|oklab|lab|lch)\(/i, "No color literals; use daisyUI semantic classes."],
  ["palette-utility", new RegExp(`\\b(?:bg|text|border|ring|fill|stroke|from|to|via|outline|decoration|divide|accent|caret|shadow)-(?:(?:${PALETTE})-\\d{2,3}|neutral-\\d{2,3}|white|black)\\b`), "No Tailwind palette utilities; color comes from theme roles."],
  ["arbitrary-visual", /\b(?:bg|text|border|rounded|shadow|ring|fill|stroke)-\[[^\]]*\]/, "No arbitrary color, radius, or shadow values."],
  ["external-url", /(?:https?:)?\/\/[a-z0-9]/i, "No external URLs; the page renders offline."],
  ["dash", /[–—]/, "No em or en dashes in copy."],
  ["emoji", /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}]/u, "No emoji."],
  ["page-scroll-lock", /(?<![\w-])modal-open(?![\w-])|<dialog\b(?=[^>]*\bclass="[^"]*\bmodal\b)[^>]*\sopen[\s>=]|<input\b(?=[^>]*\b(?:modal|drawer)-toggle\b)[^>]*\schecked[\s>=]/, "No modal or drawer drawn in its open state: daisyUI locks page scroll on the root while one is open. Use ks-modal-static, or leave the toggle unchecked."],
  ["placeholder-copy", /lorem ipsum/i, "No placeholder copy."],
];
const STYLE_OK = /^(?:\s*--(?:value|size|thickness)\s*:\s*[^;"']+;?\s*)+$/;

export function checkFragment(slug, source) {
  const out = [];
  const lines = source.split(/\r?\n/);
  lines.forEach((line, i) => {
    /* anchors like href="#ks-x" are not color literals */
    const scan = line.replace(/href="#[^"]*"/g, 'href=""').replace(/(?:for|id|name|popovertarget|commandfor|aria-[a-z]+)="[^"]*"/g, "");
    for (const [rule, re, message] of RULES) if (re.test(scan)) out.push({ slug, line: i + 1, rule, message });
    for (const m of line.matchAll(/\sstyle\s*=\s*"([^"]*)"/g)) {
      if (!STYLE_OK.test(m[1])) out.push({ slug, line: i + 1, rule: "inline-style", message: "No style attributes beyond the documented --value / --size / --thickness custom properties." });
    }
    for (const m of line.matchAll(/\s(id|for|name|aria-controls|aria-labelledby|aria-describedby|popovertarget|commandfor)="([^"]+)"/g)) {
      for (const token of m[2].split(/\s+/)) {
        if (!token.startsWith(`ks-${slug}-`)) out.push({ slug, line: i + 1, rule: "id-prefix", message: `${m[1]}="${token}" must start with ks-${slug}-.` });
      }
    }
    for (const m of line.matchAll(/\shref="([^"]*)"/g)) {
      if (m[1] !== "#" && !m[1].startsWith(`#ks-${slug}-`)) out.push({ slug, line: i + 1, rule: "href", message: `href="${m[1]}" must be "#" or an in-fragment anchor.` });
    }
  });
  return out;
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isMain) {
  const failures = [];
  const files = readdirSync(DIR).filter((f) => f.endsWith(".html")).sort();
  const slugs = files.map((f) => f.replace(/\.html$/, ""));
  const expected = new Set(catalog.components.map(slugOfEntry));
  for (const slug of expected) if (!slugs.includes(slug)) failures.push(`missing fragment: kitchen-sink/components/${slug}.html (catalog entry has no kitchen-sink section)`);
  for (const slug of slugs) if (!expected.has(slug) && !EXTRA_SLUGS[slug]) failures.push(`unknown fragment: ${slug}.html matches no catalog entry and is not a declared extra`);
  const categorized = new Set(CATEGORIES.flatMap((c) => c.slugs));
  for (const slug of slugs) if (!categorized.has(slug)) failures.push(`uncategorized fragment: ${slug} is in no kitchen-sink category`);

  const ids = new Map();
  for (const slug of slugs) {
    const source = readFileSync(join(DIR, `${slug}.html`), "utf8");
    for (const f of checkFragment(slug, source)) failures.push(`${f.slug}.html:${f.line} [${f.rule}] ${f.message}`);
    for (const m of source.matchAll(/\sid="([^"]+)"/g)) {
      if (ids.has(m[1])) failures.push(`${slug}.html: duplicate id "${m[1]}" (also in ${ids.get(m[1])}.html)`);
      ids.set(m[1], slug);
    }
  }

  /* non-vacuity: the known-bad fragment must trip every rule family */
  const bad = checkFragment("known-bad", readFileSync(join(ROOT, "kitchen-sink/tests/known-bad.html"), "utf8"));
  const tripped = new Set(bad.map((f) => f.rule));
  for (const rule of [...RULES.map((r) => r[0]), "inline-style", "id-prefix", "href"]) {
    if (!tripped.has(rule)) failures.push(`non-vacuity: kitchen-sink/tests/known-bad.html did not trip rule ${rule}`);
  }

  if (failures.length) {
    console.error(`check:kitchen-sink FAILED (${failures.length})`);
    for (const f of failures) console.error(`  ${f}`);
    process.exit(1);
  }
  console.log(`check:kitchen-sink OK: ${slugs.length} fragments (${expected.size} catalog entries + ${slugs.length - expected.size} extra), ${ids.size} unique ids, known-bad fixture trips every rule.`);
}
