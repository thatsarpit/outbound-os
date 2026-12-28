import Link from 'next/link'
import { ArrowRight, MessagesSquare, FormInput } from 'lucide-react'
import { Breadcrumbs, InstallBand } from '@/components/content'
import { buildMetadata } from '@/lib/metadata'
import { alternatives } from '@/lib/alternatives'

export const metadata = buildMetadata(
  'Compare Wati, Interakt and Formspree',
  'Compare Outbound OS with Wati, Interakt and Formspree. Explore hosting, WhatsApp conversations and how each option handles new leads.',
  '/alternatives',
)

export default function AlternativesIndex() {
  return (
    <>
      <section className="section section--lead alternatives-index">
        <div className="page">
          <Breadcrumbs trail={[{ name: 'Alternatives', path: '/alternatives' }]} />
          <p className="eyebrow">Comparisons</p>
          <h1>Which tool fits your team?</h1>
          <p className="lede">
            Compare how Outbound OS, Wati and Interakt handle WhatsApp conversations. If you just
            need to collect enquiries, start with the form guide.
          </p>
          <div className="directory-list">
            {alternatives.map((alt) => (
              <Link key={alt.slug} href={`/alternatives/${alt.slug}`} className="dir-card">
                <MessagesSquare aria-hidden="true" size={24} />
                <h2 className="alt-card__title">Outbound OS vs {alt.name}</h2>
                <p>{alt.intro.split('. ')[0]}.</p>
                <span>
                  Compare features <ArrowRight size={16} aria-hidden="true" />
                </span>
              </Link>
            ))}
            <Link href="/form-backend" className="dir-card">
              <FormInput aria-hidden="true" size={24} />
              <h2 className="alt-card__title">A Formspree alternative</h2>
              <p>
                See how a website form can create a CRM lead and trigger an approved WhatsApp
                message.
              </p>
              <span>
                Explore form setup <ArrowRight size={16} aria-hidden="true" />
              </span>
            </Link>
          </div>
        </div>
      </section>

      <InstallBand />
    </>
  )
}
