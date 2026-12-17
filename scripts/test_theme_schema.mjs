#!/usr/bin/env node
/* Task 1.2 exit check: the theme schema accepts a valid manifest and rejects
   one mutation per structural rule. Dev-time only (ajv is a devDependency).
   Run: npm run test:theme-schema */

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const schema = JSON.parse(readFileSync(join(ROOT, "themes/theme.schema.json"), "utf8"));
const ajv = new Ajv2020({ allErrors: true, strict: false });
addFormats(ajv);
const validate = ajv.compile(schema);

const SEMANTIC_ROLES = schema.$defs.modeMap.properties.semantic.required;
const DAISY_ROLES = schema.$defs.modeMap.properties.daisyui.required;

const fill = (roles, value) => Object.fromEntries(roles.map((r) => [r, value]));

const makeMode = (scheme, sem, daisy) => ({
  "color-scheme": scheme,
  semantic: fill(SEMANTIC_ROLES, sem),
  daisyui: fill(DAISY_ROLES, daisy),
});

const makeValid = () => ({
  themeVersion: 1,
  name: "example-brand",
  daisyuiVersion: "5.7.16",
  raw: { brand: "#2a9d8f", accent: "#e9c46a" },
  modes: {
    dark: makeMode("dark", "{raw.brand}", "#111418"),
    light: makeMode("light", "#1d4f73", "#ffffff"),
  },
  typography: {
    sans: "Example Sans",
    assets: ["assets/fonts/ExampleSans-400.woff2"],
    roles: { "body-md": { size: "16px", weight: 400, lineHeight: 1.6 } },
  },
  spacing: { basePx: 4, containerPx: 1024, gutterPx: 24 },
  radius: { selector: "2px", field: "2px", box: "2px", full: "circles-only" },
  elevation: { model: "border+glow", borderWidthPx: 1, depth: 0, noise: 0 },
  motion: { profile: "calm", durationMs: 200, scaleOnPress: false },
  motifs: { scanStripe: { css: "repeating-linear-gradient(90deg, rgba(42 157 143 / 0.05) 0 2px, transparent 2px 10px)" } },
  assets: { logos: "assets/logos/" },
});

const cases = [];
const expect = (label, mutate, shouldPass) => {
  const doc = makeValid();
  if (mutate) mutate(doc);
  const ok = validate(doc);
  const pass = ok === shouldPass;
  cases.push({ label, pass, errors: pass ? null : validate.errors });
};

expect("valid manifest passes", null, true);
expect("name 'dark' rejected (R8)", (d) => { d.name = "dark"; }, false);
expect("name 'acme-dark' rejected (R8)", (d) => { d.name = "acme-dark"; }, false);
expect("name 'system' rejected (R8)", (d) => { d.name = "system"; }, false);
expect("missing semantic role rejected", (d) => { delete d.modes.dark.semantic.ring; }, false);
expect("missing daisyui role rejected", (d) => { delete d.modes.light.daisyui["success-content"]; }, false);
expect("missing light mode rejected", (d) => { delete d.modes.light; }, false);
expect("unknown root key rejected (P6)", (d) => { d.componentContracts = {}; }, false);
expect("unknown semantic key rejected (P6)", (d) => { d.modes.dark.semantic["evidence-visibility"] = "#000000"; }, false);
expect("unknown dimension key rejected (P6)", (d) => { d.typography.ariaRules = {}; }, false);
expect("bad color literal rejected", (d) => { d.modes.dark.semantic.accent = "teal"; }, false);
expect("unresolvable raw ref shape rejected", (d) => { d.modes.dark.semantic.accent = "{tokens.teal}"; }, false);
expect("remote font asset rejected", (d) => { d.typography.assets = ["https://fonts.example.com/f.woff2"]; }, false);
expect("remote logo path rejected", (d) => { d.assets.logos = "https://cdn.example.com/logos/"; }, false);
expect("missing themeVersion rejected", (d) => { delete d.themeVersion; }, false);
expect("non-length radius rejected", (d) => { d.radius.box = "2vw"; }, false);

const failed = cases.filter((c) => !c.pass);
for (const c of cases) console.log(`${c.pass ? "PASS" : "FAIL"}  ${c.label}`);
if (failed.length) {
  console.error(`\n${failed.length} case(s) failed`);
  for (const f of failed) console.error(f.label, JSON.stringify(f.errors, null, 2));
  process.exit(1);
}
console.log(`\nAll ${cases.length} schema cases hold.`);
