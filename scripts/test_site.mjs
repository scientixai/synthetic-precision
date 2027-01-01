#!/usr/bin/env node
/* Site suite: the generated pages of syntheticprecision.design are up to
   date with the repository, every served schema sits at its $id, get_setup
   agrees with the pages, every tool the pages name exists, every local link
   resolves to a file the site serves, and the pages keep the content and
   design rules. Node builtins only; needs no build and no network.
   Run: npm run test:site (npm run build:site rewrites site/generated/). */

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, posix, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { generate, staleFiles, schemaSources, ksPath, PRIVATE_PATTERNS, GENERATED_DIR } from "./build_site.mjs";
import { SHIPPED_THEMES } from "../lib/init.mjs";

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
let passed = 0, failed = 0;
const check = (label, ok, detail) => {
  if (ok) { passed++; console.log("PASS  " + label); }
  else { failed++; console.log("FAIL  " + label + (detail ? "  " + detail : "")); }
};
const read = (rel) => readFileSync(join(ROOT, rel), "utf8");
const listFiles = (rel) => { const out = []; const walk = (d) => { for (const e of readdirSync(d)) { const p = join(d, e); if (statSync(p).isDirectory()) walk(p); else out.push(relative(ROOT, p).split(sep).join("/")); } }; walk(join(ROOT, rel)); return out; };

const { facts: f, files } = await generate();
const ORIGIN = f.origin;

/* ---------- generated output is current ---------- */
const stale = staleFiles(files);
check("site/generated/ matches the generator output (run npm run build:site)", stale.length === 0, stale.join(", "));

/* ---------- schemas ---------- */
const schemas = schemaSources();
check("seven schemas are served: theme, catalog, composition, brand-brief, record, and the two Brand Pack schemas",
  JSON.stringify(schemas.map((s) => s.file).sort()) === JSON.stringify(["brand-brief.schema.json", "brand-pack-current.schema.json", "brand-pack-manifest.schema.json", "catalog.schema.json", "composition.schema.json", "record.schema.json", "theme.schema.json"]), schemas.map((s) => s.src).join(", "));
for (const s of schemas) check("schema " + s.src + " $id equals the URL it is served at (/schemas/" + s.file + ")", s.id === ORIGIN + "/schemas/" + s.file, s.id);
check("no two schemas share a served file name", new Set(schemas.map((s) => s.file)).size === schemas.length);

/* ---------- get_setup agrees with the pages ---------- */
const setup = f.setup ?? {};
check("get_setup install is the documented command (" + f.install + ")", String(setup.install).startsWith(f.install), String(setup.install));
check("get_setup lists the shipped themes default and synthetic-precision", JSON.stringify(setup.themes?.builtIn) === JSON.stringify(SHIPPED_THEMES) && JSON.stringify([...SHIPPED_THEMES].sort()) === JSON.stringify(["default", "synthetic-precision"]));
check("get_setup says fonts are copied only with --theme synthetic-precision", /only with --theme synthetic-precision/.test(String(setup.fonts)) && String(setup.fonts).includes(f.initPlan.fontDir));
check("get_setup names the record location " + f.record.path, String(setup.record).includes(f.record.path));
check("the record location is sp/records/<id>.record.json", f.record.path === "sp/records/<id>.record.json", f.record.path);

/* ---------- the pages describe the record ---------- */
for (const rel of ["llms.txt", "agents.md", "index.html"]) {
  const t = files[rel].replace(/&lt;/g, "<").replace(/&gt;/g, ">");
  check(rel + " describes one JSON record per interface at " + f.record.path, t.includes(f.record.path) && /one JSON record per interface/.test(t));
}
check("llms.txt lists the record schema and the record doc", files["llms.txt"].includes(ORIGIN + "/schemas/record.schema.json") && files["llms.txt"].includes(ORIGIN + "/docs/record.md"));

