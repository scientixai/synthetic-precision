---
name: web-ui
title: Web interface
surface: web
pack: core
version: 1.1.0
tools: [get_engine_contract, get_theme_laws, get_theme, list_catalog, get_component, validate_composition, check_compliance, inspect_page]
description: Build web interfaces in a brand with Synthetic Precision: the derived light and dark role set (116 color roles across both modes), the component catalog, and hard checks for WCAG contrast, color-blind safety, and duplicate-component or variant drift. Use for any page, app screen, or component in a served theme.
user-invocable: true
---

# Web interface

The engine owns the grammar. The theme owns the expression. You compose from the catalog and prove it with checks.

## Required inputs

- A served `themeId` and the modes to render (`light`, `dark`, or `system`, which means both)
- The page purpose, in one sentence
- The content, supplied by the person or their source

## 1. Load the law

Call `get_engine_contract`, then `get_theme_laws` and `get_theme` for the theme. The theme carries 58 color roles per mode: 38 semantic roles and 20 daisyUI roles, 116 in all across light and dark. Style with roles only. A raw hex in markup is a fail.

## 2. Compose from the catalog

Call `list_catalog` and `get_component` for markup. Use `list_page_blueprints` for structure. Write a composition plan and call `validate_composition` before you render.

## 3. Drift checks

Drift starts with one invented variant. Before you finish:

- **Duplicate components.** Two components doing one job (two card styles, two button shapes for the same action) is a fail. Keep the catalog one.
- **Off-catalog variants.** A class, size, or color combination the catalog does not list is a fail. List it in the receipt so the reviewer sees it first.
- **One primary action per page.** Section actions are secondary. Repeated card actions are tertiary.

## 4. Accessibility checks

- **Contrast.** Text 4.5:1, large text and UI boundaries 3:1, in every rendered mode. The engine reports the matrix; `check_compliance` checks snippets.
- **Color-blind safety.** Meaning never rides on color alone. Status pairs (success and error, for example) carry an icon or a word. Simulate protanopia, deuteranopia, and tritanopia for charts and status sets and record what you checked.
- **Focus and motion.** Focus is visible. Motion honors reduced motion.

## 5. Inspect

Call `inspect_page` on the finished HTML. Done means no errors. Carry its `notChecked` list into the receipt.

## Hard checks

| Check | Fails when |
| --- | --- |
| Roles only | Any raw color literal in markup |
| Composition | `validate_composition` returns invalid |
| Drift | A duplicate component or off-catalog variant exists |
| Contrast | Any pair falls under its threshold in any mode |
| Color alone | Meaning depends on hue only |
| Inspection | `inspect_page` reports an error |

## Escalate to the human owner

- The content needs a component the catalog does not have
- A brand color fails contrast and the only repair moves the brand value

## Receipt

Write `record.json` for every artifact (`record.schema.json`, `docs/record.md`). Required: `recordVersion`, `interface`, `theme`, `versions`, `choices`, `checks`, `notChecked`. Add `lineage` with `brandVersion`, `tokenHash`, `skillId` `web-ui`, `skillVersion`, and `locale`, `lifecycleMode`, `audience`, `claimIds` when they apply. Add `humanReviewChecklist` with the five rubric items at `pending`. List every off-catalog variant first in `checks` so the reviewer sees drift before anything else.

A record approves nothing. It gives a human proof to approve.
