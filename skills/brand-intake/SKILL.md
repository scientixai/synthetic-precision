---
name: brand-intake
description: Turn a brand source into a complete Synthetic Precision theme and brand kit in the current project. Use when someone supplies brand guidelines (a PDF, an agency deck, an image or screenshot), names a website to match, or hands over a daisyUI theme, and wants the design tokens, a page showing every component in that brand, and a design.md with the assets. Also use for a second or third brand in the same project, such as a product brand beside a corporate brand.
user-invocable: true
---

# Brand intake

You are the reader. The engine is the deriver. A person owns the brand.

Your job is to record what the source says in a BrandBrief, exactly. The Synthetic Precision server then derives both display modes and every color role, repairs contrast by moving lightness only, and writes the kit. You never choose a brand color, never redraw a logo, and never call the result approved.

This skill needs the `synthetic-precision` MCP server. If its tools are not available, say so and stop; do not imitate the procedure from memory.

## 1. Read the source

Call `get_brand_intake_guide` first. It returns the procedure, the extraction rules, and the BrandBrief schema.

**A PDF, deck, or image.** Read every page that shows color, typography, logo, spacing, or voice. Take values exactly as printed: hex first, then RGB. Convert CMYK or Pantone only when nothing else is given, and say in the brief's `extraction.notes` that you converted. If a color appears with no value, sample it and say it was sampled. Note the page each value came from.

**A website.** Call `extract_css_signals` with the URL. Read `signals.frameworks` first: values labeled `framework-default` are a CSS framework's stock palette, not brand colors, unless the site overrode them. It returns colors ranked by how they are used, brand-like custom properties, font families and font files, corner radii, shadows, and whether the site has a dark mode. Its candidates are evidence. Compare them with what the rendered site shows before you use them: the most used color in a stylesheet is often a framework default, not the brand. If you can view the page, do.

**A daisyUI theme.** Call `import_daisyui_theme` with the theme block or blocks. It returns a brief; go to step 3.

## 2. Write the brief

Fill only what the source states.

- `id` is the brand name in kebab case. It never names a mode. Light and dark are modes of every theme, never themes.
- `colors.primary` is required. Add `secondary`, `accent`, `neutral`, and status colors only when the source names them. If the source gives different values for dark surfaces, write `{ "light": "...", "dark": "..." }`.
- `colors.background` and `colors.text` per mode, when stated.
- `colors.palette` holds the source's own color names and values, verbatim.
- `typography.sans`, `display`, `mono` as the source names them. `fontFiles` only for licensed `.woff2` files the person has put on disk.
- `spacing`: `containerPx`, `containerWidePx`, `measurePx`, `gutterPx`, `sectionPx`, `basePx`, in whole pixels, only where the source states them. `typography.roles` when the source gives a type scale.
- `shape.radius`: `sharp`, `subtle`, `rounded`, `pill`, or exact lengths. `shape.elevation`: `flat`, `shadow`, or `border+glow`.
- `logo.files`: paths to the files the person supplied, with `variant` `light`, `dark`, or `mark`. No files, no entry.
- `voice`: tone words, words the brand never uses, emoji policy.
- `rules`: short sentences, each with a citation such as `S1 p.12`.
- `sources`: one entry per document, with `id`, `title`, `kind`, and `path` when the file is on disk so its hash is recorded. For a website, use `source.citation` from `extract_css_signals` (it carries `retrievedAt` and `contentSha256`).

Several brands are several briefs. A product brand does not inherit from the corporate brand unless the source says it does.

## 3. Derive and read the report

Call `derive_theme` with the brief. Read two lists in the report:

- `adjustments`: brand values the engine had to move to meet contrast, each with the original value, the value used, the measured ratio, and the reason.
- `gaps`: what the source did not say, and what stood in.

If an adjustment exists because you misread the source (a dark-mode value recorded as the light one, a text color recorded as a background), fix the brief and derive again. Do not edit the manifest by hand to avoid an adjustment.

## 4. Build the kit

Call `build_brand_kit` with the brief and the absolute path of the project. It writes `sp/themes/<id>/`:

- `design.md`: the agent-facing brief with provenance, status `draft`
- `theme.json`, `theme.css`, and the engine stylesheet
- `kitchen-sink.html`: every component in the brand, both modes
- `brand-brief.json` and `derivation-report.json`
- `assets/logos/`, `assets/fonts/`

It also refreshes `DESIGN.md` at the project root so every brand in the project is listed.

## 5. Show the person

Open `kitchen-sink.html` for them, or publish it if your surface can publish a page. Then say, plainly and in this order:

1. What was built and where.
2. Each adjustment, as a decision for them: the brand value, the value used, and why.
3. Each gap, and what you need from them (logo files, licensed fonts, a dark-mode palette).

The theme is a draft until a named person approves it. Do not write an approval into `design.md` yourself.

## 6. Build with it

Before building anything in the brand, read `sp/themes/<id>/design.md`. Use `get_component` for markup, `list_page_blueprints` and `get_page_blueprint` for page structure, `validate_composition` for a plan, and `inspect_page` before you call a page done. Render both modes.
