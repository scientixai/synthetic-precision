# Security policy

## Report a vulnerability

Please do not open a public issue for a security vulnerability.

Report it privately in one of these ways:

- Use [GitHub private vulnerability reporting](https://github.com/scientixai/synthetic-precision/security/advisories/new) on this repository.
- Email [hello@syntheticprecision.design](mailto:hello@syntheticprecision.design).

Include what you found, the affected version, the steps to reproduce it, and the impact you see. Please do not include secrets or personal data.

## What to expect

- We acknowledge a report within 3 business days.
- We assess it and reply with our findings within 10 business days.
- We coordinate disclosure with you and credit you in the release notes if you want credit.

## Supported versions

Security fixes go to the latest released version.

## Scope

This policy covers the code in this repository, including:

- the MCP server (`mcp/`), which reads files and URLs and writes files under a root the caller names;
- the command line (`bin/`) and the libraries it uses (`lib/`);
- the build and site scripts (`scripts/`);
- the generated CSS and the files that `synthetic-precision init` writes into a project.

Vulnerabilities in daisyUI, Tailwind CSS, or another dependency are best reported to that project. Tell us as well if Synthetic Precision is affected.
