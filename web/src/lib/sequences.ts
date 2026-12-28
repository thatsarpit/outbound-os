export interface SequenceStep {
  channel: 'email' | 'whatsapp'
  delayHours: number
  subject: string
  subjectB: string
  body: string
  templateName: string
  language: string
}

export interface SequencePlan {
  name: string
  steps: SequenceStep[]
}
export interface SequenceDraft extends SequencePlan {
  id: number
  version: number
  createdAt: string
  updatedAt: string
}

export type SequenceChannel = SequenceStep['channel']

export function sequenceChannels(campaigns: readonly string[]): SequenceChannel[] {
  return campaigns.filter((id): id is SequenceChannel => id === 'email' || id === 'whatsapp')
}

export function sequenceAvailable(plan: SequencePlan, channels: SequenceChannel[]): boolean {
  return plan.steps.length > 0 && plan.steps.every(step => channels.includes(step.channel))
}

export function blankPlan(channel: SequenceChannel = 'email'): SequencePlan {
  return {
    name: '',
    steps: [
      {
        channel,
        delayHours: 0,
        subject: '',
        subjectB: '',
        body: '',
        templateName: '',
        language: 'en',
      },
    ],
  }
}

export function planIssues(plan: SequencePlan) {
  const issues: string[] = []
  if (!plan.name.trim() || plan.name.length > 120)
    issues.push('Enter a name of up to 120 characters.')
  if (!plan.steps.length || plan.steps.length > 12) issues.push('Choose between 1 and 12 steps.')
  plan.steps.forEach((step, index) => {
    const label = 'Step ' + (index + 1) + ' · '
    if (!Number.isInteger(step.delayHours) || step.delayHours < 0 || step.delayHours > 2160)
      issues.push(label + 'Use a delay of 0 to 2,160 whole hours.')
    if (step.channel === 'email') {
      if (!step.subject.trim()) issues.push(label + 'Add an email subject.')
      if ([step.subject, step.subjectB].some((text) => text.length > 200 || /[\r\n]/.test(text)))
        issues.push(label + 'Keep each subject on one line within 200 characters.')
    } else {
      if (!/^[a-z0-9_]{1,128}$/.test(step.templateName))
        issues.push(
          label + 'Use a WhatsApp template name with lowercase letters, numbers or underscores.',
        )
      if (!/^[a-z]{2,3}(_[A-Z]{2})?$/.test(step.language))
        issues.push(label + 'Choose a language code such as en or en_US.')
    }
    if (!step.body.trim() || step.body.length > 4000)
      issues.push(label + 'Add message text of up to 4,000 characters.')
    const copy = [step.subject, step.subjectB, step.body].join('\n')
    if (/{{|}}/.test(copy.replace(/{{\s*(firstName|name|company|country|product)\s*}}/g, '')))
      issues.push(label + 'Check the personalization fields. Use the supported tokens.')
  })
  return issues
}

export type PlannedStep = Omit<SequenceStep, 'delayHours'> & { dueAt: string }
export interface Recipient {
  leadId: number
  name: string
  reasons: string[]
  steps: PlannedStep[]
}
export interface Entry {
  id: number
  leadId: number
  name: string
  version: number
  status: 'active' | 'completed' | 'stopped'
  reason: string | null
  stepIndex: number
  stepCount: number
  dueAt: string
  step: PlannedStep | null
}
