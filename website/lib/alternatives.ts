/* ════════════════════════════════════════════════════════════════════════════
   ALTERNATIVES

   Comparisons with hosted WhatsApp platforms. The rule for these pages: say
   only what each vendor's own website says about itself (checked September
   2026), never quote their prices, and state plainly where they are the
   better choice. A comparison page that only flatters us is not believed.
════════════════════════════════════════════════════════════════════════════ */

export type Alternative = {
  slug: string
  name: string
  title: string
  description: string
  h1: string
  intro: string
  /** What the vendor is, in their own terms. */
  theyAre: string
  /** Channels the vendor advertises besides WhatsApp. */
  theirChannels: string
  /** Features the vendor advertises that Outbound OS does not have. */
  theirStrengths: string[]
  /** Extra comparison rows specific to this vendor. */
  extraRows?: [aspect: string, ours: string, theirs: string][]
  chooseThem: string[]
  chooseUs: string[]
  /** Optional note on using both together. */
  together?: string
  faq: { q: string; a: string }[]
}

export const alternatives: Alternative[] = [
  {
    slug: 'wati',
    name: 'Wati',
    title: 'Open-source Wati alternative — self-hosted WhatsApp CRM',
    description:
      'Outbound OS vs Wati: a free, open-source WhatsApp CRM you host yourself, compared fairly with Wati’s hosted platform — including when Wati is the better choice.',
    h1: 'An open-source alternative to Wati.',
    intro:
      'Wati is a hosted WhatsApp Business platform with a team inbox, campaigns and a no-code chatbot builder. Outbound OS is open-source software you run on your own server, built around capturing eligible leads, shared conversations and configured follow-up that stops on reply. They overlap on the inbox and campaigns and differ on almost everything else.',
    theyAre: 'Hosted WhatsApp Business platform (SaaS) with subscription plans',
    theirChannels: 'Instagram, Facebook, website chat and SMS, per their website',
    theirStrengths: [
      'No-code chatbot builder and AI agents',
      'Click-to-WhatsApp ad tools',
      'WhatsApp Business calling',
      'A library of 100+ integrations',
    ],
    chooseThem: [
      'You want a chatbot builder to answer customers automatically',
      'You would rather pay a subscription than run a server',
      'You need vendor support and a hosted uptime commitment',
      'Instagram DMs and website chat matter as much as WhatsApp',
    ],
    chooseUs: [
      'You want leads and conversations in your own database',
      'You prefer an open-source software license and accept responsibility for infrastructure and provider costs',
      'Your leads arrive through forms, ads or marketplace connectors and need a visible next action',
      'Follow-ups should run across WhatsApp and email, and stop on reply',
      'You want to read and change the code, or let AI agents work the CRM over MCP',
    ],
    faq: [
      {
        q: 'Is there a free alternative to Wati?',
        a: 'Outbound OS is free and open source. You host it yourself and connect your number through Meta’s WhatsApp Cloud API, paying Meta directly for messages. It does not include a chatbot builder, so it suits outbound follow-up more than automated support.',
      },
      {
        q: 'Can I move my WhatsApp number from Wati to Outbound OS?',
        a: 'Check Meta’s current migration route and your provider’s requirements for the number and WhatsApp account you own. Review app access, templates, billing and webhook cutover before switching, then verify incoming and outgoing messages. Do not assume migration includes the previous inbox history.',
      },
      {
        q: 'Does Outbound OS have a chatbot?',
        a: 'No. Configured outreach can send approved templates and follow-ups for eligible leads; replies, opt-outs, pauses and closed states stop the sequence. Agents can edit lead tags and advance the sales stage directly in the shared inbox. A no-code conversation builder is not included.',
      },
    ],
  },
  {
    slug: 'interakt',
    name: 'Interakt',
    title: 'Interakt alternative — open-source WhatsApp CRM',
    description:
      'Outbound OS vs Interakt: a free, open-source WhatsApp CRM you host yourself, compared fairly with Interakt’s hosted platform, including where Interakt fits better.',
    h1: 'An open-source alternative to Interakt.',
    intro:
      'Interakt is a hosted WhatsApp and Instagram platform with marketing, support and a WhatsApp-first sales CRM, plus chatbots and WhatsApp commerce. Outbound OS is open-source software you host, focused on shared conversations, lead ownership and configured follow-up that stops on reply.',
    theyAre: 'Hosted WhatsApp and Instagram platform (SaaS) with subscription plans',
    theirChannels: 'Instagram, with RCS fallback, per their website',
    theirStrengths: [
      'No-code chatbots and AI agents',
      'WhatsApp store, catalog and payments with Shopify and WooCommerce sync',
      'Instagram automation',
      'RCS fallback messaging',
    ],
    chooseThem: [
      'You sell through a Shopify or WooCommerce store and want WhatsApp commerce',
      'Chatbots should answer customers without a person',
      'You would rather not run a server',
    ],
    chooseUs: [
      'You sell B2B and your leads come from forms, ads and marketplaces',
      'You want follow-ups across WhatsApp and email that stop on reply',
      'Your CRM data should live on your own server, with infrastructure and provider costs under your control',
      'You want to change the code or connect AI agents over MCP',
    ],
    faq: [
      {
        q: 'Is Outbound OS free?',
        a: 'Yes, under the AGPL-3.0 license. You pay for your own server and for WhatsApp messages, which Meta bills to your own WhatsApp Business account.',
      },
      {
        q: 'Does Outbound OS support Instagram?',
        a: 'No. It covers WhatsApp, email, Telegram and iMessage. Instagram DMs are not supported.',
      },
    ],
  },
]

export function alternativeBySlug(slug: string) {
  return alternatives.find((a) => a.slug === slug)
}
