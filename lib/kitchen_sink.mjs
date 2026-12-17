/* ============================================================
   Synthetic Precision kitchen sink: one page that shows a whole
   brand. Foundations first (the brand's own palette, both modes
   side by side, type, shape, logo, voice, and every decision the
   derivation made), then every catalog component rendered under
   the theme.

   The page is a pure function of its inputs. Component markup
   comes from kitchen-sink/components/<slug>.html, authored once
   under kitchen-sink/AUTHORING.md (tokens only, no inline style,
   no color literal), so the same fragments render any theme.

   Zero dependencies. No file or network access: the caller
   passes the fragments, catalog, and stylesheets in.
   ============================================================ */

import { resolveMode } from "./theme_css.mjs";
import { contrastRatio, roundRatio, isHex6 } from "./color.mjs";

export const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/* daisyUI's own documentation categories, plus the engine's recipes. */
export const CATEGORIES = [
  { id: "actions", title: "Actions", slugs: ["button", "dropdown", "fab", "modal", "swap"] },
  { id: "data-display", title: "Data display", slugs: ["collapse", "avatar", "aura", "badge", "card", "carousel", "chat", "countdown", "diff", "hover3d", "hovergallery", "kbd", "list", "stat", "status", "table", "textrotate", "timeline"] },
  { id: "navigation", title: "Navigation", slugs: ["breadcrumbs", "dock", "link", "megamenu", "menu", "navbar", "steps", "tab"] },
  { id: "feedback", title: "Feedback", slugs: ["alert", "loading", "progress", "radialprogress", "skeleton", "toast", "tooltip"] },
  { id: "data-input", title: "Data input", slugs: ["calendar", "checkbox", "fieldset", "fileinput", "filter", "label", "radio", "range", "rating", "select", "input", "textarea", "toggle", "validator", "otp"] },
  { id: "layout", title: "Layout", slugs: ["divider", "drawer", "footer", "hero", "indicator", "join", "mask", "stack"] },
  { id: "mockup", title: "Mockup", slugs: ["mockup"] },
  { id: "recipes", title: "Recipes", slugs: ["application-header", "compact-action-row", "empty-state", "filter-control", "labeled-field", "metadata-pair", "review-layout", "side-panel", "status-with-label", "table-shell", "wizard-frame"] },
];

/* Fragments that are not catalog entries (upstream utilities worth showing). */
export const EXTRA_SLUGS = { join: { name: "Join", description: "Groups adjacent items into one control, including pagination built from joined buttons." } };

/* Catalog descriptions open with what the component is and continue with
   audit notes; the page shows the first sentence only. */
const firstSentence = (text) => { const t = String(text ?? "").trim(); const m = /^(.*?[.!?])(\s|$)/.exec(t); return m ? m[1] : t; };

export const slugOfEntry = (entry) => {
  const example = entry.examples?.light?.[0] ?? "";
  const m = /^fixtures\/([^/]+)\//.exec(example);
  return m ? m[1] : entry.name.replace(/([a-z0-9])([A-Z])/g, "$1-$2").toLowerCase();
};

const DAISY_PAIRS = [
  ["base-100", "base-content"], ["base-200", "base-content"], ["base-300", "base-content"],
  ["primary", "primary-content"], ["secondary", "secondary-content"], ["accent", "accent-content"], ["neutral", "neutral-content"],
  ["info", "info-content"], ["success", "success-content"], ["warning", "warning-content"], ["error", "error-content"],
];

const TEXT_ROLES = ["text-strong", "text-primary", "text-body", "text-muted", "text-accent", "text-secondary"];
const SURFACE_ROLES = ["surface-container-lowest", "surface-container-low", "surface-container", "surface-container-high", "surface-container-highest"];

/* Page stylesheet: layout for the specimen itself. Tokens only. The
   brand's source palette is shown through the private --_sp-raw-* variables
   the theme stylesheet declares, so no color literal appears here. */
