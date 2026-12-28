type FirstCampaign = {
  profile: boolean
  leads: number
  leadSource?: boolean
  emailVerified: number
  whatsappConfigured: number
  latest?: { id: number; status: string }
}

/** Navigation hints only. Eligibility and launch approval still belong to Campaigns. */
export function firstCampaign(input: FirstCampaign) {
  if (input.latest && input.latest.status !== 'draft') return null
  const draft = input.latest?.id
  const sender = input.emailVerified > 0 || input.whatsappConfigured > 0
  const steps = [
    {
      done: input.profile,
      label: 'Business and sender name',
      to: '/setup?step=business',
      action: 'Set up identity',
      detail: 'Choose the business and sender name your leads will see.',
    },
    {
      done: sender,
      label: 'Connect a sender',
      to: '/setup?step=channels',
      action: 'Connect a sender',
      detail: 'Connect an account for your selected channel. Test a reply before contacting leads.',
    },
    {
      done: input.leadSource ?? input.leads > 0,
      label: 'Lead source or import',
      to: '/import?setup=sources',
      action: 'Import leads',
      detail: 'Preview a CSV of opted-in contacts. Importing alone sends no messages.',
    },
    {
      done: Boolean(draft),
      label: 'Campaign draft',
      to: draft ? '/campaigns?id=' + draft : '/campaigns?create=1',
      action: draft ? 'Review draft' : 'Create draft',
      detail: draft
        ? 'Check the sender, recipients, exclusions and message. Opening the draft sends nothing.'
        : 'Choose an audience and draft your message. Review recipients and consent before launch.',
    },
  ]
  const index = steps.findIndex((step) => !step.done)
  return { steps, next: index < 0 ? 3 : index, count: steps.filter((step) => step.done).length }
}
