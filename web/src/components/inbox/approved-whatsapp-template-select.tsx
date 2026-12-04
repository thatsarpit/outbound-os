import type { ApprovedWhatsAppTemplate } from '@/api/endpoints/whatsapp'

export function ApprovedWhatsAppTemplateSelect({
  templates,
  value,
  onChange,
  loading,
  disabled,
  className,
}: {
  templates: ApprovedWhatsAppTemplate[]
  value: string
  onChange: (value: string) => void
  loading?: boolean
  disabled?: boolean
  className?: string
}) {
  return (
    <select
      className={className}
      value={value}
      disabled={disabled || loading}
      onChange={(event) => onChange(event.target.value)}
    >
      <option value="">
        {loading ? 'Loading approved templates…' : 'Choose an approved template'}
      </option>
      {templates.map(({ name, language, category }) => (
        <option key={`${name}:${language}`} value={`${name}:${language}`}>
          {name} · {language} · {category}
        </option>
      ))}
    </select>
  )
}
