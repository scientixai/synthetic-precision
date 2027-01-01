# Synthetic Precision

> A machine-first brand-expression engine. The engine owns the semantic
> grammar; themes own brand expression. Built-in themes: `default` (daisyUI's
> stock light and dark) and `synthetic-precision`.

Synthetic Precision is a design system built to be consumed by machines first
and humans second. An AI client discovers the engine contract, selects a
theme and mode, inspects an exhaustive component catalog, submits a
composition plan for validation, and renders only what the system has
verified. Humans get the same truth through this compact documentation set:
this file (the engine and the consumer contract), theme authoring
(`docs/platform-agnostic-operation.md`), and the protocol (`mcp/README.md`).

Synthetic Precision is the sole design-system identity. Two themes are built
in: `default`, daisyUI's own stock light and dark pair for anyone with no brand
yet (`docs/default-theme.md`), and `synthetic-precision`, the product's own
brand theme (`docs/synthetic-precision-theme.md`). Any other theme arrives
through brand intake (`docs/brand-intake.md`) and is added the same way: a
manifest in `themes/`, and optionally its companion tokens in
`tokens/<theme id>.css` and hand-written law in `themes/<theme id>.law.json`.
Nothing in the engine requires any particular theme.

## The consumer contract

Consumers link the built CSS and write exactly two attributes on any scope,
usually `<html>`:

```html
<html data-theme="default" data-mode="dark">
<html data-theme="default" data-mode="light">
<html data-theme="default" data-mode="system">
```

`data-theme` names a theme id, never a mode and never a flattened theme-mode
identifier. `data-mode` takes exactly `dark`, `light`, or `system`; an omitted
`data-mode` means `system`, which follows the OS color-scheme preference, so a
page without the attribute must be verified in both resolved outcomes.
`system` is a preference, not a third visual mode.

Modes nest. A subtree flips by carrying its own attribute
(`<section data-mode="light">…</section>`), and every element resolves to
exactly one (theme, mode) tuple: the nearest self-or-ancestor `data-theme`,
the nearest self-or-ancestor `data-mode`, otherwise `system`. Four scope
fixtures under `fixtures/scope/` prove the resolution algorithm.

Setup, in full: `npm install && npm run build` produces `dist/synthetic-precision.css`
(Tailwind v4 + daisyUI v5, minified). Link it, set the two attributes, and
author with daisyUI classes (`class="btn btn-primary"`, `class="card"`); the
same markup works in plain HTML and in any framework's JSX. The selected
theme supplies every color, radius, and border through generated variables.
Typefaces are theme content and self-hosted in the theme's own
`tokens/<theme id>.css` (for `synthetic-precision`: Sansation, Michroma,
Titillium Web and JetBrains Mono); the `default` theme loads no webfont and
uses the platform system stack. No external font or CDN call is ever
permitted.

### Migration note

Earlier revisions scoped modes with flattened theme identifiers. Those
selectors are retired; this single mapping is the only place they appear.

<!-- migration-note:begin -->
| Retired selector | Current contract |
|---|---|
| `data-theme="synthetic-dark"` | `data-theme="<theme id>" data-mode="dark"` |
| `data-theme="synthetic-light"` | `data-theme="<theme id>" data-mode="light"` |
<!-- migration-note:end -->

## The engine

The engine is the theme-agnostic layer: semantic-token-only styling, a frozen
role registry (37 semantic roles + 20 daisyUI roles), mode behavior including
`system`, contrast thresholds proven per theme by a normative contrast matrix
(`themes/contrast-matrix.json`), focus and reduced-motion rules, and the
composition constraints. A theme is powerless to break any of it: manifests
carry values for required roles, and generation plus validation refuse a
manifest that misses a role or fails a contrast pair.

Theme truth lives in one place. `themes/<id>.theme.json` is the single source;
`npm run generate` deterministically emits every derived artifact:
`tokens/colors.gen.css`, `daisyui/<id>.gen.css`, `app.gen.css`, and
`mcp/theme.gen.json`. Generated files are never hand-edited, and
`npm run generate -- --check` fails on any byte of drift. When documentation
and a generated artifact disagree, the generated artifact wins.

## Typography: no widows or orphans

Added in Synthetic Precision 1.2.1.

The engine base layer sets text wrapping so that no single word sits alone
on the last line of a wrapped heading, subhead, table cell, card, or callout.
Every page that links the engine stylesheet gets this without doing anything.

- `text-wrap: balance` on `h1` to `h6`, card titles (`.card-title`),
  alerts and callouts (`.alert`, `.callout`), hero and lead subheads
  (`.hero p`, `.hero-content p`, `.lead`, `.ks-lead`, `.subhead`), and
  stat labels (`.stat-title`, `.stat-desc`).
- `text-wrap: pretty` on running text: `p`, `li`, `td`, `th`, `dd`,
  `figcaption`, and `blockquote`.

The selectors use `:where()`, so they have zero specificity and sit in the
base cascade layer. Any theme or page rule can override them, and Tailwind
utilities such as `text-wrap` and `text-nowrap` still win. A theme that
wants different wrapping sets `text-wrap` on its own selectors.

## Brand intake

