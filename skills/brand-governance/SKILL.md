---
name: brand-governance
title: Brand governance
surface: governance
pack: core
version: 1.1.0
tools: [get_teammate_manifest, resolve_brand_brief, check_portfolio_collision, check_expression_guards, validate_theme, check_compliance]
description: Govern how a brand system changes and how a portfolio of brands stays coherent: ownership models, the proposal-to-release lifecycle, semantic versioning and deprecation, the five-point human review rubric, portfolio visual and verbal collision checks, and acquired-brand delta audits. Use when a team proposes a change to brand rules, adds a sibling brand, or onboards an acquired brand.
user-invocable: true
---

# Brand governance

Policy is not enforcement. Synthetic Precision enforces what the policy says: versioned tokens, locked rules, deprecations, and receipts. You draft the policy and run the checks. People own it.

## Required inputs

- The brand or portfolio in scope, as served theme ids or briefs
- The named owners, from the person. Never invent an owner

## 1. Ownership model

Draft one of these with the person and record their choice:

| Model | Who decides foundations | Who decides surfaces |
| --- | --- | --- |
| Centralized | One brand team | The same team |
| Federated | A council of product brand owners | Each product brand |
| Hybrid | A central team owns foundations and locks | Product teams own surface extensions within the locks |

Foundations are the master brief and its `locks`. Surface extensions are child briefs that `extends` the master.

## 2. Proposal to release

1. **Proposal.** What changes, why, and who asked
2. **Reuse check.** Does the catalog or the brief already cover it
3. **Accessibility check.** Contrast and color-blind safety in both modes
4. **Token check.** `validate_theme` passes; no raw values
5. **Human review.** The five-point rubric below, by a named owner
6. **Release.** A version bump, a changelog line, and a receipt

## 3. Versioning and deprecation

- **Patch.** A fix that changes no rendered value a consumer relies on
- **Minor.** A new role, variant, or rule that changes nothing existing
- **Major.** A changed or removed role, color, mark, or locked rule

Released versions are immutable. Deprecate before removing: mark it, name the replacement, give a removal version, and keep it working until then.

## 4. Five-point human review rubric

| Item | Question |
| --- | --- |
| Stylistic integrity | Does it read as this brand in type, color, shape, and imagery? |
| Compositional balance | Is the hierarchy clear, with no crowding at the edges? |
| Legal, claim, and attribution compliance | Are claims sourced, marks used correctly, and third-party material licensed? |
| Brand alignment | Does it serve the stated voice, audience, and lifecycle mode? |
| Design-system drift | Catalog components and tokens only, with no invented variants? |

Each item starts `pending`. Only a human sets `pass` or `fail`.

## 5. Portfolio checks

- **Inheritance.** `resolve_brand_brief` merges master, division, product, and locale briefs and flags any child override of a locked value
- **Visual collision.** `check_portfolio_collision` compares sibling brands' primary, secondary, and accent in both modes and flags pairs too close to tell apart
- **Verbal collision.** Compare taglines, product descriptors, and banned-word lists across siblings by reading them. Overlap is a human call
- **Acquired-brand delta audit.** Extract the acquired brand with brand intake, then list every delta against the master: colors, type, marks, voice, and rules. Draft a phased migration plan that keeps the acquired brand's equity where the owners say so

## Escalate to the human owner

- No owner is named for a decision
- A change is major and the proposal calls it minor
- A collision is flagged between sibling brands

## Receipt

Write `record.json` for every artifact (`record.schema.json`, `docs/record.md`). Required: `recordVersion`, `interface`, `theme`, `versions`, `choices`, `checks`, `notChecked`. Add `lineage` with `brandVersion`, `tokenHash`, `skillId` `brand-governance`, `skillVersion`, and `locale`, `lifecycleMode`, `audience`, `claimIds` when they apply. Add `humanReviewChecklist` with the five rubric items at `pending`. For a release, record the version bump, the deprecations, and the named reviewer for each rubric item.

A record approves nothing. It gives a human proof to approve.
