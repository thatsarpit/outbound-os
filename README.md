<p align="center">
  <img src="brand/outbound-os-mark.svg" width="64" height="64" alt="">
</p>

<h1 align="center">Outbound OS</h1>

<p align="center">
  Open-source CRM for WhatsApp, email and sales follow-up.
  <br>
  Bring leads, conversations and campaigns into a workspace you can self-host.
</p>

<p align="center">
  <strong><a href="https://outboundos.space/demo">Open the demo</a></strong>
  · <a href="#quickstart">Install with Docker</a>
  · <a href="docs/README.md">Read the docs</a>
  · <a href="https://outboundos.space">Website</a>
</p>

<p align="center">
  <a href="https://github.com/thatsarpit/outbound-os/releases">Releases</a>
  · <a href="https://github.com/thatsarpit/outbound-os/actions/workflows/ci.yml">Build status</a>
  · <a href="LICENSE">AGPL-3.0</a>
</p>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/readme/inbox-dark.png">
  <img src="docs/screenshots/readme/inbox-light.png" width="1440" alt="Outbound OS shared inbox with a WhatsApp conversation, an attachment and an editable suggested reply">
</picture>

<sub>The source version is v0.6.11. Screenshots use sample data from the development build. See [release notes](https://github.com/thatsarpit/outbound-os/releases) for published features.</sub>

## From enquiry to follow-up

| Workflow | What you can do |
| :--- | :--- |
| **Capture leads** | Collect enquiries from forms, Facebook Lead Ads, authenticated connectors, spreadsheets and CSV imports. Map fields and retain the original source. |
| **Work the inbox** | Reply across WhatsApp, email, Telegram and iMessage. Assign conversations, review customer history and keep a mobile reply queue. |
| **Run outreach** | Build a campaign audience, review recipients and schedule a launch. Use approved WhatsApp templates and configure sender limits. Replies and opt-outs stop eligible automation. |
| **Move a deal forward** | Track owner, status, notes, tasks, products and orders alongside the conversation. |
| **Connect an AI client** | Give an MCP client workspace access for searches, contact updates, campaign work and analytics. Personal authorization is revocable. |
| **Operate your instance** | Use Docker Compose, SQLite and a verified backup. Connect your own sending accounts and retain control of the CRM data. |

## In development

The next update adds background contact imports and bulk updates with safe retry,
duplicate review and merge, reply triage and drafts, purchase reminders and
campaign results grouped by template, sender and niche. The optional Stalwart
mail integration adds a setup wizard, delivery checks, warmup and bounce
suppression. It starts with delivery locked.

<table>
  <tr>
    <th scope="col">Review incoming contacts</th>
    <th scope="col">See the agent queue</th>
  </tr>
  <tr>
    <td><a href="docs/screenshots/readme/import-preview.png"><img src="docs/screenshots/readme/import-preview.png" width="420" alt="Import mapping with a preview of new, duplicate and skipped contacts"></a></td>
    <td><a href="docs/screenshots/readme/agent-health.png"><img src="docs/screenshots/readme/agent-health.png" width="420" alt="Agent activity with write queue depth, API latency and error counts"></a></td>
  </tr>
</table>

<details>
  <summary>See the mobile inbox and campaign analytics</summary>
  <br>
  <table>
    <tr>
      <th scope="col">Suggested reply in the inbox</th>
      <th scope="col">Reply rates by variant and sender</th>
    </tr>
    <tr>
      <td><img src="docs/screenshots/readme/mobile-inbox.png" width="295" alt="Mobile conversation and editable suggested reply"></td>
      <td><img src="docs/screenshots/readme/mobile-analytics.png" width="295" alt="Mobile campaign results with delivery counts and reply groups"></td>
    </tr>
  </table>
</details>

## Quickstart

Use Docker Engine with Compose v2. On Windows, run these commands in WSL2.

```sh
git clone https://github.com/thatsarpit/outbound-os.git
cd outbound-os
bash setup/install.sh
```

The installer builds the checkout, prompts for the first administrator and
prints the loopback sign-in address. Sign in, choose your channels and add a
lead source or import a contact list.

| I want to… | Start here |
| :--- | :--- |
| Try the app with sample data | [Interactive demo](https://outboundos.space/demo) |
| Sign in to an existing hosted workspace | [Hosted dashboard](https://app.outboundos.space/login) |
| Use a published image or set up HTTPS | [Installation and upgrades](setup/install.md) |
| Connect Meta, a mailbox or a lead source | [Integrations and configuration](docs/README.md#connect-channels-and-lead-sources) |
| Prepare an upgrade or test recovery | [Verified backups and restore](setup/backups.md) |

## AI agents

Open **Integrations → AI agents & MCP** to copy your workspace's HTTPS
endpoint. The [personal authorization guide](docs/mcp-personal-authorization.md)
covers setup and grant management. On a configured self-hosted installation,
start the MCP service with `docker compose --profile mcp up -d`.

<details>
  <summary>Connect Claude Code, Codex or Cursor</summary>

### Claude Code

```sh
claude mcp add --transport http outbound-os https://mcp.example.com/mcp
```

Use `/mcp` to complete OAuth.

### Codex

```sh
codex mcp add outbound-os --url https://mcp.example.com/mcp
codex mcp login outbound-os
```

### Cursor

Merge this entry into your MCP configuration and complete OAuth from the MCP panel.

```json
{
  "mcpServers": {
    "outbound-os": { "url": "https://mcp.example.com/mcp" }
  }
}
```

</details>

Replace the example URL before connecting. Call `system_status` to check
access. Configure human approval for sending. When a send tool prepares a
`client_message_id`, reuse the ID for the send and any retry. Keep service
credentials on the server.

## Repository guide

| Path | Contents |
| :--- | :--- |
| [`src/`](src/) and [`prisma/`](prisma/) | API, outreach workers and SQLite schema |
| [`web/`](web/) and [`android/`](android/) | Dashboard and Android companion |
| [`mcp-outboundos/`](mcp-outboundos/) | MCP server and tool definitions |
| [`setup/`](setup/) and [`docs/`](docs/) | Install, operation and contribution guides |
| [`test/`](test/) | API and worker tests with synthetic data |
| [`website/`](website/) | Public site and interactive demo build |

Read [Contributing](CONTRIBUTING.md) for local setup, test commands and database
changes. Use [Discussions](https://github.com/thatsarpit/outbound-os/discussions)
for questions and ideas, [Issues](https://github.com/thatsarpit/outbound-os/issues)
for reproducible bugs, and [Security](SECURITY.md) to report vulnerabilities privately.

Outbound OS is licensed under [AGPL-3.0](LICENSE). See the [brand guide](brand/README.md) for the logo and wordmarks.
