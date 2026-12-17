# Using any daisyUI theme with Synthetic Precision

A daisyUI theme goes in, a complete Synthetic Precision theme comes out. This path already existed in brand intake (`docs/brand-intake.md`). This page documents it as the answer to "does my daisyUI theme work with Synthetic Precision", and records what a sweep of every stock daisyUI theme found.

Short answer: yes, every one of the 35 stock themes in `daisyui@5.7.16` imports and derives to a theme that passes the schema and the contrast matrix in both modes. Some values move to get there, and some things daisyUI does not state have to be filled in. Both are reported, never hidden.

## The path

```sh
# 1. Import. Accepts a stock theme file or the @plugin "daisyui/theme" block the daisyUI theme generator exports.
#    Give a light file and a dark file together to make one theme with two modes.
npx synthetic-precision import-daisyui light.css dark.css --id my-brand > brief.json

# 2. Inspect. Prints the derived manifest and the report: what was kept, derived, adjusted, and missing.
npx synthetic-precision derive brief.json

# 3. Write the kit into the project: theme.json, theme.css, design.md, a kitchen sink of every component.
npx synthetic-precision kit brief.json --project .
```

From a checkout of this repository, replace `npx synthetic-precision` with `node bin/sp.mjs`. The same steps are MCP tools for an agent: `import_daisyui_theme`, `derive_theme`, `build_brand_kit`. The import output feeds `derive` and `kit` as is.

The consumer contract does not change: `data-theme="my-brand" data-mode="light|dark|system"`.

## Why a derivation and not an alias

