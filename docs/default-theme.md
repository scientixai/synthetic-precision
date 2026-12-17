# The default theme

`themes/default.theme.json` is the generic Synthetic Precision theme for people who have no brand yet. It is daisyUI's own default pair, light and dark, carried into the Synthetic Precision manifest format. It is separate from ScientixAI and from the `synthetic-precision` brand theme, and it holds no value from either.

```html
<html data-theme="default" data-mode="light">
<html data-theme="default" data-mode="dark">
<html data-theme="default" data-mode="system">
```

One theme, two modes, the same contract as every other theme. The id is `default`. It is not `default-light` or `default-dark`, which the manifest schema rejects.

## Source

Every color and shape value comes from daisyUI itself, read from the pinned package, not retyped:

- Package: `daisyui@5.7.16` (the version pinned in `package.json`).
- Light: `node_modules/daisyui/theme/light.css`. daisyUI registers it as the default theme (`light --default` in `functions/pluginOptionsHandler.js`).
- Dark: `node_modules/daisyui/theme/dark.css`. daisyUI registers it as the dark-preference theme (`dark --prefersdark`).
- Shape: `--radius-selector 0.5rem`, `--radius-field 0.25rem`, `--radius-box 0.5rem`, `--border 1px`, `--depth 1`, `--noise 0`, the same in both files.

`scripts/derive_default_theme.mjs` runs the standard daisyUI import (`lib/daisy_import.mjs`) and derivation (`lib/derive_theme.mjs`) on those two files and writes the manifest. Nothing is hand-edited. `npm run test:brand-intake` fails if the committed manifest differs from a fresh derivation, so a daisyUI version bump cannot change the theme unnoticed. To regenerate after a bump:

```sh
node scripts/derive_default_theme.mjs
npm run generate
```