/* ---------- tools the pages name exist ---------- */
const TOOLISH = /\b(?:get|list|validate|check|inspect|derive|build|extract|import)_[a-z_]+\b/g;
const named = new Set();
for (const rel of ["llms.txt", "agents.md", "index.html"]) for (const m of files[rel].matchAll(TOOLISH)) named.add(m[0]);
for (const label of ["build_with_it", "check_example", "check_plan", "check_source", "check_output"]) named.delete(label); /* section labels on the agents page, not tools */
const missingTools = [...named].filter((n) => !f.tools.includes(n));
check("every MCP tool the pages name exists on the server (" + named.size + " named)", missingTools.length === 0, missingTools.join(", "));

/* ---------- themes ---------- */
const human = read("site/static/human.html");
const stockIds = f.stock.map((s) => s.id);
check("stock examples are cupcake/synthwave, retro/dracula, nord/night, caramellatte/coffee",
  JSON.stringify(stockIds) === JSON.stringify(["cupcake", "synthwave", "retro", "dracula", "nord", "night", "caramellatte", "coffee"])
  && f.stock.every((s) => f.stock.find((p) => p.id === s.pair)?.pair === s.id && f.stock.find((p) => p.id === s.pair).sourceMode !== s.sourceMode));
const humanThemes = [...human.matchAll(/data-ks-theme="([^"]+)"/g)].map((m) => m[1]);
check("the human page's theme buttons are the built-in themes then the stock examples", JSON.stringify(humanThemes) === JSON.stringify([...f.sinkOrder, ...stockIds]), humanThemes.join(", "));

/* ---------- served paths and local links ---------- */
const served = new Set(Object.keys(files));
served.add("agents");
served.add("skill.md");
const listStatic = (d, rel = "") => readdirSync(d, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? listStatic(join(d, e.name), rel + e.name + "/") : [rel + e.name]);
for (const e of listStatic(join(ROOT, "site/static"))) if (e !== "_headers") served.add(e);
for (const s of schemas) served.add("schemas/" + s.file);
for (const id of ["brand-pack-sync", "brand-governance"]) served.add("skills/" + id + "/SKILL.md");
for (const d of f.docs) { served.add(d.path); check("served doc source exists: " + d.src, existsSync(join(ROOT, d.src))); }
served.add("catalog.json");
for (const id of f.builtInOrder) served.add("themes/" + id + ".theme.json");
for (const p of [...listFiles(f.site.brandAssets), ...listFiles(f.site.fonts)]) served.add(p);
served.add("dist/synthetic-precision.css"); served.add("dist/synthetic-precision-engine.css");
for (const id of [...f.sinkOrder, ...stockIds]) served.add(ksPath(id));

