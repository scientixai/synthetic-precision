/* ============================================================
   Synthetic Precision init: npx synthetic-precision init

   Sets a project up for Synthetic Precision, for an agent to finish.

   1. Detects the project's framework from package.json and config files.
   2. Names the matching daisyUI install guide. The agent follows it for
      the Tailwind CSS and daisyUI install. init never installs anything
      and never fetches anything.
   3. Writes the SP layer into <project>/sp/:
        sp/synthetic-precision.css   the SP stylesheet: neutral tokens, the
                                     "default" and "synthetic-precision"
                                     themes, the Synthetic Precision companion
                                     tokens, and the engine base layer
        sp/AGENTS.md                 the root attributes, the laws, starter
                                     markup guidance, and the checks
        sp/init.json                 what init wrote, so a later run can tell
                                     its own unchanged files from edits
   4. Registers the MCP checker in .mcp.json, only when .mcp.json is absent.

   Rules it keeps:
   - Node builtins only. Nothing is built; the stylesheet is assembled from
     committed sources.
   - Non-destructive. An existing file is never overwritten unless --force
     is given. A file init wrote earlier and nobody changed is refreshed.
   - Idempotent. Running it twice changes nothing the second time.
   - --dry-run reports the plan and writes nothing.
   - Only the two shipped themes are read, by name: themes/default.theme.json
     and themes/synthetic-precision.theme.json. No other theme in the package
     is read, and no generated artifact that could carry another theme
     (tokens/colors.gen.css, app.gen.css, mcp/theme.gen.json) is copied.
   - No CDN. The engine law forbids external requests, so plain HTML projects
     are pointed at the Tailwind CLI guide, not a CDN.
   - With --theme synthetic-precision, the Synthetic Precision font files
     and each family's OFL.txt are copied into sp/fonts/, and the
     @font-face rules point there. With the default theme, the @font-face
     rules are dropped, so no url() in the written stylesheet dangles.
   ============================================================ */

import { readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync, statSync, lstatSync, realpathSync } from "node:fs";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { dirname, join, basename, resolve, relative, isAbsolute, sep } from "node:path";
import { buildThemeCss } from "./theme_css.mjs";

export const PACKAGE_ROOT = dirname(dirname(fileURLToPath(import.meta.url)));

/* The themes init may ship. Listed by name, never discovered by listing themes/. */
export const SHIPPED_THEMES = ["default", "synthetic-precision"];

const DAISY = "https://daisyui.com/docs/install/";

