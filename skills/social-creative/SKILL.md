---
name: social-creative
title: Social and editorial visuals
surface: social
pack: core
version: 1.1.0
tools: [get_theme, get_theme_laws, inspect_page, check_compliance]
description: Build token-bound visual templates in HTML, CSS, or SVG for LinkedIn, X, Reels and Shorts, carousels, and editorial figures (16:9, 1.91:1, 1:1, 4:5, 9:16), with platform safe zones, contrast floors, logo sizing, product-to-social UI parity, banned-word visual QA, and four hard anti-slop guardrails. Visual expression and QA only; it does not write posts, threads, or captions.
user-invocable: true
---

# Social and editorial visuals

A social frame is small, cropped, and seen for a second. The brand has to read anyway. This skill shapes the visual. It does not write the post.

## Required inputs

- A served `themeId`
- The format: `16:9`, `1.91:1`, `1:1`, `4:5` (feed and carousel), or `9:16` (Reels, Shorts, Stories)
- The claim the visual supports, in one sentence, and its source when it is a fact
- The surface: platform feed, carousel, or editorial figure inside an article

## 1. Build from tokens

Every frame is HTML, CSS, or SVG that reads the theme's roles. No raw hex, no off-theme font, no off-grid spacing. Product UI shown in a frame renders from the same catalog components and tokens as the product, so the frame cannot drift from the real interface.

## 2. Aspect-safe layout

| Format | Use | Safe zone |
| --- | --- | --- |
| 16:9 and 1.91:1 | Link cards, X and LinkedIn spotlights, video | Keep text and marks inside a 5% inset |
| 1:1 | Feed posts | 5% inset |
| 4:5 | Feed and carousel slides | 5% inset; slide numbers in the same place on every slide |
| 9:16 | Reels, Shorts, Stories | Keep text out of the top 14% and bottom 20%, where platform controls sit, and 6% from each side |

Logo: at least the brand's minimum size, inside the safe zone, on a ground of 3:1 or better.

## 3. Four anti-slop guardrails

These are hard. Each failure stops the frame.

1. **No headline baked onto editorial figures.** A figure inside an article carries labels and data, not the headline. The claim lives in the prose.
2. **No decorative crutches.** No short accent brow lines under headings, no gratuitous gradient blobs, no fake blank write-in form lines, no sparkle glyphs.
3. **Surface-aware grounds.** Editorial diagrams ship on transparent backgrounds so they sit on the host page's light or dark ground; check contrast against both. 9:16 frames pass the mobile safe-zone check and the contrast floor (text 4.5:1, marks and UI 3:1).
4. **Visual variety matched to the claim.** Pick the form the claim needs: a sourced chart for a number, a hub diagram for a system, a decision table for a choice, a matrix for two axes, a process line for a sequence. Two frames in a row with the same form need a reason.

## 4. Visual QA

| Check | Fails when |
| --- | --- |
| Tokens only | Any raw color, font, or spacing literal |
| Safe zone | Text or mark crosses the safe zone for the format |
| Contrast | Text under 4.5:1, marks or UI under 3:1, on any ground the frame may land on |
| Logo size | Under the brand minimum |
| UI parity | Product UI in the frame differs from the shipped components |
| Banned words | On-image text uses a banned word, an em or en dash, or emoji |
| Anti-slop | Any of the four guardrails fails |
| Source | A number or fact on the frame has no source |

## Out of scope

Post copy, threads, captions, hashtags, scheduling, targeting, and repurposing one input into many posts. Hand those back to the person.

## Escalate to the human owner

- The claim has no source
- The brand has no mark variant for the frame's ground
- The format cannot hold the content without breaking the safe zone

## Receipt

Write `record.json` for every artifact (`record.schema.json`, `docs/record.md`). Required: `recordVersion`, `interface`, `theme`, `versions`, `choices`, `checks`, `notChecked`. Add `lineage` with `brandVersion`, `tokenHash`, `skillId` `social-creative`, `skillVersion`, and `locale`, `lifecycleMode`, `audience`, `claimIds` when they apply. Add `humanReviewChecklist` with the five rubric items at `pending`. For each frame, record the format, the claim's source, and each anti-slop guardrail result.

A record approves nothing. It gives a human proof to approve.
