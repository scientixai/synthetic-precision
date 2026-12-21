# The per-interface record

**Status:** Accepted. Bo Lora merged this specification in PR #26 on 2026-12-16, which settles the record format, where it lives, and how a brand manager reads it.
**Date:** 2026-12-16
**Related:** ADR-0012 (v1 is agent first, and every interface ships with its record), ADR-0015 (rule levels and gap reporting), `docs/product-definition.md`
**Schema:** [`record.schema.json`](../record.schema.json), `$id` `https://syntheticprecision.design/schemas/record.schema.json`
**Example:** [`record-tests/valid.record.json`](../record-tests/valid.record.json)

## What the record is

Synthetic Precision v1 promises that every interface comes out on brand with a record of the rule behind each choice (ADR-0012). The per-interface record is that record. It is one JSON file for one interface, written by the agent that built the interface, that says:

- which interface it covers, and which files make it up;
- which theme, modes, and contract versions it was built with;
- each choice a rule drove, the rule or rules behind it, and why the choice follows them;
- the check results for the interface, with what happened to each finding;
- what was not checked, and why.

The record is evidence for the brand manager, who owns the brand and approves the result. It is written so a person can read it, and so a checker can validate it.

## Format

**Decided: the record format.** One JSON file per interface, validated by a JSON Schema. JSON matches the other SP contracts (the theme manifest, the catalog, the composition plan), so the existing compiled validator can check a record with no new dependency, and an agent can write it without a Markdown parser. A Markdown record would read more easily for a brand manager, but it would need a front matter parser and would be harder to validate.

## Where it lives

**Decided: where the record lives in a project.** `sp/records/<interface id>.record.json`, next to the stylesheet and the agent guide that init writes into `sp/`. The file name is the record's `interface.id`. One interface, such as a page or a screen, has one record.

**Decided: how a brand manager reads it.** The brand manager reads the JSON file directly for now. A Markdown rendering that a later skill or tool produces from the JSON may follow. The JSON stays the source of truth.

## Fields

| Field | Required | Meaning |
| --- | --- | --- |
| `recordVersion` | yes | The record format version. `1` for this specification. |
| `interface.id` | yes | Kebab-case id of the interface, unique in the project. |
| `interface.title` | no | A readable name. |
| `interface.files` | yes | Project-relative paths of the files that make up the interface. |
| `theme.id`, `theme.themeVersion` | yes | The theme the interface was built with. Theme ids follow the manifest naming rules (R8). |
| `theme.modes` | yes | The modes the interface supports or was checked in: `dark`, `light`, `system`. |
| `versions` | yes | `package`, `engine`, `catalog`, and `daisyui`: the contract versions, as the MCP versions envelope reports them. |
| `recordedBy` | no | `kind` (`agent` or `person`) and an optional `name`. |
| `choices` | yes | One entry per choice a rule drove. Empty in a starter record. |
| `checks` | yes | Check runs on the interface. Empty in a starter record. |
| `notChecked` | yes | What was not checked and why, carried over from the check responses. |

### A choice

| Field | Required | Meaning |
| --- | --- | --- |
| `id` | yes | Kebab-case id of the choice, unique in the record. |
| `target.file` | yes | The project-relative file the choice is in. |
| `target.selector` | no | A CSS selector or other locator for the element. |
| `target.description` | no | What the target is, in words a brand manager can read. |
| `choice` | yes | What was chosen, such as the classes, token, or component used. |
| `rules` | yes | One or more rules that drove the choice. |
| `reason` | yes | Why the choice follows the rules, in plain words. |
| `alternatives` | no | Options considered and not chosen. |

### A rule

| Field | Required | Meaning |
| --- | --- | --- |
| `id` | yes | The rule id as the checker or the theme law returns it, for example `control-height` or `highlight-card-no-corner-brackets`. |
| `statement` | yes | The rule in words, as served when the choice was made. |
| `origin` | yes | `engine`, `theme`, `principle`, `catalog`, or `brand-owner`. |
| `level` | no | `law`, `derived`, or `hint` (ADR-0015). An `off` rule never drives a choice. |
| `source` | no | Where the rule is written, for example `get_theme_laws`. |

