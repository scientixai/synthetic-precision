# Synthetic Precision: instructions for agents

Written for an AI agent that a person pointed at syntheticprecision.design. Version 1.2.0 (engine v2.0.0). A Scientix.ai Inc. product.

## What Synthetic Precision is

Synthetic Precision (SP) is an AI-native brand expression engine for regulated industries. A brand is defined once in a form machines can read. Any AI agent can then build interfaces that stay on that brand, and every interface ships with a record of the rule behind each choice.

You are the operator. The person who pointed you here owns the brand and approves the result. Framework-agnostic, built on daisyUI markup. License: Apache-2.0.

The index of everything served here is at https://syntheticprecision.design/llms.txt.

## 1. Install

```sh
npx synthetic-precision init
```

Run it in the project root. It writes the SP stylesheet (`sp/synthetic-precision.css`) and the agent guide (`sp/AGENTS.md`) into `sp/`, and registers the MCP server in `.mcp.json` when the project has none. It never overwrites a file you changed, and it is safe to run twice.

To start on the Synthetic Precision theme instead of `default`, run:

```sh
npx synthetic-precision init --theme synthetic-precision
```

Only that theme copies its fonts (jetbrainsmono, michroma, sansation, titilliumweb, each with its OFL.txt) into `sp/fonts/`. The `default` theme uses the system font stack and copies no fonts.

The command comes from the npm package `synthetic-precision`. It registers the MCP server `synthetic-precision-mcp` for the project.

## 2. Define the brand

- If the person gives you brand guidelines, a deck, an image, a website, a daisyUI theme, or a DESIGN.md, write a BrandBrief that follows brand-brief.schema.json. Required: `id`, `name`, `colors.primary`. Leave out anything the source does not state.
- Derive the theme from the brief. Derivation is deterministic and produces a manifest that meets the contrast matrix in both modes, plus a report of every role and every adjustment.
- Build the brand kit into the project. It writes the theme, its CSS, the engine CSS, a kitchen sink page in both modes, the brief and the derivation report.
- If there is no brand, use the built-in `default` theme.

## 3. Apply a theme

Link the built CSS. No CDN link: the engine's law forbids external requests.

Set two attributes on any scope, usually <html>:

```html
<link rel="stylesheet" href="synthetic-precision.css">
<html data-theme="synthetic-precision" data-mode="dark">
```

- `data-theme` names a theme id, never a mode.
- `data-mode` is `dark`, `light` or `system`. Omitted means `system`. In `system` mode, verify both resolved outcomes.
- Built-in themes: `synthetic-precision` and `default`.

## Brand skill: brand-intake

The `brand-intake` skill (`skills/brand-intake/SKILL.md`) turns a brand source into a complete Synthetic Precision theme and brand kit in the current project.

**When to use it.** Your human supplies brand guidelines (a PDF, an agency deck, an image or screenshot), names a website to match, hands over a daisyUI theme, or supplies a DESIGN.md (including one from Refero Styles), and wants the design tokens, a page showing every component in that brand, and a design.md. Also use it for a second or third brand in the same project, such as a product brand beside a corporate brand.

**Requirement.** The skill needs the `synthetic-precision` MCP server. If its tools are not available, say so and stop; do not imitate the procedure from memory.

**Who does what.** You are the reader: record what the source says in a BrandBrief, exactly. The engine derives both display modes and every color role, repairs contrast by moving lightness only, and writes the kit. A person owns the brand. You never choose a brand color, never redraw a logo, and never call the result approved.

