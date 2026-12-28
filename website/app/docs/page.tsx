import Link from 'next/link'
import {
  ArrowUpRight,
  Container,
  HardDrive,
  MessagesSquare,
  Plug,
  SlidersHorizontal,
  Webhook,
} from 'lucide-react'
import { integrationBrand, Logo, LogoTile } from '@/components/brand-logo'
import { Breadcrumbs } from '@/components/content'
import { DocsNav } from '@/components/docs-shell'
import { buildMetadata } from '@/lib/metadata'
import { docs, docSections } from '@/lib/docs'
import { integrations } from '@/lib/integrations'
import { site } from '@/lib/site-content'

export const metadata = buildMetadata(
  'Setup guides for Docker, WhatsApp and MCP',
  'Outbound OS documentation: install with Docker, connect the WhatsApp Cloud API, send leads from forms and webhooks, set up the MCP server, back up and upgrade.',
  '/docs',
)

const guideIcons: Record<string, typeof Plug> = {
  install: Container,
  configuration: SlidersHorizontal,
  'whatsapp-cloud-api': MessagesSquare,
  'website-forms': Webhook,
  mcp: Plug,
  'backups-and-upgrades': HardDrive,
}

export default function DocsIndex() {
  return (
    <section className="section section--lead">
      <div className="page docs-layout">
        <DocsNav />
        <div>
          <Breadcrumbs trail={[{ name: 'Docs', path: '/docs' }]} />
          <h1 className="docs-title">Outbound OS documentation</h1>
          <p className="lede docs-lede">
            Start with Docker, connect your first channel, then learn how to keep your installation
            up to date.
          </p>

          <div className="docs-index">
            {docSections.map((section) => (
              <div key={section}>
                <h2>{section}</h2>
                <div className="guide-cards">
                  {docs
                    .filter((doc) => doc.section === section)
                    .map((doc) => {
                      const Icon = guideIcons[doc.slug] ?? Plug
                      return (
                        <Link key={doc.slug} href={`/docs/${doc.slug}`} className="guide-card">
                          <span>
                            <Icon size={20} />
                            <ArrowUpRight size={16} />
                          </span>
                          <h3>{doc.title}</h3>
                          <p>{doc.description}</p>
                        </Link>
                      )
                    })}
                </div>
              </div>
            ))}

            <div>
              <h2>Integration guides</h2>
              <div className="guide-providers">
                {integrations.map((item) => (
                  <Link
                    key={item.slug}
                    href={`/integrations/${item.slug}`}
                    className="guide-provider"
                  >
                    {item.slug === 'imessage' ? (
                      <LogoTile brand="imessage" size={22} />
                    ) : (
                      <Logo brand={integrationBrand[item.slug] ?? 'webhooks'} size={22} />
                    )}
                    <h3>{item.name}</h3>
                    <p>{item.summary}</p>
                  </Link>
                ))}
              </div>
            </div>

            <div className="docs-help">
              <h2>Stuck?</h2>
              <p>
                Ask in <a href={site.discussionsUrl}>GitHub Discussions</a>, or open an{' '}
                <a href={`${site.githubUrl}/issues`}>issue</a> if something is broken. Security
                problems go to{' '}
                <a href={`${site.githubUrl}/security/advisories/new`}>
                  private vulnerability reporting
                </a>
                , never a public issue.
              </p>
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}
