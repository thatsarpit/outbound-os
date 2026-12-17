# Dashboard staging

Dashboard staging uploads the frontend and its same-origin Pages API proxy.
The staging backend, databases and sign-in instance already need to be running.
GitHub Actions does not build or upgrade that backend as part of this workflow.

## Set up the environment

1. **GitHub repository admin.** Protect `main` with pull requests, required CI
   checks, review of deployment code and dependencies, and restricted bypass.
   Create the `staging` GitHub Actions environment. Select the exact `main`
   branch as its only allowed deployment ref, require an independent reviewer
   with repository read access, prevent self-review, and disable admin bypass.
   Set the staging values below in that environment. Leave the repository
   opt-in off until the environment and both services have been verified.
   Keep staging settings and its token out of repository-wide or organization-
   wide Actions variables and secrets. Environment approval controls uploads.
   The staging dashboard shell is publicly reachable and the API enforces
   Clerk sign-in for protected routes.
   [GitHub environment rules](https://docs.github.com/en/actions/reference/workflows-and-actions/deployments-and-environments)
2. **Cloudflare account owner.** Reserve a dedicated Direct Upload Pages project
   in a staging-only account with no production Pages projects. Use `staging`
   as the Pages project's primary branch and keep its built-in `.pages.dev`
   URL. Set the plain-text runtime binding `API_ORIGIN` to the exact staging
   backend origin in the project's **Production** settings. That label
   identifies the staging project's primary branch. Keep the same staging
   binding in Preview as a precaution for any operator-created preview.
   Coordinate binding changes with deployment operators so they happen outside
   the upload window. The proxy in this baseline has a live default when the
   binding is empty, so the workflow refuses to upload if the configured
   binding is absent or different.
   [Pages runtime variables](https://developers.cloudflare.com/pages/functions/wrangler-configuration/)
3. **Backend and identity owners.** Provision a separate HTTPS API host,
   staging gateway and private secondary workspace runtime with fresh databases,
   volumes, signing keys and backups. Install a compatible reviewed backend
   revision and set `INSTANCE_NAME=outboundos-staging` on the gateway. Configure
   the Pages origin as the public dashboard URL and allowed browser origin.
   Use a dedicated Clerk development instance with two separate test
   organizations wired to two staging workspaces. Store `sk_test_…` only on the
   backend. Use invite-only synthetic users and records, and keep provider
   credentials, outbound delivery, live callbacks and customer imports out of
   the test stack. Give CI unauthenticated HTTPS access to the smoke routes.
   [Workspace setup](workspaces.md)
   [Clerk development keys](https://clerk.com/docs/guides/development/clerk-environment-variables)

| Where | Name | Required value |
| --- | --- | --- |
| Repository Actions variable | `DASHBOARD_STAGING_ENABLED` | `true` after owner setup and review |
| `staging` environment variable | `STAGING_PAGES_PROJECT` | `outboundos-staging` or that name with a hyphenated suffix, globally available in Pages |
| `staging` environment variable | `STAGING_API_ORIGIN` | Canonical HTTPS staging backend origin outside the live domain and `pages.dev`, with no port, path, trailing slash, query or fragment |
| `staging` environment variable | `STAGING_CLERK_PUBLISHABLE_KEY` | Public `pk_test_…` value matching the staging backend |
| `staging` environment variable | `STAGING_CLOUDFLARE_ACCOUNT_ID` | ID of the staging-only Cloudflare account |
| `staging` environment secret | `STAGING_CLOUDFLARE_API_TOKEN` | Account-owned token with **Account → Cloudflare Pages → Edit** for that staging account alone |

The Cloudflare permission covers Pages in the account. The dedicated account
keeps the token outside the production account's permission boundary. Pages Edit
covers the project read and the upload. CI needs no DNS, zone, Workers, storage,
identity-admin or backend-host access.
[Direct Upload token](https://developers.cloudflare.com/pages/how-to/use-direct-upload-with-continuous-integration/)
[Project read permissions](https://developers.cloudflare.com/api/pages/methods/get/)
[Account token scope](https://developers.cloudflare.com/fundamentals/api/get-started/account-owned-tokens/)

The job's own GitHub token has **Contents: read** for checkout and the tip-of-
`main` check. A GitHub App is optional. If an app will submit this patch, limit
its installation to this repository and use **Contents: write** and
**Workflows: write** to push the branch, plus **Pull requests: write** to open
the draft PR. A repository maintainer can submit it directly instead.
[GitHub App permissions](https://docs.github.com/en/apps/creating-github-apps/registering-a-github-app/choosing-permissions-for-a-github-app)
[Git reference read permissions](https://docs.github.com/en/rest/git/refs#get-a-reference)

## First run and acceptance

- Merge through the normal reviewed PR path. Once enabled, staging follows a
  successful push run of the existing CI on this repository's `main`. Forks,
  pull requests, failed CI runs and unapproved environment jobs cannot upload.
  GitHub must have this workflow on the default branch. A maintainer can rerun
  the current `main` push CI after completing setup. Review the environment
  approval against that revision. Old approvals fail once the tip advances.
  [GitHub workflow-run trigger](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#workflow_run)
- Check the deployment summary for the staging URL and tested revision. Before
  upload the job checks the staging backend's identity, test sign-in key, two
  distinct workspaces and the Pages runtime binding. The existing Pages
  entrypoint verifies API JSON and the anonymous auth guard. The final reads
  verify the mobile app shell, noindex header, published build metadata and
  staging auth configuration through Pages.
- Sign in from desktop and phone with a test user in both organizations and a
  viewer restricted to one. Verify direct links and session expiry. Seed the
  two databases with different synthetic records that share an ID. Verify
  display, workspace switching, Back and reload, and that an account from one
  organization cannot read the other organization's record. Confirm the
  deployed backend revision and rehearse staging-only recovery.
- If the deploy step or smoke fails, inspect staging before rerunning. The
  upload may already be live. Check the active revision, correct staging
  settings and use the Pages deployment history to restore the previous
  known-good staging deployment if needed. The smoke retries reads only.
  [Pages rollbacks](https://developers.cloudflare.com/pages/configuration/rollbacks/)

## Production release

Keep the existing versioned release process behind its own approval, with its
own Cloudflare account, Pages project, backend, identity and secrets. Protect
release tags and keep release approval separate from staging approval. After
the signed-in checks and recovery rehearsal pass, build the production artifact
from the reviewed release tag using the existing release checks.
