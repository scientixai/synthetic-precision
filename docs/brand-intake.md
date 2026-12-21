# Brand intake

Brand intake turns a brand source into a complete theme and a brand kit inside a customer's project. The source can be a brand guidelines PDF, an agency deck, an image, a live website, a daisyUI theme, or a DESIGN.md style reference, including one from Refero Styles (https://styles.refero.design/).

Three parties do three different jobs, and the split is the design.

| Party | Does | Never does |
| --- | --- | --- |
| The reader (a model or a person) | Reads the source and writes a BrandBrief: only what the source states, with citations | Chooses a brand value the source does not give |
| The engine | Derives both modes and every role, enforces the contrast matrix, builds the stylesheet, the kitchen sink, and the design brief | Changes a brand value silently, redraws a logo, approves anything |
| A person who owns the brand | Reviews the kitchen sink and every adjustment, supplies missing files, approves | |

Reading a PDF is judgment, so a model does it. Deriving 116 role values that all pass contrast in two modes is repetition, so the engine does it, the same way every time.

## DESIGN.md sources

A DESIGN.md is a Markdown style reference. A Refero Styles DESIGN.md has a title and a one-line aesthetic summary, a `**Theme:**` line naming the mode it describes, an aesthetic paragraph, token sections for colors (with a role for each color), typography and a type scale, spacing and shapes, then components, do's and don'ts, surfaces, elevation, imagery, layout, and an agent prompt guide.

The reader maps it into a BrandBrief field by field. The full table is in `skills/brand-intake/SKILL.md` and is served by `get_brand_intake_guide` as `designMdMapping`. In short: the color roles come from the Role column, the palette keeps the file's own names, typography families map to `sans`, `display`, and `mono`, the type scale maps to `typography.roles`, radii map to selector, field, and box, elevation follows the shadows, and do's, don'ts, component notes, and layout notes become cited rules. The file is recorded as a source with `kind` `design-md`.

A DESIGN.md usually describes one mode. The other mode is derived and reported as a gap for a person to decide. A DESIGN.md that describes another company's product is a style reference, not the person's brand, unless the person says to adopt it.

Synthetic Precision adds what a DESIGN.md does not enforce: both modes with the contrast matrix, semantic role mapping, the component catalog and composition rules, the checks, and a derivation report of every adjustment and gap.

A worked example, with a fictional brand in the Refero Styles section layout, is `examples/design-md/example-atelier.DESIGN.md` and its brief `examples/briefs/example-atelier.brief.json`. DESIGN.md files are user-supplied input. Synthetic Precision ships no third-party style and mirrors no style catalog.

The project's root `DESIGN.md` that `build_brand_kit` writes is different: it is the index of the brands built in that project.

## The pipeline

```text
source  ->  BrandBrief  ->  ThemeManifest + report  ->  brand kit in the project
(reader)    (reader)        (derive_theme)              (build_brand_kit)
```

1. **Brief.** `brand-brief.schema.json` defines it. Required: `id`, `name`, `colors.primary`. Everything else is optional and should be absent when the source is silent.
2. **Derivation.** `lib/derive_theme.mjs` produces a manifest that satisfies `themes/theme.schema.json` and every pair in `themes/contrast-matrix.json`, in both modes. It is pure and deterministic.
3. **Kit.** `lib/brand_kit.mjs` writes the folder below and refreshes `DESIGN.md` at the project root.

```text
<project>/
  DESIGN.md                       index of every brand in the project
  sp/themes/<id>/
    design.md                     agent-facing brief, source front matter, status draft
    theme.json                    the manifest: the single source for this theme
    theme.css                     generated from the manifest
    synthetic-precision-engine.css  components, no theme
    kitchen-sink.html             every component in this brand, both modes
    brand-brief.json              what was extracted
    derivation-report.json        every role and every adjustment
    assets/logos/  assets/fonts/  files the brief pointed at
```

A project with a corporate brand and two product brands has three folders and one index. The components and their markup are identical under all three; only `data-theme` changes.

## How derivation treats the brand's values

A brand value is used verbatim wherever it passes. In the manifest those roles reference the raw palette by name (`{raw.royal-blue}`), so it is visible which roles are the brand's own.

When a value cannot pass a pair in the contrast matrix, the engine moves its lightness, keeps its hue, and records the move: the original value, the value used, the measured ratio, and the reason. A yellow primary on a white page is the usual case: as a button fill it needs 3:1 against the page, and as link text it needs 4.5:1.

When a page tone is a mid tone that no text color can serve, the surfaces move away from the text, never the reverse, and each moved surface is recorded.

When the source is silent, a neutral default stands in and is recorded as a gap: no secondary color, no dark mode, no radius, no layout numbers, no type scale, no logo files, no licensed font files, no source hash. Layout defaults are a generic rem-based scale (container 1152, wide container 1280, measure 672, gutter 16, section 64, base 4), taken from no customer theme; a brief states its own under `spacing`.

Adjustments and gaps appear in three places so they cannot be missed: `derivation-report.json`, the "What needs a human decision" section of `design.md`, and the first section of the kitchen sink.

## The kitchen sink

