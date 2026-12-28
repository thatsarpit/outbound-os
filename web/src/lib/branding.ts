export const BRAND_NAME = 'Outbound OS'

// Industry-neutral on purpose. The product automates multichannel outreach and
// follow-up for any B2B sales team. Segment-specific language belongs on the
// marketing site.
export const BRAND_TAGLINE = 'Multichannel sales automation for B2B teams'

// Teams can point the help menu at their own support site at build time.
export const SUPPORT_URL =
  (import.meta.env.VITE_SUPPORT_URL as string | undefined) ||
  'https://outboundos.space/docs'
