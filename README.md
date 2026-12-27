# Synthetic Precision

Synthetic Precision (SP) is an AI-native brand expression engine for regulated industries. A brand is defined once in a form machines can read. Any AI agent can then build interfaces that stay on that brand, and every interface ships with a record of the rule behind each choice.

SP is a design system built on daisyUI and Tailwind CSS. The same daisyUI class markup works in plain HTML and in any framework's templates, with no component package and no framework requirement.

- Agent instructions: [syntheticprecision.design/agents](https://syntheticprecision.design/agents)
- Index for agents: [syntheticprecision.design/llms.txt](https://syntheticprecision.design/llms.txt)
- License: Apache-2.0
- Contact: [hello@syntheticprecision.design](mailto:hello@syntheticprecision.design)

## Install

Run this in the project root:

```sh
npx synthetic-precision init
```

It writes the SP stylesheet (`sp/synthetic-precision.css`) and the agent guide (`sp/AGENTS.md`) into `sp/`, and registers the MCP server in `.mcp.json` when the project has none. It never overwrites a file you changed, and it is safe to run twice.

To start on the Synthetic Precision theme instead of `default`:

```sh
npx synthetic-precision init --theme synthetic-precision
```

Only that theme copies its fonts into `sp/fonts/`, each family with its `OFL.txt`. The `default` theme uses the system font stack and copies no fonts.

The project also needs Tailwind CSS v4 and daisyUI v5, installed as the [daisyUI installation guide](https://daisyui.com/docs/install/) describes for the framework. Load daisyUI with its own themes off, because SP supplies the themes, and import the SP stylesheet after it.

## Use a theme

Set two attributes on the root element, usually `<html>`:

```html
<html data-theme="default" data-mode="system">
```

- `data-theme` names a theme id, never a mode. The built-in themes are `default` (daisyUI's stock light and dark) and `synthetic-precision`.
- `data-mode` is `dark`, `light`, or `system`. Omitted means `system`, which follows the OS preference, so check both outcomes.

Then author with daisyUI classes, such as `class="btn btn-primary"` and `class="card"`. The engine and consumer contract are in [`docs/engine-contract.md`](docs/engine-contract.md).

## Check the work

The MCP server, `synthetic-precision-mcp`, is the compliance checker. It serves the engine contract, the theme law, and the component catalog, and it checks what an agent builds:

- `validate_composition` checks a composition plan before it is rendered.
- `check_compliance` checks markup and CSS that were written by hand.
- `inspect_page` checks the built HTML output, once per mode.

Every response names the rule behind the answer. Findings also carry a rule code, a severity, a JSON Pointer, and a repair. The tool list is in [`mcp/README.md`](mcp/README.md).

## Record each interface

Every interface ships with its record: one JSON file per interface at `sp/records/<interface id>.record.json`, written by the agent that built it. It names each choice a rule drove and the rule behind it, the check results, and what was not checked. The format is [`record.schema.json`](record.schema.json), and the rules are in [`docs/record.md`](docs/record.md). A record does not approve anything; approval stays with the brand manager.

## Brand intake

When someone supplies brand guidelines, a deck, an image, a website, a daisyUI theme, or a DESIGN.md (including one from Refero Styles), the `brand-intake` skill ([`skills/brand-intake/SKILL.md`](skills/brand-intake/SKILL.md)) turns that source into a complete SP theme and brand kit in the project: the theme manifest, its CSS, a `design.md` that cites its sources, the logo and font files, and a kitchen sink page that shows every component in that brand. A project with several brands holds one folder per brand. The guide is [`docs/brand-intake.md`](docs/brand-intake.md).

## Brand Pack distribution

Once a brand is settled, teams and their AI agents can share the exact same version without requiring GitHub for business users. A Brand Pack is a portable folder containing immutable version directories (`v1.0.0/`, `v1.0.1/`), a SHA-256 `manifest.json` per version, and one `CURRENT.json` pointer at the brand root.

Brand Packs work across business drives (Google Drive, OneDrive or SharePoint, Dropbox), cloud object storage (S3 or Cloudflare R2, Azure Blob Storage, Google Cloud Storage), and Git (GitHub, GitLab, generic Git).

Package and verify packs deterministically with the CLI (never hand-hashing in an LLM):

```sh
npx synthetic-precision brand-pack pack ./my-brand-source \
  --brand-id acme-lab \
  --version 1.0.0 \
  --out ./acme-lab-pack \
  --published-by "brand-owner@example.com"

npx synthetic-precision brand-pack verify ./acme-lab-pack --brand-id acme-lab
```

The specification is [`docs/brand-pack-spec.md`](docs/brand-pack-spec.md), the schemas are in [`schemas/`](schemas/), and the agent sync workflow is [`skills/brand-pack-sync/SKILL.md`](skills/brand-pack-sync/SKILL.md).

## Designer and brand manager workflow

An agent pointed at Synthetic Precision works as a designer and a brand manager, with three layers:

- **Taste:** [Refero Styles](https://styles.refero.design/) DESIGN.md files, and [Refero](https://refero.design/) with [Refero MCP](https://refero.design/mcp) when connected, for layout rhythm, hierarchy, and real product patterns. A DESIGN.md is a brand intake source.
- **Craft:** [Impeccable](https://impeccable.style) by Paul Bakaus ([pbakaus/impeccable](https://github.com/pbakaus/impeccable), Apache-2.0), for design critique, audits, and polish, when it is installed.
- **Brand law:** Synthetic Precision, which defines the brand, checks every interface, and records the rule behind each choice for the brand manager to approve.

When they disagree, the approved brand and Synthetic Precision law win. The sequence is in [`SKILL.md`](SKILL.md#designer-and-brand-manager-workflow).

## Credits

Synthetic Precision works alongside two independent projects and credits them: Refero and Refero Styles by Refero ([styles.refero.design](https://styles.refero.design/), [refero.design](https://refero.design/)), and Impeccable by Paul Bakaus ([impeccable.style](https://impeccable.style), Apache-2.0). Neither is bundled in Synthetic Precision. See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

## Documentation

| Document | What it covers |
| --- | --- |
| [`docs/engine-contract.md`](docs/engine-contract.md) | The engine and the consumer contract |
| [`docs/brand-pack-spec.md`](docs/brand-pack-spec.md) | Portable Brand Pack distribution across business drives, object storage, and Git |
| [`docs/platform-agnostic-operation.md`](docs/platform-agnostic-operation.md) | Composing with an AI client, authoring and releasing a theme |
| [`docs/catalog-contract.md`](docs/catalog-contract.md) | The component catalog and the composition handshake |
| [`docs/default-theme.md`](docs/default-theme.md) | The `default` theme |
| [`docs/synthetic-precision-theme.md`](docs/synthetic-precision-theme.md) | The `synthetic-precision` theme |
| [`docs/daisyui-themes.md`](docs/daisyui-themes.md) | Using any daisyUI theme with SP |
| [`docs/motion.md`](docs/motion.md) | Motion tokens, motion rules, and reduced motion |
| [`docs/known-gaps.md`](docs/known-gaps.md) | What the checker does not check |
| [`principles.md`](principles.md) | The design principles above every theme |
| [`site/README.md`](site/README.md) | How syntheticprecision.design is built from this repository |

## Build from source

```sh
npm ci
npm run build         # dist/synthetic-precision.css
npm run build:engine  # dist/synthetic-precision-engine.css, the components with no theme
```

The verification commands are listed in [`docs/engine-contract.md`](docs/engine-contract.md#verification).

## Contributing

Maintainers at Scientix.ai Inc. introduce all changes to Synthetic Precision. External pull requests are closed automatically. Participate by reporting bugs, sharing minimal reproductions, or providing feedback through [GitHub Issues](https://github.com/scientixai/synthetic-precision/issues). Read [CONTRIBUTING.md](CONTRIBUTING.md) for details. Every maintainer commit needs a Developer Certificate of Origin sign-off (`git commit -s`).

- Conduct: [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md)
- Security: report vulnerabilities privately, as [SECURITY.md](SECURITY.md) describes
- Governance: [GOVERNANCE.md](GOVERNANCE.md)
- Names and marks: [TRADEMARKS.md](TRADEMARKS.md)

## License

Synthetic Precision is licensed under the [Apache License 2.0](LICENSE). Copyright Scientix.ai Inc. See [NOTICE](NOTICE) and [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) for third-party material.
