# syntheticprecision.design

The site for Synthetic Precision. Hosting is Cloudflare Workers static assets. This folder holds the site's sources; nothing here deploys by itself.

## Layout

| Path | What it is | Edited by |
| --- | --- | --- |
| `static/human.html` | The page for people (brand managers), served at `/human.html` | Hand |
| `static/_headers` | Response headers for Cloudflare (content types for `/llms.txt`, `/agents`, `/docs/*`, `/schemas/*`) | Hand |
| `templates/agents-page.html` | The shell of the agents page: head, styles, header, footer slot | Hand |
| `site.json` | Site data with no other source in the repository: the stock daisyUI example pairs, the daisyUI framework guides and agent resources, schema descriptions, and the docs the site serves | Hand |
| `generated/` | `index.html` (the agents page, served at `/`), `llms.txt`, `agents.md` (also served at `/agents`), and `views/` (the two text files rendered for people) | `npm run build:site` only |

Never edit `generated/` by hand. `npm run test:site` fails when it is stale.

## What the generator reads

`scripts/build_site.mjs` builds `generated/` from the repository, so the agent pages cannot drift from the code:

- `package.json`: the package name, version, and command names.
- `lib/init.mjs`: the shipped themes and what `npx synthetic-precision init` writes, from a dry run on an empty folder, including which theme copies fonts.
- `themes/<id>.theme.json`: the built-in theme versions.
- `catalog.json`: the catalog counts.
- Every `*.schema.json` at the root and in `themes/` and `schemas/`: served at `/schemas/<file>`, which must equal the schema's `$id`.
- `docs/record.md` and `record.schema.json`: where the per-interface record lives, the rules for writing it, and its required fields.
- `mcp/server.mjs`, run over stdio: the versions envelope, the tool list, `get_setup`, and a real `check_compliance` finding for the example.

## Commands

```sh
npm run build:site      # rewrite site/generated/ (no dependencies)
npm run test:site       # generated pages current, schema ids, get_setup, links, content and design rules
npm run assemble:site   # also assemble the deployable site into dist/site/
```

`assemble:site` needs `npm ci`, `npm run build`, and `npm run build:engine` first. It copies the generated pages, `static/`, the schemas, docs, catalog, built-in theme manifests, brand assets, fonts and built CSS, and builds a kitchen sink for each built-in theme and each stock daisyUI example. Run it in the public repository, so the built CSS carries only the public themes. It stops when the output names a private theme or has a broken local link.

## Served paths

| URL | Source |
| --- | --- |
| `/` | `generated/index.html` |
| `/human.html` | `static/human.html` |
| `/og-image.png` | `static/og-image.png` |
| `/llms.txt` | `generated/llms.txt` |
| `/agents`, `/agents.md` | `generated/agents.md` |
| `/views/llms.html`, `/views/agents.html` | `generated/views/` |
| `/schemas/<file>.schema.json` | the schema files, by `$id` |
| `/docs/<file>.md` | the files listed in `site.json` `docs` |
| `/catalog.json`, `/themes/<id>.theme.json` | `catalog.json`, `themes/` |
| `/kitchen-sink/<theme>/kitchen-sink.html` | built by `assemble:site` |
| `/dist/*.css`, `/assets/brand/synthetic-precision/`, `/assets/fonts/synthetic-precision/` | the built CSS and the public brand assets and fonts |
