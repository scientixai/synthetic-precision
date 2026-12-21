# Example Atelier: Style Reference
> Warm paper studio with ink headlines and one moss accent

**Theme:** light

Example Atelier is a fictional brand written for this example. It sets near-black ink type on a warm paper canvas (#faf8f4), with one moss green (#2f6b4f) reserved for primary actions. Cards sit on a sand surface (#f1ede6) with 1px hairline borders (#e3ddd3) and no shadows. Headlines use Fraunces at weight 600; body text, buttons, and labels use Source Sans 3.

## Tokens: Colors

| Name | Value | Token | Role |
|------|-------|-------|------|
| Paper | `#faf8f4` | `--color-paper` | Page canvas, card surfaces |
| Sand | `#f1ede6` | `--color-sand` | Section bands, secondary card surfaces |
| Hairline | `#e3ddd3` | `--color-hairline` | Borders, dividers |
| Ink | `#1d1b18` | `--color-ink` | Primary text, headings |
| Slate | `#5f5a52` | `--color-slate` | Body text, muted descriptions |
| Moss | `#2f6b4f` | `--color-moss` | Primary action fill, links |
| Clay | `#b4552d` | `--color-clay` | Secondary accent, data highlights |

## Tokens: Typography

### Fraunces: Display and headings only
- **Weights:** 600
- **Sizes:** 32px, 40px, 56px

### Source Sans 3: Body, navigation, buttons, labels
- **Weights:** 400, 600
- **Sizes:** 12px to 18px

### JetBrains Mono: Code and data labels
- **Weights:** 400

### Type Scale

| Role | Size | Line Height | Weight |
|------|------|-------------|--------|
| display | 56px | 1.1 | 600 |
| heading | 40px | 1.15 | 600 |
| heading-sm | 32px | 1.2 | 600 |
| body-lg | 18px | 1.6 | 400 |
| body | 16px | 1.6 | 400 |
| label | 14px | 1.3 | 600 |
| caption | 12px | 1.3 | 600 |

## Tokens: Spacing & Shapes

**Base unit:** 4px
**Density:** comfortable

### Border Radius

| Element | Value |
|---------|-------|
| buttons | 6px |
| inputs | 6px |
| cards | 12px |

### Layout

- **Page max-width:** 1200px
- **Section gap:** 96px
- **Card padding:** 32px
- **Element gap:** 8px to 16px

## Components

### Filled Button
**Role:** Primary action
Moss (#2f6b4f) fill, paper text, 6px radius, Source Sans 3 14px/600.

### Outline Button
**Role:** Secondary action
Transparent fill, ink text, 1px ink border, 6px radius.

### Studio Card
**Role:** Content panel
Sand (#f1ede6) fill, 12px radius, 1px hairline border, no shadow.

## Do's and Don'ts

### Do
- Use moss only for primary actions and links.
- Separate sections with 1px hairline borders rather than shadows.

### Don't
- Do not add drop shadows; the system is flat.
- Do not use clay for body text.

## Surfaces

| Level | Name | Value | Purpose |
|-------|------|-------|---------|
| 1 | Paper | `#faf8f4` | Base page background |
| 2 | Sand | `#f1ede6` | Section bands and cards |

## Elevation

- **Cards and buttons:** none; 1px hairline borders carry separation.

## Layout

A single centered column, 1200px wide, with generous 96px gaps between sections. One main visual per section.

## Agent Prompt Guide

**Quick Color Reference**
- text: #1d1b18 (primary), #5f5a52 (body)
- background: #faf8f4 (canvas), #f1ede6 (card surface)
- primary action: #2f6b4f
