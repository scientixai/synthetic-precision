# The synthetic-precision brand theme

`themes/synthetic-precision.theme.json` is the Synthetic Precision brand theme, built from Bo Lora's two design-system specifications of 2026-12-11 (dark and light). ADR-0012 (`docs/adr/0012-product-v1-is-agent-first-with-two-default-themes.md`) and `docs/product-definition.md` say v1 ships this brand theme plus a generic monochrome default, both separate from ScientixAI. This manifest is the brand theme. The generic default is built from daisyUI's own default theme and is documented in `docs/default-theme.md`. Consumers select it with the two-attribute contract:

```html
<html data-theme="synthetic-precision" data-mode="dark">
<html data-theme="synthetic-precision" data-mode="light">
```

There is one theme with two modes, not two themes. The manifest schema rejects theme names that end in a mode (`sp-dark`, `sp-light`), and `docs/engine-contract.md` defines `data-theme` as a theme id only.

## Where each value lives

| Value | Home |
|---|---|
| Colors, both modes | `themes/synthetic-precision.theme.json` (`raw` and `modes`), generated into `tokens/colors.gen.css` and `daisyui/synthetic-precision.gen.css` |
| Radii (0px), border width (1px) | manifest `radius` and `elevation`, generated into the daisyUI bindings |
| Type roles, spacing, motion, motif | manifest `typography`, `spacing`, `motion`, `motifs`, served through `mcp/theme.gen.json` |
| Per-role font families, named radii, spacing steps, motion curves, primary hover, HUD bracket color | `tokens/synthetic-precision.css` (the schema has no slot for them yet) |
| Mark and lockup SVGs | `assets/brand/synthetic-precision/` |
| Font files and licenses | `assets/fonts/synthetic-precision/` |
| Specimens | `guidelines/synthetic-precision-dark.card.html`, `guidelines/synthetic-precision-light.card.html` |

## daisyUI mapping

| daisyUI role | Specification token |
|---|---|
| `base-100` | surface |
| `base-200` | panel |
| `base-300` | border |
| `base-content` | on-surface |
| `primary`, `primary-content` | primary, on-primary |
| `secondary`, `secondary-content` | muted, surface (dark) or white (light) |
| `accent`, `accent-content` | wcag magenta `#C026D3`, white |
| `warning`, `warning-content` | ema amber `#D97706`, surface (dark) or on-surface (light) |
| `info`, `success` | primary |
| `neutral`, `neutral-content` | border and on-surface (dark), on-surface and white (light) |
| `error`, `error-content` | placeholder, see below |

Recessed maps to the semantic `surface-muted` and `surface-secondary` roles (it equals surface in dark). The primary hover color is a brand token, not a daisyUI role. daisyUI derives its own button hover, so `--sp-primary-hover` applies only where a component opts in.

## Not in the specifications

These values were needed to fill required roles and are placeholders for Bo to confirm or replace:

- Error: dark `#F87171`, light `#B91C1C`.
- `text-faint` alpha tints of on-surface (50% dark, 45% light). Exempt from the contrast matrix.
- `secondary` and `neutral` assignments above.

## Known limits

- Hairline borders (`border` against `surface`) measure 1.47:1 in dark and 1.36:1 in light. They are decoration, not the only cue for a control, and the contrast matrix does not gate them.
- The example status colors are for fills and indicators. Magenta text measures 4.15:1 on the dark surface and 4.38:1 on the light surface, and amber text measures 2.96:1 on the light surface, so do not use them as body text.
- Display, headline and wordmark faces wait on R-009 (per-role font families) to move into the manifest. Until then the served law reads them from `--font-*` in `tokens/synthetic-precision.css`.

## Served law

`get_theme_laws { themeId: "synthetic-precision" }` returns law derived from the manifest, `tokens/synthetic-precision.css`, and the contrast matrix. `check_compliance { themeId: "synthetic-precision" }` applies it.

| Fact | Served as |
|---|---|
| Display and headline | Sansation 700 |
| Wordmark | Michroma 400 |
| Body | Titillium Web |
| Mono | JetBrains Mono |
| Buttons, fields, modules | 0px |
| Logo mark frame | 4px (`--sp-radius-mark`) |
| Specimen frame | 12px (`--sp-radius-specimen`) |
| Elevation | Flat, 1px borders |

| Rule | Level | What it flags |
|---|---|---|
| `theme-font-family` | law | A named typeface outside the four above and the generic keywords |
| `theme-radius-role` | law | A `border-radius` that breaks the element's role: boxes, fields, and selectors are 0px; the logo mark frame is 4px (`--sp-radius-mark`); the specimen frame is 12px (`--sp-radius-specimen`) |
| `theme-radius-token` | derived | The role's value written raw, or another role's token with the same value; the fix names the token |
| `theme-raw-palette-hex` | derived | One of the theme's own hex values written as a color instead of a token |
| `theme-flat-no-shadow` | law | Any `box-shadow` other than `none` (the theme declares a flat elevation) |
| `theme-daisy-role-as-text` | off | A daisyUI color role used for text; the theme can enable it with `ruleLevels` |

The role map is `radiusRoles` in `themes/synthetic-precision.theme.json`. daisyUI components get their role from daisyUI's own CSS. The mark and specimen roles have no component class, so a mark or specimen token on an element the checker cannot place is reported in `notChecked` (`radius-role-unmapped`) rather than passed silently. The theme has no voice or copy rules and records no contrast adjustments; both are listed in `notChecked` (`docs/known-gaps.md`).
