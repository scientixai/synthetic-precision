/* ============================================================
   Synthetic Precision brand kit: brief in, a folder out.

   assembleKit derives the theme and builds every file in memory.
   writeKit puts them in a customer project together with the
   logo and font files the brief points at, and refreshes the
   project's root DESIGN.md index so a project that holds several
   brands (a corporate brand and its product brands) lists them
   all.

   Layout written, per brand:
     <outDir>/
       design.md                      agent-facing brief with provenance
       theme.json                     ThemeManifest, the source of truth
       theme.css                      generated from the manifest
       synthetic-precision-engine.css components, no theme
       kitchen-sink.html              every component in this brand
       brand-brief.json               what was extracted from the source
       derivation-report.json         every role and every adjustment
       assets/logos/, assets/fonts/   files the brief supplied

   Node builtins only. The only module in lib/ that touches disk.
   ============================================================ */

import { readFileSync, writeFileSync, mkdirSync, existsSync, copyFileSync, readdirSync, statSync, lstatSync, realpathSync } from "node:fs";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { dirname, join, basename, resolve, relative, isAbsolute, extname, sep } from "node:path";
import { deriveTheme } from "./derive_theme.mjs";
import { buildThemeCss } from "./theme_css.mjs";
import { buildKitchenSink } from "./kitchen_sink.mjs";
import { buildDesignMd, buildDesignIndex } from "./design_md.mjs";

export const ENGINE_ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const ENGINE_CSS = "dist/synthetic-precision-engine.css";
const LOGO_EXT = new Set([".svg", ".png", ".jpg", ".jpeg", ".webp", ".ico"]);
const FONT_EXT = new Set([".woff2"]);

/* True when `child` is `parent` or inside it, after resolving symlinks on
   the part of each path that exists. A sibling named "..foo", another
   drive, and a symlink that leaves the tree are all handled. */
const realish = (p) => {
  let cur = resolve(p);
  const tail = [];
  while (!existsSync(cur)) { const up = dirname(cur); if (up === cur) break; tail.unshift(basename(cur)); cur = up; }
  return join(realpathSync(cur), ...tail);
};
export const isInside = (parent, child) => {
  const rel = relative(realish(parent), realish(child));
  return rel === "" || (!isAbsolute(rel) && rel !== ".." && !rel.startsWith(`..${sep}`));
};

/* Why a path may not be written, or null when it may. Every write goes
   through this, because checking the kit folder alone says nothing about
   a link placed inside it. A destination must stay inside `root` with
   links resolved, and must not itself be a link (a dangling one included)
   or anything other than a regular file. */
const writeRefusal = (root, abs) => {
  let st = null;
  try { st = lstatSync(abs); } catch { /* nothing there yet */ }
  if (st?.isSymbolicLink()) return "it is a link";
  if (!isInside(root, abs)) return `it resolves outside ${root}`;
  if (st && !st.isFile()) return "it is not a regular file";
  return null;
};

const readJson = (root, rel) => JSON.parse(readFileSync(join(root, rel), "utf8"));
const sha256 = (buf) => `sha256:${createHash("sha256").update(buf).digest("hex")}`;

export function loadEngine(root = ENGINE_ROOT) {
  const cssPath = join(root, ENGINE_CSS);
  if (!existsSync(cssPath)) {
    throw new Error(`The engine stylesheet ${ENGINE_CSS} has not been built. Run "npm run build:engine" in the Synthetic Precision checkout, then retry.`);
  }
  const catalog = readJson(root, "catalog.json");
  const dir = join(root, "kitchen-sink/components");
  const fragments = Object.fromEntries(readdirSync(dir).filter((f) => f.endsWith(".html")).sort().map((f) => [f.replace(/\.html$/, ""), readFileSync(join(dir, f), "utf8")]));
  return {
    catalog,
    fragments,
    engineCss: readFileSync(cssPath, "utf8"),
    versions: { engine: catalog.engineVersion, catalog: catalog.catalogVersion, daisyui: catalog.daisyuiVersion },
  };
}

/* Resolve the local files a brief points at and rewrite the brief to the
   paths they will have inside the kit. Missing or disallowed files become
   notes, never errors: the kit still builds and says what it lacks. */