/* Ordered: the first match wins, so a meta framework beats the library it builds on. */
export const FRAMEWORKS = [
  { id: "next", name: "Next.js", deps: ["next"], configs: [/^next\.config\.(js|mjs|cjs|ts|mts)$/], guide: DAISY + "nextjs/", roots: ["app/layout.tsx", "app/layout.jsx", "app/layout.js", "src/app/layout.tsx", "src/app/layout.jsx", "src/app/layout.js", "pages/_document.tsx", "pages/_document.jsx", "pages/_document.js", "src/pages/_document.tsx", "src/pages/_document.jsx", "src/pages/_document.js"] },
  { id: "nuxt", name: "Nuxt", deps: ["nuxt", "nuxt3"], configs: [/^nuxt\.config\.(js|mjs|cjs|ts|mts)$/], guide: DAISY + "nuxt/", roots: ["app/app.vue", "app.vue", "app/layouts/default.vue", "layouts/default.vue"] },
  { id: "sveltekit", name: "SvelteKit", deps: ["@sveltejs/kit"], configs: [/^svelte\.config\.(js|cjs|ts)$/], guide: DAISY + "sveltekit/", roots: ["src/app.html"] },
  { id: "astro", name: "Astro", deps: ["astro"], configs: [/^astro\.config\.(js|mjs|cjs|ts|mts)$/], guide: DAISY + "astro/", roots: ["src/layouts/"] },
  { id: "remix", name: "Remix", deps: ["@remix-run/react", "@remix-run/dev", "@remix-run/node", "@remix-run/serve"], configs: [/^remix\.config\.(js|mjs|cjs|ts)$/], guide: DAISY + "reactrouter/", roots: ["app/root.tsx", "app/root.jsx"] },
  { id: "react-router", name: "React Router (framework mode)", deps: ["@react-router/dev"], configs: [/^react-router\.config\.(js|mjs|cjs|ts)$/], guide: DAISY + "reactrouter/", roots: ["app/root.tsx", "app/root.jsx"] },
  { id: "angular", name: "Angular", deps: ["@angular/core"], configs: [/^angular\.json$/], guide: DAISY + "angular/", roots: ["src/index.html"] },
  { id: "vite-react", name: "Vite with React", deps: [], allDeps: ["vite", "react"], configs: [], guide: DAISY + "vite/", roots: ["index.html"] },
  { id: "vite-vue", name: "Vite with Vue", deps: [], allDeps: ["vite", "vue"], configs: [], guide: DAISY + "vue/", roots: ["index.html"] },
  { id: "vite-svelte", name: "Vite with Svelte", deps: [], allDeps: ["vite", "svelte"], configs: [], guide: DAISY + "vite/", roots: ["index.html"] },
  { id: "vite", name: "Vite", deps: ["vite"], configs: [/^vite\.config\.(js|mjs|cjs|ts|mts)$/], guide: DAISY + "vite/", roots: ["index.html"] },
  { id: "react", name: "React", deps: ["react"], configs: [], guide: DAISY + "react/", roots: ["public/index.html", "index.html"] },
  { id: "vue", name: "Vue", deps: ["vue"], configs: [], guide: DAISY + "vue/", roots: ["public/index.html", "index.html"] },
  { id: "svelte", name: "Svelte", deps: ["svelte"], configs: [], guide: DAISY + "sveltekit/", roots: ["index.html", "src/app.html"] },
];

const PLAIN_HTML = { id: "html", name: "Plain HTML", guide: DAISY + "cli/", roots: ["index.html", "public/index.html"] };
const UNKNOWN = { id: "unknown", name: "Unknown (no framework detected)", guide: DAISY, roots: ["index.html", "public/index.html"] };

const listDir = (dir) => { try { return readdirSync(dir); } catch { return []; } };
const readSafe = (p) => { try { return readFileSync(p, "utf8"); } catch { return ""; } };

export function detectFramework(projectRoot) {
  const names = listDir(projectRoot);
  let pkg = null;
  let pkgNote = null;
  const pkgPath = join(projectRoot, "package.json");
  if (existsSync(pkgPath)) {
    try { pkg = JSON.parse(readFileSync(pkgPath, "utf8")); } catch { pkgNote = "package.json is not valid JSON, so only config files were used."; }
  }
  const deps = new Set(pkg ? Object.keys({ ...(pkg.dependencies ?? {}), ...(pkg.devDependencies ?? {}), ...(pkg.peerDependencies ?? {}) }) : []);
  for (const fw of FRAMEWORKS) {
    const evidence = [];
    for (const d of fw.deps ?? []) if (deps.has(d)) evidence.push("package.json depends on " + d);
    if (fw.allDeps && fw.allDeps.every((d) => deps.has(d))) evidence.push("package.json depends on " + fw.allDeps.join(" and "));
    for (const re of fw.configs) for (const n of names) if (re.test(n)) evidence.push("config file " + n);
    if (evidence.length) return { id: fw.id, name: fw.name, evidence, guide: fw.guide, roots: fw.roots, note: pkgNote };
  }
  const html = ["index.html", "public/index.html"].filter((p) => existsSync(join(projectRoot, p)));
  const base = html.length || !pkg ? PLAIN_HTML : UNKNOWN;
  const evidence = html.length ? html.map((p) => "HTML file " + p) : [pkg ? "package.json names no known framework" : "no package.json and no framework config"];
  return { id: base.id, name: base.name, evidence, guide: base.guide, roots: base.roots, note: pkgNote };
}

/* Root files that exist, and whether each already sets data-theme. */
export function findRootFiles(projectRoot, roots) {
  const out = [];
  const probe = (rel) => {
    const text = readSafe(join(projectRoot, rel));
    out.push({ path: rel, hasDataTheme: /data-theme\s*=/.test(text), hasHtmlTag: /<html[\s>]/.test(text) });
  };
  for (const r of roots) {
    if (r.endsWith("/")) {
      for (const n of listDir(join(projectRoot, r)).sort()) if (/\.(astro|tsx|jsx|html)$/.test(n)) probe(r + n);
    } else if (existsSync(join(projectRoot, r))) probe(r);
  }
  return out;
}

