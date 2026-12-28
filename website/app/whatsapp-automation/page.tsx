import { QuoteExample } from '@/components/quote-example'
import Link from 'next/link'
import { ArrowRight } from 'lucide-react'
import { Breadcrumbs, Faq, Related, Screenshot } from '@/components/content'
import { LogoPair } from '@/components/logo-pair'
import { buildMetadata } from '@/lib/metadata'

export const metadata = buildMetadata(
  'WhatsApp automation for lead follow-ups',
  'Connect a website form to WhatsApp Cloud API. Test an approved first message, schedule follow-ups and hand replies to your team in the shared inbox.',
  '/whatsapp-automation',
)

const checks = [
  {
    title: 'Check the form fields without sending',
    body: 'Put your test submission through the inbound webhook with the JSON field “test” set to true. Check the mapped name, country, phone number and product. Test mode skips lead creation and outreach.',
  },
  {
    title: 'Send a live enquiry to your own number',
    body: 'Use a separate phone you control as the buyer. Submit a fresh enquiry with permission to receive WhatsApp messages. This time, leave out the test flag. Find the lead in the CRM and check which business number sent the template.',
  },
  {
    title: 'Verify delivery on the receiving phone',
    body: 'Check the name and country in the actual message. Compare the phone with the CRM timeline. Provider acceptance means Meta accepted the request. Delivery is a separate event reported through the webhook.',
  },
  {
    title: 'Reply before the next reminder',
    body: 'Wait until you have a queued follow-up. Reply from the buyer’s phone, open the conversation in the shared inbox and confirm that the pending reminder was cancelled. Have the lead owner answer the question.',
  },
]

const questions = [
  {
    q: 'Why was a lead created without a WhatsApp message?',
    a: 'Check the skip reason on the lead. Verify the source’s outreach settings, phone number, sender availability, template and sending limits. Check for an existing contact, a pause or an opt-out before considering another attempt.',
  },
  {
    q: 'Does uploading a CSV start WhatsApp automation?',
    a: 'No. Importing a list brings records into the CRM. A live form submission follows a separate path that can trigger first contact. Review consent and exclusions before starting any campaign for imported leads.',
  },
  {
    q: 'What if a reply is missing from the inbox?',
    a: 'Check that the Meta app subscribes to messages and points to the public webhook for this installation. A successful connection test checks access to the number. Outbound OS needs to receive the incoming reply to cancel queued reminders.',
  },
  {
    q: 'Can I run this on my own server?',
    a: 'Yes. You can self-host Outbound OS and connect your own Meta business account. Your server needs a public HTTPS endpoint for incoming events. Budget separately for hosting and any WhatsApp messaging charges.',
  },
]

export default function WhatsAppAutomationPage() {
  return (
    <>
      <section className="section section--lead hero-ground">
        <div className="page product-intro">
          <div className="landing-hero">
            <Breadcrumbs
              trail={[
                { name: 'WhatsApp CRM', path: '/whatsapp-crm' },
                { name: 'WhatsApp automation', path: '/whatsapp-automation' },
              ]}
            />
            <LogoPair brands={['forms', 'outboundos', 'whatsapp']} />
            <p className="eyebrow">Setup guide</p>
            <h1>WhatsApp automation for lead follow-ups</h1>
            <p className="lede">
              A buyer requests a quote on your website and asks to hear back on WhatsApp. Outbound OS
              can send an approved first message and schedule reminders. When the buyer replies, the
              CRM cancels queued follow-ups so a teammate can take over.
            </p>
            <div className="hero__actions">
              <Link href="/docs/whatsapp-cloud-api" className="btn btn--primary btn--lg">
                Connect WhatsApp Cloud API
              </Link>
              <Link href="/managed-hosting" className="cta-link">
                Get setup help <ArrowRight size={15} aria-hidden="true" />
              </Link>
            </div>
          </div>
          <QuoteExample />
        </div>
      </section>

      <section className="section section--ruled">
        <div className="page split">
          <div className="section-head">
            <p className="eyebrow">Example workflow</p>
            <h2>From a quote request to a conversation</h2>
            <p>
              Start with one form and one sending number. Decide who will answer questions about
              pricing and delivery before enabling outreach.
            </p>
            <Link href="/docs/website-forms" className="cta-link">
              Connect your website form <ArrowRight size={15} aria-hidden="true" />
            </Link>
          </div>
          <div className="points">
            <div>
              <h3>Capture the request</h3>
              <p>
                Collect the buyer’s name, phone number with country code, country and product of
                interest. Ask for permission to follow up on WhatsApp. Connect your form to a
                dedicated live lead source in Outbound OS.
              </p>
            </div>
            <div>
              <h3>Ask for the missing detail</h3>
              <p>
                Use the first message to ask one question that helps you quote. For example, “Hi
                Sam, thanks for your enquiry. How many units should we quote for delivery to
                Canada?”
              </p>
            </div>
            <div>
              <h3>Plan for silence and replies</h3>
              <p>
                Set a follow-up for buyers who have yet to respond. If Sam replies “200 units by
                Friday”, the team can check stock, respond in the inbox and add a task to prepare
                the quote.
              </p>
            </div>
          </div>
        </div>
      </section>

      <section className="section section--ruled section--raised">
        <div className="page split split--reverse">
          <Screenshot
            name="whatsapp-settings"
            alt="WhatsApp number settings for a Meta Cloud API connection in Outbound OS"
          />
          <div className="section-head">
            <p className="eyebrow">First contact</p>
            <h2>Choose the template for your number</h2>
            <p>
              Submit your wording in WhatsApp Manager with placeholders for the buyer’s first name
              and country. After approval, select that template for the connected number in Outbound
              OS. Enable first contact for the intended source and check the number’s sending limit.
            </p>
            <Link href="/docs/whatsapp-cloud-api#template" className="cta-link">
              See the template format <ArrowRight size={15} aria-hidden="true" />
            </Link>
          </div>
        </div>
      </section>

      <section className="section section--ruled">
        <div className="page">
          <div className="section-head">
            <p className="eyebrow">Before going live</p>
            <h2>Test the full conversation</h2>
          </div>
          <ol className="steps">
            {checks.map(({ title, body }, index) => (
              <li key={title}>
                <span className="steps__n tabular" aria-hidden="true">
                  0{index + 1}
                </span>
                <div>
                  <h3>{title}</h3>
                  <p>{body}</p>
                </div>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <Faq items={questions} heading="WhatsApp automation questions" />
      <Related
        links={[
          {
            href: '/docs/website-forms#test',
            title: 'Test a webhook',
            body: 'Try a sample submission and inspect the mapped fields.',
          },
          {
            href: '/whatsapp-crm',
            title: 'Shared WhatsApp inbox',
            body: 'See how teammates share history and assign lead ownership.',
          },
          {
            href: '/integrations',
            title: 'Explore CRM integrations',
            body: 'Connect other lead sources, email accounts and event exports.',
          },
        ]}
      />
    </>
  )
}
