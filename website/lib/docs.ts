/* ════════════════════════════════════════════════════════════════════════════
   DOCS

   The docs index, sidebar, sitemap and prev/next links all read this list, so
   a new guide is added in one place. Order here is reading order.
════════════════════════════════════════════════════════════════════════════ */

export type Doc = {
  slug: string
  /** Sidebar label. */
  label: string
  /** <title> and H1. */
  title: string
  description: string
  section: 'Get started' | 'Connect' | 'Operate'
}

export const docs: Doc[] = [
  {
    slug: 'install',
    label: 'Install with Docker',
    title: 'Install Outbound OS with Docker',
    description:
      'Install Outbound OS with Docker Compose in minutes: clone, create admin, set HTTPS, and connect Meta WhatsApp Cloud API.',
    section: 'Get started',
  },
  {
    slug: 'configuration',
    label: 'Configuration',
    title: 'Configuration reference',
    description:
      'Every Outbound OS setting that matters: admin sign-in, business identity, time zone, currency, country code, WhatsApp webhooks, email, encryption and MCP.',
    section: 'Get started',
  },
  {
    slug: 'whatsapp-cloud-api',
    label: 'WhatsApp Cloud API',
    title: 'WhatsApp Cloud API setup guide',
    description:
      'Step-by-step guide: create a Meta app, generate a permanent token, connect WhatsApp Cloud API, verify webhooks, and set templates.',
    section: 'Connect',
  },
  {
    slug: 'whatsapp-cloud-api-pricing',
    label: 'WhatsApp Cloud API pricing',
    title: 'WhatsApp Cloud API pricing explained',
    description:
      'How Meta Cloud API per-message pricing works across categories and windows, and what you save by self-hosting without BSP markups.',
    section: 'Connect',
  },
  {
    slug: 'website-forms',
    label: 'Website forms and webhooks',
    title: 'Website forms and lead webhooks',
    description:
      'Send leads to Outbound OS from HTML forms, Zapier, Make, n8n or your own code: endpoints, keys, field names, field maps, test mode and responses.',
    section: 'Connect',
  },
  {
    slug: 'mcp',
    label: 'MCP server',
    title: 'Set up the MCP server',
    description:
      'Run the Outbound OS MCP server and connect Claude Code or claude.ai to your CRM: tokens, the Docker profile, HTTPS, OAuth and tool approvals.',
    section: 'Connect',
  },
  {
    slug: 'whatsapp-crm-mcp-claude',
    label: 'MCP server for Claude',
    title: 'WhatsApp CRM MCP server for Claude',
    description:
      'Connect Claude Code or claude.ai to your self-hosted WhatsApp CRM over MCP: Docker setup, Bearer/OAuth tokens, 45 CRM tools, and approvals.',
    section: 'Connect',
  },
  {
    slug: 'backups-and-upgrades',
    label: 'Backups and upgrades',
    title: 'Backups, restores and upgrades',
    description:
      'What to back up in a self-hosted Outbound OS, how to restore it on a new server, and how to upgrade safely with automatic database migrations.',
    section: 'Operate',
  },
]

export const docSections = ['Get started', 'Connect', 'Operate'] as const

export function docBySlug(slug: string) {
  return docs.find((d) => d.slug === slug)
}