A new theme does not have to be written by hand. Give an AI client a brand
guidelines PDF, a website, an image, or a daisyUI theme, and the engine
derives a complete theme from what the source states: both modes, every
role, contrast enforced, with every value it had to adjust listed for a
person to approve. `build_brand_kit` then writes the brand's kit into the
project it was called from: the manifest, a standalone stylesheet, a
`design.md` that cites its sources, the logo and font files, and
`kitchen-sink.html`, one page that renders every catalog component in that
brand. A project with a corporate brand and several product brands holds one
folder per brand under `sp/themes/` and one `DESIGN.md` index.

`npm run build:engine` produces `dist/synthetic-precision-engine.css`, the
components with no theme, so a derived theme needs no build in the consuming
project. Full description: `docs/brand-intake.md`. Try it:

```sh
npm run build:engine
node bin/sp.mjs kit examples/briefs/example-biotech.brief.json --project /path/to/project
```

## The catalog and the composition handshake

`catalog.json` (`catalogVersion` 2, `engineVersion` 2.0.0) enumerates the
complete vocabulary: 61 `daisyui-inventory` entries covering every installed
daisyUI v5 component, plus 11 `sp-overlay` recipes. Each entry carries a
version, a layer, a support status (`pass-through`, `brand-governed`, or
`restricted` with a documented `restrictionReason`), typed props with
enumerated values, structural slots, structured `markup`, `a11y` obligations,
and canonical examples. Markup and examples are structured JSON; any HTML
rendering is derived and non-canonical. Dual-mode fixtures for all 72 entries
live under `fixtures/`, verified against the JSON contract by
`npm run check:fixtures`.

Machines do not guess against this catalog; they validate.
`composition.schema.json` defines the CompositionPlan, pinned to expected
engine, catalog, theme, and daisyUI versions. The `validate_composition` tool
returns valid or invalid with machine-addressable findings (a stable
`ruleCode`, a severity, a JSON Pointer to the offending field, and a repair
instruction). The full contract is in `docs/catalog-contract.md`.

This documentation never recreates daisyUI's visual reference. daisyUI
documents its own components; Synthetic Precision documents the semantic and
verification overlay.

## Themes

`default` is daisyUI's stock `light` and `dark`, carried into the manifest
format with the few contrast fixes the matrix requires recorded in the file
(`docs/default-theme.md`). `synthetic-precision` is the product's brand theme:
square modules, Sansation display type, Titillium Web body, JetBrains Mono for
data (`docs/synthetic-precision-theme.md`). Any daisyUI theme can be brought in
through brand intake (`docs/daisyui-themes.md`).

Each theme's law is derived from its own data and served by
`get_theme_laws`: typefaces by role, role-bound radii, elevation, motion, and
the measured contrast of every pair. A theme that ships hand-written law in
`themes/<theme id>.law.json` serves that instead. The design principles above
every theme are in `principles.md`.

## The protocol

`mcp/server.mjs` serves the engine to any AI client over MCP with zero
runtime dependencies. MCP is the preferred protocol adapter where a client
supports it, not the product identity: the same versioned JSON contracts
(catalog, theme manifests, CompositionPlan, validation results) are usable
through any other adapter. The supported workflow is discover
(`get_engine_contract`), choose (`get_theme_laws`, `get_theme`), inspect
(`list_catalog`), validate (`validate_composition`), render, then
`check_compliance` on anything hand-authored. See `mcp/README.md` for the
tool surface and `docs/platform-agnostic-operation.md` for the operator
guide, including theme authoring, restricted-use approval, and release.

## Repository map

- `docs/engine-contract.md` (this file), `SKILL.md` (the agent-skill wrapper), `.mcp.json`
  (registers the protocol server).
- `themes/`: `default.theme.json` and `synthetic-precision.theme.json` (theme
  truth), `theme.schema.json`, `contrast-matrix.json`.
- `tokens/`: neutral base tokens (`typography.css`, `spacing.css`), each
  theme's optional companion tokens (`<theme id>.css`), and the generated
  `colors.gen.css`.
- `app.css`: build entry (imports `styles.css`, the generated `app.gen.css`,
  Tailwind, and the daisyUI plugin with `themes: false`); `npm run build`
  emits `dist/synthetic-precision.css`.
- `daisyui/`: the generated theme bindings (`<theme id>.gen.css`), the
  derived class inventory (`classes.gen.json`), and `README.md`.
- `catalog.json`, `catalog.schema.json`, `composition.schema.json`,
  `catalog-parts/`: the catalog, its schemas, and its assembly sources.
- `fixtures/`: dual-mode fixtures per entry plus the scope-resolution set.
- `assets/`: the synthetic-precision marks and self-hosted fonts.
- `mcp/`: the protocol server, its cores, and generated theme output.
- `docs/`: `catalog-contract.md`, `platform-agnostic-operation.md`,
  `brand-intake.md`, `motion.md` (motion tokens, motion rules,
  and reduced motion), theme notes. `principles.md`: the why.
- `scripts/`: the verification battery.

## Verification

Every guarantee above is checked, not asserted: `npm run validate` (schemas
plus semantic checks), `lint:compliance` (engine and theme law across the
shipped corpus), `check:fixtures`, `check:catalog-daisyui` (set equality with
the installed daisyUI), `generate -- --check` (drift),
`check:immutability` (released versions never mutate),
`check:retired-identifiers` (no retired identifier survives outside the
migration note above), and the test suites (`test:mcp` and friends). A
released catalog entry or theme version is immutable; new behavior means a
new version.

Every visual decision still has to pass the brand test of its theme;
`get_theme_laws` states it for any served theme.