/* ---------------- stylesheet ---------------- */

/* The Synthetic Precision fonts, published under the SIL Open Font License
   1.1 (Bo Lora, 2026-12-16). Listed by family folder, never discovered. */
export const SP_FONT_DIR = "assets/fonts/synthetic-precision";
export const SP_FONT_FAMILIES = ["jetbrainsmono", "michroma", "sansation", "titilliumweb"];

/* Drop every @font-face from a companion token file. Used when the fonts
   are not copied, so each url() would dangle in the project. Without the
   rules the theme falls back to the system font stack. Returns the CSS and
   the families dropped. */
export function dropFontFaces(css) {
  const dropped = new Set();
  const out = css.replace(/@font-face\s*\{[^}]*\}[ \t]*\n?/g, (block) => {
    const fam = /font-family:\s*['"]?([^;'"]+)/.exec(block);
    if (fam) dropped.add(fam[1].trim());
    return "";
  });
  return { css: out, dropped: [...dropped] };
}

/* Point the @font-face url() values at sp/fonts/<family>/, next to the
   stylesheet init writes. Percent escapes in a file name are kept. */
export function relocateFontFaces(css) {
  return css.replaceAll("url('../assets/fonts/synthetic-precision/", "url('./fonts/");
}

/* The font files and OFL notices to copy into sp/fonts/. Throws when a
   listed family is missing its license, so a font never ships without it. */
export function fontFiles(packageRoot = PACKAGE_ROOT) {
  const out = [];
  for (const fam of SP_FONT_FAMILIES) {
    const dir = join(packageRoot, SP_FONT_DIR, fam);
    const names = readdirSync(dir).sort();
    if (!names.includes("OFL.txt")) throw new Error(SP_FONT_DIR + "/" + fam + " has no OFL.txt.");
    for (const n of names) {
      if (!/\.(ttf|otf|woff2?)$/i.test(n) && n !== "OFL.txt") continue;
      out.push({ path: "sp/fonts/" + fam + "/" + n, content: readFileSync(join(dir, n)) });
    }
  }
  return out;
}

export function buildStylesheet(packageRoot = PACKAGE_ROOT, options = {}) {
  const read = (rel) => readFileSync(join(packageRoot, rel), "utf8");
  const pkg = JSON.parse(read("package.json"));
  const parts = [];
  const notes = [];
  parts.push('/* Synthetic Precision stylesheet, written by synthetic-precision init ' + pkg.version + '.\n   Themes: ' + SHIPPED_THEMES.join(", ") + '. Import it after Tailwind CSS and daisyUI:\n     @import "tailwindcss";\n     @plugin "daisyui" { themes: false; }\n     @import "./sp/synthetic-precision.css";   (path relative to your CSS entry)\n   Then set data-theme and data-mode on <html>. See sp/AGENTS.md.\n   Do not edit: rerun init to refresh it. */');
  parts.push("/* Neutral tokens (tokens/typography.css, tokens/spacing.css) */\n" + read("tokens/typography.css").trim() + "\n\n" + read("tokens/spacing.css").trim());
  for (const id of SHIPPED_THEMES) {
    const manifest = JSON.parse(read("themes/" + id + ".theme.json"));
    if (manifest.name !== id) throw new Error("themes/" + id + ".theme.json does not name the theme " + id + ".");
    parts.push('/* Theme "' + id + '" */\n' + buildThemeCss(manifest).trim());
  }
  for (const id of SHIPPED_THEMES) {
    const rel = "tokens/" + id + ".css";
    if (!existsSync(join(packageRoot, rel))) continue;
    let css = read(rel);
    if (options.fonts) css = relocateFontFaces(css);
    else css = dropFontFaces(css).css;
    parts.push('/* Companion tokens for "' + id + '" (' + rel + ") */\n" + css.trim());
  }
  parts.push("/* Engine base layer (engine-base.css) */\n" + read("engine-base.css").trim());
  return { css: parts.join("\n\n") + "\n", notes };
}

