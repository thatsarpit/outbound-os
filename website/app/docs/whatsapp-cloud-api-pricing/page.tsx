import Link from 'next/link'
import { DocsShell, docMetadata } from '@/components/docs-shell'

export const metadata = docMetadata('whatsapp-cloud-api-pricing')

export default function WhatsAppCloudApiPricingDoc() {
  return (
    <DocsShell slug="whatsapp-cloud-api-pricing">
      <p>
        When you connect Outbound OS directly to Meta&rsquo;s WhatsApp Cloud
        API, you pay Meta directly for delivered messages instead of paying a
        middleman platform fee, per-seat charges, or third-party message
        markups.
      </p>

      <div className="note">
        Official rates vary by recipient country code and message category and
        change over time. Always verify current rate cards in{' '}
        <a href="https://developers.facebook.com/docs/whatsapp/pricing">
          Meta&rsquo;s WhatsApp Business Platform pricing docs
        </a>{' '}
        (checked December 2026) before launching high-volume campaigns.
      </div>

      <h2 id="how-meta-bills">1. How Meta&rsquo;s per-message billing works</h2>
      <p>
        Meta bills per <strong>delivered message</strong> (not per failed send,
        and not for messages customers send to you). Pricing depends on two
        inputs: the <strong>message category</strong> and the{' '}
        <strong>recipient&rsquo;s country calling code</strong>.
      </p>

      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th scope="col">Category</th>
              <th scope="col">When it applies</th>
              <th scope="col">Billing rule</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>
                <strong>Marketing</strong>
              </td>
              <td>
                Promotions, product announcements, offers, and re-engagement
                templates
              </td>
              <td>
                Requires an approved template; billed per delivered message by
                recipient market
              </td>
            </tr>
            <tr>
              <td>
                <strong>Utility</strong>
              </td>
              <td>
                Order confirmations, dispatch notices, invoices, and account
                alerts
              </td>
              <td>
                Approved template; volume tiers may discount high-volume sends
                depending on market
              </td>
            </tr>
            <tr>
              <td>
                <strong>Authentication</strong>
              </td>
              <td>One-time passcodes (OTPs) and login verification</td>
              <td>
                Approved authentication template; per delivered message with
                market-based volume tiers
              </td>
            </tr>
            <tr>
              <td>
                <strong>Service</strong>
              </td>
              <td>
                Free-form human or third-party replies after a customer writes to
                you
              </td>
              <td>
                Allowed inside an active 24-hour customer service window; check
                Meta&rsquo;s current free allowance rules
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <h2 id="free-windows">2. Inbound messages and free-entry windows</h2>
      <ul>
        <li>
          <strong>Customer messages are free:</strong> Meta does not charge when
          a prospect or buyer messages your WhatsApp number first.
        </li>
        <li>
          <strong>24-hour customer service window:</strong> Each customer reply
          opens a 24-hour window where your team can send free-form replies from
          the Outbound OS inbox without needing a pre-approved template.
        </li>
        <li>
          <strong>Free entry points:</strong> When a user starts a thread from a
          Click-to-WhatsApp ad or Facebook Page button, Meta&rsquo;s free entry
          point window applies under its current documentation.
        </li>
      </ul>

      <h2 id="self-hosted-vs-bsp">
        3. Direct Cloud API vs hosted WhatsApp CRMs
      </h2>
      <p>
        Many hosted WhatsApp tools charge three separate layers: a monthly
        platform plan, per-seat user fees, and an optional markup on Meta&rsquo;s
        messaging rates. Self-hosting Outbound OS removes software and seat
        licensing:
      </p>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th scope="col">Cost component</th>
              <th scope="col">Hosted BSP / SaaS CRM</th>
              <th scope="col">Outbound OS (self-hosted)</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>CRM software license</td>
              <td>Monthly tier + per-seat pricing</td>
              <td>$0 (AGPL-3.0 open source)</td>
            </tr>
            <tr>
              <td>WhatsApp messaging</td>
              <td>Meta rate + vendor markup (varies by vendor)</td>
              <td>Direct Meta Cloud API billing only</td>
            </tr>
            <tr>
              <td>Infrastructure</td>
              <td>Included in SaaS subscription</td>
              <td>Your VPS or Docker host (typically 1–2 GB RAM)</td>
            </tr>
            <tr>
              <td>Setup &amp; hosting help</td>
              <td>Optional onboarding tiers</td>
              <td>
                Optional one-time setup or{' '}
                <Link href="/managed-hosting">managed hosting</Link>
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <h2 id="control-spend">4. Keeping message spend predictable</h2>
      <ul>
        <li>
          <strong>Automatic stop-on-reply:</strong> Outbound OS stops scheduled
          follow-up sequences as soon as a lead replies so you do not pay for
          unnecessary template sends.
        </li>
        <li>
          <strong>Per-number daily limits:</strong> Set daily send caps on each
          connected WhatsApp number in Outbound OS before starting a campaign.
        </li>
        <li>
          <strong>Cost reporting:</strong> Inspect per-campaign spend and
          category breakdowns in the analytics dashboard or via the{' '}
          <code>whatsapp_costs</code> MCP tool.
        </li>
      </ul>

      <h2 id="next">Next steps</h2>
      <p>
        Ready to connect your own number without a middleman? Follow the{' '}
        <Link href="/docs/whatsapp-cloud-api">
          WhatsApp Cloud API setup guide
        </Link>
        , review <Link href="/pricing">self-hosted vs managed pricing</Link>, or
        compare <Link href="/alternatives/wati">Outbound OS vs Wati</Link> and{' '}
        <Link href="/alternatives/respond-io">Respond.io</Link>.
      </p>
    </DocsShell>
  )
}