`kitchen-sink.html` is one self-contained file. It opens with what needs a human decision, then the source palette beside the derived roles for light and dark, type, shape, logo, and voice, then every catalog component by category.

Component markup comes from `kitchen-sink/components/<slug>.html`, one fragment per catalog entry, written under `kitchen-sink/AUTHORING.md`: tokens only, no inline style, no color literal, no external request. `npm run check:kitchen-sink` enforces the contract and fails when a catalog entry has no fragment, so the page cannot fall behind the catalog.

Add `?mode=light` or `?mode=dark` to the URL to open in that mode.

## Two stylesheets, no build

`npm run build:engine` produces `dist/synthetic-precision-engine.css`: Tailwind and daisyUI components with no theme. `lib/theme_css.mjs` turns one manifest into one `theme.css`. A customer project links both and writes `data-theme` and `data-mode`. It needs no Tailwind install.

The prebuilt engine stylesheet contains the utilities this repository's own sources use. A project that needs other utilities runs Tailwind itself and imports `theme.css`.

## Surfaces

**MCP** (`mcp/server.mjs`): `get_brand_intake_guide`, `extract_css_signals`, `import_daisyui_theme`, `derive_theme`, `build_brand_kit`, and, for building with a theme, `get_component`, `list_page_blueprints`, `get_page_blueprint`, `inspect_page`.

**Command line** (`bin/sp.mjs`):

```sh
node bin/sp.mjs kit examples/briefs/example-biotech.brief.json --project /path/to/project
node bin/sp.mjs derive brief.json
node bin/sp.mjs signals https://example.com
node bin/sp.mjs import-daisyui node_modules/daisyui/theme/light.css node_modules/daisyui/theme/dark.css
```

The `import-daisyui` output feeds `derive` and `kit` directly. `docs/daisyui-themes.md` covers the daisyUI path and what a sweep of every stock theme found.

**Skill** (`skills/brand-intake/SKILL.md`): the reader's procedure.

## Two tools reach outside the process

`extract_css_signals` with a `url` fetches that page, the stylesheets it links, and the stylesheets those pull in with `@import` (twelve sheets in all): http and https only; no loopback, private, link-local, or reserved address in any IPv4 or IPv6 spelling; no host name that resolves to one; every redirect hop checked before it is requested; at most 12 stylesheets, 3 MB and 10 seconds each. Nothing fetched is executed or stored. One gap remains: the address is checked and then fetched in two steps, so a DNS answer that changes in between is not caught.

`build_brand_kit` writes files under the `projectRoot` the caller names. It refuses a destination outside the project (symlinks resolved), refuses the project root itself, and copies or hashes only files inside `sourceDir`. It refuses to rebuild over a kit whose `design.md` records an approval unless `overwriteApproved` is set, so a person's approval is never silently replaced by a draft. It never overwrites a root `DESIGN.md` it did not write. The caller chooses `projectRoot`; there is no allowlist.

Every other tool is side-effect free.

## Framework defaults are not the brand

Most sites ship a CSS framework, and its stock palette is not the brand. `extract_css_signals` detects the framework from independent signals (custom-property prefix, banner comment, stylesheet URL, signature selectors) and reports it under `signals.frameworks`. Every color, radius, shadow, and font then carries an origin: `framework-default` for a stock value, `framework-overridden` for a framework token the site gave a new value (the strongest brand evidence there is), and `site` for the rest. Nothing is dropped. Defaults rank last, are listed under `candidates.excludedAsFrameworkDefault`, and are never offered as primary, secondary, or accent; one may still fill a status role, labeled. Dark-scoped rules that hold only stock values are reported as no dark-mode evidence.

The stock values live in `lib/framework_fingerprints.gen.mjs`, generated by `npm run generate:framework-fingerprints` from each framework's published package at a version and sha512 pinned in the script. Tailwind and daisyUI at the repo's own versions are read from `node_modules`; the rest are fetched from the npm registry, verified, and read as text.

## Known limits

- One sans family per theme. A display face is recorded in the brief, applied by `theme.css` through `--font-display`, and shown in the kitchen sink, but the manifest schema does not carry it (research item R-009).
- PDF and image reading is the reader's job. The engine has no PDF parser and should not grow one: it would add a dependency to a zero-dependency runtime and do the task worse than a model that can see the page.
- `inspect_page` is static. It cannot see rendered contrast of composed elements, focus order, or layout.
- Page blueprints are nine outlines, not a library.
- Logos are placed, never interpreted. Clear space, minimum size, and misuse rules reach `design.md` only as the prose rules the reader recorded.
- A kitchen sink never draws a modal or drawer in its open state, because daisyUI locks page scroll on the root while one is open. Open modals are drawn with a page-local static wrapper; the same lock applies in any page that ships one open.
- Bulma 1 states its palette as HSL components, so its stock colors are thinly covered. Tailwind utilities reference colors through `var()`, so their use counts read as zero and ranking among them is weak.
- A light primary fill is still moved to reach 3:1 against the page even when a dark stroke would carry the contrast. Keeping the fill needs a change to the contrast matrix and a stroke the engine actually draws; it is an open decision.
