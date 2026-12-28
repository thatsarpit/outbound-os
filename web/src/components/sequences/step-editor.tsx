import { useId, useRef, useState } from 'react'
import { ArrowDown, ArrowUp, ChevronDown, Plus, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { getChannel } from '@/lib/channels'
import { blankPlan, type SequenceChannel, type SequenceStep } from '@/lib/sequences'

const MAX_STEPS = 12
const BODY_LIMIT = 4000
const tokens = ['firstName', 'name', 'company', 'country', 'product']

type Props = {
  steps: SequenceStep[]
  channels: SequenceChannel[]
  onChange: (steps: SequenceStep[]) => void
  disabled: boolean
}

export function StepEditor({ steps, channels, onChange, disabled }: Props) {
  const id = useId()
  const [open, setOpen] = useState<number | null>(0)
  const [announcement, setAnnouncement] = useState('')
  const addButton = useRef<HTMLButtonElement>(null)

  function showStep(index: number, message: string) {
    setOpen(index)
    setAnnouncement(message)
    requestAnimationFrame(() => {
      const target = document.getElementById(`${id}-step-${index}`) ?? addButton.current
      target?.focus()
    })
  }

  function move(from: number, to: number) {
    const next = [...steps]
    next.splice(to, 0, ...next.splice(from, 1))
    onChange(next)
    showStep(to, `Moved step ${from + 1} to position ${to + 1}.`)
  }

  function remove(index: number) {
    const next = steps.filter((_, i) => i !== index)
    onChange(next)
    showStep(Math.min(index, next.length - 1), `Removed step ${index + 1}.`)
  }

  function add() {
    if (!channels.length) return
    const next = blankPlan(channels[0]).steps[0]
    onChange([...steps, { ...next, delayHours: steps.length ? 24 : 0 }])
    showStep(steps.length, `Added step ${steps.length + 1}.`)
  }

  return (
    <div className="min-w-0 space-y-3">
      <span role="status" className="sr-only">
        {announcement}
      </span>
      {steps.map((step, index) => {
        const channel = channels.includes(step.channel) ? getChannel(step.channel) : null
        const expanded = open === index
        const number = index + 1
        const summary = step.channel === 'email' ? step.subject : step.templateName
        return (
          <section key={index} className="min-w-0 rounded-lg border border-border bg-surface">
            <div className="flex items-center gap-1 p-2">
              <button
                type="button"
                id={`${id}-step-${index}`}
                aria-expanded={expanded}
                onClick={() => setOpen(expanded ? null : index)}
                className="flex min-w-0 flex-1 items-center gap-2 rounded-md px-1 py-1.5 text-left hover:bg-surface-raised focus-visible:outline-focus"
              >
                {channel && <channel.icon aria-hidden className={`size-4 shrink-0 ${channel.text}`} />}
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-medium text-text-primary">
                    Step {number} · {channel?.label ?? 'Channel unavailable'}
                  </span>
                  <span className="block truncate text-xs text-text-muted">
                    {step.delayHours ? `After ${step.delayHours}h` : 'Immediately'}
                    {channel && summary && ` · ${summary}`}
                  </span>
                </span>
                <ChevronDown
                  aria-hidden
                  className={`size-4 shrink-0 text-text-muted ${expanded ? 'rotate-180' : ''}`}
                />
              </button>
              {([-1, 1] as const).map((offset) => {
                const Icon = offset < 0 ? ArrowUp : ArrowDown
                const label = `Move step ${number} ${offset < 0 ? 'up' : 'down'}`
                return (
                  <Button
                    key={offset}
                    size="sm"
                    variant="ghost"
                    className="size-9 p-0"
                    title={label}
                    aria-label={label}
                    disabled={disabled || !steps[index + offset]}
                    onClick={() => move(index, index + offset)}
                  >
                    <Icon aria-hidden className="size-4" />
                  </Button>
                )
              })}
              <Button
                size="sm"
                variant="ghost"
                className="size-9 p-0 hover:text-danger"
                disabled={disabled}
                title="Remove step"
                aria-label={`Remove step ${number}`}
                onClick={() => remove(index)}
              >
                <Trash2 aria-hidden className="size-4" />
              </Button>
            </div>
            {expanded && (
              <StepFields
                step={step}
                channels={channels}
                first={index === 0}
                disabled={disabled}
                update={(patch) =>
                  onChange(steps.map((item, i) => (i === index ? { ...item, ...patch } : item)))
                }
              />
            )}
          </section>
        )
      })}
      <div className="flex items-center justify-between gap-2">
        <Button
          ref={addButton}
          variant="secondary"
          disabled={disabled || !channels.length || steps.length >= MAX_STEPS}
          leftIcon={<Plus aria-hidden className="size-4" />}
          onClick={add}
        >
          Add step
        </Button>
        <span className="text-xs tabular-nums text-text-muted">
          {steps.length} of {MAX_STEPS} steps
        </span>
      </div>
    </div>
  )
}

function StepFields({
  channels,
  step,
  first,
  disabled,
  update,
}: {
  channels: SequenceChannel[]
  step: SequenceStep
  first: boolean
  disabled: boolean
  update: (patch: Partial<SequenceStep>) => void
}) {
  const body = useRef<HTMLTextAreaElement>(null)
  const email = step.channel === 'email'
  const [tooLongFor, setTooLongFor] = useState<SequenceStep | null>(null)

  function insert(token: string) {
    const field = body.current
    if (!field) return
    const { selectionStart: start, selectionEnd: end } = field
    const text = step.body.slice(0, start) + token + step.body.slice(end)
    if (text.length > BODY_LIMIT) {
      setTooLongFor(step)
      return
    }
    setTooLongFor(null)
    update({ body: text })
    field.focus()
    requestAnimationFrame(() => field.setSelectionRange(start + token.length, start + token.length))
  }

  return (
    <fieldset
      disabled={disabled}
      className="min-w-0 space-y-3 border-t border-border-subtle p-3 sm:p-4"
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="flex flex-col gap-1.5 text-xs font-medium leading-none text-text-secondary">
          Channel
          <select
            className="h-[42px] rounded-md border border-border bg-surface-raised px-3 text-sm text-text-primary focus-visible:outline-focus"
            value={step.channel}
            onChange={(event) =>
              update(
                event.target.value === 'email'
                  ? { channel: 'email', templateName: '', language: 'en' }
                  : { channel: 'whatsapp', subject: '', subjectB: '' },
              )
            }
          >
            {!channels.includes(step.channel) && <option disabled value={step.channel}>Choose a connected channel</option>}
            {channels.map(id => <option key={id} value={id}>{getChannel(id).label}</option>)}
          </select>
        </label>
        <Input
          label={first ? 'Delay from start' : 'Delay after previous step'}
          type="number"
          inputMode="numeric"
          min={0}
          max={2160}
          step={1}
          rightAddon="hours"
          value={step.delayHours}
          onChange={(event) =>
            update({
              delayHours: Math.min(2160, Math.max(0, Math.trunc(Number(event.target.value)))),
            })
          }
        />
      </div>
      {email ? (
        <div className="grid gap-3 sm:grid-cols-2">
          <Input
            label="Subject"
            maxLength={200}
            value={step.subject}
            onChange={(event) => update({ subject: event.target.value })}
          />
          <Input
            label="Subject B (optional)"
            maxLength={200}
            value={step.subjectB}
            onChange={(event) => update({ subjectB: event.target.value })}
          />
        </div>
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
            <Input
              label="Approved template name"
              maxLength={128}
              pattern="[a-z0-9_]+"
              title="Use lowercase letters, digits and underscores."
              placeholder="quote_follow_up"
              value={step.templateName}
              onChange={(event) => update({ templateName: event.target.value })}
            />
            <Input
              label="Language code"
              maxLength={12}
              pattern="[a-z]{2,3}(_[A-Z]{2})?"
              title="Use a language code such as en or en_US."
              placeholder="en_US"
              value={step.language}
              onChange={(event) => update({ language: event.target.value })}
            />
          </div>
          <p className="text-xs leading-5 text-text-muted">
            Use an approved template. Saving a draft does not verify approval or send the sample.
          </p>
        </>
      )}
      <Textarea
        ref={body}
        label={email ? 'Message (plain text)' : 'Template body sample'}
        rows={4}
        maxLength={BODY_LIMIT}
        showCount
        value={step.body}
        error={tooLongFor === step ? 'Shorten the message before adding this field.' : undefined}
        onChange={(event) => update({ body: event.target.value })}
      />
      <div
        className="flex flex-wrap items-center gap-1"
        role="group"
        aria-label="Insert a field into the message"
      >
        <span className="mr-1 text-xs text-text-muted">Insert in body</span>
        {tokens.map((name) => (
          <Button
            key={name}
            variant="ghost"
            size="sm"
            className="bg-surface-raised px-2 font-mono"
            onClick={() => insert(`{{${name}}}`)}
          >{`{{${name}}}`}</Button>
        ))}
      </div>
    </fieldset>
  )
}
