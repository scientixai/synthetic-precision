# CSS signal fixtures

Inputs for the framework-detection cases in `scripts/test_brand_intake.mjs`. Tests read these files and never touch the network.

| File | What it is |
| --- | --- |
| `bootstrap5-brand.css` | Invented. A Bootstrap 5 site for a fictional brand: stock Bootstrap 5.3 tokens with the primary and secondary overridden, a stock-only dark block, and components that use the overridden tokens. |
| `plain-brand.css` | Invented. A site with no framework for a fictional brand: type stacks wrapped in `var()`, one dominant fill, a second hue used as fills, and a third used only on edges. |
| `tailwind4.css` | Built here from `src/tailwind4.input.css` with the repo's Tailwind. |
| `daisyui5.css` | Built here from `src/daisyui5.input.css` with the repo's Tailwind and daisyUI. |

The two brand files are invented for these tests. They name no real company and copy no real site's CSS, so they carry no third-party rights.

Rebuild the two generated fixtures from the repo root:

```
npx tailwindcss -i scripts/fixtures/css-signals/src/tailwind4.input.css -o scripts/fixtures/css-signals/tailwind4.css
npx tailwindcss -i scripts/fixtures/css-signals/src/daisyui5.input.css -o scripts/fixtures/css-signals/daisyui5.css
```
