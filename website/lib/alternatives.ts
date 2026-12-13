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
  /** Month the vendor's website was checked. */
  checkedDate?: string
  /** What the vendor is, in their own terms. */
  theyAre: string
  /** Where the vendor's data lives, if different from vendor cloud only. */
  whereDataLives?: string
  /** Vendor source code / license model. */
  sourceLicense?: string
  /** Vendor chatbot capability label. */
  chatbotBuilder?: string
  /** Vendor hosting/support label. */
  hostingAndSupport?: string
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
  /** Optional destination for the together CTA. */
  togetherHref?: string
  togetherLabel?: string
  faq: { q: string; a: string }[]
}

export const alternatives: Alternative[] = [
  {
    slug: 'wati',
    name: 'Wati',
    title: 'Open-Source Wati Alternative (Self-Hosted)',
    description:
      'Outbound OS vs Wati: a free, open-source WhatsApp CRM you host yourself, compared fairly with Wati’s hosted platform and where each fits best.',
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
        a: 'No. Configured outreach can send approved templates and follow-ups for eligible leads; replies, opt-outs, pauses and closed states stop the sequence. People work the conversation from the shared inbox. A no-code conversation builder is not included.',
      },
    ],
  },
  {
    slug: 'interakt',
    name: 'Interakt',
    title: 'Open-Source Interakt Alternative',
    description:
      'Compare Outbound OS vs Interakt: free AGPL-3.0 self-hosted WhatsApp CRM with direct Meta Cloud API vs Interakt’s hosted SaaS.',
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
  {
    slug: 'chatwoot',
    name: 'Chatwoot',
    title: 'Outbound OS vs Chatwoot for WhatsApp Sales',
    description:
      'Outbound OS vs Chatwoot: compare an open-source WhatsApp sales CRM and MCP server with Chatwoot’s omnichannel support desk, and see where each fits.',
    h1: 'Chatwoot vs Outbound OS: support desk or sales CRM?',
    intro:
      'Chatwoot is an open-source omnichannel customer engagement and support platform built around live chat, ticketing channels and AI support copilot workflows. Outbound OS is open-source software built for sales desks: capturing leads from forms and webhooks, tracking owners and pipelines, and running WhatsApp and email follow-ups that stop on reply.',
    checkedDate: 'December 2026',
    theyAre: 'Open-source omnichannel customer support platform (self-hosted or cloud)',
    whereDataLives: 'Your own server when self-hosted, or Chatwoot Cloud',
    sourceLicense: 'Open-source MIT Expat core; enterprise directory uses separate terms',
    chatbotBuilder: 'Agent bots and Captain AI support features (per Chatwoot website)',
    hostingAndSupport: 'Self-hosted community or Chatwoot Cloud / paid plans',
    theirChannels: 'Website live chat, email, Facebook, Instagram, TikTok, Telegram, LINE, SMS and voice, per their website',
    theirStrengths: [
      'Real-time website live chat widget with pre-chat forms',
      'Captain AI copilot and CSAT support surveys',
      'Instagram, TikTok, LINE, SMS and browser voice support',
      'Native WhatsApp Business calling in the browser inbox',
    ],
    extraRows: [
      ['Primary focus', 'Outbound & inbound sales lead pipeline and follow-ups', 'Customer support inbox and omnichannel helpdesk'],
      ['Built-in HTML form backend', 'Native _gotcha / _next form endpoint with lead deduplication', 'Pre-chat live widget and API / webhooks'],
      ['Database footprint', 'Single SQLite file in Docker Compose', 'PostgreSQL and Redis stack'],
    ],
    chooseThem: [
      'You need a real-time website live chat widget and support ticket inbox',
      'Your team handles customer support across Instagram, TikTok or voice calls',
      'You want CSAT surveys and a support-focused AI copilot',
      'You prefer an MIT-licensed core with optional managed Chatwoot Cloud',
    ],
    chooseUs: [
      'Your team runs sales follow-ups, quotes and pipeline stages rather than support tickets',
      'Leads arrive from HTML forms or ad webhooks and need immediate WhatsApp or email outreach',
      'Follow-up sequences must stop automatically when a buyer replies or opts out',
      'You want a lightweight SQLite Docker setup and a built-in MCP server for AI agents',
    ],
    faq: [
      {
        q: 'What is the main difference between Chatwoot and Outbound OS?',
        a: 'Chatwoot is built primarily as an omnichannel customer support desk with live website chat. Outbound OS is built as a lightweight sales CRM for lead capture, pipeline ownership and multi-step follow-up sequences that stop on reply.',
      },
      {
        q: 'Are both Chatwoot and Outbound OS open source?',
        a: 'Yes. Chatwoot’s core repository uses the MIT Expat license (with separate terms under its enterprise directory), while Outbound OS is licensed under AGPL-3.0.',
      },
      {
        q: 'Can I migrate or use AI agents with Outbound OS?',
        a: 'Outbound OS includes a Streamable HTTP MCP server so compatible AI clients like Claude can search leads, draft follow-ups and manage CRM state with explicit human approval.',
      },
    ],
  },
  {
    slug: 'respond-io',
    name: 'Respond.io',
    title: 'Open-Source Respond.io Alternative',
    description:
      'Compare Outbound OS vs Respond.io: AGPL-3.0 self-hosted WhatsApp CRM with direct Meta Cloud API and MCP server vs Respond.io’s hosted platform.',
    h1: 'An open-source alternative to Respond.io.',
    intro:
      'Respond.io is a hosted AI-powered customer conversation platform and WhatsApp Business Solution Provider designed to unify messaging channels and sync with external enterprise CRMs. Outbound OS is open-source software you host yourself, giving you direct Meta Cloud API control, your own SQLite database, and built-in lead management without SaaS seat markups.',
    checkedDate: 'December 2026',
    theyAre: 'Hosted omnichannel conversation platform (SaaS) and WhatsApp BSP',
    chatbotBuilder: 'AI Agents and workflow automation',
    theirChannels: 'Instagram, Facebook, TikTok, Telegram, RCS, email, SMS and VoIP/voice, per their website',
    theirStrengths: [
      'Two-way native sync with HubSpot, Salesforce, Zoho and Pipedrive',
      'AI Agents for automated qualification and call/chat summaries',
      'TikTok, Instagram, RCS and VoIP channels in one inbox',
      'Visual workflow routing across large multi-region teams',
    ],
    extraRows: [
      ['WhatsApp connection', 'Direct to your own Meta Cloud API app', 'Official WhatsApp BSP managed in Respond.io'],
      ['External CRM requirement', 'All-in-one lead, pipeline and sequence CRM', 'Designed to sit on top of HubSpot, Salesforce or similar CRMs'],
    ],
    chooseThem: [
      'You already run HubSpot or Salesforce and want an orchestration layer on top',
      'You need TikTok, Instagram, VoIP or enterprise routing workflows out of the box',
      'You prefer a vendor-hosted SaaS platform with vendor SLA support',
    ],
    chooseUs: [
      'You want full ownership of code, contacts and message history on your own server',
      'You prefer paying Meta directly for WhatsApp Cloud API usage without SaaS seat tiers',
      'You want website form capture, shared inbox and follow-up sequences in one tool',
      'You want a built-in MCP server for AI agents, or optional paid setup with self-host handover',
    ],
    faq: [
      {
        q: 'How does Outbound OS compare to Respond.io for WhatsApp?',
        a: 'Respond.io connects through its hosted platform and syncs into external CRMs like HubSpot or Salesforce. Outbound OS connects directly to your own Meta WhatsApp Cloud API app and stores leads, sequences and messages in your own self-hosted database.',
      },
      {
        q: 'Can I get managed hosting with Outbound OS like Respond.io?',
        a: 'Yes. You can self-host Outbound OS free with Docker, or hire our team for one-time setup or managed hosting on an isolated server you can take over anytime.',
      },
      {
        q: 'Does Outbound OS support TikTok or Instagram?',
        a: 'No. Outbound OS covers WhatsApp, email, Telegram and iMessage. Teams needing TikTok or Instagram messaging are better served by Respond.io.',
      },
    ],
  },
  {
    slug: 'formspree',
    name: 'Formspree',
    title: 'Open-Source Formspree Alternative',
    description:
      'Outbound OS vs Formspree: self-hosted HTML form backend with _gotcha, _next, lead deduplication and WhatsApp replies vs Formspree’s hosted forms.',
    h1: 'A self-hosted Formspree alternative that replies on WhatsApp.',
    intro:
      'Formspree is a hosted form backend built for static HTML, Jamstack and SPA websites to store submissions, filter spam and forward emails without server code. Outbound OS supports the same HTML form conventions on your own server, deduplicates repeat leads and can queue an instant WhatsApp or email follow-up.',
    checkedDate: 'December 2026',
    theyAre: 'Hosted form backend service for static sites and apps',
    chatbotBuilder: 'Not applicable (form backend)',
    theirChannels: 'Email forwarding, autoresponders and third-party app plugins, per their website',
    theirStrengths: [
      'Zero-server hosted endpoint for static sites without running Docker',
      'Formshield ML spam filtering plus Google reCAPTCHA and hCaptcha toggles',
      'Official React helper library, file uploads and Formbutton modal widget',
      'Plugins for Airtable, Notion, Google Sheets, HubSpot and Zendesk',
    ],
    extraRows: [
      ['Form conventions', 'Supports _gotcha spam trap and same-host _next redirect', 'Supports _gotcha, _next redirects and AJAX/React helpers'],
      ['Repeat submissions', 'Merges by phone or email into the existing lead record', 'Stored as separate submissions in the form dashboard'],
      ['Instant follow-up', 'Shared team inbox plus WhatsApp Cloud API and email sequences', 'Email notifications and confirmation autoresponders'],
    ],
    chooseThem: [
      'You run a purely static site and want zero server or Docker maintenance',
      'You only need email notifications, Formshield spam filtering or file uploads',
      'You already push form submissions straight into Notion, Airtable or Zendesk',
    ],
    chooseUs: [
      'You want an open-source form backend on your own server with no monthly submission cap',
      'Every form submission should become a tracked sales lead rather than an inbox email',
      'You want instant WhatsApp template replies and follow-up sequences that stop on reply',
      'You already use _gotcha and _next in HTML forms and want a drop-in CRM endpoint',
    ],
    together:
      'Already have Formspree running on static pages? You can keep your existing HTML markup and point lead forms to Outbound OS whenever a submission needs a CRM record and WhatsApp follow-up.',
    togetherHref: '/docs/website-forms',
    togetherLabel: 'Website forms setup guide',
    faq: [
      {
        q: 'Do _gotcha and _next work in Outbound OS like Formspree?',
        a: 'Yes. Outbound OS recognizes the hidden _gotcha spam-trap field and the _next redirect field (restricted to the same host as the submitted page to prevent open redirects).',
      },
      {
        q: 'What happens if the same buyer submits two forms?',
        a: 'Outbound OS merges repeat submissions by phone number or email into the same lead record and fills in missing fields instead of creating duplicates or re-triggering first contact.',
      },
      {
        q: 'When should I stick with Formspree instead?',
        a: 'If you just need a contact form that forwards emails on a static site without hosting a server, Formspree is simpler and requires no infrastructure.',
      },
    ],
  },
]

export function alternativeBySlug(slug: string) {
  return alternatives.find((a) => a.slug === slug)
}
