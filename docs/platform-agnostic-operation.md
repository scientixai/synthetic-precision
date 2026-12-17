# Platform-agnostic operation

Synthetic Precision is a machine-first brand-expression engine, not a feature
of any model provider, chat product, or agent framework. Its canonical
contract is versioned JSON: the catalog, the theme manifests, the
CompositionPlan, and the validation results. MCP is the preferred protocol
adapter where a client supports it; any other adapter may expose the same
contracts, and the choice of transport must never change component semantics,
theme values, validation rules, or the output a machine consumer receives.
This guide uses platform-agnostic roles throughout: an AI client proposes,
Synthetic Precision validates, and a human operator approves brand, product,
and governance decisions.

This is the operator guide for the four workflows: composing with an AI
client, authoring and reviewing a theme, approving restricted use, and
releasing a theme.

## Compose with an AI client

Use any AI client with the engine through a protocol adapter (over MCP,
point it at `mcp/server.mjs`; see `mcp/README.md`). The client discovers the
grammar with `get_engine_contract`, lists themes with `list_themes`, selects
theme and mode through `get_theme_laws` and `get_theme`, and inspects the
vocabulary with `list_catalog`. It then builds a version-pinned
CompositionPlan and submits it to `validate_composition`. An invalid plan
comes back with machine-addressable findings (rule code, severity, JSON
Pointer, repair instruction); the client repairs and resubmits until the plan
is valid, and only then renders, preserving the selected theme and mode.
`system` mode means both resolved outcomes get verified. Anything
hand-authored on top goes through `check_compliance` before it ships.

The operator's part is the intent and the acceptance: state what to build,
review the rendered result in both modes, and hold the client to a valid plan
rather than a plausible one.

## Author and review a theme

A customer theme is a versioned ThemeManifest, never a CSS fork. The operator
supplies approved brand material: palette, typography with font rights,
logo and imagery assets, shape, spacing, elevation, motion, and motif intent.
The theme author pulls the current contract with `get_theme_schema` (the
schema, the frozen role registry, and the contrast matrix) and drafts a
manifest carrying raw values and complete semantic roles for both modes.

`validate_theme(manifest)` is the review instrument: side-effect-free, it
returns valid or invalid with findings in the same machine-addressable shape
as composition validation, covering schema completeness, naming rules,
required roles, mode coverage, and contrast. Once the manifest validates,
`npm run generate` emits the CSS bindings, theme output, and dual-mode
fixtures, and the operator reviews those fixtures before approving. The
author never edits generated files; the manifest is the single source of
truth, and the drift check enforces it.

A future Theme Roller is a client of exactly this contract, never a second
theming system: it produces a standard ThemeManifest, calls `validate_theme`,
displays the same generated fixtures, and follows the same approval and
release path described here.

## Approve restricted use

Some catalog entries carry `supportStatus: "restricted"` with a documented
`restrictionReason`. A plan may use one only with a per-instance
`restrictedRationale` on the node that uses it; the same component used twice
needs two rationales, and `validate_composition` rejects any restricted use
without one. The rationale is written by whoever proposes the plan, but the
approval is the operator's: read the entry's restriction reason, weigh the
instance's rationale against it, and accept or reject that specific use.
Approval covers the instance, not the component; the entry stays restricted.

## Release a theme

A released theme version is immutable. When a reviewed manifest is ready, the
operator bumps its `themeVersion`, regenerates, and runs the verification
battery (validation, compliance lint, fixtures, drift, immutability). The
release is recorded with `npm run release:record`, after which
`check:immutability` fails any content change to that version without a new
version. New brand expression means a new theme version, never an in-place
edit; consumers pinned to the released version keep exactly what they
validated against.

Beyond these four workflows the operator also owns the calls no client makes:
customer brand assets and font rights, semantic status meanings and role
choices, product-specific semantics that belong above the engine, and any new
engine release.
