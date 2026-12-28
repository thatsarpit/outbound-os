# Built-in mail setup · Beta

The current switch runs server checks in Integrations → Email. Delivery stays locked. The provisioning wizard, mailbox connection and warmup require later changes. Use this build in an isolated test workspace. The [spike report](builtin-mail-spike.md) records the compatibility results.

## Prepare a test host

Use a dedicated VPS with a static public IPv4 address, DNS control and provider access to reverse DNS. A shared host puts the app and mail on the same IP reputation. A new IP can have poor delivery. Operators are responsible for recipient consent, applicable law, opt-outs and their sending policies. Start with a domain you control and keep existing production mail routes intact. Confirm that your host permits inbound and outbound TCP 25 and can delegate PTR. If a provider blocks 25, request an unblock or choose a host that supports mail.

The default profile runs the app and leaves the mail service off. For a test, use a separate Compose project and a private `.env` file. Set these fields and generate the two secrets independently using `openssl rand -hex 32`. Keep the values in the private environment file. The mail server gets only its own bootstrap secret. Store the workspace encryption key securely for backups. A hosted workspace needs its own pinned organization, runtime and database. The dashboard switch requires an administrator session.

| Setting | Value |
| --- | --- |
| `BUILTIN_MAIL_ENABLED` | `true` for the test workspace |
| `BUILTIN_MAIL_HOSTNAME` | The mail host, such as `mail.example.test` |
| `BUILTIN_MAIL_PUBLIC_IP` | The static IPv4 address assigned to that host |
| `BUILTIN_MAIL_BOOTSTRAP_SECRET` | 64 randomly generated lowercase hex characters |
| `LEAD_SYNC_ENCRYPTION_KEY` | An independent persistent workspace key of at least 32 characters |
| `BUILTIN_MAIL_DNSBL` | `true` only if your DNS resolver has permission to query both lists |

Publish a DNS-only A record for the hostname. Ask the VPS provider for a matching PTR and verify both directions. Keep existing MX records until a controlled migration is approved.

```sh
docker compose --profile mail up -d --build
docker compose --profile mail ps
```

The service publishes 25, 465, 587 and 993. Setup uses host loopback on 8080 and a dedicated bridge shared with the app. Keep 8080 private. A fresh instance starts in setup mode with the bootstrap identity supplied by the environment. A configured instance drops recovery credentials before startup. The upstream default listeners omit 587. The provisioning phase must add that listener and configure the dedicated certificate challenge before enabling delivery. The current profile leaves 443 unpublished.

## Run the checks

Switch on **Built-in mail server** in Integrations → Email. The workspace saves the preference. **Recheck** runs new observations. The dashboard distinguishes a failed check from missing evidence. Switching off stops the checks. The toggle cannot add a sender or send a message.

- **Stalwart** checks the private HTTP liveness endpoint. During bootstrap it can be healthy while SMTP and IMAP are still unavailable.
- **Public address** compares the configured IP, the hostname's A record and the app's observed egress IPv4 via [ipify](https://www.ipify.org/). Confirm the address is static with your provider. A proxy or separate container route can affect the observed address.
- **Reverse DNS** requires a PTR matching the configured hostname and a forward lookup to the same IP.
- **Outbound 25** attempts one TCP connection to a fixed public MX from the app and closes it before any SMTP commands. Inbound 25 requires an independent check from outside the VPS. A local result leaves it unconfirmed.
- **Spamhaus ZEN and Barracuda** query the configured IP only when enabled. Each list needs a successful control lookup before a negative answer counts. A refusal, unsupported resolver or timeout stays unconfirmed. For a listing, contact the VPS provider for remediation. [Spamhaus lookup codes](https://docs.spamhaus.com/datasets/docs/source/10-data-type-documentation/datasets/040-zones.html) · [Barracuda Central](https://www.barracudacentral.org/)

## Back up, upgrade and remove

Back up the app using [the instance backup procedure](../setup/backups.md). For a consistent mail snapshot, stop the mail service first. Back up both `mail-etc` and `mail-data` together using your host's volume backup tool. Preserve ownership, restrict access and keep encrypted copies off-host. Record the image digest and store the workspace key separately. Restore to fresh isolated volumes with their matching configuration and validate the database and private endpoints before reconnecting any public routes.

For upgrades, review the [release notes](https://github.com/stalwartlabs/stalwart/releases), update the version and digest together, and test a restored copy before upgrading a live installation. Roll back using the previous image and the matching pre-upgrade backups. [Stalwart upgrade guide](https://stalw.art/docs/install/upgrade/)

To remove the service, turn off setup, run `docker compose --profile mail stop mail` and `docker compose --profile mail rm -f mail`, then set `BUILTIN_MAIL_ENABLED=false` and recreate the app without the profile. This preserves both mail volumes and the app database. Avoid `down -v` because it removes named data volumes. The switch uses the existing workspace settings table and requires no migration. [Attribution](NOTICE)
