# The catalog contract

> What a Synthetic Precision component must guarantee to be consumable by a
> machine, not only by a human. This is the engine's side of the boundary with
> every programmatic consumer, and it is platform-agnostic: nothing here
> references NGSI-LD, W3C PROV, app-specs, or any consumer's implementation.
> If a requirement can only be stated in a consumer's vocabulary, it does not
> belong here.

## What ships

`catalog.json` is the shipped catalog: `catalogVersion` 2, `engineVersion`
2.0.0, pinned to the installed daisyUI version and verified against it by
`npm run check:catalog-daisyui`. It enumerates 72 entries in two layers: 61
`daisyui-inventory` entries, one for every component the installed daisyUI v5
package ships, and 11 `sp-overlay` recipes (ApplicationHeader, CompactActionRow,
EmptyState, FilterControl, LabeledField, MetadataPair, ReviewLayout, SidePanel,
StatusWithLabel, TableShell, WizardFrame). The catalog is assembled from
per-entry sources in `catalog-parts/` by `npm run assemble` and validated
against `catalog.schema.json` by `npm run validate`.

Every entry carries a stable URN id (`urn:synthetic-precision:component:<Name>`), a version,
a layer, a source, a support status, a description, the complete derived class
list, structured `markup` (skeleton, slots, permitted children), `a11y`
obligations, a `behaviorBoundary`, a `tokenMapping`, canonical structured
`examples` for both modes, and an `auditBasis`. Markup and examples are
structured JSON; any HTML rendering is derived and non-canonical. The fixture
checker verifies fixtures against the JSON contract, never the reverse.

Support status is the endorsement signal. `pass-through` (52 entries) means
the upstream component is served as-is under theme variables. `brand-governed`
(18) means a Synthetic Precision overlay constrains its use. `restricted` (2:
Hover3d, Textrotate) means each use requires a per-instance
`restrictedRationale` on the plan node; the entry documents why in
`restrictionReason`.

## The seven guarantees

A catalog entry is consumable by a machine because it holds all seven. Each is
enforced by a named check, not by convention.

1. **Versioned and immutable.** Every entry and theme manifest carries a
   version; a released version never changes. `npm run check:immutability`
   hashes released content against `releases.json` and fails on any change
   without a version bump.
2. **Machine-readable.** The whole vocabulary is enumerable as data from
   `catalog.json`, no source reading required. `npm run validate` proves the
   catalog against `catalog.schema.json` plus the semantic checks the schema
   cannot express (example paths exist, `restrictionReason` presence,
   upstream-set equality).
3. **Typed props and structural slots.** Modifier classes are typed enum
   props; slots are a first-class `slots` object with explicit `{text}`,
   `{node}`, and `{nodes}` fill forms. A plan value outside an enum or an
   illegal slot fill is a validation finding, not a surprise at render time.
4. **Declared data shape where data-bearing.** The closed shape vocabulary
   (`scalar`, `tabular`, `series`, `geo`) lives in `docs/data-shapes.md`. A
   shape is never a source: the catalog says what a table renders, never
   where rows come from.
5. **Token-only styling, provable.** Entries reference semantic tokens only;
   `npm run lint:compliance` sweeps the shipped corpus for raw values and
   engine-law violations, and the generated theme artifacts are drift-checked
   by `npm run generate -- --check`.
6. **Presentation-only and deterministic.** Rendering is a pure function of
   the plan, the entry, and the theme tokens. No data mutation, no network,
   no randomness, no clock. Interactivity is limited to presentation-level
   state.
7. **Legible to a model.** Every entry has a structured description and
   canonical examples for both modes, from which the dual-mode fixtures under
   `fixtures/` are derived and checked by `npm run check:fixtures`.

## The composition handshake

Consumers do not merely read the catalog; they validate against it.
`composition.schema.json` defines the CompositionPlan, including required
expected-version fields (`engineVersion`, `catalogVersion`, `themeVersion`,
`daisyuiVersion`) so a validated plan is reproducible against the exact
contract it was validated under. `validate_composition(plan)` returns valid
or invalid with typed findings (structural, accessibility, governance), each
machine-addressable: a stable `ruleCode`, a `severity`, a JSON Pointer to the
offending field, and a concise `repair` instruction. It rejects unknown ids
or versions, illegal child or slot placement, out-of-enum prop values,
restricted use without a per-instance rationale, violated a11y obligations,
and version mismatches. It never throws on an invalid plan and never silently
passes an unvalidated one.

## Non-goals

The engine does not own, and this contract never describes: generation
(choosing components from intent), data binding, lineage or replay, a
rendering runtime, or any storage layer. The catalog is plain, portable
data; a consumer maps it into whatever it uses. If a proposed change can only
be justified by one of those, it is consumer work and does not land here.
