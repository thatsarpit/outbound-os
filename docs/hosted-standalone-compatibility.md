# Hosted and standalone compatibility contract

**Proposed for review at `b4ddd64`.** A hosted dashboard link opens one explicitly bound workspace after hosted sign-in. A self-hosted installation with built-in sign-in remains reachable at its own address using its own account. The first pilot is web-only, with one hosted gateway, two synthetic Clerk organizations on the same test issuer, and separate CRM runtimes and storage. A third, independent installation exercises built-in sign-in.

## Where this fits

At the pinned revision, [the workspace gateway](workspaces.md) already maps workspace slugs to Clerk organizations, serves primary at the root and supports secondary paths under `/w/<id>`. It keeps secondary APIs on the private network and checks the active organization before forwarding to a secondary runtime. [Clerk authentication](../src/auth/clerkIdentity.js) checks the organization configured by each runtime. [Built-in authentication](../src/auth/localAuth.js) checks a local user record and session at the installation. This proposal adds an installation identity and compatibility check before a hosted workspace is opened. It uses those existing paths and authentication boundaries.

## Identity and resolution

- **Link.** The hosted URL supplies the requested workspace slug and, optionally, an app-relative page within it. The root maps explicitly to `primary`. Slugs and page paths select separate things. After sign-in or retry, recheck the binding and return only to an app-relative page under that workspace. Clear workspace-scoped data on switch. Keep any cross-workspace return path or destination origin out of the link contract.
- **Directory.** The operator owns a server-side directory of `{ workspaceId, issuer, organizationId, installationId }`. Workspace IDs are canonical slugs, and the exact verified issuer plus organization ID is the hosted identity. One workspace, one issuer/organization pair, and one logical CRM runtime ID per entry. Reject duplicate keys or incomplete rows before enabling the directory. An installation ID is an opaque, stable operator identifier for the runtime and its storage, independent of image version and address. An in-place restore of the same installation retains custody of the ID. A staged copy or replacement with different data gets a new ID and an explicit rebind.
- **Session.** Server authentication verifies the session and supplies the issuer, active organization and organization role. The requested binding must match the session and an accepted role. Switching organizations requires a fresh session check. A revoked or expired session must go through the existing authentication path. A missing workspace, mismatched organization or unknown role shares the same user-facing unavailable state. Existing runtime permission checks still apply to each API request, including restrictions on viewer roles.
- **Selected runtime.** After the session check, a future server-side adapter selects only the operator-configured target for that installation ID. For the pilot, use the existing gateway's private runtime boundaries, with a server-controlled target map and separately authenticated runtime identity. The adapter must authenticate the peer as the expected installation independently of the JSON it returns and obtain its own configured workspace and issuer/organization binding from that peer. Compare all four fields to the directory. A different or unverified peer closes the hosted path. Prevent redirects to other targets. Keep the primary on the same checks using trusted local runtime configuration.
- **Standalone.** At an explicitly chosen standalone site, the locally configured runtime ID and `AUTH_PROVIDER=local` select built-in sign-in. The user signs in to that installation and its existing session and role checks apply. Hosted Clerk sessions, cookies and credentials have no place in that flow. The local login is available when the standalone server and its storage are reachable, even if the hosted gateway, directory or Clerk is down.

## Compatibility and availability

Binding protocol `1` is the only accepted version in this proposal. It describes the trusted runtime observation and is independent of the app release and feature versions. It is a proposed internal field with no producer at the pinned revision. A missing, malformed, lower or higher binding version makes a verified installation ineligible for hosted entry. If an older target cannot provide independently verifiable identity at all, the hosted path closes at the identity check.

Circuit's proposed authenticated `GET /api/system/version?capabilities=1` response provides the feature list for the selected runtime. Preserve the unqualified version response and its access policy. The hosted pilot requires `auth.clerk.v1`. The `orders.v1` signal enables the Orders entry for otherwise eligible users. The runtime still checks the user's actual Orders permission. An absent optional capability hides the feature, and unknown capability names are ignored.