daisyUI writes its colors in OKLCH. The manifest accepts hex and rgb only, and the contrast matrix needs solid hex, so the import converts each value to sRGB hex. Colors outside sRGB (daisyUI's status colors in both files, and `base-content` in dark) keep lightness and hue and give up chroma, so on a wide-gamut display the stock daisyUI theme is slightly more saturated than this one.

## What it looks like

daisyUI's default is not monochrome. It has an indigo primary, a pink secondary, a teal accent, and the usual four status colors, on white (light) and a blue-gray (dark). Radii are 0.5rem on boxes and selectors and 0.25rem on fields, with shadow depth on. Type is the system UI stack and the layout numbers are the engine's generic scale, because daisyUI themes state neither (both are recorded as gaps by the derivation).

| Role | Light | Dark |
|---|---|---|
| base-100 | #ffffff | #1d232a |
| base-200 | #f8f8f8 | #191e24 |
| base-300 | #eeeeee | #15191e |
| base-content | #18181b | #f3f8ff |
| primary | #422ad5 | #605dff |
| secondary | #f43098 | #f43098 |
| accent | #00d0bb | #00d0bb |
| neutral | #09090b | #09090b |
| info | #00b9fa | #00b9fa |
| success | #00d093 | #00d093 |
| warning | #f6b900 | #f6b900 |
| error | #ff667f | #ff667f |

## Where Synthetic Precision moved a daisyUI value

The manifest must pass the normative contrast matrix (`themes/contrast-matrix.json`) in both modes. The derivation keeps daisyUI's value unless a pair fails, then moves lightness only and never hue. Six values moved. Each one is a place where daisyUI's own stock pairing fails the Synthetic Precision check:

| Mode | Role | daisyUI | Default theme | Why |
|---|---|---|---|---|
| light | secondary-content | #f9e4f0 | #290818 | 3.04:1 on secondary, text needs 4.5:1 |
| dark | primary-content | #edf1fe | #ffffff | 4.13:1 on primary, text needs 4.5:1 |
| dark | secondary-content | #f9e4f0 | #290818 | 3.04:1 on secondary, text needs 4.5:1 |
| light | text-secondary (semantic) | #f43098 | #e11189 | 3.67:1 as text on the page, text needs 4.5:1 |
| dark | text-accent (semantic) | #605dff | #737bff | 3.40:1 as text on the page, text needs 4.5:1 |
| dark | text-secondary (semantic) | #f43098 | #f8359b | 4.32:1 as text on the page, text needs 4.5:1 |

The last three are Synthetic Precision's own text roles, which daisyUI does not have. A component that paints text straight from daisyUI's `secondary` or `primary` role still gets daisyUI's value. The matrix protects fills and the Synthetic Precision text roles. It cannot see a daisyUI role used as text.

## Contrast numbers

Resolved values, after the adjustments above. Thresholds: 4.5:1 for text on a fill or page, 3:1 for a control fill against the page.

| Pair | Light | Dark |
|---|---|---|
| base-content on base-100 | 17.72:1 | 14.84:1 |
| base-content on base-200 | 16.68:1 | 15.71:1 |
| base-content on base-300 | 15.27:1 | 16.54:1 |
| primary-content on primary | 6.75:1 | 4.66:1 |
| secondary-content on secondary | 5.01:1 | 5.01:1 |
| accent-content on accent | 4.95:1 | 4.95:1 |
| neutral-content on neutral | 15.68:1 | 15.68:1 |
| info-content on info | 6.25:1 | 6.25:1 |
| success-content on success | 4.99:1 | 4.99:1 |
| warning-content on warning | 5.22:1 | 5.22:1 |
| error-content on error | 5.58:1 | 5.58:1 |
| primary on base-100 (ui) | 8.32:1 | 3.40:1 |
| text-muted on background | 5.99:1 | 5.92:1 |
| text-accent on background | 8.32:1 | 4.53:1 |
| text-secondary on background | 4.52:1 | 4.50:1 |
| border on background (not gated) | 1.53:1 | 1.68:1 |

Notes:

- `text-secondary` on the page (4.52:1 light, 4.50:1 dark) and `text-accent` on the page in dark (4.53:1) pass with the least room against the 4.5:1 text threshold. `primary` on `base-100` in dark (3.40:1) is the tightest control fill against its 3:1 threshold. `get_theme_laws` ranks every pair by measured ratio over required ratio and lists the tightest.
- The hairline `border` against the page measures 1.53:1 in light and 1.68:1 in dark. Borders are decoration. The matrix does not gate them, and a control must not rely on its border alone.
- `text-faint` is an alpha tint and is exempt from the matrix, like every theme.

## What this theme is not

- It does not carry the `--sp-` brand tokens (HUD brackets, primary hover, per-role font families). Those belong to the `synthetic-precision` brand theme. `motifs` is empty here.
- It ships no logo and no font files. `assets.logos` points at `assets/logos/`, the path the derivation uses when a source supplies none, and nothing is stored there.
- It has no hand-written law. `get_theme_laws` derives its law from the manifest and `check_compliance` applies it. See "Served law" below.

## Served law

`get_theme_laws { themeId: "default" }` returns law derived from this manifest and the contrast matrix, and `check_compliance { themeId: "default" }` applies it. Nothing is copied by hand, so a daisyUI version bump that changes the manifest changes the law with it.

| Rule | Level | What it flags |
|---|---|---|
| `theme-radius-role` | law | A `border-radius` that breaks the element's role: box `var(--radius-box)` 0.5rem (8px), field `var(--radius-field)` 0.25rem (4px), selector `var(--radius-selector)` 0.5rem (8px) |
| `theme-radius-token` | derived | The role's value written raw (`.card { border-radius: 8px }`), or another role's token with the same value; the fix names the token |
| `theme-raw-palette-hex` | derived | One of the theme's own hex values written as a color instead of a token or a daisyUI role |
| `theme-daisy-role-as-text` | off | A daisyUI color role used for text; the theme can enable it with `ruleLevels` |

The default theme names no typeface and uses shadow depth 1, so it has no font rule and no shadow rule. Engine law (no external fonts or CDN) applies to every theme. Which element has which role comes from daisyUI's component CSS (`daisyui/radius-roles.gen.json`).

The six contrast adjustments above are recorded in the manifest under `provenance.adjustments` (original, new value, reason, pair, and ratio before and after). `scripts/derive_default_theme.mjs` writes them, `node scripts/derive_default_theme.mjs --check` fails if they drift, and `get_theme_laws` serves them under `brand.contrast.adjustments`. What the checker does not cover for this theme, such as the wide-gamut clamp, is listed in the response's `notChecked` and in `docs/known-gaps.md`.

## Decision

Bo decided on 2026-12-11 at 16:32 CT: keep daisyUI's stock `light` and `dark` as Synthetic Precision's default theme, with the id `default`, not `synthetic-precision-default`. It is not a gray-only monochrome default. ADR-0012 carries a dated amendment line for this.
