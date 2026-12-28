# Built-in mail · Phase 0

**Decision** — proceed with the setup switch and isolated checks. Keep delivery locked pending the VPS acceptance test. Stalwart's Community API supported the local provisioning sequence without opening its admin UI.

## Baseline

Outbound OS at `94b9aa8` uses Node 24 or newer, Express 4.21, Prisma 7.10 with SQLite and better-sqlite3, React 19, Vite 8 and Tailwind 4. The JS and TS sources under the app, dashboard and MCP server total 98,437 lines. There are 47 tools and 1,741 lines in `emailService.js`. The existing Dockerfile runs as a non-root user and checks `/healthz`. Compose already has an optional MCP profile. The baseline passed 636 unit tests, 215 integration tests, 34 MCP tests and a separate release check.

Reuse `EmailAccount`, encrypted SMTP and IMAP credentials, sender selection, caps, sequence stops, suppression and personalized unsubscribe. Existing warmup and footer policies have workspace-specific gates. The null tenant in SQLite makes the composite email uniqueness constraint insufficient for retries. Reserve a normalized address in the workspace database before provisioning. The existing system sender fallback and scheduled Inbox route require explicit built-in sender checks.

## Engine pin

```text
stalwartlabs/stalwart:v1.3.2@sha256:387e8b7a1ff8b51356c67b7f9df2e4832d6f9015ed17237324a5d0207619028a
```

