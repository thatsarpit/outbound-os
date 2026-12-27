# Plan a sequence

In **Campaigns → Sequences**, managers and admins can create and share a draft within their workspace. Use **New sequence** or open a saved draft. The command palette also offers **Sequence drafts**.

1. Give the draft a name. Add up to 12 steps. Each delay is a whole number of hours from 0 to 2,160. The first delay starts at zero. Later delays count from the previous step. A first delay of 3 hours followed by 48 hours puts the second step at 2 days and 3 hours in the preview.
2. For email, write a subject and plain text message. Add subject B to compare another version. There is no traffic split or performance measurement.
3. For WhatsApp, enter the template name, language code and a sample of the template body. The editor checks the format only. Confirm provider approval and recipient consent separately before any future outreach. Switching channels keeps the message body and clears the previous channel’s fields.
4. Insert `{{firstName}}`, `{{name}}`, `{{company}}`, `{{country}}` or `{{product}}` in the text. Expand **Edit sample lead** to try different values. Missing fields stay visible. The sample values are local to the preview and are never saved to a lead.
5. Reorder steps with the arrow buttons and check the revised timing. Choose **Save draft** before navigating away. **Save a copy** creates a separate draft. If someone changed or removed the saved version, save a copy to preserve your edits or return to the list and reopen the latest version.

Saving a draft leaves the audience empty. To create a queue for a human reviewer, follow the separate approval step below. No sequence action sends a message, contacts a provider or launches a campaign.

## Review a real audience

1. Open a saved draft and choose **Review leads**. Search by name, company or phone. Select up to 25 leads per batch, then choose **Preview audience**. Selections persist when you search again.
2. Switch between recipients to inspect the personalized email subjects, message text and estimated review times. Excluded leads show the reason. Resolve missing data or consent in the lead record before a fresh preview. Provider approval, sender capacity and mailbox verification still need separate checks before any actual outreach.
3. Confirm the eligible count and select **Create review queue**. Only the signed-in manager or admin who previewed the exact draft, leads and text can approve them. A preview expires after 15 minutes or on a server restart. A lead can enter a revision once, with up to 100 entries per revision.
4. Open **Manual queue** and select a lead. **Mark reviewed** records a human check when the step is due. The next delay starts when you mark the current step reviewed. **Stop enrollment** skips all remaining steps for that lead. **Step progress** counts reviews, waiting entries and stops for each step. These counts do not measure delivery.
5. Finish or stop active entries before editing the original draft. You can save a copy at any time. A new revision starts with its own empty queue. Deleting a draft removes its queue history.

## How times and stops work

Review times are displayed in the workspace time zone. The planner applies the delay and then moves a due time outside 09:30 to 18:00 to the next opening in the lead’s estimated local time. It uses a representative country offset, UTC for unknown countries and the same hours on weekends. Daylight saving and multiple zones within a country are not modeled.

The review queue is deliberately conservative. It requires recorded email marketing consent for email and attested WhatsApp consent for WhatsApp. Replies, inbound history, bounces, opt-outs, provider suppression, paused or closed leads and unusable contact details can exclude a lead. If an enrolled lead’s details or eligibility change, opening or refreshing the queue records a stop. Each attempt to mark a step reviewed checks again. A workspace pause prevents approvals and advancement. There is no background delivery worker for these entries.

Approval, review and stop events record the operator and record identifiers in the activity log. The queue stores references and a fingerprint of reviewed lead data. It does not store a second copy of contact details or message bodies.

In the demo, select **Priya Nair** and **Rohan Mehta** to see an eligible lead and an exclusion. The demo uses simulated consent and simple delays so the first step can be reviewed immediately. Reloading resets sample data.
