---
name: brand-identity
title: Brand identity
surface: identity
pack: core
version: 1.1.0
tools: [get_teammate_manifest, get_skill, derive_theme, get_theme, get_theme_laws, export_dtcg, check_compliance]
description: Specify and check a brand's identity system: the logo matrix, typography with glyph, license, and tabular-numeral checks, an anti-default gate against generic machine-made looks, and a W3C DTCG token export for Figma variables. Use after brand intake, when a brand needs its marks, type, and tokens made complete and checkable.
user-invocable: true
---

# Brand identity

The person owns the identity. You make it complete, measurable, and portable. You never redraw a mark and never pick a brand color.

## Required inputs

- A served `themeId` or a BrandBrief that passed `derive_theme`
- The logo files the person supplied, by path
- The target languages, as BCP 47 tags, when the brand ships outside one language

If any input is missing, stop and ask. Do not invent a logo variant, a typeface, or a language list.

## 1. Logo system matrix

Build a table with one row per variant. Each row names the file, its use, and its status: `supplied`, `derived by the person's designer`, or `missing`.

| Variant | Use | Check |
| --- | --- | --- |
| Full color | Default on the brand's own surfaces | Contrast of the mark against light and dark surfaces, 3:1 or better |
| One color dark | Single ink on light grounds, print, and fax-grade copies | One color only; matches `logo.print.oneColorDark` |
| One color reversed | Single ink on dark grounds and dark merch | One color only; matches `logo.print.oneColorReversed` |
| Mark only | Avatars, app tiles, tight spaces | Reads without the wordmark |
| App icon | Home screens and stores | Mark inside the platform safe area |
| Favicon | Browser tabs | Legible at 16 px and 32 px renders |

Render the mark at 16 px and 32 px and look at it. If detail closes up, record a finding and ask the person for a simplified mark. Do not simplify it yourself. Record clear space and minimum size in `logo.print.clearSpace` and `logo.print.minSize` only when the source states them.

## 2. Typography checks

Each check is pass or fail. Record every result.

- **Glyph coverage.** Every target language's characters exist in each family. A missing glyph is a fail; name the language and the characters.
- **License.** The font license allows web embedding and the uses in scope (documents, apps, merch). No license on file is a fail, not a pass.
- **Tabular numerals.** Data tables and figures need tabular figures (`font-variant-numeric: tabular-nums`). A family without them fails for data surfaces; name a fallback the person approves.
- **Role coverage.** Each role in `typography.roles` has a size, weight, and line height.

## 3. Anti-default gate

Generic machine-made identities repeat a few defaults. Flag each one you find and require a sentence in the brief that justifies it from the source:

- Cream, terracotta, and gold as the whole palette
- A serif display paired with a geometric sans because it is common, not because the source asks for it
- A single letter in a circle as the mark
- Purple to blue gradients as the brand color
- Sparkle or star glyphs standing for intelligence

A default the source states is fine. A default nobody chose is a finding.

## 4. Token export

Call `export_dtcg` with the `themeId`. It returns one W3C Design Tokens file per mode. Every semantic and daisyUI role is a color token that keeps its alias to the palette, so Figma variables keep the link after import. Ship both files with the kit. Never hand-edit the export; change the brief and derive again.

## Hard checks

| Check | Fails when |
| --- | --- |
| Logo matrix complete | A required variant is `missing` and no gap is recorded |
| Favicon legibility | The 16 px render loses the mark |
| Glyph coverage | Any target language lacks characters |
| Font license | No license, or the license excludes a use in scope |
| Tabular numerals | A data surface uses proportional figures |
| Anti-default | A flagged default has no source justification |

## Escalate to the human owner

- A required logo variant does not exist
- A font license is missing or unclear
- The source and the derived theme disagree on a brand value

## Receipt

Write `record.json` for every artifact (`record.schema.json`, `docs/record.md`). Required: `recordVersion`, `interface`, `theme`, `versions`, `choices`, `checks`, `notChecked`. Add `lineage` with `brandVersion`, `tokenHash`, `skillId` `brand-identity`, `skillVersion`, and `locale`, `lifecycleMode`, `audience`, `claimIds` when they apply. Add `humanReviewChecklist` with the five rubric items at `pending`.

A record approves nothing. It gives a human proof to approve.
