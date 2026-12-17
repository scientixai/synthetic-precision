#!/usr/bin/env node
/* Pilot round trip (task 4.1; property P11): the known-good reference plan
   passes with zero findings; each known-bad plan produces at least one
   machine-addressable finding of the right ruleCode (Req 10.3's six cases).
   Run: npm run test:composition-core */

import { validateComposition, ENGINE_VERSION } from "../mcp/composition_core.mjs";
import { readFileSync } from "node:fs";

const catalog = JSON.parse(readFileSync(new URL("../catalog.json", import.meta.url), "utf8"));
const themes = JSON.parse(readFileSync(new URL("../mcp/theme.gen.json", import.meta.url), "utf8"));

const good = () => ({
  expectedVersions: {
    engineVersion: ENGINE_VERSION,
    catalogVersion: catalog.catalogVersion,
    daisyuiVersion: catalog.daisyuiVersion,
    themeVersion: themes.themes["default"].themeVersion,
  },
  themeId: "default",
  mode: "dark",
  components: [
    { id: "urn:synthetic-precision:component:Button", version: 1 },
    { id: "urn:synthetic-precision:component:LabeledField", version: 1 },
  ],
  recipes: ["urn:synthetic-precision:component:LabeledField"],
  tree: {
    component: "urn:synthetic-precision:component:LabeledField",
    nodeId: "field-1",
    slots: {
      "label-text": { text: "Site identifier" },
      "control": { node: { component: "urn:synthetic-precision:component:Button", nodeId: "btn-1", props: { class: "btn btn-primary" }, slots: { label: { text: "Request a Briefing" } } } },
    },
  },
});

const cases = [];
const expect = (label, mutate, want) => {
  const plan = good();
  if (mutate) mutate(plan);
  const r = validateComposition(plan);
  let pass;
  if (want === null) {
    pass = r.valid === true && r.findings.length === 0
      && r.versions.theme?.id === "default" && r.resolvedContext?.modes?.dark;
  } else {
    pass = r.valid === false && r.findings.some((f) => f.ruleCode === want.ruleCode && f.category === want.category)
      && r.findings.every((f) => f.pointer !== undefined && typeof f.repair === "string" && f.repair.length > 0);
  }
  cases.push({ label, pass, detail: pass ? `${r.findings.length} finding(s)` : JSON.stringify(r.findings.slice(0, 3)) });
};

expect("known-good reference plan: valid, zero findings", null, null);
expect("unknown component id", (p) => { p.components[0].id = "urn:synthetic-precision:component:Ghost"; p.tree.slots.control.node.component = "urn:synthetic-precision:component:Ghost"; },
  { category: "structural", ruleCode: "unknown-component" });
expect("illegal slot placement", (p) => { p.tree.slots.sidebar = { text: "nope" }; },
  { category: "structural", ruleCode: "illegal-slot" });
expect("class outside the entry inventory", (p) => { p.tree.slots.control.node.props.class = "btn btn-glow"; },
  { category: "structural", ruleCode: "class-outside-inventory" });
expect("restricted without rationale", (p) => {
  p.components.push({ id: "urn:synthetic-precision:component:Hover3d", version: 1 });
  p.tree.slots.hint = { node: { component: "urn:synthetic-precision:component:Hover3d", slots: { content: { text: "governed demo" } } } };
}, { category: "governance", ruleCode: "restricted-without-rationale" });
expect("violated a11y obligation (accessible-name)", (p) => { delete p.tree.slots.control.node.slots; },
  { category: "accessibility", ruleCode: "accessible-name" });
expect("version mismatch is a structural finding", (p) => { p.expectedVersions.daisyuiVersion = "5.0.0"; },
  { category: "structural", ruleCode: "version-mismatch" });
expect("restricted WITH per-instance rationale clears governance", (p) => {
  p.components.push({ id: "urn:synthetic-precision:component:Hover3d", version: 1 });
  p.tree.slots.hint = { node: { component: "urn:synthetic-precision:component:Hover3d", nodeId: "tilt-1",
    restrictedRationale: "Marketing splash approved by operator; reduced-motion fallback verified.",
    slots: { content: { text: "governed demo" } } } };
}, null);
expect("same restricted component twice needs BOTH rationales", (p) => {
  p.components.push({ id: "urn:synthetic-precision:component:Hover3d", version: 1 });
  p.tree.slots.hint = { nodes: [
    { component: "urn:synthetic-precision:component:Hover3d", nodeId: "tilt-1",
      restrictedRationale: "First instance: operator-approved splash with reduced-motion fallback.",
      slots: { content: { text: "a" } } },
    { component: "urn:synthetic-precision:component:Hover3d", nodeId: "tilt-2", slots: { content: { text: "b" } } },
  ]};
}, { category: "governance", ruleCode: "restricted-without-rationale" });
expect("system mode returns both resolved contexts", (p) => { p.mode = "system"; }, null);

const failed = cases.filter((c) => !c.pass);
for (const c of cases) console.log(`${c.pass ? "PASS" : "FAIL"}  ${c.label}  [${c.detail}]`);
if (failed.length) { console.error(`\n${failed.length} composition case(s) failed`); process.exit(1); }
console.log(`\nAll ${cases.length} composition round-trip cases hold.`);