A rule from the brand owner, such as a design rule stated in the agent guide, has `origin` `brand-owner` and may have no level.

### A check

| Field | Required | Meaning |
| --- | --- | --- |
| `tool` | yes | `check_compliance`, `validate_composition`, `validate_theme`, or `inspect_page`. |
| `mode` | no | The mode checked, when the check is per mode. |
| `result` | yes | `pass` or `fail`. |
| `findings` | yes | Each finding: `rule`, `severity`, `status`, and optionally `level`, `message`, and `note`. |

A finding's `status` is `fixed` (resolved before shipping), `open` (still present), or `accepted` (left as is on purpose). An `accepted` finding needs a `note` saying why.

### Lineage and human review (optional, v1.1)

Two optional fields make a record useful for audit and recall. A record without them stays valid.

| Field | Type | Meaning |
| --- | --- | --- |
| `lineage` | object | Which brand version, token set, and skill produced the interface |
| `lineage.brandVersion` | string | The theme version |
| `lineage.tokenHash` | string | `sha256:` of the canonical theme, so a token change is visible |
| `lineage.themeId`, `skillId`, `skillVersion` | string | The theme and the skill followed |
| `lineage.locale`, `lifecycleMode`, `audience` | string | The context the interface was made for |
| `lineage.claimIds` | array of strings | Claim ids used, so every interface that used a claim can be found when it changes |
| `lineage.disclaimer` | string | A line a skill requires in every record |
| `humanReviewChecklist` | array | The five-point review: `stylistic-integrity`, `compositional-balance`, `legal-claim-attribution`, `brand-alignment`, `design-system-drift`. Each `result` starts `pending`; only a human sets `pass`, `fail`, or `not-applicable` |

A record approves nothing. It gives a human proof to approve.

## Rules for writing a record

1. Record a choice when a rule drove it. Choices no rule speaks to need no entry.
2. Name the rule by the id the checker or the theme law uses, and copy its statement as served, so the record and the checker agree.
3. Copy `notChecked` from the check responses. Nothing in a record reads as a silent pass.
4. A record does not approve anything. Approval stays with the brand manager, outside the record.
5. Keep one record per interface, and update it when the interface changes.

## The rule behind each answer

ADR-0012 and `docs/product-definition.md` ask for the rule behind each answer from the MCP checker. Today `check_compliance` findings name their `rule`, `level`, and `source`, and `validate_composition` and `validate_theme` findings carry a `ruleCode`. Read-only tools such as `get_theme` and `list_catalog` return data without naming a rule. The record uses the same rule ids, so a choice can point at the rule a finding named. Changing every MCP response to name its rule is separate work and is not part of this specification.

## Validation

- `record.schema.json` checks structure only: required fields, types, enums, naming patterns, and unknown keys.
- `npm run compile:validators` compiles it into `mcp/validators.gen.mjs` as `validateInterfaceRecord`, next to the composition and theme validators, so it runs with no runtime dependency.
- `npm run test:record-schema` checks the valid example, an empty starter record, and the invalid fixtures in `record-tests/`.
- Checks the schema cannot make, such as whether a named rule exists, whether every file in `interface.files` exists, or whether a check result still matches the files, are left for a later record check.

## Not in this specification

- The skills and prompts that tell an agent to write the record (ADR-0012).
- A checker tool that validates a record against the work.
- A starter record written by init.

These can follow now that the format is settled.

## Decisions

Settled when Bo Lora merged this specification (PR #26, 2026-12-16):

1. **Record format.** One JSON file per interface, validated by `record.schema.json`.
2. **Where the record lives.** `sp/records/<interface id>.record.json`.
3. **How a brand manager reads it.** The JSON file for now; a Markdown rendering produced from it may follow.
