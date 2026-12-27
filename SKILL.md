---
name: synthetic-precision
description: Use this skill to generate well-themed interfaces and assets with Synthetic Precision, a machine-first brand-expression engine, either for production or throwaway prototypes/mocks. Contains the engine grammar, theme laws, tokens, fonts, assets, and the daisyUI-based component catalog. Built-in themes: default (daisyUI stock light and dark) and synthetic-precision.
user-invocable: true
---

Read the `docs/engine-contract.md` file within this skill, and explore the other available files.

If creating visual artifacts (slides, mocks, throwaway prototypes, etc), copy assets out and create static HTML files for the user to view. If working on production code, you can copy assets and read the rules here to become an expert in composing with this engine.

If the user invokes this skill without any other guidance, ask them what they want to build or design, ask some questions, and act as an expert designer who outputs HTML artifacts _or_ production code, depending on the need.

## The protocol server (the runtime source of truth)

Synthetic Precision ships a companion server (`mcp/server.mjs`, see `mcp/README.md`) that serves the machine-readable engine over MCP (one protocol adapter; the same versioned JSON contracts work through any other adapter). When it is connected, prefer querying it over relying on memory. The supported machine workflow is:

1. `get_engine_contract` to discover the theme-agnostic grammar: semantic-token-only styling, the frozen role registry, mode behavior including `system`, contrast thresholds, focus/reduced-motion/accessibility rules, and the composition constraints.
2. `get_theme_laws { themeId }` and `get_theme { themeId, mode }` to choose theme and mode. `dark`/`light` return that resolved output; `system` or omitted returns both, and you validate both outcomes. Every theme (`default`, `synthetic-precision`, or one from brand intake) gets law derived from its manifest unless it ships hand-written law in `themes/<theme id>.law.json`: typefaces by role, radii, elevation, both modes' colors, measured contrast, radii by role (use `var(--radius-box)` on boxes, `var(--radius-field)` on fields, `var(--radius-selector)` on selectors, and the theme's own role tokens), and `complianceRules`, the rules `check_compliance` will apply, each with a level: only `law` fails, `derived` is a warning with its basis, `hint` is advice. Read `lawSource` to see which kind you have, and read `notChecked`: it says what neither tool checks for that theme, so check those by hand.
3. `list_catalog { layer?, supportStatus?, themeId? }` to inspect the catalog and recipes; pass `themeId` for theme-resolved token context.
4. `validate_composition { plan }` to submit a CompositionPlan and receive valid|invalid with machine-addressable findings, then render only a valid plan.

Supporting tools: `list_themes`, `get_theme_schema` (schema + role registry + contrast matrix), side-effect-free `validate_theme { manifest }` for candidate themes, `get_principles`, `get_writing { themeId? }` (verbal identity is theme law; the built-in themes declare none), `get_setup` (the two-attribute consumer contract), and `check_compliance { source, themeId? }` to lint any CSS/HTML/copy before shipping (engine law always; theme law for the named theme, any id from `list_themes`, default `default`; every finding names its rule and the fix; fix every error and render both modes).

Every response carries a versions envelope `{ engine, catalog, theme, daisyui }` so you always know which contract you received.

The skill (this prose) teaches *how* to compose with Synthetic Precision; the server serves the *facts* and *verifies* the result. Both are engine-pure delivery tooling: they help build any compliant application. They are **not** any product built above the engine, which is one consumer among several.

## Creating a theme from a brand source

When someone supplies brand guidelines (a PDF, a deck, an image), names a website to match, hands over a daisyUI theme, or supplies a DESIGN.md (including one from Refero Styles), follow `skills/brand-intake/SKILL.md`: `get_brand_intake_guide`, write a BrandBrief from what the source states, `derive_theme`, then `build_brand_kit` to write the theme, its `design.md`, its assets, and a kitchen-sink page of every component into the project. When building pages in any theme, `get_component` returns markup, `list_page_blueprints` returns page structure, and `inspect_page` is the last check.

## Designer and brand manager workflow

Pointed at Synthetic Precision, you work as a designer and a brand manager. Three layers fit together, and when they disagree, the person's approved brand and Synthetic Precision law win.

