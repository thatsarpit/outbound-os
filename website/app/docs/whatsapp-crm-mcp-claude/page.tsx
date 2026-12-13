import Link from 'next/link'
import { Code } from '@/components/content'
import { DocsShell, docMetadata } from '@/components/docs-shell'
import { mcpToolCount, mcpToolGroups } from '@/lib/mcp-tools'

export const metadata = docMetadata('whatsapp-crm-mcp-claude')

const claudeReadExample = `List the newest 5 contacted leads in Outbound OS sorted by lastMessageAt, summarize unread WhatsApp threads, and draft follow-up options for review. Read only — do not send messages or modify records.`

export default function WhatsAppCrmMcpClaudeDoc() {
  return (
    <DocsShell slug="whatsapp-crm-mcp-claude">
      <p>
        Outbound OS includes a built-in{' '}
        <a href="https://modelcontextprotocol.io">Model Context Protocol</a>{' '}
        (MCP) server with {mcpToolCount} explicit tools across{' '}
        {mcpToolGroups.length} groups. Connect Claude Code, claude.ai, or any
        Streamable HTTP MCP client directly to your self-hosted CRM without
        giving an AI model raw database access.
      </p>

      <h2 id="architecture">1. How the connection works</h2>
      <Code label="Architecture">
        {
          'Claude Code / claude.ai  ──(HTTPS + Bearer/OAuth)──▶  Outbound OS MCP (:3010)\n                                                              │\n                                                  (MCP_SERVICE_TOKEN)\n                                                              ▼\n                                                   Outbound OS API + SQLite'
        }
      </Code>
      <p>
        The MCP container does not hold a copy of your database. Each tool call
        translates into an authenticated API request against your running
        Outbound OS instance. See <Link href="/mcp">the full tool directory</Link>{' '}
        for every tool name.
      </p>

      <h2 id="quickstart">2. Five-minute Docker quickstart</h2>
      <ol>
        <li>
          Generate two distinct random secrets and store them in{' '}
          <code>.env</code>:
          <Code label=".env">
            {
              'MCP_SERVICE_TOKEN=<random hex 1>\nMCP_BEARER_TOKEN=<random hex 2>'
            }
          </Code>
        </li>
        <li>
          Start the MCP container alongside the main app:
          <Code label="Terminal">{'docker compose --profile mcp up -d'}</Code>
        </li>
        <li>
          Verify the local health endpoint on port <code>3010</code> (or your{' '}
          <code>OUTBOUNDOS_MCP_PORT</code>):
          <Code label="Terminal">{'curl http://localhost:3010/healthz'}</Code>
        </li>
        <li>
          Expose it over HTTPS (required by remote clients such as{' '}
          <code>claude.ai</code>) using your reverse proxy. Full Caddy and
          OAuth details live in the{' '}
          <Link href="/docs/mcp">MCP server setup guide</Link>.
        </li>
      </ol>

      <h2 id="connect-claude">3. Connect Claude Code or claude.ai</h2>
      <p>For Claude Code on your terminal:</p>
      <Code label="Terminal">
        {
          'claude mcp add --transport http outbound-os \\\n  https://mcp.example.com/mcp \\\n  --header "Authorization: Bearer <MCP_BEARER_TOKEN>"'
        }
      </Code>
      <p>
        For <code>claude.ai</code> or Claude desktop/mobile apps, open{' '}
        <strong>Settings → Connectors</strong>, add{' '}
        <code>https://mcp.example.com/mcp</code>, and sign in with{' '}
        <code>OAUTH_PASSWORD</code> (or <code>MCP_BEARER_TOKEN</code> when no
        separate password is set).
      </p>

      <h2 id="tools">4. Available tool groups ({mcpToolCount} tools)</h2>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th scope="col">Group</th>
              <th scope="col">Examples</th>
            </tr>
          </thead>
          <tbody>
            {mcpToolGroups.map((group) => (
              <tr key={group.name}>
                <td>
                  <strong>{group.name}</strong>
                </td>
                <td>
                  {group.tools.slice(0, 4).map((tool, i) => (
                    <span key={tool}>
                      {i > 0 ? ', ' : null}
                      <code>{tool}</code>
                    </span>
                  ))}
                  {group.tools.length > 4
                    ? ` (+${group.tools.length - 4} more)`
                    : ''}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h2 id="safe-prompts">5. Safe workflow: read first, approve sends</h2>
      <p>
        Because the server exposes live messaging tools such as{' '}
        <code>send_whatsapp</code>, <code>send_email</code>, and{' '}
        <code>start_campaign</code>, always keep client tool confirmation on and
        start with read-only prompts:
      </p>
      <Code label="Recommended read-only prompt">{claudeReadExample}</Code>
      <ul>
        <li>
          Review the exact recipient, sender number, and message body before
          approving any write or send tool call.
        </li>
        <li>
          With personal authorization enabled, assign <code>mcp:read</code> to
          teammates who only need reporting or thread summaries.
        </li>
      </ul>

      <h2 id="next">Next steps</h2>
      <p>
        Walk through token rotation and OAuth setup in{' '}
        <Link href="/docs/mcp">Set up the MCP server</Link>, inspect all{' '}
        {mcpToolCount} tools on <Link href="/mcp">/mcp</Link>, or{' '}
        <Link href="/docs/install">install Outbound OS with Docker</Link>.
      </p>
    </DocsShell>
  )
}
