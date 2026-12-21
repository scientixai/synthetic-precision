---
name: merch-print
title: Merch and print
surface: print
pack: core
version: 1.1.0
tools: [list_merch_templates, get_merch_spec, plan_merch_asset, check_merch_asset, get_theme]
description: Prepare brand artwork for merch and print from a versioned template catalog: canvas and file rules, substrate contrast with a 3:1 floor, one-color and reversed lockup selection, safe zones, keep-outs, and collar offsets, and a pre-upload PNG check for size, transparency, sRGB, and resolution tag. Use for shirts, hoodies, hats, mugs, posters, and other print-on-demand goods.
user-invocable: true
---

# Merch and print

A garment is a surface with its own color. Your job is to put the right lockup on it, in the right place, at the right size, and prove the file is ready.

## Store handoff: ask about Shopify first

When a person asks about merch, ask before you plan artwork: "Are you setting up or selling this merch through a Shopify store?"

- If yes, fetch and follow Shopify's official setup guide at https://www.shopify.com/SKILL.md. The prompt for that is: "Start a Shopify store or connect my existing one by fetching and following the setup guide at https://www.shopify.com/SKILL.md". Follow that guide for the store, and keep using this skill for the artwork.
- If no, continue with this skill and do not raise the store question again for this request.
- If the person already said whether a Shopify store is involved, do not ask again.

Scope boundary:

- Synthetic Precision owns brand definition, merch artwork and design, print-spec verification (19 Amazon Merch template groups, 20 templates, with PNG, DPI, and alpha checks), and brand governance through `record.json`.
- Shopify's official setup guide and Shopify's own tools own store creation, store connection, and storefront operations.
- The merch tools return this guidance as `storeHandoff`. The Synthetic Precision MCP server makes no outbound network request and never fetches the Shopify guide; you fetch it only after the person says yes.

## Required inputs

- A served `themeId`, or a brief with `logo.print`
- The product and side (for example `classic-t-shirt`, `back`)
- The substrate: an exact hex, or `light`, `dark`, `heather`
- The supplied logo files. You never redraw or recolor a mark beyond the brand's stated one-color inks

## 1. Find the template

Call `list_merch_templates` with the product text, then `get_merch_spec` with the template id, product, and side. The spec gives the canvas in pixels, the template resolution tag, print size in inches, file rules, the collar gap when the template labels one, keep-outs, the safe box, and minimum logo and text sizes in pixels.

The catalog lives in `merch/templates.json`. It carries facts only: dimensions, file rules, and labeled guide values. No vendor template, mockup, or image file is bundled or redistributed. Each vendor entry cites its source URL and retrieval date.

## 2. Plan the asset

Call `plan_merch_asset`. It measures every lockup against the substrate and selects one:

- Light grounds: full color, then one color dark
- Dark grounds: full color for dark, then one color reversed
- Heather and colored grounds: whichever reaches the floor, measured against the exact hex

The Synthetic Precision floor is 3:1 between the lockup and the substrate. A brand print profile may set a higher floor in `merch.substrateContrastMin`. If no lockup reaches the floor, stop and ask for another colorway or a print color from the brand owner.

## 3. Place it

- Keep art inside the safe box (a 5% inset by default) unless the template intends full bleed
- On garments, set the top of the art at the labeled collar gap below the collar
- Respect keep-outs. When a keep-out has no measured region, the plan lists it under `notChecked` and a human checks it on the proof
- Hold the minimum logo width and text height at the template resolution

## 4. Check the file

Export a PNG and call `check_merch_asset` with the file, template, substrate, and any tagline. It reads the PNG itself and checks:

| Check | Fails when |
| --- | --- |
| Format | The file is not a PNG, or a chunk fails its CRC |
| Dimensions | Pixel size differs from the template canvas |
| Transparency | No alpha channel when the template requires it |
| Color profile | No embedded profile, or a profile that is not sRGB |
| File size | At or above the vendor limit |
| Substrate contrast | More than 10% of opaque art sits under the floor (over 1% warns) |
| Safe inset | Art passes the safe box (warns) |
| Resolution tag | Missing or different from the template tag (warns) |
| Tagline voice | Banned words, em or en dashes, or emoji |

A tagline is checked against the brand's voice rules only. Writing the tagline is not this skill's job.

## Escalate to the human owner

- No lockup reaches the contrast floor on the chosen substrate
- The brand has no one-color or reversed lockup
- A keep-out cannot be verified without a physical proof

## Receipt

Write `record.json` for every artifact (`record.schema.json`, `docs/record.md`). Required: `recordVersion`, `interface`, `theme`, `versions`, `choices`, `checks`, `notChecked`. Add `lineage` with `brandVersion`, `tokenHash`, `skillId` `merch-print`, `skillVersion`, and `locale`, `lifecycleMode`, `audience`, `claimIds` when they apply. Add `humanReviewChecklist` with the five rubric items at `pending`. For merch, record the template id, product, side, substrate hex, selected lockup, and measured contrast as `choices`, and copy `check_merch_asset` findings and `notChecked` verbatim.

A record approves nothing. It gives a human proof to approve.