/* ---------------- guide ---------------- */

const T = String.fromCharCode(96);
const F3 = T + T + T;

export const MCP_CONFIG = (version) => JSON.stringify({ mcpServers: { "synthetic-precision": { command: "npx", args: ["-y", "-p", "synthetic-precision@" + version, "synthetic-precision-mcp"] } } }, null, 2) + "\n";

function buildGuide({ framework, theme, roots, stylesheetNotes, version }) {
  const c = (s) => T + s + T;
  const rootLines = roots.length
    ? roots.map((r) => "- " + c(r.path) + (r.hasDataTheme ? " (already sets data-theme; leave it unless the owner asks)" : r.hasHtmlTag ? " (has the <html> element)" : "")).join("\n")
    : "- No root file was found. Find the file that renders the <html> element.";
  const L = [];
  const p = (s = "") => L.push(s);
  p("# Synthetic Precision in this project");
  p("");
  p("Written by " + c("synthetic-precision init") + " " + version + ". Read this before building pages here.");
  p("Synthetic Precision (SP) is framework agnostic and uses daisyUI markup. There is no component package.");
  p("");
  p("## 1. Framework");
  p("");
  p("Detected: **" + framework.name + "**" + (framework.evidence.length ? " (" + framework.evidence.join("; ") + ")" : "") + ".");
  p("");
  p("Install Tailwind CSS v4 and daisyUI v5 by following the daisyUI guide for this framework:");
  p(framework.guide);
  p("");
  p("In the CSS entry, load daisyUI with its own themes off, because SP supplies the themes:");
  p("");
  p(F3 + "css");
  p('@import "tailwindcss";');
  p('@plugin "daisyui" {');
  p("  themes: false;");
  p("}");
  p('@import "../sp/synthetic-precision.css"; /* relative to this CSS file */');
  p(F3);
  p("");
  p("Never add a CDN link or an external font. SP law forbids external requests.");
  p("");
  p("## 2. The SP stylesheet");
  p("");
  p(c("sp/synthetic-precision.css") + " holds the neutral tokens, the " + c("default") + " and " + c("synthetic-precision") + " themes, the Synthetic Precision companion tokens, and the engine base layer. Import it once, after daisyUI.");
  for (const n of stylesheetNotes) { p(""); p(n); }
  p("");
  p("## 3. Root attributes");
  p("");
  p("Set two attributes on the root element, usually " + c("<html>") + ":");
  p("");
  p(F3 + "html");
  p('<html data-theme="' + theme + '" data-mode="system">');
  p(F3);
  p("");
  p("- " + c("data-theme") + " is a theme id: " + c("default") + " (daisyUI's stock light and dark) or " + c("synthetic-precision") + ". It is never " + c("light") + " or " + c("dark") + ".");
  p("- " + c("data-mode") + " is " + c("dark") + ", " + c("light") + ", or " + c("system") + ". Omitted means " + c("system") + ", which follows the OS preference, so check both outcomes.");
  p("- To flip one subtree, put " + c("data-mode") + " on that element only.");
  p("");
  p("Root files in this project:");
  p("");
  p(rootLines);
  p("");
  p("init does not edit these files.");
  p("");
  p("## 4. Laws");
  p("");
  p("Engine law applies to every theme. Theme law comes from the theme.");
  p("");
  p("- Style with semantic tokens and daisyUI classes only: no raw colors, no inline " + c("style") + ", no palette utilities such as " + c("bg-blue-500") + ".");
  p("- Use daisyUI components instead of hand-rolled look-alikes: " + c('class="btn btn-primary"') + ", " + c('class="card"') + ".");
  p("- A standard button and a standard input field share one height: 34px on desktop and 44px on mobile.");
  p("- When a rounded element gets a bold border on one side, the corners on that side are square.");
  p("- On the " + c("synthetic-precision") + " theme, a highlighted card (one with an accent edge) never also gets corner bracket marks.");
  p("- Keep one primary action per page. Section actions are secondary. Repeated card actions are tertiary and link-style.");
  p("- Check every page in both light and dark.");
  p("");
  p("Ask the MCP server for the full law: " + c("get_engine_contract") + ", then " + c('get_theme_laws { "themeId": "' + theme + '" }') + ".");
  p("");
  p("## 5. Starter markup");
  p("");
  p(F3 + "html");
  p('<button class="btn btn-primary">Save changes</button>');
  p('<button class="btn">Cancel</button>');
  p("");
  p('<label class="floating-label">');
  p("  <span>Email</span>");
  p('  <input type="email" class="input" placeholder="Email" />');
  p("</label>");
  p("");
  p('<div class="card bg-base-100 border border-base-300">');
  p('  <div class="card-body">');
  p('    <h2 class="card-title">Title</h2>');
  p("    <p>Body text.</p>");
  p("  </div>");
  p("</div>");
  p(F3);
  p("");
  p("The same class markup works in plain HTML, JSX, Vue, Svelte, and Astro templates.");
  p("For component markup use " + c("get_component") + ", and for page structure use " + c("list_page_blueprints") + " and " + c("get_page_blueprint") + ". Plan a page with " + c("validate_composition") + " before rendering it.");
  p("");
  p("## 6. Checks");
  p("");
  p("The MCP server is the checker. init registers it in " + c(".mcp.json") + " when that file is absent:");
  p("");
  p(F3 + "json");
  p(MCP_CONFIG(version).trim());
  p(F3);
  p("");
  p("1. Run " + c('check_compliance { "source": "...", "themeId": "' + theme + '" }') + " on markup and CSS you wrote. Fix every error.");
  p("2. Build the project, then run " + c('inspect_page { "html": "..." }') + " on the built HTML output, once per mode. It is the last check before the work is called done. " + c("inspect_page") + " is static, so also look at the rendered page in both modes.");
  p("3. Record which rule drove each choice, so the interface ships with its record. Write one JSON record per interface at " + c("sp/records/<interface id>.record.json") + ", following " + c("record.schema.json") + " and the rules in " + c("docs/record.md") + " (https://syntheticprecision.design/docs/record.md).");
  p("");
  p("## 7. Designer and brand manager workflow");
  p("");
  p("Work as a designer and a brand manager, in three layers. When they disagree, the approved brand and Synthetic Precision law win.");
  p("");
  p("- Taste: Refero Styles (https://styles.refero.design/) DESIGN.md files, and Refero (https://refero.design/) with Refero MCP when connected, for layout rhythm, hierarchy, and real product patterns. A DESIGN.md is a brand-intake source; see the " + c("brand-intake") + " skill.");
  p("- Craft: Impeccable by Paul Bakaus (https://impeccable.style, Apache-2.0), when installed, for critique, audit, and polish inside the brand's law.");
  p("- Brand law: Synthetic Precision. Define the brand with brand intake, plan with " + c("validate_composition") + ", check with " + c("check_compliance") + " and " + c("inspect_page") + ", and record each choice. The brand manager approves.");
  p("");
  p(c("get_setup") + " returns this workflow as " + c("designWorkflow") + ".");
  return L.join("\n") + "\n";
}

