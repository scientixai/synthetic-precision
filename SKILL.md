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

When someone supplies brand guidelines (a PDF, a deck, an image), names a website to match, or hands over a daisyUI theme, follow `skills/brand-intake/SKILL.md`: `get_brand_intake_guide`, write a BrandBrief from what the source states, `derive_theme`, then `build_brand_kit` to write the theme, its `design.md`, its assets, and a kitchen-sink page of every component into the project. When building pages in any theme, `get_component` returns markup, `list_page_blueprints` returns page structure, and `inspect_page` is the last check.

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
