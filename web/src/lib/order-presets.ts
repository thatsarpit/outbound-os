import type { NewOrderInput, OrderItem } from '@/api/endpoints/sales'

type OrderPreset = {
  label: string
  lineNameLabel: string
  defaultLineUnit: string
  primaryOrderFields: readonly (keyof NewOrderInput)[]
  primaryLineFields: readonly (keyof OrderItem)[]
  fulfillment: 'shipment' | 'service'
}

// These are presentation suggestions for review. Field lists describe emphasis,
// so a future form can still show any values already stored on an order.
export const orderPresets = {
  'export-pharma': {
    label: 'Export / Pharma',
    lineNameLabel: 'Product name',
    defaultLineUnit: 'box',
    primaryOrderFields: [
      'incoterms',
      'portOfDestination',
      'shippingAddress',
      'supplierId',
      'paymentTerms',
    ],
    primaryLineFields: ['strength', 'packing', 'hsnCode', 'procurementUnitCost'],
    fulfillment: 'shipment',
  },
  'voyd-services': {
    label: 'Voyd Services',
    lineNameLabel: 'Service name',
    defaultLineUnit: 'project',
    primaryOrderFields: ['paymentTerms', 'notes'],
    primaryLineFields: [],
    fulfillment: 'service',
  },
  'general-wholesale': {
    label: 'General Wholesale',
    lineNameLabel: 'Product name',
    defaultLineUnit: 'case',
    primaryOrderFields: ['shippingAddress', 'supplierId', 'paymentTerms'],
    primaryLineFields: ['packing', 'procurementUnitCost'],
    fulfillment: 'shipment',
  },
} as const satisfies Record<string, OrderPreset>

export type OrderPresetId = keyof typeof orderPresets