/* ---------------- planning and writing ---------------- */

const realish = (p) => {
  let cur = resolve(p);
  const tail = [];
  while (!existsSync(cur)) { const up = dirname(cur); if (up === cur) break; tail.unshift(basename(cur)); cur = up; }
  return join(realpathSync(cur), ...tail);
};
const isInside = (parent, child) => {
  const rel = relative(realish(parent), realish(child));
  return rel === "" || (!isAbsolute(rel) && rel !== ".." && !rel.startsWith(".." + sep));
};
const sha = (s) => createHash("sha256").update(s).digest("hex");
const isLink = (p) => { try { return lstatSync(p).isSymbolicLink(); } catch { return false; } };

function decide(projectRoot, t, state, force) {
  const abs = join(projectRoot, t.path);
  let st = null;
  try { st = lstatSync(abs); } catch { /* absent */ }
  if (st?.isSymbolicLink()) return { ...t, action: "refuse", reason: "it is a link" };
  if (!isInside(projectRoot, abs)) return { ...t, action: "refuse", reason: "it resolves outside the project" };
  if (st && !st.isFile()) return { ...t, action: "refuse", reason: "it is not a regular file" };
  if (!st) return { ...t, action: "create" };
  const current = readFileSync(abs);
  const want = Buffer.isBuffer(t.content) ? t.content : Buffer.from(t.content, "utf8");
  if (current.equals(want)) return { ...t, action: "unchanged" };
  const ours = state.files?.[t.path] === sha(current);
  if (ours) return { ...t, action: "update", reason: "written by an earlier init run and not edited since" };
  if (force) return { ...t, action: "overwrite", reason: "exists and differs; --force was given" };
  return { ...t, action: "keep", reason: "exists and differs; left untouched. Pass --force to replace it." };
}

