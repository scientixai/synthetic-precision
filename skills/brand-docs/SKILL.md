---
name: brand-docs
title: Brand documents
surface: documents
pack: core
version: 1.1.0
tools: [get_theme, get_theme_laws, get_writing, export_dtcg]
description: Produce on-brand documents and decks (executive PDFs, research papers, briefs, one-pagers, slides, spreadsheets, and charts) with a mandatory distribution and license mode, surface-aware color and wordmark pairing, a layout and visual QA gate logged in the receipt, an auto-generated brand guidelines book with mark-specific misuse rules, and a portable on-brand skill export with refusal rules.
user-invocable: true
---

# Brand documents

A document is read on paper, on a laptop, and in a projector's glare. The brand has to hold on all three.

## Required inputs

- A served `themeId`
- The document type: executive PDF, research paper, brief, one-pager, deck (`.pptx`), document (`.docx`), spreadsheet (`.xlsx`), or chart
- **The distribution and license mode.** Ask for it before you write anything. One of:

| Mode | Header | Footer |
| --- | --- | --- |
| `Confidential / NDA` | Confidential, with the counterparty when given | No open license |
| `Internal Draft` | Internal draft, not for distribution | No open license |
| `Public CC BY 4.0` | None | CC BY 4.0 license line and attribution |
| `Public, all rights reserved` | None | Copyright line |

A confidentiality header and an open-license footer never appear together. If the content and the mode conflict (customer names in a public paper, for example), stop and escalate.

## 1. Surface-aware color and wordmark pairing

- Paper and white pages use light-mode roles. High-luminance dark-mode colors (a bright cyan meant for a near-black ground) never land on white paper
- Dark slides use dark-mode roles and the reversed or dark-ground wordmark
- Pair the wordmark variant with the ground it sits on: the light-ground mark on light pages, the dark-ground mark on dark slides. Never place a mark on a ground the brand did not specify
- Charts use the theme's chart order and pass 3:1 between adjacent series and against the ground

## 2. Layout and visual QA gate

Every item is pass or fail and goes in the receipt:

| Check | Fails when |
| --- | --- |
| Sentence-case headings | A heading is title case or all caps, unless the brand states otherwise |
| No orphan headings | A heading sits alone at the bottom of a page or column |
| No clipped tables | A table runs past the margin or splits a row across pages without a repeated header |
| No overflow pages | A page exists only for overflow text or a single line |
| Mode header and footer | Missing, or both confidential and open-license marks present |
| Contrast | Text under 4.5:1 on its ground |
| Voice | Banned words, em or en dashes, or emoji where the brand bans them |

## 3. Brand guidelines book

Generate the guidelines book from the theme, never from memory: logo matrix, clear space and minimum size, color roles for both modes, type roles, and voice. Include mark-specific misuse rules drawn from the brand's own marks:

- Do not recolor the mark outside its stated inks
- Do not stretch, rotate, outline, or add effects
- Do not place the mark on a ground below 3:1
- Do not rebuild the wordmark in a live font

Each misuse rule shows the rule in words. Visual examples come from the person's designer.

## 4. Portable on-brand skill

Export a short `/on-brand` skill the person can load in any harness. It carries the theme id, the role list, the voice rules, and refusal rules:

- Refuse to change a brand color, a mark, or a locked rule
- Refuse to mark a document approved
- Refuse to publish content whose distribution mode is missing

## Escalate to the human owner

- The distribution mode is missing or conflicts with the content
- A required wordmark variant for the ground does not exist
- A table or figure cannot fit without clipping and needs an editorial cut

## Receipt

Write `record.json` for every artifact (`record.schema.json`, `docs/record.md`). Required: `recordVersion`, `interface`, `theme`, `versions`, `choices`, `checks`, `notChecked`. Add `lineage` with `brandVersion`, `tokenHash`, `skillId` `brand-docs`, `skillVersion`, and `locale`, `lifecycleMode`, `audience`, `claimIds` when they apply. Add `humanReviewChecklist` with the five rubric items at `pending`. For documents, record the distribution and license mode as the first `choices` entry and every layout and visual QA result in `checks`.

A record approves nothing. It gives a human proof to approve.