function pageCss(manifest) {
  const roles = Object.entries(manifest.typography.roles);
  const type = roles.map(([role, t]) => `.ks-type-${role} { font-family: var(${/display|headline/.test(role) ? "--font-display" : "--font-sans"}); font-size: var(--${role}); font-weight: ${t.weight ?? 400}; line-height: ${t.lineHeight ?? 1.4};${t.tracking ? ` letter-spacing: ${t.tracking};` : ""}${t.transform ? ` text-transform: ${t.transform};` : ""} }`).join("\n");
  const raw = Object.entries(manifest.raw).filter(([, v]) => isHex6(v)).map(([name, v]) => `.ks-raw-${name} { background-color: var(--_sp-raw-${name}); }`).join("\n");
  const sem = [...TEXT_ROLES].map((r) => `.ks-ink-${r} { color: var(--${r}); }`).join("\n");
  const surf = SURFACE_ROLES.map((r) => `.ks-surf-${r} { background-color: var(--${r}); color: var(--on-surface); }`).join("\n");
  return `/* kitchen sink page styles (tokens only) */
.ks-page { background-color: var(--color-base-100); color: var(--color-base-content); min-height: 100vh; }
.ks-wrap { max-width: var(--container-wide, 1280px); margin-inline: auto; padding-inline: var(--gutter, 16px); }
.ks-section { padding-block: 3rem; border-top: var(--border) solid var(--border-color); scroll-margin-top: 5rem; }
.ks-component { padding-block: 2rem; border-top: var(--border) solid var(--border-faint); scroll-margin-top: 5rem; }
.ks-h1 { font-family: var(--font-display); font-size: clamp(2rem, 5vw, 3.5rem); font-weight: 700; line-height: 1.05; letter-spacing: -0.02em; color: var(--text-strong); }
.ks-h2 { font-family: var(--font-display); font-size: 1.75rem; font-weight: 700; line-height: 1.2; color: var(--text-strong); }
.ks-h3 { font-family: var(--font-display); font-size: 1.25rem; font-weight: 600; line-height: 1.3; color: var(--text-strong); }
.ks-lead { font-size: 1.125rem; line-height: 1.6; color: var(--text-body); max-width: var(--measure, 672px); }
.ks-caption { font-size: 0.75rem; font-weight: 600; letter-spacing: 0.06em; text-transform: uppercase; color: var(--text-muted); margin-bottom: 0.5rem; }
.ks-note { font-size: 0.875rem; color: var(--text-muted); }
.ks-mono { font-family: var(--font-mono); font-size: 0.75rem; }
.ks-stage { position: relative; contain: layout paint; min-height: 18rem; overflow: hidden; border: var(--border) dashed var(--border-color); border-radius: var(--radius-box); }
/* A modal drawn open without daisyUI's open state: an open .modal locks page scroll on the root by design, which would freeze this whole page. */
.ks-modal-static { position: absolute; inset: 0; display: grid; place-items: center; overflow: clip; background-color: color-mix(in oklab, var(--color-neutral) 40%, transparent); }
.ks-modal-static > .modal-box { opacity: 1; translate: 0; scale: 1; }
.ks-modal-static.modal-top, .ks-modal-static.modal-start { place-items: start; }
.ks-modal-static.modal-bottom, .ks-modal-static.modal-end { place-items: end; }
.ks-modal-static.modal-start > .modal-box, .ks-modal-static.modal-end > .modal-box { height: 100%; }
.ks-grid { display: grid; gap: 1rem; grid-template-columns: repeat(auto-fill, minmax(11rem, 1fr)); }
.ks-modes { display: grid; gap: 1.5rem; grid-template-columns: repeat(auto-fit, minmax(20rem, 1fr)); }
.ks-mode { background-color: var(--color-base-100); color: var(--color-base-content); border: var(--border) solid var(--border-color); border-radius: var(--radius-box); padding: 1.5rem; }
.ks-swatch { border-radius: var(--radius-box); border: var(--border) solid var(--border-subtle); padding: 0.75rem; min-height: 5.5rem; display: flex; flex-direction: column; justify-content: space-between; }
.ks-chip { height: 4rem; border-radius: var(--radius-box); border: var(--border) solid var(--border-subtle); }
.ks-radius-selector { border-radius: var(--radius-selector); }
.ks-radius-field { border-radius: var(--radius-field); }
.ks-radius-box { border-radius: var(--radius-box); }
.ks-shape { width: 6rem; height: 4rem; background-color: var(--color-base-200); border: var(--border) solid var(--outline); }
.ks-logo { max-height: 4rem; max-width: 16rem; }
.ks-top { position: sticky; top: 0; z-index: 40; background-color: var(--color-base-100); border-bottom: var(--border) solid var(--border-color); }
.ks-sw-base-100 { background-color: var(--color-base-100); color: var(--color-base-content); }
.ks-sw-base-200 { background-color: var(--color-base-200); color: var(--color-base-content); }
.ks-sw-base-300 { background-color: var(--color-base-300); color: var(--color-base-content); }
${["primary", "secondary", "accent", "neutral", "info", "success", "warning", "error"].map((r) => `.ks-sw-${r} { background-color: var(--color-${r}); color: var(--color-${r}-content); }`).join("\n")}
${sem}
${surf}
${type}
/* the brand's source palette */
${raw}
`;
}

