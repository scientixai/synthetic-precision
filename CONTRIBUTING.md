# Participating in Synthetic Precision

Synthetic Precision is open source software licensed under the [Apache License 2.0](LICENSE). Maintainers at Scientix.ai Inc. develop and maintain the project and introduce all changes to the codebase.

## Maintainer-only changes

The project does not accept pull requests from people who are not maintainers. Pull requests from external authors are closed automatically. The project also does not accept unsolicited proposals for code changes through issues, discussions, email, or any other channel.

Anyone may use, audit, and fork the code under the terms of the Apache License 2.0. See [GOVERNANCE.md](GOVERNANCE.md) for how maintainers make decisions.

## How to participate

Technical reports and feedback help the maintainers improve Synthetic Precision. You can participate by:

- Submitting clear bug reports and minimal reproductions.
- Reporting the results of visual testing and accessibility testing.
- Providing feedback on the design system, components, themes, and design tokens.
- Discussing relevant standards in [GitHub Discussions](https://github.com/scientixai/synthetic-precision/discussions).
- Reporting security vulnerabilities privately, as described in [SECURITY.md](SECURITY.md). Do not open a public issue for a security vulnerability.

Use [GitHub Issues](https://github.com/scientixai/synthetic-precision/issues) and select the issue form that fits your report.

## Issue policy

- Open one issue per bug or topic.
- Search existing issues before opening a new one. If an issue already describes the same problem, add any new technical information to that issue.
- For a bug, include the steps to reproduce it, a minimal reproduction when possible, and your environment: the Synthetic Precision version, the theme and mode, and the relevant browser, framework, Node.js version, or operating system.
- Describe the expected behavior and the actual behavior.
- Do not open support tickets for problems in a local environment when the continuous integration checks pass. Investigate the local environment first.
- Keep comments technical and relevant to the issue. Do not add comments that provide no new information.

## Language policy

The following rules apply to documentation, code comments, commit messages, and user interface strings, including diagnostic messages:

- Use American English and proper spelling, grammar, and punctuation.
- Use sentence case for headings and labels, preserving the capitalization of proper names.
- Write dates in ISO 8601 format, for example 2026-12-26.
- Write in an authoritative, technical tone. Do not use idioms, slang, sarcasm, or filler.

## Scope and conduct

Everyone who takes part follows the [code of conduct](CODE_OF_CONDUCT.md). The project welcomes participation from anyone who respects this environment.

Discussions in project spaces remain strictly focused on brand definition, visual design systems, and brand governance. The project does not take positions on subjects outside this scope and is not a platform for promoting unrelated causes.

The maintainers reserve the right to reject issues and other interactions that appear to be made in bad faith. Participants who engage in brigading or harassment will be banned from the project.

## Maintainer workflow

1. Create a branch from `main`.
2. Install dependencies and run the checks:

   ```sh
   npm ci
   npm run validate
   npm run build
   npm run build:engine
   npm run generate -- --check
   ```

   Run the test suites listed in `package.json` that cover the change. Every check must pass before review.
3. Change code and documentation in the same pull request. Documentation is Markdown in `docs/`. A new component or theme needs its documentation page.
4. Never edit generated files by hand. `npm run generate` rebuilds them from the theme manifests.
5. A released catalog entry or theme version is immutable. New behavior means a new version.
6. Fill in the pull request template.

## Sign off commits (DCO)

Synthetic Precision uses the [Developer Certificate of Origin 1.1](https://developercertificate.org/) and no contributor license agreement. Every commit must carry a sign-off line that matches the commit author:

```
Signed-off-by: Your Name <your.email@example.com>
```

Add it with `git commit -s`. A pull request check enforces the sign-off on every commit.

By signing off, you certify the following:

```
Developer Certificate of Origin
Version 1.1

Copyright (C) 2004, 2006 The Linux Foundation and its contributors.

Everyone is permitted to copy and distribute verbatim copies of this
license document, but changing it is not allowed.

Developer's Certificate of Origin 1.1

By making a contribution to this project, I certify that:

(a) The contribution was created in whole or in part by me and I
    have the right to submit it under the open source license
    indicated in the file; or

(b) The contribution is based upon previous work that, to the best
    of my knowledge, is covered under an appropriate open source
    license and I have the right under that license to submit that
    work with modifications, whether created in whole or in part
    by me, under the same open source license (unless I am
    permitted to submit under a different license), as indicated
    in the file; or

(c) The contribution was provided directly to me by some other
    person who certified (a), (b) or (c) and I have not modified
    it.

(d) I understand and agree that this project and the contribution
    are public and that a record of the contribution (including all
    personal information I submit with it, including my sign-off) is
    maintained indefinitely and may be redistributed consistent with
    this project or the open source license(s) involved.
```

## License of contributions

Unless you state otherwise, any contribution you intentionally submit for inclusion is licensed under the [Apache License 2.0](LICENSE), as section 5 of that license describes.

## Contact

Questions, conduct reports, and security reports go to [hello@syntheticprecision.design](mailto:hello@syntheticprecision.design).
