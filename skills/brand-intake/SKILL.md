---
name: brand-intake
title: Brand intake
surface: intake
pack: core
version: 1.1.0
tools: [get_brand_intake_guide, extract_css_signals, import_daisyui_theme, derive_theme, build_brand_kit, resolve_brand_brief]
description: Turn a brand source into a complete Synthetic Precision theme and brand kit in the current project. Use when someone supplies brand guidelines (a PDF, an agency deck, an image or screenshot), names a website to match, hands over a daisyUI theme, or supplies a DESIGN.md (including one from Refero Styles), and wants the design tokens, a page showing every component in that brand, and a design.md with the assets. Also use for a second or third brand in the same project, such as a product brand beside a corporate brand.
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

**A DESIGN.md.** A DESIGN.md is a Markdown style reference: an aesthetic summary, color, typography, spacing, and shape tokens, component notes, do's and don'ts, and layout notes. Refero Styles (https://styles.refero.design/) publishes DESIGN.md files in this layout, and people and agents write their own. Read the whole file, then map it field by field as the table below shows. Record the file as a source with `kind` `design-md`, its path, and, when it came from Refero Styles or another site, its URL in `uri` with `retrievedAt`.

A DESIGN.md that describes another company's product is a style reference, not the person's brand. Use it for taste, layout rhythm, and component feel, and ask the person which of its values, if any, should become their brand. Never present another company's style as the person's brand, and never copy a logo or wordmark from it.

### An existing site: keep, refresh, or critique

When the person already has a live site, ask which of three modes they want before you read it:

| Mode | What you do | What you never do |
| --- | --- | --- |
| `keep` | Record the live logo, type, and palette as the brief, exactly | Improve anything |
| `refresh` | Record the live values, then list proposed changes as decisions for the person, each with its reason | Write a proposal into the brief before the person accepts it |
| `critique` | Record the live values and report findings: contrast failures, type roles that collide, palette drift between pages, generic defaults nobody chose | Change the brief |

Use `extract_css_signals` for the evidence in every mode. Record the mode in `extraction.notes`.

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
- `voice.registers`: one entry per register the source names, for example `product` and `editorial`, or `hcp` and `patient`. Each register may carry its own tone, banned words, reading level, and `maxSentenceWords`. Record only registers the source describes.
- `artDirection`: approved motifs, diagram style, imagery rules, and banned tropes (stock handshakes, glowing brains, robot hands) when the source states them.
- `logo.print`: one-color dark and reversed inks, clear space, and minimum size, only when the source states them.
- `rules`: short sentences, each with a citation such as `S1 p.12`.
- `sources`: one entry per document, with `id`, `title`, `kind`, and `path` when the file is on disk so its hash is recorded. For a website, use `source.citation` from `extract_css_signals` (it carries `retrievedAt` and `contentSha256`).

Several brands are several briefs. A product brand does not inherit from the corporate brand unless the source says it does. When it does, set `extends` to the parent brief id, let the parent name its `locks`, and call `resolve_brand_brief` to see the merged brief and any override of a locked value. Inheritance runs master, division, product, locale.

### Mapping a DESIGN.md into the brief

| DESIGN.md (Refero Styles layout) | BrandBrief | How |
| --- | --- | --- |
| Title line, for example `# Name: Style Reference` | `name`, `id` | The brand name as written; `id` in kebab case. For a reference style the person adopts as a direction, use the name the person chooses for their brand. |
| `**Theme:** light` or `dark` | `colors.background`, `colors.text` | The stated mode is the mode the file describes. Record background and text under that mode only. Leave the other mode out; derivation builds it and reports it as a gap for the person. |
| Opening summary and aesthetic paragraph | `rules`, `extraction.notes` | Keep the direction as short rules with a citation. Do not turn prose into colors. |
| Tokens: Colors, Role column says primary action, CTA, or filled button | `colors.primary` | The value of that row. |
| Role column says secondary action or secondary accent | `colors.secondary` | Only when stated. |
| Role column says accent or highlight | `colors.accent` | Only when stated. A color reserved for illustration or product visuals is not an accent; record it as a rule instead. |
| Role column says page canvas or base background | `colors.background.<mode>` | |
| Role column says primary text or headings | `colors.text.<mode>` | |
| Every color row | `colors.palette` | The file's own color names in kebab case, with values verbatim. |
| Typography: the family used for body, navigation, and buttons | `typography.sans` | |
| Typography: the display or heading family, when different | `typography.display` | |
| Typography: the code or mono family | `typography.mono` | |
| Display weight | `typography.headingWeight` | |
| Type Scale table | `typography.roles` | Map display to `display-lg`, heading to `headline-lg`, heading-sm to `headline-md`, body-lg to `body-lg`, body to `body-md`, label to `label-md`, caption to `label-sm`. Each role needs `size`; add `weight`, `lineHeight`, and `tracking` when stated. |
| Base unit, Density | `spacing.basePx`, `spacing.density` | |
| Page max-width | `spacing.containerPx` | Use `containerWidePx` only when the file names a wider container. |
| Section gap | `spacing.sectionPx` | Only a single value. A range stays a rule. |
| Border Radius: buttons, inputs, cards | `shape.radius` `{ selector, field, box }` | Exact lengths. Use a preset (`sharp`, `subtle`, `rounded`, `pill`) only when the file describes the shape in words. |
| Shadows and Elevation | `shape.elevation` | `flat` when the file says no shadows or borders only; `shadow` when it uses drop shadows; `border+glow` when it uses glows. |
| Do's and Don'ts, Components | `rules` | One short sentence per rule, cited as `S1 Do`, `S1 Don't`, or `S1 Components`. Component notes become rules about component voice, never new markup. |
| Imagery, Layout, Agent Prompt Guide | `rules` | Layout rhythm and imagery direction as rules. |
| Logo Wordmark | none | Logos are files the person supplies. Never trace or recreate one from a DESIGN.md. |
| Quick Start CSS and Tailwind blocks | none | Derived output of the tokens above. Do not copy them into a project; SP generates its own theme CSS. |

What SP adds on top of any DESIGN.md: both light and dark modes, with the contrast matrix enforced in each (4.5:1 for text, 3:1 for UI boundaries); semantic role mapping, so pages use tokens and not raw colors; the component catalog and its composition rules; `validate_composition`, `check_compliance`, and `inspect_page`; and a derivation report that lists every value the engine moved and every gap, for the person to decide.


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
