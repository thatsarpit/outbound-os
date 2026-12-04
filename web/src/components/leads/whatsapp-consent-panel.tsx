import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { leadsApi, type WhatsAppConsentStatus } from '@/api/endpoints/leads'
import { Button, Input } from '@/components/ui'
import { invalidateLeadSurfaceQueries } from '@/lib/lead-automation'
import { toast } from '@/stores/toast-store'

const labels: Record<WhatsAppConsentStatus, string> = {
  unrecorded: 'No opt-in on record',
  attested: 'Opt-in recorded',
  opted_out: 'Opted out',
}

export function WhatsAppConsentPanel({ leadId, canEdit }: { leadId: number; canEdit: boolean }) {
  const queryClient = useQueryClient()
  const key = ['lead-whatsapp-consent', leadId]
  const { data: response, isError, refetch } = useQuery({
    queryKey: key,
    queryFn: () => leadsApi.getWhatsAppConsent(leadId),
  })
  const data = response ?? null
  const [edit, setEdit] = useState<{ status: WhatsAppConsentStatus; expectedStatus: WhatsAppConsentStatus } | null>(null)
  const [reason, setReason] = useState('')
  const save = useMutation({
    networkMode: 'always',
    retry: false,
    mutationFn: () => leadsApi.updateWhatsAppConsent(leadId, { ...edit!, reason }),
    onSuccess: (record) => {
      queryClient.setQueryData(key, record)
      invalidateLeadSurfaceQueries(queryClient)
      setEdit(null)
      toast.success('WhatsApp consent saved')
    },
    onError: (error: Error) => {
      toast.error(error.message)
      void refetch()
    },
  })

  return (
    <section aria-label="WhatsApp consent" className="border-b border-border px-4 py-4 sm:px-6">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold">WhatsApp consent</h3>
          <p className="mt-1 text-sm text-text-secondary">
            {data ? labels[data.status] : isError ? 'Could not load consent.' : 'Loading consent…'}
          </p>
        </div>
        {data && canEdit && !edit && !data.allChannelOptOut && (
          <Button type="button" size="sm" variant="secondary" onClick={() => {
            setReason('')
            setEdit({ status: data.status, expectedStatus: data.status })
          }}>Edit consent</Button>
        )}
        {isError && !data && <Button type="button" size="sm" variant="secondary" onClick={() => void refetch()}>Retry</Button>}
      </div>
      {data?.reason && (
        <p className="mt-2 break-words text-xs text-text-muted">
          {data.updatedAt && `${new Date(data.updatedAt).toLocaleString()} · `}{data.reason}
        </p>
      )}
      {data?.providerOptOut && <p className="mt-2 text-sm text-text-secondary">A WhatsApp sender has a provider opt-out on record. Editing consent here cannot remove it.</p>}
      {data?.allChannelOptOut && <p className="mt-2 text-sm text-text-secondary">An all-channel do-not-contact record is in force.</p>}
      {data && edit && (
        <form className="mt-3 grid gap-3" onSubmit={(event) => {
          event.preventDefault()
          if (canEdit && edit.expectedStatus === data.status && edit.status !== data.status && reason.trim() && !save.isPending) save.mutate()
        }}>
          <label className="grid gap-1 text-sm">
            Consent status
            <select className="h-9 rounded-md border border-border bg-surface-raised px-2"
              value={edit.status} onChange={(event) => setEdit({ ...edit, status: event.target.value as WhatsAppConsentStatus })}>
              <option value="unrecorded" disabled={data.status === 'opted_out'}>{labels.unrecorded}</option>
              <option value="attested">{labels.attested}</option>
              <option value="opted_out">{labels.opted_out}</option>
            </select>
          </label>
          <label className="grid gap-1 text-sm">
            {edit.status === 'attested' ? 'Where and when the customer opted in' : 'Reason for the change'}
            <Input value={reason} onChange={(event) => setReason(event.target.value)} maxLength={240} required
              placeholder={edit.status === 'attested' ? 'e.g. WhatsApp opt-in form on 4 December' : 'e.g. Customer asked to stop marketing messages'} />
          </label>
          {edit.expectedStatus !== data.status && <p role="status" className="text-sm text-text-secondary">Consent changed. Cancel and reopen this editor to review the current status.</p>}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" size="sm" disabled={save.isPending} onClick={() => setEdit(null)}>Cancel</Button>
            <Button type="submit" size="sm" disabled={!canEdit || edit.expectedStatus !== data.status || edit.status === data.status || !reason.trim() || save.isPending}>
              {save.isPending ? 'Saving…' : 'Save consent'}
            </Button>
          </div>
        </form>
      )}
    </section>
  )
}
