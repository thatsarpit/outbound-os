import type { NewOrderInput, OrderItem } from '@/api/endpoints/sales'
import type { OrderPresetId } from '@/lib/order-presets'

type ExampleLine = Pick<OrderItem, 'productName' | 'quantity' | 'unit' | 'unitPrice'> &
  Partial<Pick<OrderItem, 'strength' | 'packing' | 'procurementUnitCost'>>

type OrderPresetExample = {
  order: Pick<
    NewOrderInput,
    | 'customerCompany'
    | 'customerEmail'
    | 'country'
    | 'incoterms'
    | 'portOfDestination'
    | 'shippingAddress'
    | 'paymentTerms'
    | 'notes'
  > &
    Required<Pick<NewOrderInput, 'customerName' | 'currency'>> & {
      items: [ExampleLine, ...ExampleLine[]]
    }
  expectedTotalMinor: number
}

// Keep the expected totals with the examples so the pilot can compare them
// against what the server calculates from the order lines.
export const orderPresetExamples = {
  'export-pharma': {
    order: {
      customerName: 'Export Demo Buyer',
      customerCompany: 'Example Export Buyer',
      customerEmail: 'export-buyer@example.test',
      country: 'Singapore',
      currency: 'USD',
      incoterms: 'CIF',
      portOfDestination: 'Singapore',
      shippingAddress: 'Dock A, Example Distribution Park, Singapore',
      paymentTerms: 'Due before dispatch',
      items: [
        {
          productName: 'Training sample carton',
          strength: 'Demo grade A',
          packing: '10 sample packs per box',
          quantity: 12,
          unit: 'box',
          unitPrice: 2750,
        },
      ],
    },
    expectedTotalMinor: 33000,
  },
  'voyd-services': {
    order: {
      customerName: 'Studio Demo Buyer',
      customerCompany: 'Example Studio Client',
      customerEmail: 'studio-buyer@example.test',
      currency: 'INR',
      paymentTerms: 'Net 15 after invoice',
      notes: 'Scope: one concept and one revision. Client sign-off is tracked for the pilot.',
      items: [
        {
          productName: 'Campaign creative package',
          quantity: 1,
          unit: 'project',
          unitPrice: 4500000,
        },
      ],
    },
    expectedTotalMinor: 4500000,
  },
  'general-wholesale': {
    order: {
      customerName: 'Wholesale Demo Buyer',
      customerCompany: 'Example Wholesale Buyer',
      customerEmail: 'wholesale-buyer@example.test',
      country: 'India',
      currency: 'INR',
      shippingAddress: 'Bay 2, Example Wholesale Park, Pune',
      paymentTerms: 'Net 30 after invoice',
      items: [
        { productName: 'Paper mailers', quantity: 10, unit: 'case', unitPrice: 72000 },
        { productName: 'Label rolls', quantity: 4, unit: 'case', unitPrice: 45000 },
      ],
    },
    expectedTotalMinor: 900000,
  },
} as const satisfies Record<OrderPresetId, OrderPresetExample>