const swatch = (cls, label, value, extra = "") => `<div class="ks-swatch ${cls}"><span class="ks-mono">${esc(label)}</span><span class="ks-mono">${esc(value)}${extra}</span></div>`;

function modePanel(manifest, mode) {
  const r = resolveMode(manifest, mode);
  const pairs = DAISY_PAIRS.map(([fill, content]) => {
    const ratio = isHex6(r.daisyui[fill]) && isHex6(r.daisyui[content]) ? ` · ${roundRatio(contrastRatio(r.daisyui[content], r.daisyui[fill]))}:1` : "";
    return swatch(`ks-sw-${fill}`, fill, r.daisyui[fill], ratio);
  }).join("\n");
  const surfaces = SURFACE_ROLES.map((role) => swatch(`ks-surf-${role}`, role.replace("surface-container", "container"), r.semantic[role])).join("\n");
  const inks = TEXT_ROLES.map((role) => `<p class="ks-ink-${role}"><span class="ks-mono">${role} ${esc(r.semantic[role])}</span> The quick brown fox jumps over the lazy dog.</p>`).join("\n");
  return `<div class="ks-mode" data-mode="${mode}">
<p class="ks-caption">${mode} mode</p>
<div class="ks-grid">
${pairs}
</div>
<p class="ks-caption mt-6">Surfaces</p>
<div class="ks-grid">
${surfaces}
</div>
<p class="ks-caption mt-6">Text roles</p>
<div class="space-y-1">
${inks}
</div>
</div>`;
}

function reviewPanel(report) {
  if (!report) return "";
  const adjustments = report.adjustments ?? [];
  const gaps = report.gaps ?? [];
  if (!adjustments.length && !gaps.length) {
    return `<div role="status" class="alert alert-success alert-soft"><span>Every value on this page came from the brand source or was derived without changing a brand value.</span></div>`;
  }
  const adj = adjustments.map((d) => `<tr><td>${esc(d.mode)}</td><td class="ks-mono">${esc(d.role)}</td><td class="ks-mono">${esc(d.adjustedFrom)}</td><td class="ks-mono">${esc(d.value)}</td><td>${esc(d.reason)}</td></tr>`).join("\n");
  const gap = gaps.map((g) => `<li><span class="ks-mono">${esc(g.field)}</span> ${esc(g.note)}</li>`).join("\n");
  return `<div role="alert" class="alert alert-warning alert-soft"><span>${adjustments.length} brand value${adjustments.length === 1 ? " was" : "s were"} adjusted to meet contrast and ${gaps.length} detail${gaps.length === 1 ? " was" : "s were"} not in the source. A person who owns the brand decides whether each one stands.</span></div>
${adjustments.length ? `<p class="ks-caption mt-6">Adjusted for contrast</p>
<div class="overflow-x-auto"><table class="table table-sm">
<thead><tr><th scope="col">Mode</th><th scope="col">Role</th><th scope="col">Source value</th><th scope="col">Used value</th><th scope="col">Why</th></tr></thead>
<tbody>
${adj}
</tbody></table></div>` : ""}
${gaps.length ? `<p class="ks-caption mt-6">Not in the source</p>
<ul class="list-disc ps-6 space-y-1">
${gap}
</ul>` : ""}`;
}