export function planInit(options = {}) {
  const packageRoot = options.packageRoot ?? PACKAGE_ROOT;
  const projectRoot = resolve(options.projectRoot ?? process.cwd());
  if (!existsSync(projectRoot) || !statSync(projectRoot).isDirectory()) throw new Error("Project folder not found: " + projectRoot);
  const version = JSON.parse(readFileSync(join(packageRoot, "package.json"), "utf8")).version;
  const theme = options.theme ?? "default";
  if (!SHIPPED_THEMES.includes(theme)) throw new Error("Unknown theme: " + theme + ". Use one of: " + SHIPPED_THEMES.join(", ") + ".");

  const framework = detectFramework(projectRoot);
  const roots = findRootFiles(projectRoot, framework.roots);
  const withFonts = theme === "synthetic-precision";
  const sheet = buildStylesheet(packageRoot, { fonts: withFonts });

  const stateRel = "sp/init.json";
  let state = { files: {} };
  const statePath = join(projectRoot, stateRel);
  if (existsSync(statePath) && !isLink(statePath)) { try { const s = JSON.parse(readFileSync(statePath, "utf8")); if (s && typeof s.files === "object" && s.files) state = s; } catch { /* unreadable state: treat every file as the user's */ } }

  const files = [];
  const spDir = join(projectRoot, "sp");
  const spLinked = existsSync(spDir) && lstatSync(spDir).isSymbolicLink();
  for (const t of [
    { path: "sp/synthetic-precision.css", content: sheet.css },
    { path: "sp/AGENTS.md", content: buildGuide({ framework, theme, roots, stylesheetNotes: sheet.notes, version }) },
    ...(withFonts ? fontFiles(packageRoot) : []),
  ]) {
    files.push(spLinked ? { ...t, action: "refuse", reason: "sp/ is a link" } : decide(projectRoot, t, state, options.force));
  }

  /* .mcp.json: add only when absent. Never rewrite an existing one, even with --force. */
  const mcpPath = join(projectRoot, ".mcp.json");
  let mcp;
  if (!existsSync(mcpPath) && !isLink(mcpPath)) mcp = { path: ".mcp.json", action: "create", content: MCP_CONFIG(version) };
  else if (isLink(mcpPath)) mcp = { path: ".mcp.json", action: "keep", reason: "it is a link; init never edits it. Add the synthetic-precision server from sp/AGENTS.md by hand." };
  else {
    let has = false;
    try { const j = JSON.parse(readFileSync(mcpPath, "utf8")); has = Boolean(j?.mcpServers?.["synthetic-precision"]); } catch { /* not JSON */ }
    mcp = { path: ".mcp.json", action: "keep", reason: has ? "already registers synthetic-precision" : "exists; init never edits it. Add the synthetic-precision server from sp/AGENTS.md by hand." };
  }
  files.push(mcp);

  if (spLinked || isLink(statePath) || !isInside(projectRoot, statePath)) files.push({ path: stateRel, action: "refuse", reason: "it is a link or resolves outside the project" });

  return { projectRoot, version, theme, framework, roots, notes: sheet.notes, files, state, stateRel, mcp };
}

