import { Building2, CreditCard, SlidersHorizontal } from 'lucide-react'
export const SETTINGS_SECTIONS = [
  {
    id: 'workspace',
    to: '/settings/workspace',
    label: 'Workspace',
    description: 'Business identity, contact details and workspace defaults.',
    icon: Building2,
  },
  {
    id: 'channels',
    to: '/settings/channels',
    label: 'Channels',
    description: 'Choose which channels your team can use for outreach.',
    icon: SlidersHorizontal,
  },
  {
    id: 'commerce',
    to: '/settings/commerce',
    label: 'Payments & suppliers',
    description: 'Payment fees and fulfilment partners for your orders.',
    icon: CreditCard,
  },
] as const
export const SETTINGS_GROUPS = [{ label: 'Workspace settings', ids: ['workspace', 'channels', 'commerce'] }]
export type SettingsSection = (typeof SETTINGS_SECTIONS)[number]
