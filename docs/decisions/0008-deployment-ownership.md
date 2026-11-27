# ADR-0008: Club-owned deployments generated from committed templates

- **Status:** Accepted
- **Date:** 2026-11-27
- **Features:** [008-cloudflare-bootstrap-and-github-cicd](../../specs/008-cloudflare-bootstrap-and-github-cicd/spec.md)

## Context
Any club must be able to fork the repository and deploy into its own Cloudflare account without
editing source. The repository must contain no account IDs, database IDs, URLs or secrets.

## Decision
- Commit `wrangler.jsonc.example`. Generate a gitignored `wrangler.jsonc` per installation by
  looking up the D1 database **by name** (`<installationId>-db`) with Wrangler, so neither setup
  nor CI needs a stored database ID.
- Store the non-secret manifest in gitignored `.wm/installation.json`.
- Club settings live in D1 (`settings`), not in Worker vars. CI therefore needs only the
  `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` secrets and the `WM_INSTALLATION_ID`
  variable.
- Setup is idempotent: it looks resources up before creating them, seeds with `INSERT OR IGNORE`,
  and never deletes resources.
- The only generated secret is `IP_HASH_SALT`, stored with `wrangler secret put` via stdin.

## Alternatives
- **Committed `wrangler.toml` with IDs**: breaks forks and leaks identifiers.
- **Terraform / OpenTofu**: an extra tool and state file to manage two resources.

## Consequences
- Re-running setup on a new machine reconstructs the config from Cloudflare state.
- In forks that have not configured secrets, the deploy workflow skips with a notice.