function foundations({ manifest, brief, report }) {
  const brand = brief?.name ?? manifest.name;
  const rawEntries = Object.entries(manifest.raw).filter(([, v]) => isHex6(v));
  const rawSwatches = rawEntries.map(([name, v]) => `<div><div class="ks-chip ks-raw-${name}"></div><p class="ks-mono mt-1">${esc(name)}<br>${esc(v)}</p></div>`).join("\n");
  const typeRoles = Object.entries(manifest.typography.roles).map(([role, t]) => `<div><p class="ks-caption">${esc(role)} · ${esc(t.size)}${t.weight ? ` · ${t.weight}` : ""}</p><p class="ks-type-${role}">${esc(/display|headline/.test(role) ? `${brand} makes the complex clear` : /label/.test(role) ? "Section label" : `${brand} writes in plain, direct sentences that respect the reader's time.`)}</p></div>`).join("\n");
  const logos = (brief?.logo?.files ?? []).filter((f) => f.path && !/^https?:/i.test(f.path));
  const logoBlock = logos.length
    ? `<div class="ks-modes">${["light", "dark"].map((mode) => `<div class="ks-mode" data-mode="${mode}"><p class="ks-caption">On ${mode}</p><div class="flex flex-wrap items-center gap-6">${logos.filter((f) => !f.variant || f.variant === "any" || f.variant === mode || f.variant === "mark").map((f) => `<img class="ks-logo" src="${esc(f.path)}" alt="${esc(f.alt ?? `${brand} logo`)}">`).join("")}</div></div>`).join("\n")}</div>`
    : `<p class="ks-note">No logo files were supplied with the brand source. Add the approved files to assets/logos/ and rebuild; the engine never redraws a logo.</p>`;
  const voice = brief?.voice;
  const rules = brief?.rules ?? [];
  const voiceBlock = voice || rules.length ? `<section class="ks-section" id="voice">
<h2 class="ks-h2">Voice and rules</h2>
${voice?.tone?.length ? `<p class="ks-caption mt-4">Tone</p><div class="flex flex-wrap gap-2">${voice.tone.map((t) => `<span class="badge badge-outline">${esc(t)}</span>`).join("")}</div>` : ""}
${voice?.notes ? `<p class="ks-lead mt-4">${esc(voice.notes)}</p>` : ""}
${voice?.bannedWords?.length ? `<p class="ks-caption mt-6">Never write</p><div class="flex flex-wrap gap-2">${voice.bannedWords.map((t) => `<span class="badge badge-ghost">${esc(t)}</span>`).join("")}</div>` : ""}
${rules.length ? `<p class="ks-caption mt-6">Brand rules</p><ul class="list-disc ps-6 space-y-1">${rules.map((r) => `<li>${esc(r.text)}${r.source ? ` <span class="ks-mono">[${esc(r.source)}]</span>` : ""}</li>`).join("")}</ul>` : ""}
</section>` : "";

  return `<section class="ks-section" id="review">
<h2 class="ks-h2">What needs a human decision</h2>
<div class="mt-4">
${reviewPanel(report)}
</div>
</section>

<section class="ks-section" id="color">
<h2 class="ks-h2">Color</h2>
<p class="ks-lead mt-2">The source palette is shown exactly as supplied. The roles below it are what the engine derived for each mode, with the measured contrast of each fill against its content color.</p>
${rawEntries.length ? `<p class="ks-caption mt-6">Source palette</p>
<div class="ks-grid">
${rawSwatches}
</div>` : ""}
<div class="ks-modes mt-8">
${modePanel(manifest, "light")}
${modePanel(manifest, "dark")}
</div>
</section>

<section class="ks-section" id="typography">
<h2 class="ks-h2">Typography</h2>
<p class="ks-note mt-2">Sans: ${esc(manifest.typography.sans)}${brief?.typography?.display ? ` · Display: ${esc(brief.typography.display)}` : ""}${manifest.typography.mono ? ` · Mono: ${esc(manifest.typography.mono)}` : ""}</p>
<div class="space-y-6 mt-6">
${typeRoles}
</div>
</section>

<section class="ks-section" id="shape">
<h2 class="ks-h2">Shape and elevation</h2>
<div class="flex flex-wrap gap-8 mt-6">
<div><div class="ks-shape ks-radius-selector"></div><p class="ks-mono mt-1">selector ${esc(manifest.radius.selector)}</p></div>
<div><div class="ks-shape ks-radius-field"></div><p class="ks-mono mt-1">field ${esc(manifest.radius.field)}</p></div>
<div><div class="ks-shape ks-radius-box"></div><p class="ks-mono mt-1">box ${esc(manifest.radius.box)}</p></div>
</div>
<p class="ks-note mt-4">Elevation model: ${esc(manifest.elevation.model)} · border ${esc(manifest.elevation.borderWidthPx ?? 1)}px · depth ${esc(manifest.elevation.depth ?? 0)} · motion ${esc(manifest.motion.profile)}</p>
</section>

<section class="ks-section" id="logo">
<h2 class="ks-h2">Logo</h2>
<div class="mt-6">
${logoBlock}
</div>
</section>

${voiceBlock}`;
}

/* inputs:
     manifest    ThemeManifest (required)
     brief       BrandBrief (optional: brand name, logo, voice, rules)
     report      derivation report (optional: the review panel)
     catalog     catalog.json document (required)
     fragments   { slug: html } (required)
     engineCss   engine stylesheet text, inlined; or
     engineHref  path to link instead
     themeCss    theme stylesheet text (required)
     versions    { engine, catalog, daisyui } for the footer
   returns { html, missing } where missing lists catalog entries with no fragment. */
export function buildKitchenSink(input) {
  const { manifest, brief, report, catalog, fragments, engineCss, engineHref, themeCss, versions } = input;
  const brand = brief?.name ?? manifest.name;
  const bySlug = new Map(catalog.components.map((c) => [slugOfEntry(c), c]));
  const missing = [...bySlug.keys()].filter((slug) => !fragments[slug]);
  const placed = new Set();

  const component = (slug) => {
    const entry = bySlug.get(slug) ?? EXTRA_SLUGS[slug];
    const html = fragments[slug];
    if (!entry || !html) return "";
    placed.add(slug);
    const status = entry.supportStatus ? `<span class="badge badge-sm badge-ghost">${esc(entry.supportStatus)}</span>` : "";
    return `<article class="ks-component" id="c-${slug}">
<div class="flex flex-wrap items-baseline gap-3"><h3 class="ks-h3">${esc(entry.name)}</h3>${status}</div>
<p class="ks-note mb-6">${esc(firstSentence(entry.description))}</p>
${html.replace(/\{\{brand\}\}/g, () => esc(brand)).trim()}
</article>`;
  };

  const categories = CATEGORIES.map((cat) => ({ ...cat, body: cat.slugs.map(component).filter(Boolean) })).filter((c) => c.body.length);
  const leftovers = Object.keys(fragments).filter((s) => !placed.has(s) && (bySlug.has(s) || EXTRA_SLUGS[s])).sort();
  if (leftovers.length) categories.push({ id: "more", title: "More", body: leftovers.map(component).filter(Boolean) });

  const nav = [["review", "Review"], ["color", "Color"], ["typography", "Type"], ["shape", "Shape"], ["logo", "Logo"], ...categories.map((c) => [c.id, c.title])]
    .map(([id, title]) => `<li><a href="#${id}">${esc(title)}</a></li>`).join("");
  const count = categories.reduce((n, c) => n + c.body.length, 0);
  const sources = (brief?.sources ?? []).map((s) => `${s.id ? `${s.id}: ` : ""}${s.title ?? s.kind ?? "source"}`).join(" · ");

  const html = `<!doctype html>
<html lang="en" data-theme="${esc(manifest.name)}" data-mode="system">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(brand)} design system</title>
${engineCss !== undefined ? `<style>${engineCss}</style>` : `<link rel="stylesheet" href="${esc(engineHref ?? "synthetic-precision-engine.css")}">`}
<style>
${themeCss}
${pageCss(manifest)}</style>
</head>
<body class="ks-page">
<header class="ks-top">
<div class="ks-wrap navbar min-h-14 px-0">
<div class="navbar-start"><a class="font-bold text-lg" href="#top">${esc(brand)}</a></div>
<div class="navbar-end gap-2">
<div class="join" role="group" aria-label="Display mode">
<button type="button" class="btn btn-sm join-item btn-active" data-ks-mode="system" aria-pressed="true">System</button>
<button type="button" class="btn btn-sm join-item" data-ks-mode="light" aria-pressed="false">Light</button>
<button type="button" class="btn btn-sm join-item" data-ks-mode="dark" aria-pressed="false">Dark</button>
</div>
</div>
</div>
<nav class="ks-wrap overflow-x-auto" aria-label="Sections"><ul class="menu menu-horizontal menu-sm flex-nowrap px-0">${nav}</ul></nav>
</header>

<main class="ks-wrap" id="top">
<section class="py-16">
<p class="ks-caption">Design system · theme ${esc(manifest.name)} v${esc(manifest.themeVersion)}</p>
<h1 class="ks-h1 mt-2">${esc(brand)}</h1>
<p class="ks-lead mt-4">Everything this brand looks like in one page: the palette, both display modes, type, shape, and ${count} components rendered from one theme. Switch modes at the top; nothing here is hand styled.</p>
<div class="flex flex-wrap gap-3 mt-8">
<a class="btn btn-primary" href="#color">See the palette</a>
<a class="btn btn-outline" href="#actions">Browse components</a>
</div>
${sources ? `<p class="ks-note mt-6">Derived from ${esc(sources)}</p>` : ""}
</section>

${foundations({ manifest, brief, report })}

${categories.map((c) => `<section class="ks-section" id="${c.id}">
<h2 class="ks-h2">${esc(c.title)}</h2>
${c.body.join("\n")}
</section>`).join("\n\n")}
</main>

<footer class="ks-wrap py-10">
<p class="ks-note">Generated by Synthetic Precision${versions ? ` · engine ${esc(versions.engine)} · catalog ${esc(versions.catalog)} · daisyUI ${esc(versions.daisyui)}` : ""}. Regenerate from the theme manifest; do not edit this file.</p>
</footer>
<script>
(function () {
  var root = document.documentElement;
  var buttons = document.querySelectorAll("[data-ks-mode]");
  function setMode(mode) {
    root.setAttribute("data-mode", mode);
    buttons.forEach(function (b) {
      var on = b.getAttribute("data-ks-mode") === mode;
      b.classList.toggle("btn-active", on);
      b.setAttribute("aria-pressed", on ? "true" : "false");
    });
  }
  buttons.forEach(function (button) {
    button.addEventListener("click", function () { setMode(button.getAttribute("data-ks-mode")); });
  });
  /* kitchen-sink.html?mode=light opens in that mode, for review links */
  var asked = /[?&]mode=(light|dark|system)(?:&|$)/.exec(window.location.search);
  if (asked) setMode(asked[1]);
})();
</script>
</body>
</html>
`;
  return { html, missing, componentCount: count };
}
