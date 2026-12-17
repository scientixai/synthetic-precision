# Contributing to Synthetic Precision

Thank you for helping improve Synthetic Precision. This guide covers how to report a problem, propose a change, and sign off your commits.

## Code of conduct

Everyone who takes part follows the [code of conduct](CODE_OF_CONDUCT.md).

## Report a problem

Open a [GitHub issue](https://github.com/scientixai/synthetic-precision/issues) and use the issue form that fits: bug, feature, new theme, or docs. Include the versions you received, the theme id, and the steps to reproduce.

Do not open a public issue for a security vulnerability. Follow [SECURITY.md](SECURITY.md) instead.

## Propose a change

- **Routine changes** go straight to a pull request. Examples are a bug fix, a documentation fix, a test, or a small improvement that does not change the engine contract.
- **Structural changes** are proposed first in an issue or in [GitHub Discussions](https://github.com/scientixai/synthetic-precision/discussions), before you write the code. Examples are a change to the engine contract, a schema, the catalog contract, the record format, or a built-in theme's law. See [GOVERNANCE.md](GOVERNANCE.md).

## Work on a pull request

1. Fork the repository and create a branch from `main`.
2. Install dependencies and run the checks:

   ```sh
   npm ci
   npm run validate
   npm run build
   npm run build:engine
   npm run generate -- --check
   ```

   Run the test suites listed in `package.json` that cover your change. Every check must pass before review.
3. Change code and documentation in the same pull request. Documentation is Markdown in `docs/`. A new component or theme needs its documentation page.
4. Never edit generated files by hand. `npm run generate` rebuilds them from the theme manifests.
5. A released catalog entry or theme version is immutable. New behavior means a new version.
6. Fill in the pull request template.

## Sign off your commits (DCO)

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