An alias (resolve every Synthetic Precision token from daisyUI's own `--color-*` variables at runtime) would be shorter and was considered. It fails on three counts:

1. Synthetic Precision has 38 semantic roles and daisyUI has 20 color roles. Many semantic roles (text tones, surface containers, outlines, ink colors, border tints) have no daisyUI source, so an alias leaves them undefined or invents them silently.
2. The contrast matrix is checked when a theme is generated. An alias has nothing to check, so a daisyUI theme that fails it would reach production.
3. Most daisyUI themes ship one color scheme. Synthetic Precision never ships a single-mode theme.

The derivation fills the roles daisyUI has no value for, repairs contrast by moving lightness only, and writes a decision record for every value.

## What carries over

| daisyUI | Result |
|---|---|
| The 20 color roles, per scheme | Kept verbatim unless a matrix pair fails. Then lightness moves, hue does not, and the change is listed |
| `--radius-selector`, `--radius-field`, `--radius-box` | Kept when they are px or rem lengths |
| `--border` (px) | Kept, capped at 4px |
| `--depth`, `--noise` | Kept. Depth 1 becomes the shadow elevation model, depth 0 becomes flat |
| `color-scheme` | Decides which mode the colors fill |
| `name` | Becomes the theme id. A name that is a mode (`light`, `dark`) becomes `default`, and a name ending in a mode loses the suffix |

## What Synthetic Precision fills in

| Missing from daisyUI | Fill | Reported as |
|---|---|---|
| The other color scheme, when a theme ships only one (every stock theme file does) | Derived in full from the shipped one | A gap that needs a human decision |
| Most of the 38 semantic roles, per mode | Derived from base, content, primary and secondary values | Decision records in the report |
| Type scale and typeface | The engine's default ramp and the system UI stack | A gap |
| Layout numbers (container, gutter, section) | The engine's generic scale | A gap |
| Logo files | None. The engine never draws a logo | A gap |
| Motifs (for example HUD brackets) | None | Not reported, because daisyUI has no such concept |

## Sweep results

`node scripts/daisyui_theme_report.mjs` runs every stock theme through the path. All 35 are engine-valid. Across the sweep Synthetic Precision moved 72 daisyUI color values to meet the matrix. Only `lemonade` and `nord` needed none. The most moved: `pastel` (8), `retro` (6), `bumblebee` (5).

| Theme | Ships | Own daisyUI values kept | daisyUI values adjusted | Semantic roles adjusted | Mode derived by SP | Engine-valid |
|---|---|---|---|---|---|---|
| abyss | dark | 18 of 20 | 2 | 1 | light | yes |
| acid | light | 19 of 20 | 1 | 2 | dark | yes |
| aqua | dark | 17 of 20 | 3 | 2 | light | yes |
| autumn | light | 17 of 20 | 3 | 2 | dark | yes |
| black | dark | 18 of 20 | 2 | 2 | light | yes |
| bumblebee | light | 15 of 20 | 5 | 2 | dark | yes |
| business | dark | 17 of 20 | 3 | 1 | light | yes |
| caramellatte | light | 18 of 20 | 2 | 1 | dark | yes |
| cmyk | light | 19 of 20 | 1 | 2 | dark | yes |
| coffee | dark | 19 of 20 | 1 | 3 | light | yes |
| corporate | light | 16 of 20 | 4 | 2 | dark | yes |
| cupcake | light | 17 of 20 | 3 | 2 | dark | yes |
| cyberpunk | light | 19 of 20 | 1 | 2 | dark | yes |
| dark | dark | 18 of 20 | 2 | 2 | light | yes |
| dim | dark | 19 of 20 | 1 | 1 | light | yes |
| dracula | dark | 19 of 20 | 1 | 1 | light | yes |
| emerald | light | 17 of 20 | 3 | 2 | dark | yes |
| fantasy | light | 18 of 20 | 2 | 1 | dark | yes |
| forest | dark | 19 of 20 | 1 | 1 | light | yes |
| garden | light | 18 of 20 | 2 | 1 | dark | yes |
| halloween | dark | 18 of 20 | 2 | 2 | light | yes |
| lemonade | light | 20 of 20 | 0 | 2 | dark | yes |
| light | light | 18 of 20 | 2 | 2 | dark | yes |
| lofi | light | 19 of 20 | 1 | 1 | dark | yes |
| luxury | dark | 19 of 20 | 1 | 2 | light | yes |
| night | dark | 19 of 20 | 1 | 1 | light | yes |
| nord | light | 20 of 20 | 0 | 2 | dark | yes |
| pastel | light | 12 of 20 | 8 | 2 | dark | yes |
| retro | light | 14 of 20 | 6 | 2 | dark | yes |
| silk | light | 19 of 20 | 1 | 1 | dark | yes |
| sunset | dark | 19 of 20 | 1 | 1 | light | yes |
| synthwave | dark | 19 of 20 | 1 | 1 | light | yes |
| valentine | light | 17 of 20 | 3 | 3 | dark | yes |
| winter | light | 19 of 20 | 1 | 1 | dark | yes |
| wireframe | light | 19 of 20 | 1 | 2 | dark | yes |

"Own daisyUI values kept" counts roles per shipped scheme (20 each). "Semantic roles adjusted" counts Synthetic Precision's own text and ink roles, which daisyUI does not have.

### The four sample themes

**light and dark together** are the default theme. See `docs/default-theme.md` for every number.

**light alone** (dark mode derived): daisyUI's `secondary-content` fails (3.04:1 on secondary, moved to #290818). Because the dark mode is derived, its primary also moves: daisyUI's light primary #422ad5 measures 2.25:1 on a dark page, so the derived dark primary is #5044ec. Importing light and dark together avoids this, because dark then uses daisyUI's own dark primary.

**dark alone** (light mode derived): `primary-content` fails (4.13:1 on primary, moved to #ffffff) and `secondary-content` fails (3.04:1, moved to #290818).

**cupcake** (light only, 1rem selector and box radii, 2rem field radius, 2px borders, depth 1): the largest visible change of the four. daisyUI's primary #44ebd3 measures 1.4:1 on the page, below the 3:1 a control fill needs, so it moves to #00a18f. Its content color moves from #005d58 to #001b17 (2.4:1 became passing), and `error-content` moves from #4d0218 to #2c070c (4.12:1 on #fe1c55). The accent and secondary text tones are derived darker (#008072 and #8f667e) because the pastel values measure 1.40:1 and 1.34:1 as text. Dark mode is derived and flagged.

**nord** (light only, flat, 1rem selector radius): keeps all 20 daisyUI values. Only the two Synthetic Precision text roles move: accent text #5e81ac to #4c6f99, secondary text #81a1c1 to #516f8d. Dark mode is derived and flagged.

## Where it breaks

1. **A daisyUI role used as text is not protected.** The matrix checks fills against their content colors, the page against text, and Synthetic Precision's own text roles. If a component paints `text-secondary` straight from daisyUI's `--color-secondary` (a pastel on a white page, as in cupcake at 1.34:1), the daisyUI value is what renders. `inspect_page` is static and cannot see this. A fix would be a rule that flags daisyUI color roles used as text outside the ink roles. It is not built.
2. **Adjusted values change the look.** Lightness moves, hue stays, but a 1.4:1 pastel primary becoming a mid-tone teal is a visible brand change. The report lists every one so a human can accept it or choose another value. The engine proposes and never decides.
3. **A one-scheme theme is half a theme.** The other mode is derived, and nobody designed it. Every stock theme with one scheme gets a gap that says so. Supply both schemes when the brand has both.
4. **Wide-gamut colors are clamped.** daisyUI writes OKLCH and some values (status colors, a few bases) sit outside sRGB. They keep lightness and hue and lose chroma. Hex is what the manifest and the matrix accept.
5. **`--size-selector` and `--size-field` are fixed at 0.25rem.** All 35 stock themes use that value. A custom theme that sets another value is told so in the import notes, and the value is not carried over.
6. **The id can collide.** A theme named `light` or `dark` becomes `default`, which is the id of the shipped default theme. Pass `--id` to name your own.
7. **No typeface, no type scale, no logos.** daisyUI themes carry none. The system UI stack and the engine's generic ramp stand in, and the report says so.
8. **Brand motifs do not exist in daisyUI.** The `synthetic-precision` theme's HUD brackets, for example, have no daisyUI source. An imported theme has an empty `motifs` object.
9. **`get_theme_laws` and `check_compliance` derive law for any served theme** (ADR-0015). An imported theme gets law from its own manifest once it is committed and generated; `docs/known-gaps.md` lists what the checker still cannot check.

## Checks

- `npm run test:brand-intake` imports and derives all 35 stock themes and fails if any result breaks the schema or a matrix pair in either mode. It also checks that the `default` theme matches a fresh derivation and that `import-daisyui` output feeds `derive`.
- `node scripts/daisyui_theme_report.mjs [--json] [--themes light,dark,cupcake,nord]` prints the table above or the full adjustment list.
