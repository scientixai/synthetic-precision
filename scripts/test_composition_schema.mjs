#!/usr/bin/env node
/* Task 3.2 exit check: the compiled standalone validator (mcp/validators.gen.mjs,
   no runtime ajv) accepts a known-good CompositionPlan and rejects one
   mutation per structural rule. Run: npm run test:composition-schema
   (after npm run compile:validators). */

import { validateCompositionPlan } from "../mcp/validators.gen.mjs";

const makeValid = () => ({
  expectedVersions: {
    engineVersion: "0.1.0",
    catalogVersion: 2,
    daisyuiVersion: "5.7.16",
    themeVersion: 1,
  },
  themeId: "default",
  mode: "dark",
  components: [
    { id: "urn:synthetic-precision:component:Card", version: 1 },
    { id: "urn:synthetic-precision:component:Button", version: 1 },
  ],
  tree: {
    component: "urn:synthetic-precision:component:Card",
    slots: {
      actions: {
        node: {
          component: "urn:synthetic-precision:component:Button",
          props: { disabled: false },
          slots: { label: { text: "Save" } },
        },
      },
    },
  },
  recipes: [],
});

const cases = [];
const expect = (label, mutate, shouldPass) => {
  const doc = makeValid();
  if (mutate) mutate(doc);
  const ok = validateCompositionPlan(doc);
  const pass = ok === shouldPass;
  cases.push({ label, pass, errors: pass ? null : validateCompositionPlan.errors });
};

expect("valid plan passes", null, true);
expect("missing expectedVersions.daisyuiVersion rejected", (d) => { delete d.expectedVersions.daisyuiVersion; }, false);
expect("themeId 'example-brand' accepted (kebab pattern)", (d) => { d.themeId = "example-brand"; }, true);
expect("themeId 'dark' rejected (R8)", (d) => { d.themeId = "dark"; }, false);
expect("mode 'midnight' rejected", (d) => { d.mode = "midnight"; }, false);
expect("component id 'button' (not URN) rejected", (d) => { d.components[1].id = "button"; }, false);
expect("unknown root key rejected", (d) => { d.renderTarget = "react"; }, false);
expect("tree node with unknown key rejected", (d) => { d.tree.slots.actions.node.onClick = "submit()"; }, false);
expect("legacy children/slot node shape rejected", (d) => {
  d.tree = { component: "urn:synthetic-precision:component:Card", children: [{ component: "urn:synthetic-precision:component:Button", slot: "actions" }] };
}, false);
expect("slot fill must be an explicit form (bare node rejected)", (d) => {
  d.tree.slots.actions = { component: "urn:synthetic-precision:component:Button" };
}, false);
expect("per-instance restrictedRationale accepted", (d) => {
  d.tree.slots.actions.node.restrictedRationale = "Operator-approved use with fallback.";
}, true);
expect("root restrictedRationales map rejected (superseded shape)", (d) => {
  d.restrictedRationales = { "urn:synthetic-precision:component:Button": "nope" };
}, false);

const failed = cases.filter((c) => !c.pass);
for (const c of cases) console.log(`${c.pass ? "PASS" : "FAIL"}  ${c.label}`);
if (failed.length) {
  console.error(`\n${failed.length} case(s) failed`);
  for (const f of failed) console.error(f.label, JSON.stringify(f.errors, null, 2));
  process.exit(1);
}
console.log(`\nAll ${cases.length} composition schema cases hold.`);
