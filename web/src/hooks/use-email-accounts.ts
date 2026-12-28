import { useEffect, useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { emailAccountsApi } from '@/api/endpoints/email'
import { toast } from '@/stores/toast-store'
import {
  toEmailAccountForm,
  type EmailAccountFormState,
} from '@/components/settings/settings-format'
import { useAuthStore } from '@/stores/auth-store'
import { workspaceId } from '@/lib/workspace-path'

export function useEmailAccounts() {
  const queryClient = useQueryClient()
  const scope = useAuthStore((state) => state.dashboardScope)

  const { data: rawEmailAccounts, isLoading: emailAccountsLoading } = useQuery({
    queryKey: ['settings-email-accounts', workspaceId, scope],
    queryFn: async () => {
      const res = await emailAccountsApi.list()
      if (!Array.isArray(res)) return []
      return res
    },
    refetchInterval: 30_000,
  })

  const emailAccounts = useMemo(
    () => (Array.isArray(rawEmailAccounts) ? rawEmailAccounts : []),
    [rawEmailAccounts],
  )
  const [selectedEmailAccountId, setSelectedEmailAccountId] = useState<number | null>(null)
  const selectedEmailAccount =
    emailAccounts.find((acc) => acc.id === selectedEmailAccountId) ?? null

  const [emailAccountForm, setEmailAccountForm] = useState<EmailAccountFormState | null>(null)

  useEffect(() => {
    if (!selectedEmailAccountId && emailAccounts.length > 0) {
      setSelectedEmailAccountId(emailAccounts[0].id)
    }
  }, [emailAccounts, selectedEmailAccountId])

  useEffect(() => {
    if (selectedEmailAccount) {
      setEmailAccountForm(toEmailAccountForm(selectedEmailAccount))
    } else {
      setEmailAccountForm(null)
    }
  }, [selectedEmailAccount])

  const emailAccountMutation = useMutation({
    mutationFn: async () => {
      if (!selectedEmailAccount || !emailAccountForm) {
        throw new Error('No email account selected')
      }
      const hourlyLimitNum = Number(emailAccountForm.hourlyLimit)
      const dailyLimitNum = Number(emailAccountForm.dailyLimit)
      const waIdRaw = emailAccountForm.whatsappAccountId.trim()
      const whatsappAccountId = waIdRaw === '' ? null : Number(waIdRaw)
      if (
        whatsappAccountId !== null &&
        (!Number.isSafeInteger(whatsappAccountId) || whatsappAccountId < 1)
      ) {
        throw new Error('Choose a valid sender identity')
      }
      return emailAccountsApi.update(selectedEmailAccount.id, {
        name: emailAccountForm.name,
        senderName: emailAccountForm.senderName.trim(),
        signature: emailAccountForm.signature,
        hourlyLimit: Number.isFinite(hourlyLimitNum) ? hourlyLimitNum : undefined,
        dailyLimit: Number.isFinite(dailyLimitNum) ? dailyLimitNum : undefined,
        ...(whatsappAccountId !== selectedEmailAccount.whatsappAccountId && { whatsappAccountId }),
      })
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['settings-email-accounts'] })
      toast.success('Email account saved')
    },
    onError: (e: Error) => toast.error(`Failed to save email account: ${e.message}`),
  })

  return {
    emailAccounts,
    emailAccountsLoading,
    selectedEmailAccountId,
    setSelectedEmailAccountId,
    selectedEmailAccount,
    emailAccountForm,
    setEmailAccountForm,
    emailAccountMutation,
  }
}
