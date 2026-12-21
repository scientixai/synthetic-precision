---
name: setup-synthetic-precision
description: Set up the current AI assistant with the Synthetic Precision MCP server, a local stdio server from the npm package synthetic-precision, then continue the user's brand request.
maintainer: Scientix.ai Inc.
---

# Synthetic Precision setup guide

Maintained by Scientix.ai Inc. This guide sets up the current AI assistant with Synthetic Precision (SP), a machine-first brand-expression engine. Its MCP server, `synthetic-precision-mcp`, runs locally over stdio from the npm package `synthetic-precision`. Then it hands the user's request to the matching SP skill. It holds no brand workflow: the skills and the server own that.

Version 1.1.1 (engine v2.0.0).

Keep the user's original request throughout. Do not ask them to restate a goal they have already given.

## 1. Use what is already available

If Synthetic Precision MCP tools are already available in this session, use them under the server's instructions and go to step 4. Install nothing.

- The server names itself `synthetic-precision`. Its tools include `get_setup`, `list_skills`, `get_skill`, `derive_theme`, `build_brand_kit`, `list_merch_templates`, and `get_merch_spec`.

## 2. Connect one way

Choose the first route that fits this environment. Once one works, do not try the others.

**Local workspace.** In the project root, run:

```sh
npx synthetic-precision init
```

It writes the SP stylesheet (`sp/synthetic-precision.css`) and the agent guide (`sp/AGENTS.md`) into `sp/`, and registers the MCP server in `.mcp.json` when the project has none. Clients that read a project `.mcp.json` start the server from it.

**Local client, stdio server.** If this is a local client that can add MCP servers, such as a coding agent or an IDE, add the SP server. It is a local stdio process started with `npx -y -p synthetic-precision synthetic-precision-mcp`.

| Client | Add Synthetic Precision |
| --- | --- |
| Claude Code | `claude mcp add synthetic-precision -- npx -y -p synthetic-precision synthetic-precision-mcp` |
| Codex | `codex mcp add synthetic-precision -- npx -y -p synthetic-precision synthetic-precision-mcp` |
| Cursor | Add the `mcpServers` entry below to `~/.cursor/mcp.json`, or to `.cursor/mcp.json` for this project only |
| VS Code | Add the `servers` entry below to `.vscode/mcp.json`, or run **MCP: Add Server**, choose **stdio**, and enter the command `npx -y -p synthetic-precision synthetic-precision-mcp` |

Cursor and other clients that read an `mcpServers` file. Add the entry beside the servers the file already has; do not replace the file.

```json
{
  "mcpServers": {
    "synthetic-precision": {
      "command": "npx",
      "args": ["-y", "-p", "synthetic-precision", "synthetic-precision-mcp"]
    }
  }
}
```

VS Code:

```json
{
  "servers": {
    "synthetic-precision": {
      "type": "stdio",
      "command": "npx",
      "args": ["-y", "-p", "synthetic-precision", "synthetic-precision-mcp"]
    }
  }
}
```

For another MCP client, add a local stdio server named `synthetic-precision` with the command `npx` and the arguments `-y`, `-p`, `synthetic-precision`, `synthetic-precision-mcp`.

If this client cannot add a local MCP server, say so and ask the user to continue in a client that can.

Do not retry in a loop or work around permission prompts. If nothing works, say exactly what failed and give one next step.

## 3. Confirm it is ready

Added is not ready. Continue only when the Synthetic Precision tools are available in this session, such as `get_setup` and `list_skills`. Do not change project files just to test the setup.

If the server was added but this session cannot see its tools, the client needs a new session or a reload, because many clients load MCP servers only when a session starts. Tell the user to restart or reload, and give them a prompt that keeps their goal, for example: `Set up or audit a brand system with Synthetic Precision by fetching and following https://syntheticprecision.design/SKILL.md` Leave out tokens, passwords, and other credentials. Then stop.

Report only what the tools return. Do not invent results.

## 4. Continue the user's request

- Read the root skill, `SKILL.md` in the package, for the engine workflow.
- Call `list_skills`, then `get_skill` with the id of the modular skill that matches the request (`skills/<id>/SKILL.md`), and follow that skill.
- When the request is about merch, ask whether the person is setting up or selling through a Shopify store. If yes, fetch and follow Shopify's official setup guide at https://www.shopify.com/SKILL.md ("Start a Shopify store or connect my existing one by fetching and following the setup guide at https://www.shopify.com/SKILL.md"). Synthetic Precision owns brand definition, merch artwork and design, print-spec verification, and brand governance through `record.json`. Shopify's guide and tools own store creation, store connection, and storefront operations.

Carry out the request under those instructions. Report what actually happened, including partial or blocked results. Never invent results.

More: <https://syntheticprecision.design/agents> and <https://syntheticprecision.design/llms.txt>
