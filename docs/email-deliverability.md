# Review email deliverability

Open **Integrations → Email → Email deliverability** as an admin. Select **Sender** to inspect individual accounts or **Domain** to combine all configured senders at the same email domain. Choose the last 7 or 30 days. **Refresh** reloads the data without sending a test message or contacting a provider.

## What the counts mean

The window covers the preceding 7 or 30 elapsed days up to the report time. It includes outbound email with a recorded send time and a currently configured sender, even if the sender is now disabled. Dormant accounts appear with zero counts. Messages without a recorded sender or send time are excluded.

- **Accepted** counts messages by send time. A provider accepting a message does not establish inbox delivery.
- **Delivered** counts a delivered or read message status or a linked delivery receipt. A missing receipt leaves delivery unconfirmed.
- **Bounced** counts bounced messages and hard bounce or invalid address evidence. Temporary failures are excluded.
- **Complaints** and **Unsubscribed** count linked complaint and unsubscribe receipts.

Each percentage uses accepted messages for the selected sender or domain. Domain rates use combined counts. A message with both a delivery and an unsubscribe counts in each category. Duplicate evidence for the same outcome counts once. Rates are blank when there were no accepted messages.

The report uses the sender on the matched message, including when a shared Brevo account receives a callback through another sending address. New matched evidence can change past results. Unmatched or unlinked events use their own receipt time and appear as a separate count. Ignored events do not contribute. SMTP accounts with limited tracking can show few confirmed outcomes.

## When a warning appears

The report flags bounces above 2% and complaints at or above 0.3%. Check the number of accepted messages before acting. A single complaint can have a large effect in a small sample. Review the affected sender, consent sources, recent imports and delivery event setup. The panel makes no changes to limits, subscriptions, suppression, scheduling or sender status.