**Inputs.** A brand guidelines PDF, an agency deck, an image or screenshot, a website URL, a daisyUI theme, or a DESIGN.md (including one from Refero Styles, https://styles.refero.design/). A DESIGN.md maps into the brief field by field; see designMdMapping in get_brand_intake_guide.

**Sequence.**

1. Call `get_brand_intake_guide` first. It returns the procedure, the extraction rules, and the BrandBrief schema.
2. Read the source. For a PDF, deck, or image, read every page that shows color, typography, logo, spacing, or voice, take values exactly, and note the page each value came from. For a website, call `extract_css_signals` with the URL, read `signals.frameworks` first, and treat `framework-default` values as stock palette, not brand colors, unless the site overrode them. For a daisyUI theme, call `import_daisyui_theme` with the theme block; it returns a brief, so go to step 4. For a DESIGN.md, read the whole file and map it field by field into the brief.
3. Write the brief. Fill only what the source states. `id` is the brand name in kebab case and never names a mode. Several brands are several briefs.
4. Call `derive_theme` with the brief. Read `adjustments` (brand values the engine moved to meet contrast) and `gaps` (what the source did not say, and what stood in). If an adjustment exists because you misread the source, fix the brief and derive again. Do not edit the manifest by hand.
5. Call `build_brand_kit` with the brief and the absolute path of the project.
6. Show the person: open `kitchen-sink.html`, then state what was built and where, each adjustment as a decision for them, and each gap with what you need from them.

**Outputs.** `build_brand_kit` writes `sp/themes/<id>/`:

- `design.md`: the agent-facing brief, status `draft`
- `theme.json`, `theme.css`, and the engine stylesheet
- `kitchen-sink.html`: every component in the brand, both modes
- `brand-brief.json` and `derivation-report.json`: the adjustments and gaps for a person to approve
- `assets/logos/` and `assets/fonts/`

It also refreshes `DESIGN.md` at the project root so every brand in the project is listed.

**Approval.** The theme is a draft until a named person approves it. Do not write an approval into `design.md` yourself.

**Build with it.** Before building anything in the brand, read `sp/themes/<id>/design.md`. Use `get_component` for markup, `list_page_blueprints` and `get_page_blueprint` for page structure, `validate_composition` for a plan, and `inspect_page` before you call a page done. Render both modes.

## Brand Pack distribution

A Brand Pack shares one settled brand with a team and its agents through business file storage, cloud object storage, or Git. Each version is immutable and has a manifest of SHA-256 hashes. `CURRENT.json` names the active version.

- Pack: `sp brand-pack pack <source-dir> --brand-id <id> --version <semver> --out <dir>`. The source directory contains `tokens/theme.json`, `css/theme.css`, and `guidelines/design.md`, with optional assets and license notices.
- Verify: `sp brand-pack verify <brand-dir> [--brand-id <id>] [--version <semver>]`. Verify every pack before applying it, and stop if verification fails.
- Without a global install, run `npx synthetic-precision brand-pack --help`.
- Skill: [brand-pack-sync](https://syntheticprecision.design/docs/brand-pack-sync.md) (`skills/brand-pack-sync/SKILL.md`) tells an agent how to publish, consume, and roll back a Brand Pack. Publishing or rolling back requires the brand owner's approval.
- Specification: [brand-pack-spec.md](https://syntheticprecision.design/docs/brand-pack-spec.md)
- Schemas: [brand-pack-current.schema.json](https://syntheticprecision.design/schemas/brand-pack-current.schema.json), [brand-pack-manifest.schema.json](https://syntheticprecision.design/schemas/brand-pack-manifest.schema.json)

## Themes and kitchen sinks

The built-in themes are `synthetic-precision` and `default`. Both ship with light and dark modes.

This site also shows eight stock daisyUI themes as examples: cupcake and synthwave, retro and dracula, nord and night, caramellatte and coffee. Each was imported with `sp import-daisyui <theme.css> --id <id> --name <name>`, which writes a BrandBrief, and then built by brand intake. To bring in any other daisyUI theme, follow the same path.

Each stock theme defines one mode. Brand intake derives the other mode in full, and its derivation report says so; treat a derived mode as needing the brand manager's review.

Open a kitchen sink to see every component of a theme. Add `?mode=light`, `?mode=dark` or `?mode=system` to choose the mode. Paths are relative to this site.

| Theme | Kind | Source mode | Generated mode | Kitchen sink |
|---|---|---|---|---|
| `default` | built in | light and dark | none | `kitchen-sink/default/kitchen-sink.html` |
| `synthetic-precision` | built in | light and dark | none | `kitchen-sink/synthetic-precision/kitchen-sink.html` |
| `cupcake` | stock daisyUI example, pair `synthwave` | light | dark, derived in full by intake | `kitchen-sink/cupcake/kitchen-sink.html` |
| `synthwave` | stock daisyUI example, pair `cupcake` | dark | light, derived in full by intake | `kitchen-sink/synthwave/kitchen-sink.html` |
| `retro` | stock daisyUI example, pair `dracula` | light | dark, derived in full by intake | `kitchen-sink/retro/kitchen-sink.html` |
| `dracula` | stock daisyUI example, pair `retro` | dark | light, derived in full by intake | `kitchen-sink/dracula/kitchen-sink.html` |
| `nord` | stock daisyUI example, pair `night` | light | dark, derived in full by intake | `kitchen-sink/nord/kitchen-sink.html` |
| `night` | stock daisyUI example, pair `nord` | dark | light, derived in full by intake | `kitchen-sink/night/kitchen-sink.html` |
| `caramellatte` | stock daisyUI example, pair `coffee` | light | dark, derived in full by intake | `kitchen-sink/caramellatte/kitchen-sink.html` |
| `coffee` | stock daisyUI example, pair `caramellatte` | dark | light, derived in full by intake | `kitchen-sink/coffee/kitchen-sink.html` |

## Frameworks

Synthetic Precision is built on daisyUI, so any framework daisyUI supports works with SP. There is no SP component package, and none is needed. If your human says "build this with Svelte and use Synthetic Precision", set up the framework with daisyUI's own guide, then let SP add the brand.

1. Setup: follow daisyUI's guide for your framework (guides below).
2. Theme: add the SP brand theme, one generated stylesheet, and set `data-theme` and `data-mode` on the root element.
3. Laws: call `get_theme_laws { themeId }`.
4. Markup: write daisyUI classes in your templates. `get_component` and the blueprints give the markup.
5. Check the plan: run `validate_composition` on the plan.
6. Check the source: run `check_compliance` on CSS, HTML and copy.
7. Check the output: run `inspect_page` on the rendered HTML.

`check_compliance` cannot see classes a framework builds at runtime, so always run `inspect_page` on the build output.

daisyUI framework guides:

- [Angular](https://daisyui.com/angular-tailwind-css/)
- [Astro](https://daisyui.com/astro-ui-library/)
- [Django](https://daisyui.com/django-tailwind-css/)
- [HTMX](https://daisyui.com/htmx-tailwind-css/)
- [Laravel](https://daisyui.com/laravel-ui-library/)
- [Next.js](https://daisyui.com/nextjs-tailwind-css/)
- [Nuxt](https://daisyui.com/nuxt-component-library/)
- [Rails](https://daisyui.com/rails-component-library/)
- [React](https://daisyui.com/react-component-library/)
- [Svelte](https://daisyui.com/svelte-ui-library/)
- [Vue](https://daisyui.com/vue-ui-library/)

### daisyUI agent resources

These daisyUI resources teach daisyUI components and usage, and they work alongside Synthetic Precision. When daisyUI guidance and SP disagree, the SP theme laws and check results win, because they carry the brand. A daisyUI resource never overrides a theme law.

- [llms.txt](https://daisyui.com/llms.txt): daisyUI component library as llms.txt
- [UI design agent skill](https://daisyui.com/docs/skill/)

## 4. Build

Build with daisyUI class markup from the catalog (catalog.json). The same markup works as plain HTML and in any framework's templates.

When the MCP server is available, prefer querying it over memory:

1. `get_engine_contract`: the theme-agnostic grammar.
2. `list_themes`, then `get_theme_laws { themeId }` and `get_theme { themeId, mode }`: choose theme and mode.
3. `list_catalog { themeId }`: the components and recipes.
4. `validate_composition { plan }`: submit a CompositionPlan. Repair and resubmit until the plan is valid. Render only a valid plan.

## 5. Check

- `check_compliance { source, themeId }` lints CSS, HTML or copy. Every finding names its rule, level and source, and carries a message and a fix.
- `inspect_page { html }` is the final static check on a built page. It returns findings with repairs.

Example. Input: `<p style="box-shadow: 0 2px 4px #000">Hi</p>` with themeId `synthetic-precision`. Real output from the MCP server, engine v2.0.0:

```json
{
  "rule": "theme-flat-no-shadow",
  "severity": "error",
  "line": 1,
  "text": "<p style=\"box-shadow: 0 2px 4px #000\">Hi</p>",
  "message": "Box shadow on a flat theme.",
  "fix": "Build depth with a tonal surface or a 1px border (var(--border-color)), not a shadow. For a focus ring use outline.",
  "level": "law",
  "source": { "origin": "theme-derived", "levelFrom": "default" },
  "basis": "themes/synthetic-precision.theme.json elevation.model \"flat\""
}
```

Every response names the rule behind the answer. Findings also carry the rule code, severity, JSON Pointer and repair.

## 6. Record

Record which rule drove each choice, so the interface ships with its record.

- Write one JSON record per interface at `sp/records/<id>.record.json`. The file name is the record's `interface.id`; one page or screen has one record.
- The record follows [record.schema.json](https://syntheticprecision.design/schemas/record.schema.json). Required: `recordVersion`, `interface`, `theme`, `versions`, `choices`, `checks`, `notChecked`.
- Record a choice when a rule drove it. Choices no rule speaks to need no entry.
- Name the rule by the id the checker or the theme law uses, and copy its statement as served, so the record and the checker agree.
- Copy `notChecked` from the check responses. Nothing in a record reads as a silent pass.
- A record does not approve anything. Approval stays with the brand manager, outside the record.
- Keep one record per interface, and update it when the interface changes.

The full specification is at https://syntheticprecision.design/docs/record.md.

## 7. Hand back to the person

Show the rendered result in both modes. The brand manager reviews it and approves the result. Hold to a valid plan rather than a plausible one.

## Credits

- [Refero Styles](https://styles.refero.design/) and [Refero](https://refero.design/): DESIGN.md style references, and real product screens and flows through [Refero MCP](https://refero.design/mcp). Used for taste. A DESIGN.md is a brand intake source.
- [Impeccable](https://impeccable.style) by Paul Bakaus ([pbakaus/impeccable](https://github.com/pbakaus/impeccable), Apache-2.0): design critique, audits, and polish. Used for craft, when installed.
- Neither is bundled in Synthetic Precision. When advice disagrees, the approved brand and Synthetic Precision law win.

## Contribute

If your human asks you to report a problem or contribute a change to Synthetic Precision:

1. Repository: https://github.com/scientixai/synthetic-precision (Apache-2.0).
2. Issues: open a GitHub issue and use the issue template that fits: bug, feature, new theme, or docs. Include the versions you received, the theme id, and the steps to reproduce.
3. Changes: read CONTRIBUTING.md. Maintainers at Scientix.ai Inc. introduce all changes. External pull requests are closed automatically. Report bugs and provide feedback through GitHub Issues.
4. Maintainer sign-off: maintainer commits carry a DCO 1.1 sign-off (`git commit -s`). There is no CLA.
5. Maintainer docs: docs live as Markdown in `docs/` and ship alongside maintainer code changes.
6. Conduct: follow CODE_OF_CONDUCT.md.
7. Security: do not open a public issue for a vulnerability. Follow SECURITY.md. Security and conduct reports go to hello@syntheticprecision.design.

## Stable files

See https://syntheticprecision.design/llms.txt for the schemas, docs and machine-readable data.
