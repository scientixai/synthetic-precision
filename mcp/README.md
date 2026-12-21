# Synthetic Precision, the protocol server

A small [Model Context Protocol](https://modelcontextprotocol.io) server that
serves **Synthetic Precision, a machine-first brand-expression engine**, to any
AI client or programmatic consumer. A machine consumer discovers the engine
grammar, selects a customer theme and mode, inspects the catalog, submits a
composition plan, and verifies the result, instead of guessing.

MCP is one **protocol adapter**, not the product identity: the same versioned
JSON contracts (catalog, theme manifests, CompositionPlan, validation results)
are usable through any other adapter.

## Scope: the engine only

This server talks **only** about the design-system engine and its themes. It
knows the engine grammar, the theme manifests, the catalog, and the validation
contracts. It knows nothing about any product built with the system; those are
**consumers** of this server, not part of it. Synthetic Precision is the sole
design-system identity. The built-in themes are `default` (daisyUI's stock
light and dark) and `synthetic-precision`; any other theme is added through
brand intake and needs no change to the server.

## Design

- **Zero runtime dependencies.** Plain Node (>= 18), no `npm install` needed to
  run it. Speaks MCP (JSON-RPC 2.0) over newline-delimited stdio. Imports only
  `node:*` builtins plus the local composition core and the build-generated
  standalone validator module.
- **No drift.** Theme output is read from the generated `mcp/theme.gen.json`
  (emitted by `npm run generate` from `themes/*.theme.json`), the catalog from
  `catalog.json`, the schema and contrast matrix from `themes/`. The manifests
  stay the single source of truth.
- **Versions envelope.** Every tool response carries
  `{ engine, catalog, theme, daisyui }`; `theme` is `{ id, themeVersion }` when
  a theme is in play and `null` for engine-only calls, so a machine consumer
  always knows which contract it received.

## Tools

The supported machine workflow: **discover engine -> choose theme/mode ->
inspect catalog -> compose -> validate -> render.**

| Tool | Returns |
| --- | --- |
| `get_engine_contract` | The theme-agnostic grammar: semantic-token-only styling, the frozen role registry, mode behavior including `system`, contrast thresholds, focus/reduced-motion/accessibility rules, composition constraints. Call first. |
| `get_theme_laws { themeId }` | Theme-scoped law for any served theme. A theme that ships hand-written law in `themes/<theme id>.law.json` serves that authored law (loaded by `lib/knowledge.mjs`). Every other theme (`default`, `synthetic-precision`, and any theme brand intake adds) gets law derived from its own manifest: typefaces by role, radii, elevation, motion, both modes' colors, and the measured contrast of every matrix pair. Radii are served by role (`brand.radius.roles`: box, field, selector, plus theme roles such as SP's mark and specimen) and, where recorded, `brand.contrast.adjustments` lists every color the theme changed for contrast. The response carries `lawSource` (`authored` or `derived`), `complianceRules` (each with its `level`: `law`, `derived`, `hint`, or `off`, and `levelFrom`), `overrides` from the theme file's `ruleLevels`, and `notChecked`, what is not checked for this theme and why (`docs/known-gaps.md`). See ADR-0015. |
| `get_theme { themeId, mode? }` | The resolved theme output from `mcp/theme.gen.json`. `dark`\|`light` returns that mode; `system` or omitted returns **both**, keyed `dark` and `light`. |
| `list_themes` | Served theme manifests: id, themeVersion, daisyUI version validated against, `lawSource`, and `complianceRuleCount`. The ids are what `get_theme_laws` and `check_compliance` accept. |
| `get_theme_schema` | `themes/theme.schema.json` verbatim + the frozen role registry + the normative contrast matrix. Everything a theme-authoring client (a Theme Roller) needs. |
| `validate_theme { manifest }` | Side-effect-free validation of a candidate manifest: schema, R8 naming rules, contrast matrix. valid\|invalid with machine-addressable findings `{ ruleCode, severity, pointer, repair }`. Nothing is written. |
| `validate_composition { plan }` | The AI-native handshake: validates a CompositionPlan (schema, versions, components, slots, classes, accessibility, governance). valid\|invalid with typed findings, resolved theme/token context, versions envelope. Never throws on an invalid plan. |
| `list_catalog { layer?, supportStatus?, themeId? }` | Catalog entries: id, name, version, layer, supportStatus (+ `restrictionReason` where restricted); with `themeId`, each entry's theme-resolved token context per mode. |
| `get_principles` | The design principles: the "why" above the engine grammar and theme laws. |
| `get_writing { themeId? }` | A theme's writing guidelines when it declares them (verbal identity is **theme** law, not engine law). The built-in themes declare none and return `writing: null` with a note. Default theme `default`. |
| `get_setup` | The setup contract: install with `npx synthetic-precision init`, the built-in themes (`default`, `synthetic-precision`) and the `--theme` flag, fonts (copied into `sp/fonts/` only with `--theme synthetic-precision`), the CSS entry, the record location (`sp/records/<id>.record.json`), and the two-attribute consumer contract (`data-theme="<theme id>" data-mode="dark|light|system"`, omitted mode = `system`). |
| `check_compliance { source, themeId? }` | Lints a CSS/HTML/copy snippet. Engine law unconditionally (external calls); theme law for the named theme, any id from `list_themes` (default `default`). An authored law file applies its own rules. Derived themes carry rules built from their manifest: `theme-radius-role` (law: a radius that breaks the element's role), `theme-radius-token` (derived: the role's value written raw, or another role's token), `theme-font-family` (law, only when the theme names typefaces), `theme-raw-palette-hex` (derived), `theme-flat-no-shadow` (law, only on a flat theme), and `theme-daisy-role-as-text` (off unless the theme enables it). A theme changes any of these with `ruleLevels`; engine rules cannot be changed. Only `law` fails. Returns `{ compliant, errors, warnings, hints, findings, notChecked, scope }`. Every finding names its `rule`, `level`, and `source { origin, levelFrom }` and carries `message` and `fix`; a derived rule also carries `basis`. `notChecked` lists what was not checked and why, with line numbers where it applies. `scope.themeLawSource` says whether the law was authored or derived. |

## Brand intake and build tools

Full description in `docs/brand-intake.md`. The reader's procedure is the
skill at `skills/brand-intake/SKILL.md`.

| Tool | Returns |
| --- | --- |
| `get_brand_intake_guide` | The intake procedure, extraction rules, the BrandBrief schema, and a worked example. Call first when given a brand source. |
| `extract_css_signals { url? css? html? }` | Evidence from a website's CSS: colors ranked by use, brand-like custom properties, font families and files, radii, shadows, dark-mode evidence, and ranked candidates. With `url`, fetches the page and its stylesheets (public http or https only). |
| `import_daisyui_theme { css, id?, name? }` | A BrandBrief built from one or two daisyUI theme blocks. Stock `light` and `dark` become the two modes of one theme. |
| `derive_theme { brief }` | A complete manifest (both modes, every role, contrast enforced), its validation result, and a report of every role's source, every adjustment, and every gap. Side-effect free. |
| `build_brand_kit { brief, projectRoot, outDir?, sourceDir? }` | Writes `sp/themes/<id>/` into the project (design.md, theme.json, theme.css, engine stylesheet, kitchen-sink.html, brief, report, assets) and refreshes the root `DESIGN.md`. Returns paths and the human-review list, never file contents. |
| `get_component { name, themeId? }` | One catalog entry in full plus a tokens-only example fragment. |
| `list_page_blueprints` / `get_page_blueprint { id }` | Section-by-section page outlines built only from catalog entries. |
| `inspect_page { html, bannedWords? }` | Static final check: theme and mode attributes, inline styles, color literals, palette utilities, external requests, alt text, button names, control labels, focus suppression. Returns `done`, a score, and findings with repairs. |

`extract_css_signals` (with `url`) and `build_brand_kit` are the only tools
that reach outside the process. `build_brand_kit` needs
`dist/synthetic-precision-engine.css`; run `npm run build:engine` once.

## Brand runtime tools (v1.1)

The runtime turns any harness into a sovereign digital teammate for brand expression and governance (`lib/brand_runtime.mjs`). Node builtins only. Skills are discovered from `skills/<id>/SKILL.md`.

| Tool | What it returns |
| --- | --- |
| `get_teammate_manifest { themeId? }` | Role, scope, owner promise, agent contract, sovereignty guarantees, boot sequence, skills catalog, receipt rules, escalation triggers, feedback route, and the active brand with its lineage values. Call first. |
| `list_skills { surface? }` / `get_skill { skillId }` | The skills catalog and one skill in full with a sha256 to cite. |
| `list_merch_templates` / `get_merch_spec` | The merch template catalog in `merch/templates.json`: canvas, resolution tag, print size, file rules, collar gaps, keep-outs, safe box, minimums. |
| `plan_merch_asset { themeId, templateId, substrate }` | Lockup selection with measured contrast against the substrate (3:1 floor), placement, and minimum sizes. |
| `check_merch_asset { templateId, file \| pngBase64 \| metadata }` | Pre-upload PNG check: chunks and CRCs, size, alpha, sRGB, resolution tag, file size, substrate contrast from decoded pixels, safe inset, tagline voice. |
| `export_dtcg { themeId, mode? }` | W3C Design Tokens per mode with palette aliases, for Figma variables. |
| `resolve_brand_brief { briefs, briefId }` | Hierarchical brief inheritance with locks. |
| `check_expression_guards { elements, ... }` | Required pairings, lifecycle mode locks, audience registers. |
| `check_portfolio_collision { themeIds }` | Sibling brand color distance. |
| `get_feedback_template { kind? }` | A feedback email for the human owner to send. The server sends nothing. |

## Register it

Any MCP-capable client works; it is a standard stdio server. Point the client
at:

```json
{
  "mcpServers": {
    "synthetic-precision": {
      "command": "node",
      "args": ["mcp/server.mjs"]
    }
  }
}
```

(Use an absolute path to `mcp/server.mjs` when the client does not run from the
repo root. A project-scoped `.mcp.json` at the repo root works for clients that
read one.)

## Smoke test

Without a client, drive it with a couple of JSON-RPC lines:

```sh
printf '%s\n' \
  '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{}}}' \
  '{"jsonrpc":"2.0","id":2,"method":"tools/list"}' \
  '{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"get_theme","arguments":{"themeId":"default","mode":"light"}}}' \
  | node mcp/server.mjs
```

The full protocol suite runs with `npm run test:mcp`.

## A typical machine build loop

1. `get_engine_contract`, orient on the grammar, roles, and constraints.
2. `get_theme_laws { themeId }` + `get_theme { themeId, mode }`, choose theme
   and mode (`system` means validating both resolved outcomes).
3. `list_catalog { themeId }`, pick entries and recipes with their token
   context.
4. `validate_composition { plan }`, submit the plan; amend until valid.
5. Render, then `check_compliance { source }` on anything hand-authored. Fix
   every error; render both dark and light.
