import { useState } from 'react'
import { ChevronDown, Mail, MessageSquare } from 'lucide-react'
import { Input } from '@/components/ui/input'
import {
  formatPreviewDelay,
  previewFields,
  previewSequence,
  type PreviewLead,
} from '@/lib/sequence-preview'
import type { SequenceStep } from '@/lib/sequences'

const sample: PreviewLead = {
  firstName: 'Maya',
  name: 'Maya Singh',
  company: 'Harbor Supply',
  country: 'India',
  product: 'Custom packaging',
}

export function SequencePreview({ steps }: { steps: SequenceStep[] }) {
  const [lead, setLead] = useState(sample)
  const timeline = previewSequence(steps, lead)

  return (
    <section
      aria-label="Sequence preview"
      className="min-w-0 space-y-4 rounded-xl border border-border bg-surface p-4 text-sm"
    >
      <div>
        <h2 className="font-semibold text-text-primary">Sequence preview</h2>
        <p className="mt-1 text-xs leading-5 text-text-secondary">
          Planned delays from the start, before sending windows apply. This preview sends nothing.
        </p>
      </div>
      <details className="group rounded-lg border border-border bg-surface-raised">
        <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 px-3 text-xs font-medium [&::-webkit-details-marker]:hidden">
          Edit sample lead
          <span className="min-w-0 flex-1 truncate text-right font-normal text-text-secondary">
            {lead.name}
          </span>
          <ChevronDown aria-hidden className="size-4 shrink-0 group-open:rotate-180" />
        </summary>
        <div className="grid gap-3 border-t border-border p-3 [grid-template-columns:repeat(auto-fit,minmax(min(100%,9rem),1fr))]">
          {(Object.keys(previewFields) as (keyof PreviewLead)[]).map((field) => (
            <Input
              key={field}
              autoComplete="off"
              containerClassName="min-w-0"
              label={previewFields[field]}
              value={lead[field]}
              onChange={(event) => setLead({ ...lead, [field]: event.target.value })}
            />
          ))}
        </div>
      </details>
      {!steps.length && (
        <p className="text-sm text-text-secondary">Add a step to preview your sequence.</p>
      )}
      <ol className="space-y-4">
        {timeline.map(({ offsetHours, subject, subjectB, body, missing }, index) => {
          const step = steps[index]
          const email = step.channel === 'email'
          const Icon = email ? Mail : MessageSquare
          return (
            <li
              key={index}
              className="relative flex min-w-0 gap-3 before:absolute before:top-0 before:-bottom-4 before:left-3.5 before:border-l before:border-border last:before:hidden"
            >
              <span className="relative flex size-7 shrink-0 items-center justify-center rounded-full bg-surface-raised text-text-secondary">
                <Icon aria-hidden className="size-4" />
              </span>
              <div className="min-w-0 flex-1 space-y-2 [overflow-wrap:anywhere]">
                <div className="flex min-h-7 flex-wrap items-center justify-between gap-1">
                  <h3 className="font-medium">
                    {index + 1} · {email ? 'Email' : 'WhatsApp'}
                  </h3>
                  <span className="text-xs tabular-nums text-text-secondary">
                    {offsetHours === 0 ? 'At start' : formatPreviewDelay(offsetHours)}
                  </span>
                </div>
                <div className="space-y-2 rounded-lg bg-surface-raised p-3 text-xs leading-5">
                  {email ? (
                    <div className="font-medium">
                      <p>
                        {subjectB.trim() ? 'Subject A' : 'Subject'} ·{' '}
                        {subject.trim() || 'No subject'}
                      </p>
                      {subjectB.trim() && <p>Subject B · {subjectB}</p>}
                    </div>
                  ) : (
                    <p className="font-medium">
                      {step.templateName.trim() || 'No template selected'}
                      {step.language.trim() && ` · ${step.language}`}
                    </p>
                  )}
                  <p className="whitespace-pre-wrap border-t border-border pt-2 text-text-secondary">
                    {body.trim() ? body : email ? 'No message yet.' : 'No sample text yet.'}
                  </p>
                </div>
                {missing.length > 0 && (
                  <p
                    role="status"
                    className="rounded-md bg-warning-muted px-3 py-2 text-xs text-warning"
                  >
                    Missing or unknown sample fields · {missing.join(', ')}
                  </p>
                )}
              </div>
            </li>
          )
        })}
      </ol>
    </section>
  )
}
