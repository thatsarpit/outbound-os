# Review campaign analytics

Managers and admins can open **Campaigns**, select a campaign and expand **Campaign analytics** below Sending progress. The report reads stored evidence for that campaign only. Opening or refreshing it makes no provider requests and changes no campaign counters.

1. Use **Group by** to compare senders, email domains, channels, variants or send days. Choose **Show more groups** to see additional results.
2. Choose **Refresh analytics** after importing delivery receipts or receiving replies. The report covers the full campaign. Its totals are independent of the current recipient page.
3. Expand **How these numbers work** for definitions. Choose **Export CSV** for campaign totals and every group in one file. It contains sender labels and aggregate counts. It omits contact names, recipient addresses and message content. Treat exports as workspace data.

## Interpreting the results

Each metric counts distinct contacts once per group. Campaign totals count them once across all groups. The same contact can appear under multiple senders, channels or send days, so adding those rows can overcount the campaign.

| Metric | Evidence |
| --- | --- |
| Attempted | At least one accepted, failed or unconfirmed attempt. Queued, cancelled and skipped work alone does not count. |
| Accepted | A recorded send time, sent status, confirmed delivery, or legacy campaign recipient marked sent or replied. This does not establish inbox placement. |
| Delivered | A recorded delivery or read status, including matched email delivery receipts. Missing receipts leave delivery unverified. |
| Replied | The existing campaign recipient record credits a reply and the contact had an accepted message in this group. Multiple replies still count once. |
| Reply rate | Replied contacts divided by accepted contacts in the same group. An empty denominator displays a dash. |
| Failed | A failed attempt, permanent failure or bounce. A bounce after acceptance counts in both metrics. Older failed recipient records without linked messages are retained. |
| Unconfirmed | A submission whose acceptance remains unknown. Review provider history before attempting another send. |

Reply credit belongs to the campaign. For example, if a contact received both an email and a WhatsApp message before replying, both groups can include the reply. This does not identify which message prompted it.

Sender groups use the account on the outbound message. Names and email domains reflect current account settings. Removed accounts retain their available IDs. Historical records without enough evidence appear in unknown groups. Send days follow the workspace timezone and group outcomes by send time, falling back to message creation time. The date is independent of when the reply arrived.

The demo uses sample data. In the **Dormant lead reactivation** example, compare the two WhatsApp senders and export the sample CSV.
