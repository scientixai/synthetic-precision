---
name: brand-pack-sync
description: Publish, verify, consume, or roll back a versioned Synthetic Precision Brand Pack across shared business drives, cloud object storage, or Git using the deterministic pack and verify CLI helpers.
version: 1.0.0
surface: governance
---

# Brand Pack sync

Distribute one settled Synthetic Precision brand across humans and AI agents on storage the team already uses, without requiring GitHub for business users. The normative format and verification rules live in `docs/brand-pack-spec.md`, `schemas/brand-pack-current.schema.json`, and `schemas/brand-pack-manifest.schema.json`.

## When to use this skill

- Publishing a new immutable version of a settled Synthetic Precision brand for teammates and their agents
- Consuming the active or a pinned Brand Pack version before building or auditing an interface
- Checking whether a local brand copy still matches the active release
- Rolling back a brand to an earlier verified version

## Non-negotiable rules

- **Never compute SHA-256 hashes by hand.** Always run the deterministic `synthetic-precision brand-pack pack` and `synthetic-precision brand-pack verify` CLI commands so manifest generation, SHA-256 hashing, path-traversal checks, and schema validation run in real code.
- **Fail closed.** If `verify` exits non-zero, stop and report the exact error code to the human owner. Never apply an unverified or partially verified pack.
- **Immutable versions, atomic pointer flip.** Upload `v<version>/` files and `v<version>/manifest.json` first, verify them, and update `CURRENT.json` last. Never edit an already released `v<version>/` folder.

## 60-second demo workflow

Package a settled brand folder (`tokens/theme.json`, `css/theme.css`, `guidelines/design.md`, plus optional `assets/` and `licenses/`):

```sh
npx synthetic-precision brand-pack pack ./my-brand-source \
  --brand-id acme-lab \
  --version 1.0.0 \
  --out ./acme-lab-pack \
  --published-by "brand-owner@example.com" \
  --json
```

Upload `./acme-lab-pack/v1.0.0/` (files first, then `manifest.json`) and `./acme-lab-pack/CURRENT.json` to your shared folder in Google Drive, OneDrive/SharePoint, Dropbox, S3/R2, Azure Blob, GCS, or Git.

Any consumer or agent downloads the pack locally and verifies it fail-closed before applying the theme:

```sh
npx synthetic-precision brand-pack verify ./downloaded-pack --brand-id acme-lab --json
```

To pin a specific version (or exact manifest hash):

```sh
npx synthetic-precision brand-pack verify ./downloaded-pack --brand-id acme-lab --version 1.0.0 --json
```

To release `v1.0.1`, run `pack` again against the same output directory with `--version 1.0.1 --previous-version 1.0.0`, upload `v1.0.1/` first, and replace `CURRENT.json` last.

## Required inputs

- Brand identifier (`brand_id`), storage backend, and shared folder or bucket location
- Role: **consumer** (read-only) or approved **publisher** (brand owner or delegated publisher)
- For consumers: tracking mode (`CURRENT.json`) or pinned mode (`version` + `manifest_sha256`)
- For publishers: source brand directory, new semantic `version`, `published_by`, and explicit human owner approval

## 1. Confirm role, backend, and approval

Before reading or writing:

1. Identify the brand identifier (`brand_id`), backend, location, and whether the user is a **consumer** (read-only) or an approved **publisher** (brand owner or explicitly delegated agent).
2. Confirm the storage backend matches the team's approved location:
   - Business drives: Google Drive, OneDrive or SharePoint, Dropbox (via native connector)
   - Cloud object storage: S3 or Cloudflare R2, Azure Blob Storage, Google Cloud Storage
   - Git: GitHub, GitLab, Bitbucket, or generic Git
3. Consumers only need read access. Publishers need write access and explicit human owner approval before activating a new `CURRENT.json`.

## 2. Consume a Brand Pack (read-only)

1. Determine mode: **tracking** (reads `CURRENT.json`) or **pinned** (uses a recorded `version` and `manifest_sha256`).
2. Download `CURRENT.json` (in tracking mode) and the complete `v<version>/` folder as raw bytes without altering encoding or line endings. Reject duplicate files with the same name in business drives.
3. Run the deterministic verifier locally:
   `npx synthetic-precision brand-pack verify <local-brand-dir> --brand-id <brand_id> [--version <semver>] [--manifest-sha256 <hex>] --json`
4. If verification fails (exit code non-zero), do not apply any file from the pack. Keep any previous verified local copy untouched and report the error code.
5. Apply the verified `tokens/theme.json`, `css/theme.css`, `guidelines/design.md`, and assets to the project and write a sync receipt.

## 3. Publish a new Brand Pack version

Only the brand owner or an explicitly delegated publisher may publish.

1. Confirm the new semantic version is strictly greater than the active version in `CURRENT.json`.
2. Run `npx synthetic-precision brand-pack pack <source-dir> --brand-id <brand_id> --version <semver> --out <staging-dir> --published-by <actor> [--previous-version <prev>] [--release-notes <text>] --json`.
3. Inspect the existing remote `CURRENT.json` revision or ETag before uploading. Confirm no `v<version>/` folder already exists remotely.
4. Upload all files under `v<version>/` first, preserving exact bytes.
5. Upload `v<version>/manifest.json` next.
6. Read back or verify the remote `v<version>/` inventory and bytes before activating.
7. Update `CURRENT.json` last, using the backend's conditional write or optimistic concurrency check so a concurrent publisher cannot be silently overwritten.
8. **Confirm.** Read the pointer back. If the write result is uncertain, inspect the pointer before retrying. Report the active version and manifest hash to the owner.

Never edit or overwrite a released version. If an upload stops partway, leave the previous pointer active and report the incomplete version.

## 4. Roll back

Only the brand owner or an explicitly delegated publisher may roll back. Retrieve the earlier version's manifest hash from a trusted release record, verify that complete version with `synthetic-precision brand-pack verify --version <earlier> --manifest-sha256 <hash>`, and update only `CURRENT.json` using the same concurrency checks. Set `previous_version` to the version being replaced. Tell the owner that pinned consumers remain pinned.

## Escalate to the human owner

- The owner, destination, or approval is unclear
- A consumer has write access, or the folder is shared publicly without the owner's decision
- Stored content differs from its manifest, or duplicate pointer files exist
- Another publisher changed the current pointer
- The connector cannot preserve bytes or replace the pointer safely

## Receipt

Save a separate sync receipt with the brand identifier, Brand Pack version, manifest SHA-256, storage location without credentials, tracking or pinned mode, and verification result. For a publication or rollback, include the previous version and the approving owner.

When producing an artifact, also write `record.json` (`record.schema.json`, `docs/record.md`). Set `lineage.brandVersion` to the Brand Pack version, `lineage.skillId` to `brand-pack-sync`, and `lineage.skillVersion` to this skill's version. Keep the existing meaning of `lineage.tokenHash` as the hash of the theme.

A record approves nothing. It gives a human proof to approve.
