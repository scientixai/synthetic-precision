# Motion

How to add motion to an interface built with Synthetic Precision. These rules
apply in every theme and every mode.

## Motion tokens

Use the motion tokens. Never hard-code a duration or an easing.

| Token | Value | Use |
| --- | --- | --- |
| `--sp-state-change-duration`, `--sp-state-change-ease` | 150ms, ease-out | Hover, focus, pressed, checked, and other state feedback |
| `--sp-surface-enter-duration`, `--sp-surface-enter-ease` | 220ms, cubic-bezier(0.2, 0, 0, 1) | A menu, drawer, modal, or toast opening |
| `--sp-surface-exit-duration`, `--sp-surface-exit-ease` | 140ms, cubic-bezier(0.3, 0, 1, 1) | The same surface closing |
| `--sp-reveal-duration`, `--sp-reveal-ease`, `--sp-reveal-distance` | 480ms, cubic-bezier(0.16, 1, 0.3, 1), 12px | A section or element appearing once, with a short rise |
| `--sp-draw-duration`, `--sp-draw-ease` | 1000ms, cubic-bezier(0.16, 1, 0.3, 1) | An SVG line or diagram path drawing itself in |
| `--sp-stagger-step` | 60ms | The delay between items in a revealed group; cap the steps so the group finishes within about 600ms |

The brand tokens live in `tokens/synthetic-precision.css`. Every theme also
carries the neutral `--duration-fast`, `--duration-base`, and
`--duration-slow` tokens from `tokens/spacing.css`. A theme from brand
intake can define its own values for the `--sp-` motion tokens in its
companion token file; the names stay the same.

## Rules

1. **Motion explains a change.** Use it for a state change, a surface entering
   or leaving, a reveal, or a line being drawn. No decorative loops, no
   parallax, and no autoplaying motion next to reading text.
2. **Hover changes color, border, or glow only.** No lift, scale, tilt, or
   other movement on hover. `hover3d` stays restricted.
3. **Animate opacity and transform only**, so motion never shifts layout.
   Reserve the space an element needs before it moves.
4. **Content is visible without motion.** Nothing is hidden in the HTML
   waiting for an animation, so crawlers, visitors without JavaScript, and
   visitors who turn motion off all see the full page.
5. **Reduced motion is always honored.** See the next section.

## Reduced motion

`prefers-reduced-motion: reduce` is honored regardless of the theme's motion
profile. The engine ships one global rule, in `engine-base.css` and in every
theme stylesheet written by brand intake: under reduced motion, every motion
duration and delay token is 0ms, every transition and animation finishes at
once and runs once, and entrance transforms are removed. Elements marked
`.sp-reveal` or `data-sp-reveal` show fully opaque with no offset, and
`.sp-draw` or `data-sp-draw` lines show fully drawn.

Every animation still needs to end on its final state, because that is what
reduced motion shows. No content may depend on a motion effect to be
readable.

## CSS first

Prefer CSS and the Web Animations API. Reveals, staggered entrances, and
SVG line drawing (`stroke-dashoffset`) are a few lines of CSS and need no
library.

When a sequence is too complex for CSS, such as branching SVG drawing or a
multi-step timeline, Anime.js (MIT) is the single optional runtime engine.
Load it only on the pages that use it, self-host it, keep it off by default
under reduced motion (for example through its Scope `mediaQueries`), and
record its MIT notice in the third-party notices. Do not add a second
animation library.
