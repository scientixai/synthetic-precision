/* Synthetic Precision knowledge loader. Node builtins only.

   mcp/knowledge.json carries engine-scope knowledge: principles, the
   engine grammar, engine compliance rules, and the setup contract. It
   carries no theme law. A theme with hand-written (authored) law keeps it
   next to its manifest as themes/<theme id>.law.json; this loader merges
   every such file into knowledge.themes, keyed by theme id, so callers see
   the same shape they always have. A law file with "extends": "derived"
   adds its laws and rules to the derived law (lib/theme_laws.mjs). A theme without a law file gets law
   derived from its own data (lib/theme_laws.mjs).

   The open core ships no law file, so knowledge.themes is empty there and
   every served theme's law is derived. A customer layer adds its theme by
   adding its manifest, its optional law file, and its optional companion
   tokens (tokens/<theme id>.css). */

import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join } from "node:path";

const LAW_SUFFIX = ".law.json";

export function loadKnowledge(root) {
  const knowledge = JSON.parse(readFileSync(join(root, "mcp/knowledge.json"), "utf8"));
  const themes = { ...(knowledge.themes ?? {}) };
  const dir = join(root, "themes");
  if (existsSync(dir)) {
    for (const file of readdirSync(dir).filter((f) => f.endsWith(LAW_SUFFIX)).sort()) {
      const id = file.slice(0, -LAW_SUFFIX.length);
      const { _comment, ...law } = JSON.parse(readFileSync(join(dir, file), "utf8"));
      themes[id] = law;
    }
  }
  return { ...knowledge, themes };
}
