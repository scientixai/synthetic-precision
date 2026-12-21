# Example Biotech showcase

Example Biotech is a fictional life sciences company, made up to show what Synthetic Precision does with one brand. Its programs, data, people, and address are illustrative. Nothing here describes a real company or a real therapy.

The pack starts where a brand manager starts: a brand guidelines PDF dropped into a folder. From that file, Synthetic Precision derives one token set, and every artifact here reads from it: a component kitchen sink, a website, a flyer, a brochure, a business card, and three merch files. Change the brief, rebuild, and every artifact follows.

`examples/briefs/example-biotech.brief.json` is a smaller, unrelated test brief that happens to share the id. This folder is the full showcase.

## The flow

```
source/brand.pdf                      the dropped brand guidelines (2 pages)
  -> source/example-biotech.brief.json  the BrandBrief read from it, every rule cited to a page
  -> sp kit                             theme.json, theme.css, design.md, derivation-report.json,
                                        kitchen sink, engine stylesheet
  -> artifacts/                         website, print, and merch, all on that theme
  -> checks and record                  validate_theme, inspect_page, check_compliance,
                                        check_merch_asset, export_dtcg, check_portfolio_collision,
                                        then sp-output/record.json
```

The brief cites `brand.pdf` by its sha256 hash; the kit never copies the PDF. Contrast is checked at derivation time: this brand needed no adjustment in either mode, and the four details the source does not state (an accent color, font files, the display face, and the layout scale) are listed as gaps in `sp-output/kit/design.md` for a person to decide.

## What is in the folder

| Path | What it is |
| --- | --- |
| `source/brand.pdf` | The brand guidelines, the only input a brand manager supplies |
| `source/example-biotech.brief.json` | The BrandBrief: palette, type roles, shape, voice, registers, rules, logos |
| `source/logos/` | The six brand SVGs: lockup and emblem, each in light, dark, and mono |
| `sp-output/kit/` | What `sp kit` writes: `theme.json`, `theme.css`, `synthetic-precision-engine.css`, `design.md`, `derivation-report.json`, `brand-brief.json`, logo copies |
| `sp-output/tokens.dtcg.json` | W3C Design Tokens (DTCG 2025.10) for both modes, ready for Figma variables |
| `sp-output/merch-receipts.json` | The merch plan and the `check_merch_asset` result for each PNG |
| `sp-output/runtime-report.json` | Every check result in one file |
| `sp-output/record.json` | The interface record: choices, the rules behind them, checks, what was not checked, lineage |
| `artifacts/kitchen-sink.html` | Every catalog component in the brand, light and dark |
| `artifacts/website/index.html` | A one-page company site |
| `artifacts/print/` | Flyer (letter), tri-fold brochure (letter landscape, 2 pages), business card (3.5 by 2 in, front and back): HTML source and rendered PDF |
| `artifacts/merch/` | Tee front (4500 by 5400), tote (2925 by 2925), and tumbler wrap (3000 by 1400): HTML artboard and print-ready transparent PNG, 300 ppi, sRGB |
| `artifacts/shared/eb-layout.css` | Layout only; every color, radius, and font comes from SP variables |
| `build/build.mjs` | Rebuilds `sp-output/` and the kitchen sink and runs every check |
| `build/render.mjs` | Renders the PDFs and merch PNGs from their HTML with headless Chrome |

Every web and print artifact links the same two stylesheets, `sp-output/kit/synthetic-precision-engine.css` and `sp-output/kit/theme.css`, and writes the two-attribute contract (`data-theme="example-biotech"` plus `data-mode`). Open any HTML file straight from disk; nothing loads from the network.

## Play with it

From the repository root:

```sh
npm ci
npm run build:engine
```

Run `sp kit` on the brief yourself, into a scratch project:

```sh
node bin/sp.mjs kit examples/example-biotech/source/example-biotech.brief.json --project /tmp/eb-play --no-index
open /tmp/eb-play/sp/themes/example-biotech/kitchen-sink.html
```

Rebuild this folder and run every check (`validate_theme`, `inspect_page`, `check_compliance`, voice, contrast, `check_portfolio_collision`, `check_merch_asset`, and the record schema). It exits non-zero if any check fails:

```sh
node examples/example-biotech/build/build.mjs
```

Check one merch file against its template:

```sh
node bin/sp.mjs merch check examples/example-biotech/artifacts/merch/example-biotech-tee-front-4500x5400.png \
  --template amazon-merch-4500x5400 --substrate "#0B1F3A" --tagline "Precision RNA therapeutics. Boston, MA"
```

Export the design tokens. The `export_dtcg` MCP tool and `sp export dtcg` serve the themes this package ships, so for a brand intake theme call the same library function on the kit's manifest. `build.mjs` does this and writes `sp-output/tokens.dtcg.json`:

```js
import fs from "node:fs";
import { exportDtcg } from "./lib/brand_runtime.mjs";
import { resolveMode } from "./lib/theme_css.mjs";
const manifest = JSON.parse(fs.readFileSync("examples/example-biotech/sp-output/kit/theme.json", "utf8"));
const generated = { ...manifest, modes: { light: resolveMode(manifest, "light"), dark: resolveMode(manifest, "dark") } };
const tokens = exportDtcg({ themeId: manifest.name, manifest, generated, mode: "both" });
```

Render the print and merch files again after you change their HTML (needs Chrome or Chromium, `CHROME_PATH` if it is not in a standard place):

```sh
node examples/example-biotech/build/render.mjs
node examples/example-biotech/build/build.mjs
```

The artifacts name Instrument Sans, IBM Plex Sans, and IBM Plex Mono, all under the SIL Open Font License. No font file is bundled; install the families to match the committed renders, or the pages fall back to system fonts.

## Make it yours

1. Edit `source/example-biotech.brief.json`: swap the palette, the type roles, the radius, or the banned words.
2. Run `node examples/example-biotech/build/build.mjs`. The theme, the kitchen sink, the tokens, and the record are rebuilt; the website and print pages pick up the new theme the next time you open them.
3. Run `render.mjs` for new PDFs and merch PNGs, then `build.mjs` again so the merch checks measure them.

If a color you choose cannot meet contrast, derivation moves its lightness, keeps its hue, and records the adjustment in `derivation-report.json` and `design.md` for a person to accept or reject.

## What the checks do not decide

`record.json` lists what no check here covers: print color on paper and garments (CMYK and Pantone values in the PDF are reference values), the rights to the mark and the fonts, and a person's look at every rendered page. The record approves nothing. Its human review checklist starts as pending.

Synthetic Precision is by Scientix.ai Inc., under the Apache License 2.0. Example Biotech is fictional.
