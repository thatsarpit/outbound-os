import Link from 'next/link'
import {
  ArrowRight,
  ArrowUpRight,
  ChevronRight,
  Cloud,
  Server,
  GitFork,
  KeyRound,
  UserCheck,
} from 'lucide-react'
import { Logo } from '@/components/brand-logo'
import { LeadJourney } from '@/components/lead-journey'
import { LeadExample } from '@/components/product-examples'
import { QuoteExample } from '@/components/quote-example'
import { InboxSample } from '@/components/inbox-sample'
import { ProductTour } from '@/components/product-tour'
import { Faq } from '@/components/content'
import { AgentExchange } from '@/components/visuals/agent-exchange'
import { site } from '@/lib/site-content'

const questions = [
  {
    q: 'Is Outbound OS free?',
    a: 'Yes. The complete software is open source under AGPL-3.0. You can install it yourself without a software subscription. Hosting, WhatsApp messaging and other providers can have their own costs.',
  },
  {
    q: 'What can you set up for my business?',
    a: 'We offer installation, a direct Meta WhatsApp connection, email and lead-source setup, contact imports and a team walkthrough. Managed hosting and ongoing assistance are also available. We agree the scope and quote before work starts.',
  },
  {
    q: 'Can I keep my existing WhatsApp number?',
    a: 'We first check your current number and Meta Business account. A number already connected through another provider may need a migration. We plan that with you before making changes.',
  },
  {
    q: 'Does this include the WhatsApp messaging fees?',
    a: 'Software and setup services are separate from Meta messaging charges and other provider costs. Your proposal will explain which infrastructure costs are included and which are billed separately.',
  },
  {
    q: 'Can I move to self-hosting later?',
    a: 'Yes. Managed setup uses the same open-source product. You can export your data and run your own instance. We can include a handover in your service scope.',
  },
]

const channels = [
  ['whatsapp', 'WhatsApp', 'whatsapp-cloud-api'],
  ['gmail', 'Email', 'email'],
  ['telegram', 'Telegram', 'telegram'],
  ['sheets', 'Google Sheets', 'google-sheets'],
  ['meta', 'Meta Lead Ads', 'facebook-lead-ads'],
  ['zapier', 'Zapier', 'zapier'],
] as const

function Channels() {
  return (
    <div className="sky-links">
      {channels.map(([brand, name, slug]) => (
        <Link key={brand} href={'/integrations/' + slug} aria-label={name + ' integration'}>
          <Logo brand={brand} size={40} />
        </Link>
      ))}
    </div>
  )
}

export default function HomePage() {
  return (
    <>
      <div className="sky">
        <section className="sky-hero" aria-labelledby="home-heading">
          <Channels />
          <div className="sky-copy">
            <Link className="sky-tag" href="/open-source">
              <GitFork size={15} /> Open-source WhatsApp CRM <ChevronRight size={14} />
            </Link>
            <h1 id="home-heading">
              WhatsApp and email.
              <br />
              <span>One shared inbox.</span>
            </h1>
            <p>
              Track leads, reply as a team, and follow up on every deal from one customer record.
            </p>
            <div className="sky-actions">
              <a className="sky-button" href={site.demoUrl}>
                Try the live demo <ArrowUpRight size={18} />
              </a>
              <a className="sky-button paper" href={site.githubUrl}>
                <Logo brand="github" size={18} /> View on GitHub
              </a>
            </div>
          </div>
          <InboxSample
            icons={channels.slice(0, 3).map(([brand]) => (
              <Logo brand={brand} size={15} key={brand} />
            ))}
          />
          <p className="sample-note">Sample conversations · Select a contact to switch channels</p>
        </section>
        <div className="sky-integrations page">
          {channels.map(([brand, name, slug]) => (
            <Link key={slug} href={'/integrations/' + slug}>
              <Logo brand={brand} size={25} />
              {name}
            </Link>
          ))}
          <Link href="/integrations">
            All integrations <ArrowRight size={15} />
          </Link>
        </div>
        <LeadJourney
          examples={[
            <LeadExample key="form" quote />,
            <div key="assignment" className="product-window">
              <div className="product-window__top">
                <UserCheck />
                Lead assigned<span>Example only</span>
              </div>
              <div className="lead-example">
                <strong>Sam Rivera</strong>
                <p>“Could you send a quote for delivery to Canada?”</p>
                <dl>
                  <div>
                    <dt>Owner</dt>
                    <dd>Alex Morgan</dd>
                  </div>
                  <div>
                    <dt>Next step</dt>
                    <dd>Confirm quantity</dd>
                  </div>
                  <div>
                    <dt>Channel</dt>
                    <dd>WhatsApp</dd>
                  </div>
                </dl>
              </div>
            </div>,
            <QuoteExample key="reply" />,
          ]}
        />
      </div>

      <section className="night-tour section">
        <div className="page">
          <p className="eyebrow">Inside Outbound OS</p>
          <h2>See what your team sees.</h2>
          <ProductTour />
          <div className="split os-agent">
            <div className="section-head">
              <p className="eyebrow">AI tools and MCP</p>
              <h2>Who needs a reply?</h2>
              <p>
                Connect your assistant to Outbound OS. Ask it to find quiet conversations and check
                the last message before you follow up.
              </p>
              <Link className="cta-link" href="/mcp">
                Explore the MCP server <ArrowRight size={15} />
              </Link>
              <p className="os-visual-note">Example exchange with sample leads.</p>
            </div>
            <AgentExchange />
          </div>
        </div>
      </section>
      <div className="sky">
        <section className="sky-start page">
          <div>
            <h2>Choose how you run it.</h2>
            <p>The same open-source CRM, with as much help as you need.</p>
            <Link href="/pricing">
              Compare setup options <ArrowRight size={16} />
            </Link>
          </div>
          <div>
            <article>
              <Server />
              <div>
                <h3>Self-host for free</h3>
                <p>
                  Run Outbound OS on your own server under the {site.license} license. You manage
                  updates and backups.
                </p>
                <Link href="/self-hosted-crm">
                  Self-hosting guide <ArrowRight size={16} />
                </Link>
              </div>
            </article>
            <article>
              <Cloud />
              <div>
                <h3>Get expert setup</h3>
                <p>
                  Get help with installation, Meta, email and contact imports. Add managed hosting
                  and ongoing support if you need them.
                </p>
                <Link href="/managed-hosting">
                  Plan your setup <ArrowRight size={16} />
                </Link>
              </div>
            </article>
            <article>
              <KeyRound />
              <div>
                <h3>One sign-in. Your servers.</h3>
                <p>
                  Already self-hosting? The pairing pilot connects an existing installation to a
                  hosted workspace for sign-in over a private connection.
                </p>
                <Link href="/docs/install#paired-installs">
                  Read about the pilot <ArrowRight size={16} />
                </Link>
              </div>
            </article>
          </div>
        </section>
        <Faq items={questions} heading="Before you get started" />
        <section className="sky-end">
          <h2>Try the inbox with sample leads.</h2>
          <div className="sky-actions">
            <a className="sky-button" href={site.demoUrl}>
              Open the demo <ArrowUpRight size={17} />
            </a>
            <Link className="sky-button paper" href="/docs/install">
              Install Outbound OS
            </Link>
          </div>
          <p>
            Already set up? <a href={site.appUrl + '/login'}>Sign in</a> or{' '}
            <Link href="/docs/install#sign-in">find your server login</Link>.
          </p>
        </section>
      </div>
    </>
  )
}