function localizeAssets(brief, sourceDir) {
  const out = structuredClone(brief);
  const copies = [];
  const notes = [];
  const used = new Set();
  const place = (src, kind, allowed) => {
    if (typeof src !== "string" || /^https?:/i.test(src) || src.startsWith("data:")) {
      notes.push(`${kind} "${String(src).slice(0, 80)}" is not a local file; remote assets are never linked. Download it and point the brief at the file.`);
      return null;
    }
    const abs = isAbsolute(src) ? src : resolve(sourceDir, src);
    if (!isInside(sourceDir, abs)) { notes.push(`${kind} "${src}" is outside the source folder; only files inside it are copied. Put the file in the project and point the brief at it.`); return null; }
    if (!allowed.has(extname(abs).toLowerCase())) { notes.push(`${kind} "${src}" has an unsupported type; expected ${[...allowed].join(", ")}.`); return null; }
    if (!existsSync(abs) || !statSync(abs).isFile()) { notes.push(`${kind} "${src}" was not found at ${abs}.`); return null; }
    let name = basename(abs);
    while (used.has(`${kind}/${name}`)) name = `x-${name}`;
    used.add(`${kind}/${name}`);
    const rel = `assets/${kind === "logo" ? "logos" : "fonts"}/${name}`;
    copies.push({ from: abs, to: rel });
    return rel;
  };

  if (out.logo?.files) {
    out.logo.files = out.logo.files.map((f) => {
      const entry = typeof f === "string" ? { path: f } : { ...f };
      const rel = place(entry.path, "logo", LOGO_EXT);
      return rel ? { ...entry, path: rel } : null;
    }).filter(Boolean);
  }
  if (out.logo?.favicon) {
    const rel = place(out.logo.favicon, "logo", LOGO_EXT);
    if (rel) out.logo.favicon = rel; else delete out.logo.favicon;
  }
  if (out.typography?.fontFiles) {
    out.typography.fontFiles = out.typography.fontFiles.map((f) => {
      const entry = typeof f === "string" ? { path: f } : { ...f };
      const rel = place(entry.path, "font", FONT_EXT);
      return rel ? { ...entry, path: rel } : null;
    }).filter(Boolean);
  }
  for (const s of out.sources ?? []) {
    if (typeof s.path !== "string") {
      if (s.sha256) notes.push(`The hash for source "${s.title ?? s.id ?? "source"}" was supplied in the brief, not computed from a file, so it is unverified.`);
      continue;
    }
    const abs = isAbsolute(s.path) ? s.path : resolve(sourceDir, s.path);
    if (!isInside(sourceDir, abs)) { delete s.sha256; notes.push(`Source "${s.title ?? s.path}" is outside the source folder, so it was not read and its hash is not recorded.`); }
    else if (existsSync(abs) && statSync(abs).isFile()) s.sha256 = sha256(readFileSync(abs));
    else { delete s.sha256; notes.push(`Source "${s.title ?? s.path}" was not found on disk, so its hash is not recorded.`); }
  }
  for (const s of out.sources ?? []) delete s.path; /* a source file is cited by hash, never copied */
  return { brief: out, copies, notes };
}

/* brief -> every kit file in memory. Never writes.
   options: { engine, engineRoot, sourceDir, generatedAt, actor, extractionModel, linkEngine } */
