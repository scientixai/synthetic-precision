# Synthetic Precision — Design Principles

The laws say what to do. These say why. A principle is the reason a law exists, and
when a new situation has no law yet, the principles decide it. Read them as the layer
above everything else:

> **Principles** (why) inform **laws** (the non-negotiable rules), which are realized
> in **tokens, components, and copy** (how).

They are served to any consumer by the design-system MCP server (`get_principles`), so
the reasoning travels with the rules.

---

## 1. Provenance is visible, not decorative

Evidence is content. Every value the system shows can reach where it came from, and the
interface gives that provenance real estate rather than hiding it. If a number has a
basis and an as-of, they are one glance away.

*Realized in:* provenance chips, the footer's standing context, "Confidence 94%, based on
12 matched sources".

## 2. Precision over decoration

Nothing is on the screen that does not carry information. Depth comes from the theme's
declared elevation model, never flourish. Radii follow the theme's role tokens and accents
are rationed, so precision is made visible.

*Realized in:* token-only styling, theme-declared radius and elevation, "cut every word
that carries no information".

## 3. Calm under regulation

In a domain where a mistake is a liability, the interface lowers anxiety by being exact,
not by being cheerful. The register is clinical and unhurried. No hype, no emoji, no
blame in an error, no false reassurance.

*Realized in:* the clinical voice, blameless error copy, the no-emoji and no-hype rules.

## 4. Deference to the data

The system is the frame; the data is the subject. The chrome stays quiet and consistent
so the thing that changes is the content, not the furniture. The brand recedes on
purpose.

*Realized in:* the stable console shell, the pinned-dark header holding while the
workspace flips, ephemeral apps as disposable surfaces.

## 5. One system, two modes

Every surface works in dark and light. The brand is the constant; the mode is the
variable. Nothing ships single-mode, and the one deliberate exception, a header pinned
dark, is a decision rather than an accident.

*Realized in:* the dual-mode law, the semantic-token color model, the accent tone split.

## 6. Governed by construction

Compliance is queryable and checkable, so anyone building on the system, including a
model, can be correct by construction rather than by memory. The rule is served, not
remembered.

*Realized in:* the MCP server, `check_compliance`, the skill.

---

## How principles, laws, and artifacts relate

A principle is durable and general. A law is a specific, testable rule that a principle
demands (principle 5, "one system, two modes," demands the law "every component ships in
dark and light"). A token, component, or line of copy is where a law becomes concrete.

When you hit a decision the laws do not cover, do not guess: reason from the principle,
then, if the decision is general, write a new law for it. That is how the system should
keep growing.

These principles are design-system-pure. Themes and product surfaces consume them; they
do not author new principles into this set.