1. **Taste: Refero.** Refero Styles (https://styles.refero.design/) publishes DESIGN.md files that describe real product styles: aesthetic direction, colors, typography, spacing, shapes, components, and do's and don'ts. Refero (https://refero.design/) and Refero MCP (https://refero.design/mcp) give agents real product screens and flows to study. Use them for layout rhythm, hierarchy, and component feel before you design. A DESIGN.md the person supplies is a brand intake source (see `skills/brand-intake/SKILL.md`). A DESIGN.md for another company's product is a reference, not the person's brand, unless the person says to adopt it. Take structure and rhythm from a reference, never another company's colors, logo, or name.
2. **Craft: Impeccable.** Impeccable by Paul Bakaus (https://impeccable.style, https://github.com/pbakaus/impeccable, Apache-2.0) gives agents design vocabulary and review commands such as `critique`, `audit`, `typeset`, `layout`, and `polish`, plus a detector for common AI design tells. When it is installed, use it to raise typography, spacing, hierarchy, and motion, inside the brand's law. Impeccable writes its working files under `.impeccable/`.
3. **Brand law: Synthetic Precision.** `BrandBrief`, `derive_theme`, and `build_brand_kit` define the brand. `validate_composition`, `check_compliance`, and `inspect_page` check the work. The per-interface record names the rule behind each choice, and the brand manager approves the result.

The sequence:

1. **Brand.** If the person supplies a brand source, run brand intake, then read the theme's `design.md`. With no brand, use `default`.
2. **Taste.** If the direction is open, look at reference styles for layout and rhythm.
3. **Plan.** Use `list_page_blueprints`, `get_page_blueprint`, and `get_component`, then `validate_composition`.
4. **Build.** Render only a valid plan, with semantic tokens and daisyUI classes, in both modes.
5. **Craft.** Review hierarchy, type, spacing, and motion, with Impeccable when installed.
6. **Check.** `check_compliance` on written markup and CSS, then `inspect_page` on the built HTML, once per mode.
7. **Record and return.** Write the record, show both modes, and hand the result to the brand manager.

`get_setup` and `get_principles` return this workflow as `designWorkflow`. Refero and Impeccable are independent projects that Synthetic Precision works alongside; neither is bundled. See `THIRD_PARTY_NOTICES.md`.

## Merch and store setup

For merch and print, follow `skills/merch-print/SKILL.md`. When a person asks about merch, ask whether they are setting up or selling through a Shopify store. If yes, fetch and follow Shopify's official setup guide at https://www.shopify.com/SKILL.md ("Start a Shopify store or connect my existing one by fetching and following the setup guide at https://www.shopify.com/SKILL.md"). Synthetic Precision owns the brand, the merch artwork, print-spec checks, and the record; Shopify's guide and tools own the store.

## Diagrams

For diagrams (architecture, flow, sequence, timeline, charts, and the other diagram-design types), follow `skills/diagram-design/SKILL.md`. Generate the diagram profile for the theme first with `node scripts/diagram_profile.mjs <theme-id | path/to/theme.json> --out <dir>`, start from the generated light or dark template, and check the result with `python3 skills/diagram-design/scripts/self_check.py --offline <file>` and `python3 skills/diagram-design/scripts/verify_geometry.py <file>`. The profile carries the theme's exact light and dark colors, local fonts, and corner radius, plus the Synthetic Precision rules: no eyebrow above titles, flat surfaces, and no brackets on accent edges.

## Quick orientation
- **Identity:** Synthetic Precision is the design-system identity. Built-in themes: `default` (daisyUI's stock light and dark, for anyone with no brand yet) and `synthetic-precision` (the product's own brand). Any other theme comes from brand intake.
- **Consumer contract:** markup carries two attributes, `data-theme="<theme id>"` (for example `data-theme="default"`) and `data-mode="dark|light|system"`. Omitted `data-mode` means `system`. Nest `data-mode` to flip a subtree only.
- **The built-in themes in one line each:** `default` is daisyUI's stock pair (indigo primary, pink secondary, teal accent, 0.5rem boxes, system fonts). `synthetic-precision` is square modules, Sansation display, Titillium Web body, JetBrains Mono data, flat (no shadows). `get_theme_laws` states either in full.
- **Theme truth:** `themes/*.theme.json` manifests, generated into `tokens/colors.gen.css`, `daisyui/<theme>.gen.css`, `app.gen.css`, and `mcp/theme.gen.json` by `npm run generate`. Never hand-edit generated files.
- **Light & dark:** every theme ships both modes. A bright accent that passes on dark often fails on light, so the manifest assigns ink tones for text and borders and mid tones for fills per mode, and the contrast matrix enforces them. Build on semantic tokens and designs work in both modes.
- **Components:** **daisyUI** v5 (pinned) is the upstream vocabulary, cataloged exhaustively in `catalog.json` with layers (`daisyui-inventory`, `sp-overlay`, `sp-extension`) and support statuses (`pass-through`, `brand-governed`, `enhanced`, `restricted`). Same class-based markup (`class="btn btn-primary"`) works in plain HTML and JSX.
- **Assets:** `assets/` (the synthetic-precision marks and self-hosted fonts). Fixtures under `fixtures/` show every catalog entry in both modes.
- **Motion:** use the motion tokens, use motion only to explain a change, keep hover to color, border, or glow with no lift, and always honor `prefers-reduced-motion`. See `docs/motion.md`.

See `docs/engine-contract.md` for the consumer contract, visual foundations, and iconography rules in full.