export function assembleKit(brief, options = {}) {
  const pre = deriveTheme(brief);
  if (!pre.valid) return { valid: false, findings: pre.findings };
  const local = localizeAssets(brief, options.sourceDir ?? process.cwd());
  const derived = deriveTheme(local.brief);
  if (!derived.valid) return { valid: false, findings: derived.findings };
  /* The caller supplies the engine's compiled schema validator (it lives
     beside the protocol server); a manifest that fails it is never written. */
  if (options.validateManifest) {
    const problems = options.validateManifest(derived.manifest);
    if (problems.length) return { valid: false, findings: problems };
  }
  const engine = options.engine ?? loadEngine(options.engineRoot);
  const { manifest, report } = derived;

  for (const note of local.notes) report.gaps.push({ field: "assets", note });
  for (const s of local.brief.sources ?? []) {
    if (s.sha256 || s.contentSha256) continue;
    const isUrl = s.kind === "website" || (typeof s.uri === "string" && /^https?:/i.test(s.uri));
    report.gaps.push({
      field: `sources.${s.id ?? s.title ?? "source"}`,
      note: isUrl
        ? "No content hash was recorded when this URL was read, so a later reader cannot tell whether the site has changed since. Read it with extract_css_signals and copy contentSha256 and retrievedAt from its source.citation into the brief."
        : "No file hash recorded for this source, so the design brief cannot prove which document it was derived from.",
    });
  }
  report.summary.gaps = report.gaps.length;
  report.humanReview = [
    ...report.adjustments.map((d) => `${d.mode} ${d.ns === "d" ? "daisyUI" : "semantic"} role ${d.role}: ${d.adjustedFrom} became ${d.value}. ${d.reason}`),
    ...report.gaps.map((g) => `${g.field}: ${g.note}`),
  ];

  const fontFaces = (local.brief.typography?.fontFiles ?? []).filter((f) => f.family || f.weight || f.style).length
    ? local.brief.typography.fontFiles.map((f) => ({ family: f.family ?? manifest.typography.sans, path: f.path, weight: f.weight ?? 400, style: f.style ?? "normal" }))
    : undefined;
  const themeCss = buildThemeCss(manifest, { fontFaces, display: local.brief.typography?.display });
  const page = buildKitchenSink({
    manifest, brief: local.brief, report, catalog: engine.catalog, fragments: engine.fragments,
    engineCss: options.linkEngine ? undefined : engine.engineCss, engineHref: "synthetic-precision-engine.css",
    themeCss, versions: engine.versions,
  });
  const designMd = buildDesignMd({ brief: local.brief, manifest, report, generatedAt: options.generatedAt, versions: engine.versions, actor: options.actor, extractionModel: options.extractionModel });

  return {
    valid: true,
    findings: [],
    themeId: manifest.name,
    brandName: local.brief.name,
    manifest,
    report,
    copies: local.copies,
    kitchenSink: { componentCount: page.componentCount, missing: page.missing },
    files: {
      "design.md": designMd,
      "theme.json": JSON.stringify(manifest, null, 2) + "\n",
      "theme.css": themeCss,
      "synthetic-precision-engine.css": engine.engineCss,
      "kitchen-sink.html": page.html,
      "brand-brief.json": JSON.stringify(local.brief, null, 2) + "\n",
      "derivation-report.json": JSON.stringify(report, null, 2) + "\n",
    },
  };
}

const INDEX_MARK = "<!-- synthetic-precision:design-index -->";

/* Scan a themes directory for kits and rebuild the root index. */
export function refreshDesignIndex(projectRoot, themesDir, generatedAt) {
  const absThemes = resolve(projectRoot, themesDir);
  if (!existsSync(absThemes)) return null;
  const themes = [];
  for (const d of readdirSync(absThemes).sort()) {
    const manifestPath = join(absThemes, d, "theme.json");
    if (!existsSync(manifestPath)) continue;
    let name = d;
    let status = "draft";
    try { name = JSON.parse(readFileSync(join(absThemes, d, "brand-brief.json"), "utf8")).name ?? d; } catch { /* kit without a brief: fall back to the folder name */ }
    try { status = /^status:\s*(\w+)/m.exec(readFileSync(join(absThemes, d, "design.md"), "utf8"))?.[1] ?? status; } catch { /* no design.md yet */ }
    let id;
    try { id = JSON.parse(readFileSync(manifestPath, "utf8")).name; } catch { continue; /* not a readable manifest: not a kit */ }
    if (typeof id !== "string" || !/^[a-z][a-z0-9-]*$/.test(id)) continue;
    themes.push({ id, name, dir: relative(projectRoot, join(absThemes, d)).split("\\").join("/"), status });
  }
  if (!themes.length) return null;
  return buildDesignIndex(themes, generatedAt);
}

/* Write an assembled kit into a project.
   options: { projectRoot, themesDir, outDir, writeIndex, overwriteApproved }
   Refusals, each before anything is written:
     - a destination outside the project (symlinks resolved)
     - the project root itself as the destination
     - a kit folder whose design.md records an approval, unless
       overwriteApproved is true: a rebuild would replace a person's
       approval with a draft
     - any single file destination that resolves outside the kit folder
       or is a link. The whole set is checked first, so a refused kit
       replaces none of the files already there
   A root DESIGN.md that this tool did not write is never overwritten. */
