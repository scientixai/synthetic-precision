# What the checker does not check

`check_compliance` and `get_theme_laws` enforce only what a theme declares and offer everything else as advice. What they cannot check is never reported as a pass. Every response carries a `notChecked` list with an id, what was not checked, and why.

The list below is generated from `mcp/known_gaps.json`, the one source the tools build `notChecked` from. Do not edit the table by hand. Change the JSON file, then run:

```sh
npm run docs:known-gaps
```

`npm run test:mcp` runs the same script with `--check` and fails if this page and the JSON file disagree. It also fails if the checker can report a gap that the JSON file does not list, or if a known limitation is missing from it.

## Rule levels

| Level | Meaning | Severity |
|---|---|---|
| `law` | What the theme explicitly declares. The only level that fails a check | error |
| `derived` | Follows from the theme's data. Comes back with its basis | warn |
| `hint` | Good practice the theme did not ask for. Never fails | info |
| `off` | Does not run, and is listed in `notChecked` as `rule-off` | none |

A theme changes the level of any theme rule in its manifest with `ruleLevels`, for example `"ruleLevels": { "theme-daisy-role-as-text": "hint" }`. Engine rules are not overridable. See ADR-0015.

## Known gaps

<!-- BEGIN GENERATED: npm run docs:known-gaps (source mcp/known_gaps.json) -->

| Id | What is not checked | When it is listed | Why |
|---|---|---|---|
| `static-source-only` | The rendered page | Every theme | check_compliance reads source text only. It cannot see the cascade, computed styles, classes added at runtime, or which theme and mode a page actually applies. |
| `size-fixed` | --size-selector and --size-field | Every theme | The generator writes 0.25rem for every theme. A theme cannot set another value, so a theme's own size is neither carried nor checked. |
| `single-scheme-derived-mode` | Whether each mode was designed | Themes that do not record which modes their source supplied | The theme does not record which modes came from its source. A theme imported from one color scheme gets its other mode derived by the engine, which nobody designed, and the checker cannot tell the two apart. |
| `hairline-border-contrast` | Border against the page | Every theme | The contrast matrix does not gate hairline borders. They are decoration, and a control must not rely on its border alone. |
| `alpha-text-contrast` | Alpha tints such as text-faint | Every theme | Alpha tints are exempt from the contrast matrix, because their contrast depends on what is behind them. |
| `wide-gamut-clamp` | Colors outside sRGB | Themes imported from daisyUI | Imported OKLCH values outside sRGB are clamped to hex, keeping lightness and hue. Contrast is measured on the clamped value, not on the wide-gamut original. |
| `contrast-provenance-missing` | Which values replaced a source value | Themes that record no contrast adjustments | The theme records no contrast adjustments, so the law cannot say which of its colors were moved to meet the matrix or what they replaced. |
| `typeface-not-declared` | Typefaces | Themes that name no typeface | The theme names no typeface (system UI stack only), so no typeface is enforced. |
| `voice-not-declared` | Copy and voice | Themes with derived law | The theme declares no voice or copy rules. Writing law is authored per customer theme. |
| `logo-imagery-not-declared` | Logo placement and imagery | Themes with derived law | Derived law has no logo or imagery rules. They need an authored entry. |
| `authored-law-only` | Derived rules for a theme with authored law | Themes with authored law | A theme with authored law is checked against that law as written. Derived rules (role-bound radii, the typeface set, raw palette hex from its data) do not run for it. |
| `theme-law-missing` | Theme law | An id that is not a served theme | No served theme has this id, so only engine law was checked. |
| `control-height-rendered` | Rendered heights of standard buttons and inputs | Every theme | check_compliance reads source text only. It flags explicit heights and --size-field overrides that miss 34px on desktop or 44px on mobile, or that make a button and an input differ, but heights that come from classes, padding, or the cascade are only visible when rendered. |
| `highlight-card-brackets-cascade` | Accent edges that reach a bracketed card through another class or the cascade | Every theme | The highlighted-card rule is checked on one element or one selector at a time. An accent edge given by a parent, a sibling rule, or a class the checker cannot tie to the card is only visible when rendered. |
| `rule-off` | A rule at level off | Per check, where it happens | The theme turned this rule off, or did not turn on a rule that is off unless a theme enables it, so it did not run. |
| `radius-role-unmapped` | Radius role of an element the checker cannot map | Per check, where it happens | The element's classes match no daisyUI component and no role the theme maps to classes, so the checker cannot tell whether the radius token fits its role. |

<!-- END GENERATED -->
