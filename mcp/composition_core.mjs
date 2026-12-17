/* The composition validation core (pilot version, task 4.1; wrapped into the
   MCP server by task 5.2). Zero runtime dependencies: imports only node
   builtins and the build-generated standalone validator module.

   validateComposition(plan) implements the AI-native handshake
   (design.md §Exact Strings; Req 10.2, 10.3):
     -> { valid, findings[], resolvedContext, versions }
   Every finding is machine-addressable:
     { category: structural|accessibility|governance,
       ruleCode, severity: error|warning, pointer, repair }
   It never throws on an invalid plan and never silently passes one. */

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { validateCompositionPlan } from "./validators.gen.mjs";

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));

const load = (rel) => JSON.parse(readFileSync(join(ROOT, rel), "utf8"));

export const ENGINE_VERSION = "2.0.0";

export function validateComposition(plan, deps = {}) {
  const catalog = deps.catalog ?? load("catalog.json");
  const themeGen = deps.themes ?? load("mcp/theme.gen.json");
  const findings = [];
  const add = (category, ruleCode, severity, pointer, repair) =>
    findings.push({ category, ruleCode, severity, pointer, repair });

  /* 1. schema */
  if (!validateCompositionPlan(plan)) {
    for (const e of validateCompositionPlan.errors ?? []) {
      add("structural", "schema", "error", e.instancePath || "/",
        `Fix schema violation: ${e.message ?? "invalid"}${e.params ? ` ${JSON.stringify(e.params)}` : ""}`);
    }
    return result(false, findings, null, catalog, themeGen, plan);
  }

  /* 2. theme + version alignment (a mismatch is a structural finding) */
  const theme = themeGen.themes?.[plan.themeId];
  if (!theme) {
    add("structural", "unknown-theme", "error", "/themeId",
      `Theme "${plan.themeId}" is not served; pick one of: ${Object.keys(themeGen.themes ?? {}).join(", ")}`);
  }
  const ev = plan.expectedVersions;
  if (ev.engineVersion !== ENGINE_VERSION)
    add("structural", "version-mismatch", "error", "/expectedVersions/engineVersion",
      `Plan expects engine ${ev.engineVersion}; serving ${ENGINE_VERSION}. Revalidate against the serving contract.`);
  if (ev.catalogVersion !== catalog.catalogVersion)
    add("structural", "version-mismatch", "error", "/expectedVersions/catalogVersion",
      `Plan expects catalog ${ev.catalogVersion}; serving ${catalog.catalogVersion}.`);
  if (ev.daisyuiVersion !== catalog.daisyuiVersion)
    add("structural", "version-mismatch", "error", "/expectedVersions/daisyuiVersion",
      `Plan expects daisyui ${ev.daisyuiVersion}; serving ${catalog.daisyuiVersion}.`);
  if (theme && ev.themeVersion !== theme.themeVersion)
    add("structural", "version-mismatch", "error", "/expectedVersions/themeVersion",
      `Plan expects themeVersion ${ev.themeVersion}; serving ${theme.themeVersion}.`);

  /* 3. component resolution */
  const byId = new Map(catalog.components.map((c) => [c.id, c]));
  plan.components.forEach((c, i) => {
    const entry = byId.get(c.id);
    if (!entry) {
      add("structural", "unknown-component", "error", `/components/${i}/id`,
        `"${c.id}" is not in the catalog. Query list_catalog for the inventory.`);
    } else if (entry.version !== c.version) {
      add("structural", "unknown-component-version", "error", `/components/${i}/version`,
        `"${c.id}" is served at version ${entry.version}, not ${c.version}.`);
    }
  });
  const declared = new Set(plan.components.map((c) => c.id));

  /* 4. recipes must be sp-overlay entries */
  plan.recipes.forEach((r, i) => {
    const entry = byId.get(r);
    if (!entry) add("structural", "unknown-recipe", "error", `/recipes/${i}`, `"${r}" is not in the catalog.`);
    else if (entry.layer !== "sp-overlay")
      add("structural", "not-a-recipe", "error", `/recipes/${i}`, `"${r}" is layer ${entry.layer}; recipes are sp-overlay entries.`);
  });

  /* 5. tree walk: declaration, slots, classes, a11y, governance */
  const walk = (node, pointer, parentEntry) => {
    const entry = byId.get(node.component);
    if (!declared.has(node.component))
      add("structural", "undeclared-component", "error", `${pointer}/component`,
        `Tree uses "${node.component}" but it is not in the plan's components list.`);
    if (!entry) {
      add("structural", "unknown-component", "error", `${pointer}/component`,
        `"${node.component}" is not in the catalog.`);
      return;
    }
    /* class props must stay inside the entry's derived inventory */
    const cls = (node.props?.class ?? node.props?.className);
    if (typeof cls === "string") {
      for (const c of cls.split(/\s+/).filter(Boolean)) {
        if (!entry.classes.includes(c)) {
          add("structural", "class-outside-inventory", "error", `${pointer}/props/class`,
            `"${c}" is not in ${entry.name}'s class inventory.`);
        }
      }
    }

    /* slots are first-class and structural (pilot gate correction, Bo
       2026-08-11): keyed by the entry's slot names, with explicit text and
       child-node fill forms. */
    const fills = Object.entries(node.slots ?? {});
    for (const [slotName, fill] of fills) {
      const slot = entry.markup.slots?.[slotName];
      const fp = `${pointer}/slots/${slotName}`;
      if (!slot) {
        add("structural", "illegal-slot", "error", fp,
          `"${entry.name}" has no slot "${slotName}"; its slots are: ${Object.keys(entry.markup.slots ?? {}).join(", ") || "(none)"}.`);
        continue;
      }
      if ("text" in fill && !slot.permittedChildren.includes("text")) {
        add("structural", "illegal-slot", "error", `${fp}/text`,
          `Slot "${slotName}" of "${entry.name}" does not permit text; use the node form.`);
      }
    }
    const filled = new Set(fills.map(([n]) => n));
    for (const [slotName, slot] of Object.entries(entry.markup.slots ?? {})) {
      if (slot.required && !filled.has(slotName)) {
        add("structural", "missing-required-slot", "error", pointer,
          `"${entry.name}" requires slot "${slotName}" to be filled.`);
      }
    }

    /* a11y obligations expressible at plan level */
    for (const ob of entry.a11y?.obligations ?? []) {
      if (ob.rule === "accessible-name") {
        const hasName = typeof node.props?.["aria-label"] === "string"
          || Object.keys(node.slots ?? {}).length > 0;
        if (!hasName)
          add("accessibility", "accessible-name", "error", pointer,
            `"${entry.name}" carries the accessible-name obligation: supply text, aria-label, or a filled naming slot.`);
      }
    }

    /* governance: every restricted INSTANCE carries its own rationale */
    if (entry.supportStatus === "restricted" && typeof node.restrictedRationale !== "string") {
      add("governance", "restricted-without-rationale", "error", pointer,
        `"${entry.name}" is restricted: ${entry.restrictionReason} Add restrictedRationale on this instance${node.nodeId ? ` (nodeId ${node.nodeId})` : ""}.`);
    }

    for (const [slotName, fill] of fills) {
      if (fill.node) walk(fill.node, `${pointer}/slots/${slotName}/node`, entry);
      if (fill.nodes) fill.nodes.forEach((n, i) => walk(n, `${pointer}/slots/${slotName}/nodes/${i}`, entry));
    }
  };
  walk(plan.tree, "/tree", null);

  return result(findings.length === 0, findings, theme, catalog, themeGen, plan);
}

function result(valid, findings, theme, catalog, themeGen, plan) {
  const modes = theme
    ? (plan.mode === "dark" || plan.mode === "light"
        ? { [plan.mode]: theme.modes[plan.mode] }
        : { dark: theme.modes.dark, light: theme.modes.light })
    : null;
  return {
    valid,
    findings,
    resolvedContext: theme ? { themeId: plan.themeId, mode: plan.mode, modes } : null,
    versions: {
      engine: ENGINE_VERSION,
      catalog: catalog.catalogVersion,
      theme: theme ? { id: plan.themeId, themeVersion: theme.themeVersion } : null,
      daisyui: catalog.daisyuiVersion,
    },
  };
}