export function writeKit(kit, options = {}) {
  if (!kit.valid) throw new Error("Cannot write an invalid kit; fix the brief findings first.");
  const projectRoot = resolve(options.projectRoot ?? process.cwd());
  const themesDir = options.themesDir ?? "sp/themes";
  const outDir = resolve(projectRoot, options.outDir ?? join(themesDir, kit.themeId));
  if (!isInside(projectRoot, outDir)) throw new Error(`Refusing to write outside the project: ${outDir} is not inside ${projectRoot}.`);
  if (realish(outDir) === realish(projectRoot)) throw new Error("Refusing to write a kit into the project root; give it its own folder, for example sp/themes/<id>.");
  if (!isInside(projectRoot, resolve(projectRoot, themesDir))) throw new Error("themesDir must be inside the project.");

  const existing = join(outDir, "design.md");
  if (existsSync(existing) && !options.overwriteApproved) {
    const front = /^---\n([\s\S]*?)\n---/.exec(readFileSync(existing, "utf8"))?.[1] ?? "";
    const approved = /^approval:(?!\s*null\s*$)/m.test(front) || /^status:\s*(current|approved)\s*$/m.test(front);
    if (approved) throw new Error(`${relative(projectRoot, existing)} records an approval. Rebuilding would replace it with a draft. Pass overwriteApproved to proceed, or build into a new folder and compare.`);
  }

  /* Plan every destination and check all of them before the first write. */
  const plan = [
    ...Object.entries(kit.files).map(([rel, content]) => ({ abs: resolve(outDir, rel), content })),
    ...kit.copies.map((c) => ({ abs: resolve(outDir, c.to), from: c.from })),
  ];
  const refused = plan.map((w) => ({ w, why: writeRefusal(outDir, w.abs) })).filter((r) => r.why);
  if (refused.length) {
    throw new Error(`Refusing to write the kit; nothing was written. ${refused.map((r) => `${relative(projectRoot, r.w.abs)}: ${r.why}`).join("; ")}.`);
  }

  const written = [];
  for (const w of plan) {
    mkdirSync(dirname(w.abs), { recursive: true });
    /* Checked again at the moment of writing: creating one folder can
       change what a later path resolves to. */
    const why = writeRefusal(outDir, w.abs);
    if (why) throw new Error(`Stopped writing the kit at ${relative(projectRoot, w.abs)}: ${why}. Files written before it: ${written.join(", ") || "none"}.`);
    if (w.from) copyFileSync(w.from, w.abs); else writeFileSync(w.abs, w.content);
    written.push(relative(projectRoot, w.abs));
  }

  let index = null;
  if (options.writeIndex !== false) {
    const indexPath = join(projectRoot, "DESIGN.md");
    const ours = !existsSync(indexPath) || readFileSync(indexPath, "utf8").includes(INDEX_MARK);
    /* The index always lists the project's themes folder. A kit written
       elsewhere with outDir is not in it, and the result says so. */
    const body = refreshDesignIndex(projectRoot, themesDir, options.generatedAt);
    const listed = isInside(resolve(projectRoot, themesDir), outDir);
    const indexRefusal = writeRefusal(projectRoot, indexPath);
    if (body && indexRefusal) {
      index = { path: "DESIGN.md", written: false, note: `The root DESIGN.md was left untouched because ${indexRefusal}.` };
    } else if (body && ours) {
      writeFileSync(indexPath, `${INDEX_MARK}\n${body}`);
      index = { path: "DESIGN.md", written: true };
    } else if (body) {
      index = { path: "DESIGN.md", written: false, note: "A DESIGN.md already exists that this tool did not write; it was left untouched. Link the theme's design.md from it by hand." };
    }
    if (!listed) index = { ...(index ?? { path: "DESIGN.md", written: false }), note: `This kit is outside ${themesDir}/, so the root DESIGN.md does not list it.` };
  }
  return { outDir: relative(projectRoot, outDir) || ".", projectRoot, written, index };
}