The registry index and Linux amd64 and arm64 manifests and configurations were checked against their digests. The official image runs as UID 2000 and stores configuration in `/etc/stalwart` and RocksDB in `/var/lib/stalwart`. The upstream licence directory contains AGPL-3.0-only, LicenseRef-SEL, Apache-2.0, MIT and Unlicense. Use Community features with the unmodified image and no enterprise key. [Release](https://github.com/stalwartlabs/stalwart/releases/tag/v1.3.2) · [Image](https://hub.docker.com/v2/repositories/stalwartlabs/stalwart/tags/v1.3.2) · [Licences](https://github.com/stalwartlabs/stalwart/tree/v1.3.2/LICENSES) · [Dockerfile](https://github.com/stalwartlabs/stalwart/blob/v1.3.2/Dockerfile.build)

## Local evidence

The test used the release's arm64 macOS executable, archive SHA-256 `1277ffd56ecaca0fa1a5cb4848f4688d8fa66902c22b6655b09a11652667a854`. A network sandbox restricted traffic to loopback. Each run used disposable storage, reserved example domains, random credentials and a private test certificate. The temporary setup password was absent from captured process output. The test stopped before message submission.

| Step | Observed result |
| --- | --- |
| Bootstrap | Both health endpoints returned 200 before setup. The API returned a permanent administrator and wrote the config in about 240 ms from process launch. |
| Recovery | The permanent account returned 403 in recovery. The temporary recovery identity configured listeners, a second domain and a 100 MiB mailbox. Duplicate domain and user creates returned errors. |
| Normal restart | The permanent administrator authenticated over verified HTTPS. The temporary login failed. The domain, user and quota persisted. The queue count was zero. |
| DKIM | The two active keys appeared asynchronously. The RSA public key measured 2048 bits. Both signing header maps accepted the unsubscribe fields. Actual message signatures remain untested. |
| Submission and IMAP | The existing Nodemailer transport authenticated over STARTTLS. An unauthenticated envelope returned 503. Implicit TLS submission and the existing ImapFlow client authenticated. The empty inbox opened successfully. |
| Certificate isolation | Ordinary HTTPS to a second listener failed at the TLS handshake without a client certificate. This verified the access restriction on loopback. A public ACME challenge still needs a test. |

A representative run took 3.6 seconds through the final credential rejection. The idle process sampled 140,608 KiB resident memory and the test data occupied 1,136 KiB. These are local measurements with an empty queue. Docker startup, sustained volume around 200 messages per day and the six-mailbox load test remain open.

## Management calls

Use authenticated `POST /jmap/` with `using: ["urn:ietf:params:jmap:core","urn:stalwart:jmap"]` and `methodCalls: [[method, arguments, callId]]`. Check the method, call ID and each result, including per-object failures on HTTP 200. Use Basic authentication only on the private setup network or verified HTTPS. Keep raw request and response bodies out of logs and the dashboard. [HTTP API](https://stalw.art/docs/http/api/)

- Start with a high-entropy temporary `STALWART_RECOVERY_ADMIN` to suppress password printing. Use `x:Bootstrap/get` and `x:Bootstrap/set` with `update.singleton` containing the hostname, initial domain, RocksDB path, internal directory, manual DNS, automatic DKIM and `requestTlsCertificate:false` until the challenge path is ready. The first domain is created here. Encrypt the returned administrator before acknowledging the restart. A config file can appear before the response. [Bootstrap](https://stalw.art/docs/ref/object/bootstrap/) · [Mode lifecycle](https://stalw.art/docs/configuration/bootstrap-mode/)
- Recovery has no default listeners. Provision the complete listener set before regular startup. A single custom listener suppresses the whole default set. Use `x:NetworkListener/set` to create SMTP on 25, implicit TLS submission on 465, STARTTLS submission on 587, IMAP TLS on 993 and private HTTPS. For 587 use `protocol:"smtp"`, `useTls:true`, `implicitTls:false` and a keyed bind map. The image advertises 587 but omits it from the default configuration. Remove the recovery credential before normal startup. [Default listeners](https://github.com/stalwartlabs/stalwart/blob/v1.3.2/crates/common/src/manager/defaults.rs#L474-L505) · [Listener API](https://stalw.art/docs/ref/object/network-listener/)
- Use `x:Domain/query` with `filter:{name}` and confirm ownership. Create a new domain with `x:Domain/set` using `name`, `allowRelaying:false`, `dkimManagement:{"@type":"Automatic"}` and `dnsManagement:{"@type":"Manual"}`. Poll `x:DkimSignature/query` with `filter:{domainId}` and read only `id,domainId,@type,selector,publicKey,stage,headers` via `x:DkimSignature/get`. Add both `List-Unsubscribe` and `List-Unsubscribe-Post` to each existing header map using `x:DkimSignature/set`. [Domains](https://stalw.art/docs/ref/object/domain/) · [DKIM](https://stalw.art/docs/ref/object/dkim-signature/) · [One-click requirements](https://www.rfc-editor.org/rfc/rfc8058.html#section-3.1)
- Use `x:Account/query` with `filter:{name,domainId}`. For new users call `x:Account/set` with `create:{u:{"@type":"User",name,domainId,roles:{"@type":"User"},credentials:{"0":{"@type":"Password",secret}},quotas:{maxDiskQuota:104857600}}}`. Read back only the identity, role and quota. Storage quotas and outreach caps have different purposes. Use `x:QueuedMessage/query` with `calculateTotal:true` for an installation-wide count. The return path filter performs substring matching. [Accounts](https://stalw.art/docs/ref/object/account/) · [Queue](https://stalw.art/docs/ref/object/queued-message/)

## Certificate decision and release gate

Manual DNS with TLS-ALPN-01 requires a public TCP 443 challenge. The design reserves host 443 for a dedicated container listener on 8443, with the management listener private. Require a client certificate on ordinary HTTPS using a dedicated CA with no issued clients or retained signing key. Stalwart processes the challenge in a separate TLS handshake. HTTP access rules alone are insufficient because loopback bypasses the rule and expression failures default to allowing traffic. Restrict the order to the mail hostname. Verify issuance, renewal and denial of management access from a second network before publishing that route. [ACME challenge types](https://stalw.art/docs/server/tls/acme/challenges/) · [TLS handling](https://github.com/stalwartlabs/stalwart/blob/v1.3.2/crates/common/src/network/tls.rs#L151-L221) · [HTTP access](https://github.com/stalwartlabs/stalwart/blob/v1.3.2/crates/http/src/request.rs#L126-L139)

The Mac had no Docker runtime and loopback port 25 was unavailable. Complete the isolated VPS run with the real image, authenticated submission and relay rejection on 25, verified public certificates, a controlled send and reply, signed unsubscribe headers, DSN handling and restart and restore drills before enabling delivery. The current development pass used no live recipients. Rollback for the spike consists of deleting this document.