A live adapter must obtain a fresh observation for the current resolution attempt, using a gateway timestamp recorded after authenticating the response. The proof sets a proposed 60-second upper age limit and rejects future timestamps. An outage or timeout overrides any earlier successful observation. Scope retry to the same explicit workspace and revalidate the session and binding. During an outage, show an unavailable state with a manual retry, clear previously displayed workspace data, and keep reads and writes closed. The pilot has no cached CRM reads or queued writes and does not fall through to primary or to standalone. Starting standalone is a separate action at the standalone site.

| Fixture result | Hosted or standalone behavior |
| --- | --- |
| `sign_in_required` | Offer the hosted sign-in flow. |
| `workspace_unavailable` | Show “This workspace isn't available to your account.” |
| `invalid_directory`, `binding_mismatch` | Block entry. Show workspace unavailable and surface a configuration reason privately to the operator. |
| `installation_unavailable` | Show “This workspace is temporarily unavailable” with retry for the same workspace. |
| `unsupported_installation` | Show “This installation needs a compatible update.” Give the operator the supported binding version and required capabilities. |
| `resolved` | Open the bound workspace with optional features gated by capability and role. |
| `local_sign_in`, `standalone_unavailable` | Offer built-in sign-in on the explicitly opened local-auth site, or show that built-in sign-in is unavailable there. |

## Fixture proof

The [operator fixture](../test/fixtures/workspace-installation.json) supplies the directory, a synthetic verified session, the requested workspace, an observation and a clock value. The `online` observation represents the result of trusted identity and capability checks. The standalone input represents the standalone server's own configuration. The [resolver](../test/fixtures/resolve-workspace-installation.js) consumes these values without I/O, credentials, token parsing or runtime wiring. The test runner reads the JSON fixture from disk. Every result is a decision for the test, including the opaque installation ID on success.

```sh
node --test test/workspaceInstallationContract.test.js
```

## Live staging gates and owners

| Approval | Exact dependency |
| --- | --- |
| **Forge reviews integration** | Review the contract, including the one-to-one binding, binding version policy and proposed freshness limit. Agree which component owns the server-side directory, how the gateway verifies runtime identity, and how the approved gateway reaches each private runtime. Build that adapter and the pre-entry check in a separate reviewed change. The fixture resolver stays outside production code. |
| **Repository owner approves publishing and merge** | Authorize the OutboundOS branch and draft PR if publishing through automation. Scope the publishing app to this repo with Contents write and Pull requests write. Add Workflows write only if that app submits Harbor's workflow. Approve the merge separately. The deployment job uses Contents read. |
| **Staging platform owner approves isolated deployment** | Use Harbor's reviewed workflow and protected `staging` environment, restricted to `main` with an independent reviewer, self-review blocked and admin bypass disabled. Approve a staging-only Pages project and HTTPS backend, and bind the Pages `API_ORIGIN` to that backend. Set the staging variables `STAGING_PAGES_PROJECT`, `STAGING_API_ORIGIN`, `STAGING_CLERK_PUBLISHABLE_KEY`, and `STAGING_CLOUDFLARE_ACCOUNT_ID` and the protected `STAGING_CLOUDFLARE_API_TOKEN` with Pages Edit access scoped to the staging account. Enable `DASHBOARD_STAGING_ENABLED` after setup and review. |
| **Identity and runtime owners approve pilot scope** | Approve a dedicated test Clerk instance, two synthetic organizations, and synthetic users for each organization plus one shared user. Configure the gateway and both runtimes for the test issuer and pin the respective organization on each runtime. Approve binding IDs, private targets and peer identity per runtime, independent volumes and backups, a separate local-auth install with its own signing key and synthetic user, and time-limited tester access to staging only. Keep credentials in the relevant protected environment or runtime secret store. |
| **Staging reviewer approves execution and acceptance** | Release the exact CI-tested staging revision. Verify direct-link return after login, primary and secondary binding, switch/back/reload, denial for another organization and API role checks with overlapping synthetic record IDs. Verify unsupported and offline states, no data or writes while blocked, retry after recovery, local sign-in and one authorized local read during the hosted outage, and staging rollback. Keep production rollout under separate approval. |

Circuit owns version discovery. Harbor owns the staging workflow and runbook. Forge owns integration order and review. The web integration can adopt these outcomes after the trusted adapter is reviewed. Native wrappers, runtimes outside the staging private network, remote onboarding, token exchange and offline CRM access are future slices.