const pages = { ...Object.fromEntries(Object.entries(files).filter(([r]) => r.endsWith(".html"))), "human.html": human };
const broken = [];
for (const [rel, html] of Object.entries(pages)) {
  for (const m of html.replace(/<pre[^>]*>[\s\S]*?<\/pre>/g, "").matchAll(/(?:href|src)="([^"#?:]+)(?:[?#][^"]*)?"/g)) {
    const target = posix.normalize(posix.join(posix.dirname(rel), m[1]));
    if (!served.has(target)) broken.push(rel + " -> " + m[1]);
  }
}
check("every local link on the HTML pages resolves to a served file", broken.length === 0, broken.join("; "));
const abs = [];
for (const rel of ["llms.txt", "agents.md", "index.html"]) {
  for (const m of files[rel].matchAll(/https:\/\/syntheticprecision\.design\/([^\s)"<]*)/g)) {
    const p = m[1].replace(/[.,;:]+$/, "");
    if (p && !served.has(p)) abs.push(rel + " -> /" + p);
  }
}
check("every syntheticprecision.design URL on the pages is served", abs.length === 0, abs.join("; "));
check("social card image exists at site/static/og-image.png", existsSync(join(ROOT, "site/static/og-image.png")));

/* ---------- launch video: 16:9 from 768px up, vertical 9:16 below 768px ---------- */
for (const f of ["synthetic-precision-launch.mp4", "synthetic-precision-launch.jpg", "synthetic-precision-launch-9x16.mp4", "synthetic-precision-launch-9x16.jpg"]) {
  check("launch video asset exists at site/static/media/" + f, existsSync(join(ROOT, "site/static/media/" + f)));
}
check("the human page has a 16:9 desktop launch video player", /<video class="hp-video-desktop"[^>]*poster="media\/synthetic-precision-launch\.jpg"/.test(human) && human.includes('<source src="media/synthetic-precision-launch.mp4" type="video/mp4">'));
check("the human page has a vertical 9:16 mobile launch video player", /<video class="hp-video-mobile"[^>]*poster="media\/synthetic-precision-launch-9x16\.jpg"/.test(human) && human.includes('<source src="media/synthetic-precision-launch-9x16.mp4" type="video/mp4">'));
check("both launch video players keep controls, playsinline and preload metadata", (human.match(/<video class="hp-video-(?:desktop|mobile)" controls playsinline preload="metadata"/g) ?? []).length === 2);
check("the human page shows the vertical player only below 768px", /\.hp-video \.hp-video-mobile \{ display: none;/.test(human) && /@media \(max-width: 767px\) \{[^}]*\.hp-video \{ max-width: 420px; margin-inline: auto; \}[^}]*\.hp-video \.hp-video-desktop \{ display: none; \}[^}]*\.hp-video \.hp-video-mobile \{ display: block; \}/.test(human));
check("the mobile launch video player is 9:16", /\.hp-video \.hp-video-mobile \{ display: none; aspect-ratio: 9 \/ 16; \}/.test(human));
for (const [rel, html] of Object.entries(pages)) {
  check(rel + " carries Open Graph and Twitter card meta tags",
    html.includes('property="og:image" content="' + ORIGIN + '/og-image.png"')
    && html.includes('property="og:title" content="Synthetic Precision: A design system for your agents"')
    && html.includes('name="twitter:card" content="summary_large_image"'));
}

/* ---------- setup router ---------- */
const skillMd = files["SKILL.md"] ?? "";
check("SKILL.md has the setup frontmatter (name, description, maintainer Scientix.ai Inc.)", /^---\nname: setup-synthetic-precision\ndescription: .+\nmaintainer: Scientix\.ai Inc\.\n---\n/.test(skillMd));
check("SKILL.md has the four setup steps in order", ["## 1. Use what is already available", "## 2. Connect one way", "## 3. Confirm it is ready", "## 4. Continue the user's request"].every((h, i, a) => skillMd.includes(h) && (i === 0 || skillMd.indexOf(a[i - 1]) < skillMd.indexOf(h))));
check("SKILL.md gives the stdio server command and the init command", skillMd.includes("npx -y -p synthetic-precision synthetic-precision-mcp") && skillMd.includes("npx synthetic-precision init"));
check("SKILL.md names only MCP tools the server serves", [...skillMd.matchAll(/\b(?:get|list|validate|check|inspect|derive|build|extract|import|plan)_[a-z_]+\b/g)].every((m) => f.tools.includes(m[0])), [...skillMd.matchAll(/\b(?:get|list|validate|check|inspect|derive|build|extract|import|plan)_[a-z_]+\b/g)].map((m) => m[0]).filter((n) => !f.tools.includes(n)).join(", "));
check("SKILL.md hands merch stores to the Shopify setup guide", skillMd.includes("https://www.shopify.com/SKILL.md") && /Shopify store/.test(skillMd));
check("SKILL.md names the current package version " + f.version, skillMd.includes("Version " + f.version + " "));
check("llms.txt links the setup guide", files["llms.txt"].includes(ORIGIN + "/SKILL.md"));
check("the _headers file serves /SKILL.md as markdown", /\/SKILL\.md\n  Content-Type: text\/markdown; charset=utf-8/.test(read("site/static/_headers")));
check("the human page offers the copyable setup prompt", human.includes('data-copy="Set up or audit a brand system with Synthetic Precision by fetching and following https://syntheticprecision.design/SKILL.md"') && human.includes('href="SKILL.md"'));

/* ---------- content rules ---------- */
const visible = (t) => t.replace(/<style>[\s\S]*?<\/style>/g, "").replace(/<script>[\s\S]*?<\/script>/g, "");
const texts = { ...files, "human.html": human };
const rule = (label, test) => {
  const hits = Object.entries(texts).filter(([, t]) => test(visible(t))).map(([r]) => r);
  check(label, hits.length === 0, hits.join(", "));
};
rule("no em or en dashes", (t) => /[\u2013\u2014]/.test(t));
rule("no emoji", (t) => /\p{Extended_Pictographic}/u.test(t));
const held = ["proven" + "ance", "substr" + "ate", "connec" + "ts", "connec" + "ted"];
rule("no word held back from public copy", (t) => held.some((w) => new RegExp("\\b" + w + "\\b", "i").test(t)));
rule("no preview, planned or not built tags: written as launch day", (t) => /\bpreview\b|\[planned\]|not built/i.test(t));
rule("no private theme or client name", (t) => PRIVATE_PATTERNS.some((re) => re.test(t)) || /scientixai(?!\/synthetic-precision\b)/i.test(t) || /scientix\.ai(?! Inc\.)/i.test(t));
{
  /* The setup router names the clients it gives setup lines for; every other page keeps the rule. */
  const hits = Object.entries(texts).filter(([r, t]) => r !== "SKILL.md" && /blueprint\s*mcp|\bplugins?\b|dashboard|chart skill|\bcodex\b|grok build|claude code/i.test(visible(t))).map(([r]) => r);
  check("no paid daisyUI product (Blueprint MCP, dashboard or chart skills, editor plugins)", hits.length === 0, hits.join(", "));
}
const allowedDaisy = new Set([...f.site.frameworkGuides.map((g) => g[2]), ...f.site.daisyuiResources.map((r) => r.url)]);
check("daisyUI links are only its llms.txt, its agent skill and its framework guides", f.site.daisyuiResources.length === 2 && f.site.daisyuiResources.some((r) => r.url === "https://daisyui.com/llms.txt") && f.site.daisyuiResources.some((r) => r.url === "https://daisyui.com/docs/skill/"));
rule("every daisyui.com URL on the pages is an allowed resource", (t) => [...t.matchAll(/https?:\/\/(?:www\.)?daisyui\.com[^\s)"'<]*/g)].some((m) => !allowedDaisy.has(m[0])));
rule("the only email address is " + f.site.contact, (t) => [...t.matchAll(/[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z]+)+/g)].some((m) => m[0] !== f.site.contact));
check("contact and publisher appear on the agents page and the human page", ["index.html", "human.html"].every((r) => texts[r].includes(f.site.contact) && texts[r].includes("Scientix.ai Inc.")));
check("the brand-intake skill is featured on the agents page", /id="brand_skill"/.test(files["index.html"]) && files["index.html"].includes("skill: brand-intake"));
check("the brand-intake skill is featured on the human page", /id="brand-skill"/.test(human) && human.includes("brand-intake skill"));
for (const rel of ["llms.txt", "agents.md", "index.html", "views/llms.html", "views/agents.html", "human.html"]) {
  const t = rel === "human.html" ? human : files[rel].replace(/&lt;/g, "<").replace(/&gt;/g, ">");
  check(rel + " describes Brand Pack distribution", /Brand Pack/.test(t) && ["brand-pack pack", "brand-pack verify", "brand-pack-sync", "brand-pack-spec.md", "brand-pack-current.schema.json", "brand-pack-manifest.schema.json"].every((w) => t.includes(w)));
}
check("llms.txt and agents.md carry the brand-intake section", ["llms.txt", "agents.md"].every((r) => files[r].includes("## Brand skill: brand-intake")));

/* ---------- design rules ---------- */
check("buttons and inputs share one height: 34px desktop, 44px below 640px (human page)", /--sp-control-h:\s*34px/.test(human) && /max-width:\s*639px\)\s*\{\s*:root\s*\{\s*--sp-control-h:\s*44px/.test(human) && /\.hp-url\s*\{[^}]*height:\s*var\(--sp-control-h\)/.test(human));
check("buttons share one height: 34px desktop, 44px below 640px (agents page)", /--sp-control-h:\s*34px/.test(files["index.html"]) && /--sp-control-h:\s*44px/.test(files["index.html"]));
const primaries = (html) => (visible(html).match(/class="[^"]*\b(?:btn-primary|mv-btn-primary)\b[^"]*"/g) ?? []).length;
check("one primary action on the human page", primaries(human) === 1, String(primaries(human)));
check("one primary action on the agents page", primaries(files["index.html"]) === 1, String(primaries(files["index.html"])));
rule("no corner bracket marks on the pages, so no highlighted card carries them", (t) => /class="[^"]*(?:bracket|corner)/i.test(t));
check("the highlighted card's accent side has square corners", /\.hp-action\s*\{\s*border-top-left-radius:\s*0;\s*border-bottom-left-radius:\s*0;\s*\}/.test(human));

/* ---------- GitHub header link ---------- */
{
  const vm = await import("node:vm");
  const source = existsSync(join(ROOT, "site/static/github-stars.js")) ? read("site/static/github-stars.js") : "";
  for (const rel of ["index.html", "human.html"]) {
    const header = (texts[rel].match(/<header[^>]*>[\s\S]*?<\/header>/) ?? [""])[0];
    check(rel + " header links to GitHub and starts without a star count",
      /<a class="btn btn-outline[^"]*" href="https:\/\/github\.com\/scientixai\/synthetic-precision" aria-label="Synthetic Precision on GitHub" data-github-link><span>GitHub<\/span> <span class="badge badge-sm badge-ghost tabular-nums" data-github-stars hidden><\/span><\/a>/.test(header)
      && texts[rel].includes('<script src="github-stars.js" defer></script>'));
  }
  const run = async ({ status = 200, data = { stargazers_count: 0 }, fail = false, cache = new Map(), storageFail = false } = {}) => {
    const badge = { textContent: "", hidden: true };
    const attrs = { "aria-label": "Synthetic Precision on GitHub" };
    const link = { querySelector: () => badge, setAttribute: (k, v) => { attrs[k] = v; } };
    let calls = 0;
    const localStorage = {
      getItem: (k) => { if (storageFail) throw new Error("storage disabled"); return cache.get(k) ?? null; },
      setItem: (k, v) => { if (storageFail) throw new Error("storage disabled"); cache.set(k, v); },
    };
    vm.runInNewContext(source, {
      document: { querySelectorAll: () => [link] }, localStorage, AbortController, Intl, Date, setTimeout, clearTimeout,
      fetch: async () => { calls++; if (fail) throw new Error("network failure"); return { ok: status >= 200 && status < 300, json: async () => data }; },
    });
    await new Promise((resolve) => setImmediate(resolve));
    return { badge, attrs, calls, cache };
  };
  const cache = new Map();
  const success = await run({ cache });
  check("GitHub star count renders a successful count, including an actual zero", !success.badge.hidden && success.badge.textContent === "0 stars" && success.attrs["aria-label"] === "Synthetic Precision on GitHub, 0 stars");
  const cached = await run({ cache });
  check("GitHub star count reuses the cached value", cached.calls === 0 && cached.badge.textContent === "0 stars");
  const one = await run({ data: { stargazers_count: 1 }, storageFail: true });
  check("GitHub star count works without browser storage and uses singular text", one.badge.textContent === "1 star");
  for (const [label, options] of [
    ["rate limit", { status: 403, data: { message: "rate limit" } }],
    ["too many requests", { status: 429 }],
    ["invalid data", { data: { stargazers_count: "3" } }],
    ["network failure", { fail: true }],
  ]) {
    const failedCache = new Map();
    const failed = await run({ ...options, cache: failedCache });
    const retry = await run({ ...options, cache: failedCache });
    check("GitHub link stays plain on " + label, failed.badge.hidden && failed.badge.textContent === "" && failed.attrs["aria-label"] === "Synthetic Precision on GitHub" && retry.calls === 0);
  }
}

/* ---------- boundaries ---------- */
const siteSources = [read("scripts/build_site.mjs"), read("site/site.json"), read("site/templates/agents-page.html"), human];
check("the site build reads nothing under spec/", siteSources.every((t) => !/["'\s(]spec\//.test(t)));
check("site/generated/ is the generator's only output folder", GENERATED_DIR === "site/generated");

console.log("\n" + passed + " passed, " + failed + " failed");
process.exit(failed ? 1 : 0);
