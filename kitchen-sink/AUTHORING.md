# Kitchen-sink fragment authoring contract

One HTML fragment per catalog entry lives in `kitchen-sink/components/<slug>.html`.
The slug is the entry's fixture directory name (`fixtures/<slug>/`). The page
builder (`lib/kitchen_sink.mjs`) wraps each fragment in a titled section, so a
fragment carries only the demonstrations.

A fragment shows the main pieces of the component in one place: the base form,
its color variants, its sizes, its style variants (outline, soft, dash, ghost
where the component has them), and its notable states (disabled, active,
loading, open). The page must render under any conforming theme in light and
dark mode, so every rule below is a hard rule and is machine checked by
`npm run check:kitchen-sink`.

## Hard rules

1. Fragment only: no `<html>`, `<head>`, `<body>`, `<style>`, `<script>`,
   `<link>`, or HTML comments.
2. No `style=` attributes. The single exception is daisyUI's documented
   custom-property API for a component value, written exactly as upstream
   documents it: `style="--value:70"` (radial progress, countdown) and
   `style="--size:..."` / `style="--thickness:..."`. Nothing else.
3. No color literals anywhere: no hex, `rgb()`, `hsl()`, `oklch()`, named
   colors, and no Tailwind palette utilities (`bg-blue-500`, `text-gray-600`,
   `bg-white`, `text-black`). Color comes only from daisyUI semantic classes
   and utilities: `bg-base-100/200/300`, `text-base-content`, `bg-primary`,
   `text-primary-content`, `border-base-300`, `text-error`, and so on.
   Opacity modifiers on those are fine (`text-base-content/70`).
4. No arbitrary-value utilities that carry a color, radius, or shadow
   (`bg-[#123456]`, `rounded-[3px]`, `shadow-[...]`). Rounded corners come
   from the component classes or `rounded-box`, `rounded-field`,
   `rounded-selector`, `rounded-full`.
5. No external requests: no `http://` or `https://` in `src`, `href`,
   `srcset`, or `url()`. Links use `href="#"`. No remote images. Where an
   image is needed, use a token-colored placeholder block such as
   `<div class="bg-neutral text-neutral-content grid place-items-center ...">`
   with initials or a short label, or an inline `<svg>` drawn with
   `currentColor` (`fill="currentColor"` or `stroke="currentColor"`).
6. Classes are daisyUI 5.7.16 classes (see the entry's `classes` list in
   `catalog-parts/<slug>.entry.json` and `daisyui/classes.gen.json`) plus
   Tailwind 4 layout, spacing, sizing, and typography utilities.
7. Every `id`, `for`, `name`, `aria-controls`, `aria-labelledby`, and anchor
   target is prefixed `ks-<slug>-` so fragments never collide on one page.
8. Keep each catalog entry's accessibility obligations (`a11y.obligations` in
   its entry file): labels bound to controls, accessible names on icon
   buttons, `aria-current`, table header scope, and so on.
9. Components that position themselves against the viewport (toast, dock,
   fab, drawer, an open modal, anything `fixed`) sit inside
   `<div class="ks-stage">...</div>`. The page stylesheet makes `ks-stage` a
   containing block with a minimum height so the demo stays inside its
   section. Prefer the CSS-only interaction patterns upstream documents
   (checkbox or `<details>` driven) since the page ships no component script.
   Never draw a modal or drawer in its open state (`modal-open`, a `.modal`
   dialog with `open`, a checked `modal-toggle` or `drawer-toggle`): daisyUI
   locks page scroll on the root while one is open, and the stage does not
   contain that. To show an open modal, wrap the `modal-box` in
   `<div class="ks-modal-static" role="dialog">`, adding `modal-top`,
   `modal-bottom`, `modal-start`, or `modal-end` for placement.
10. Copy is real, plain, and brand neutral: a company running a product
    launch, a team workspace, billing, scheduling. Write `{{brand}}` wherever
    the company name appears. No lorem ipsum, no emoji, no em dashes, no
    en dashes, no clinical or pharmaceutical content, no real company or
    person names.
11. Group demonstrations with plain layout wrappers such as
    `<div class="flex flex-wrap items-center gap-3">` and separate groups
    with `<div class="space-y-6">`. A group may be captioned with
    `<p class="ks-caption">Sizes</p>`.
12. Keep a fragment under about 150 lines. Show breadth, not repetition.
