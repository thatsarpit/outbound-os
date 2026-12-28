import Link from 'next/link'
import { Directory } from './directory'
import { ArrowRight, Cable, Database, MessageSquare } from 'lucide-react'
import { Breadcrumbs, Related } from '@/components/content'
import { JsonLd } from '@/components/json-ld'
import { LogoTile, integrationBrand } from '@/components/brand-logo'
import { buildMetadata } from '@/lib/metadata'
import { directoryExtras, integrations, type IntegrationKind } from '@/lib/integrations'
import { siteUrl } from '@/lib/site-content'
import { graph } from '@/lib/structured-data'

export const metadata = buildMetadata(
  'CRM integrations for WhatsApp, email & forms',
  'Connect WhatsApp Cloud API, email, Telegram and iMessage to Outbound OS. Capture website leads and send reply events to Google Sheets or your own webhook.',
  '/integrations',
)

const groups: {
  kind: IntegrationKind
  id: string
  label: string
  heading: string
  body: string
  Icon: typeof Cable
}[] = [
  {
    kind: 'Channel',
    id: 'channels',
    label: 'Channels',
    heading: 'Customer conversations',
    body: 'Connect a mailbox or messaging account to your team inbox.',
    Icon: MessageSquare,
  },
  {
    kind: 'Lead source',
    id: 'lead-sources',
    label: 'Lead sources',
    heading: 'Lead capture',
    body: 'Capture new enquiries or import a list. Imports alone never start outreach.',
    Icon: Cable,
  },
  {
    kind: 'Data out',
    id: 'data-and-agents',
    label: 'Data & AI',
    heading: 'Data exports and AI tools',
    body: 'Send CRM events to a spreadsheet or webhook, or connect an AI assistant.',
    Icon: Database,
  },
]

// Expose provider names mentioned in the guides even when the card uses a generic protocol.
const providerNames: Record<string, string> = {
  email: 'Gmail Zoho Amazon SES Resend',
  'facebook-lead-ads': 'Instagram',
}

const all = [
  ...integrations.map((item) => ({
    slug: item.slug,
    name: item.name,
    kind: item.kind,
    summary: item.summary,
    method: item.connection.method,
    href: `/integrations/${item.slug}`,
  })),
  ...directoryExtras,
]

export default function IntegrationsPage() {
  return (
    <>
      <section className="section section--lead integration-directory">
        <div className="page">
          <Breadcrumbs trail={[{ name: 'Integrations', path: '/integrations' }]} />
          <div className="directory-intro">
            <p className="eyebrow">Integrations</p>
            <h1>
              Connect your tools to <span>Outbound OS.</span>
            </h1>
            <p>
              Find setup instructions for WhatsApp, email, website forms and the tools your sales
              team already uses.
            </p>
          </div>
          <Directory
            groups={groups.map((group) => ({
              id: group.id,
              label: group.label,
              heading: (
                <div className="integration-group-heading">
                  <group.Icon size={21} aria-hidden="true" />
                  <div>
                    <h2 id={group.id + '-heading'}>{group.heading}</h2>
                    <p>{group.body}</p>
                  </div>
                </div>
              ),
              entries: all
                .filter((item) => item.kind === group.kind)
                .map((item) => ({
                  slug: item.slug,
                  keywords: [
                    item.slug,
                    item.name,
                    item.summary,
                    item.method,
                    item.kind,
                    providerNames[item.slug],
                  ].join(' '),
                  card: (
                    <Link
                      key={item.slug}
                      href={item.href}
                      className="dir-card integration-directory__card"
                    >
                      <div className="dir-card__top">
                        <LogoTile brand={integrationBrand[item.slug] ?? 'webhooks'} size={42} />
                        <h3>{item.name}</h3>
                      </div>
                      <p>{item.summary}</p>
                      <div className="integration-directory__meta">
                        <span>{item.method}</span>
                        <ArrowRight size={16} aria-hidden="true" />
                      </div>
                    </Link>
                  ),
                })),
            }))}
          />
          <p className="integration-directory__note">
            Integration code is included in the open-source release. Hosting, provider accounts and
            provider charges are separate.
          </p>
        </div>
      </section>

      <Related
        heading="Which integration should you set up first?"
        links={[
          {
            href: '/whatsapp-automation',
            title: 'Follow up on quote requests',
            body: 'Pair a live form with an approved WhatsApp template. Check that a reply stops the reminders.',
          },
          {
            href: '/docs/website-forms#test',
            title: 'Test a form before going live',
            body: 'Preview how a webhook maps phone numbers and product details without creating a lead or sending a message.',
          },
          {
            href: '/integrations/google-sheets',
            title: 'Track replies in Google Sheets',
            body: 'Connect an Apps Script receiver and verify that a new lead and a reply each add a row.',
          },
        ]}
      />

      <section className="section section--ruled">
        <div className="page integration-next">
          <div>
            <p className="eyebrow">Choose your first connection</p>
            <h2>Start with the channel your customers use.</h2>
            <p>
              Run Outbound OS, connect your account, then test both directions with a contact you
              own.
            </p>
          </div>
          <div>
            <Link href="/docs/install" className="btn btn--primary btn--lg">
              Read the install guide <ArrowRight size={16} aria-hidden="true" />
            </Link>
            <Link href="/managed-hosting" className="cta-link">
              Get help with setup <ArrowRight size={15} aria-hidden="true" />
            </Link>
          </div>
        </div>
      </section>
      <JsonLd
        data={graph({
          '@type': 'ItemList',
          name: 'Outbound OS integrations',
          itemListElement: all.map((item, index) => ({
            '@type': 'ListItem',
            position: index + 1,
            name: item.name,
            url: `${siteUrl}${item.href}`,
          })),
        })}
      />
    </>
  )
}