export function runInit(options = {}) {
  const plan = planInit(options);
  const written = [];
  const refused = plan.files.find((f) => f.action === "refuse");
  if (refused && !options.dryRun) throw new Error("Refusing to write " + refused.path + ": " + refused.reason + ". Nothing was written.");
  if (!options.dryRun) {
    for (const f of plan.files) {
      if (!["create", "update", "overwrite"].includes(f.action)) continue;
      const abs = join(plan.projectRoot, f.path);
      mkdirSync(dirname(abs), { recursive: true });
      writeFileSync(abs, f.content);
      written.push(f.path);
    }
    /* Record hashes of the files init manages as they stand when init owns them. */
    const next = { init: plan.version, files: { ...(plan.state.files ?? {}) } };
    for (const f of plan.files) {
      if (f.path === ".mcp.json") { if (f.action === "create") next.files[f.path] = sha(f.content); continue; }
      if (f.content !== undefined && f.action !== "keep") next.files[f.path] = sha(f.content);
    }
    const stateAbs = join(plan.projectRoot, plan.stateRel);
    const text = JSON.stringify(next, null, 2) + "\n";
    if (!existsSync(stateAbs) || readFileSync(stateAbs, "utf8") !== text) {
      mkdirSync(dirname(stateAbs), { recursive: true });
      writeFileSync(stateAbs, text);
      written.push(plan.stateRel);
    }
  }
  return { ...plan, written };
}

export function nextSteps(result) {
  const steps = [];
  steps.push("Follow the daisyUI guide for " + result.framework.name + ": " + result.framework.guide);
  steps.push("In the CSS entry, load daisyUI with { themes: false } and import sp/synthetic-precision.css after it.");
  const missing = result.roots.filter((r) => !r.hasDataTheme);
  if (!result.roots.length) steps.push('Set data-theme="' + result.theme + '" data-mode="system" on the <html> element.');
  else if (missing.length) steps.push('Set data-theme="' + result.theme + '" data-mode="system" on <html> in: ' + missing.map((r) => r.path).join(", ") + ".");
  steps.push("Read sp/AGENTS.md for the laws, starter markup, and checks.");
  if (result.mcp.action === "keep" && /by hand/.test(result.mcp.reason)) steps.push("Add the synthetic-precision MCP server to the existing .mcp.json (see sp/AGENTS.md).");
  steps.push("Start the synthetic-precision MCP server in your client, then run check_compliance while building.");
  steps.push("After the build, run inspect_page on the built HTML output, in both modes.");
  return steps;
}

export function formatText(result, dryRun) {
  const out = [];
  out.push("Synthetic Precision init" + (dryRun ? " (dry run: nothing is written)" : ""));
  out.push("Project: " + result.projectRoot);
  out.push("Framework: " + result.framework.name + " (" + result.framework.evidence.join("; ") + ")");
  if (result.framework.note) out.push("Note: " + result.framework.note);
  out.push("daisyUI guide: " + result.framework.guide);
  out.push("Theme: " + result.theme);
  out.push("");
  out.push("Files:");
  for (const f of result.files) out.push("  " + f.action.padEnd(9) + " " + f.path + (f.reason ? "  (" + f.reason + ")" : ""));
  if (!dryRun) out.push("  " + (result.written.includes(result.stateRel) ? "written  " : "unchanged") + " " + result.stateRel);
  for (const n of result.notes) out.push("\nNote: " + n);
  out.push("");
  out.push("Next steps:");
  nextSteps(result).forEach((s, i) => out.push("  " + (i + 1) + ". " + s));
  return out.join("\n");
}

export function toJson(result, dryRun) {
  return {
    ok: !result.files.some((f) => f.action === "refuse"),
    dryRun: Boolean(dryRun),
    version: result.version,
    project: result.projectRoot,
    framework: { id: result.framework.id, name: result.framework.name, evidence: result.framework.evidence, daisyuiGuide: result.framework.guide },
    theme: result.theme,
    themes: SHIPPED_THEMES,
    files: result.files.filter((f) => f.path !== result.stateRel).map((f) => ({ path: f.path, action: f.action, ...(f.reason ? { reason: f.reason } : {}) })).concat([{ path: result.stateRel, action: dryRun ? "state" : result.written.includes(result.stateRel) ? "written" : "unchanged" }]),
    written: dryRun ? [] : result.written,
    rootFiles: result.roots,
    notes: result.notes,
    nextSteps: nextSteps(result),
  };
}
