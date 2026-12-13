# Order presets pilot draft

One order model covers an export shipment, a one-off service and a wholesale
sale. The [preset definitions](../web/src/lib/order-presets.ts) suggest labels,
line units and fields to bring forward. The
[synthetic examples](../web/src/demo/order-preset-examples.ts) pair each preset
with a create-order payload and its expected total in cents or paise.

## Existing fields

| Use | Existing fields and behavior |
| --- | --- |
| All orders | Use customer name, optional company and contact details, currency, payment terms and notes. A line uses `productName`, whole-number `quantity`, `unit` and `unitPrice`. The server assigns the order number and calculates totals. Invoice status and payments remain on the invoice. |
| Export / Pharma | Keep “Product name” and the current `box` starter unit. Bring forward `incoterms`, `portOfDestination`, `shippingAddress` and `supplierId`. Line detail can use `strength`, `packing`, `hsnCode` and `procurementUnitCost`. The create form can fill product strength from the catalogue. The API also accepts packing and HSN on a line. Carrier and tracking belong to a separate shipment record. |
| Voyd Services | “Service name” still writes to `productName`. A single fixed-scope project uses one line with `quantity: 1` and `unit: 'project'`. Use `notes` for a short scope summary and `paymentTerms` for the agreed terms. Leave the order without a shipment. |
| General Wholesale | Use product lines with the suggested `case` unit for both example products. Bring forward `shippingAddress`, `supplierId`, `paymentTerms` and line packing or procurement cost when applicable. Record carrier tracking separately when the goods ship. |

The draft is available as typed data for review. The current form still opens
with USD and quantity 1 box, and the API still starts a new order in draft when
status is omitted. The INR amounts in the examples are deal values. Promotion
of a field is a layout suggestion and adds no required fields or data changes.

## Pilot acceptance checks

Run these in a synthetic workspace once a pilot form consumes the definitions.

- **Export regression.** Create an order through the existing flow, including
  one started from a lead, and confirm lead prefill and supplier suggestions
  still work. Enter the example and verify a USD 330.00 draft, with export
  details preserved on reload. A separate test shipment can hold tracking.
- **Voyd Services.** Create the example as one project and verify a draft for
  INR 45,000.00. Reload it and issue an invoice in the test workspace. Scope
  and terms still read correctly and the shipment list is empty. Service
  completion and shipment notifications stay out of this pilot flow.
- **General Wholesale.** Enter both lines and verify an INR 9,000.00 draft.
  Check that case quantities, shipping address and terms survive reload. Add
  one test shipment and verify it belongs to the same order.
- **Compatibility.** Open an existing order with no selected preset. Keep its
  line details, export fields, invoice and shipment visible and preserve their
  values when editing. Switch between two synthetic workspaces and verify
  that editing a draft or choosing a preset in one leaves the other unchanged.
  Confirm the existing order access rules still apply.

## Open product decisions

1. **Preset selection.** Decide whether a workspace supplies an initial choice
   and whether staff can override it per order. Decide how a saved order keeps
   its labels if the workspace preference changes.
2. **Service completion.** Define when a project is complete and what customers
   should receive. The existing `delivered` order status can trigger a
   notification, so the pilot needs an explicit decision before using it for
   service sign-off. Recurring retainers and milestone billing need separate scope.
3. **Units and document rules.** Confirm whether wholesale needs case-to-piece
   conversion or partial fulfillment, which export fields must be required,
   and how customer-facing invoice labels and tax codes should vary. The
   examples use whole quantities and omit tax, discounts and fees.
