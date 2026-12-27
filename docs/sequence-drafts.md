# Plan a sequence

In **Campaigns → Sequences**, managers and admins can create and share a draft within their workspace. Use **New sequence** or open a saved draft. The command palette also offers **Sequence drafts**.

1. Give the draft a name. Add up to 12 steps. Each delay is a whole number of hours from 0 to 2,160. The first delay starts at zero. Later delays count from the previous step. A first delay of 3 hours followed by 48 hours puts the second step at 2 days and 3 hours in the preview.
2. For email, write a subject and plain text message. Add subject B to compare another version. There is no automatic traffic split.
3. For WhatsApp, enter the template name, language code and a sample of the template body. The editor checks the format only. Confirm provider approval and recipient consent separately before any future outreach. Switching channels keeps the message body and clears the previous channel’s fields.
4. Insert `{{firstName}}`, `{{name}}`, `{{company}}`, `{{country}}` or `{{product}}` in the text. Expand **Edit sample lead** to try different values. Missing fields stay visible. The sample values are local to the preview and are never saved to a lead.
5. Reorder steps with the arrow buttons and check the revised timing. Choose **Save draft** before navigating away. **Save a copy** creates a separate draft. If someone changed or removed the saved version, save a copy to preserve your edits or return to the list and reopen the latest version.

Saving a draft leaves the audience empty. To create a queue for a human reviewer, follow the separate approval step below. Saving and manual review send no messages. Automated delivery requires separate approval.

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

## Schedule automated delivery

An operator must explicitly enable the [secondary workspace tools](email-warmup.md). Use the sender and footer settings in [Campaign preflight](campaign-preflight.md). A manual review queue and a delivery schedule are separate approvals.

1. Open **Review leads** and select up to 25 consenting contacts. Choose **Automated delivery**, senders and subject A or B. B falls back to A on steps with no alternative. Use the exact approved WhatsApp text and language, replacing numbered variables with lead fields in order. Only approved numbered text templates are supported.
2. Choose **Preview delivery**. This may read provider templates. Check all destinations, rendered messages, sender details, postal address and unsubscribe link. Resolve any exclusion before proceeding. The preview expires after 15 minutes or on restart.
3. Confirm the plan and choose **Schedule delivery**. This authorizes live sends on an enabled workspace. The first delay counts from preview. Later delays begin after provider acceptance. The sample demo never sends. Use **Stop** to cancel future steps for a scheduled lead. An in-progress submission cannot be recalled.
4. The worker checks at startup and every minute, up to 25 due entries per pass. It observes workspace hours and estimated local hours, then rechecks eligibility before submission. A reply, opt-out, bounce, closure, changed address, changed template or lost sender eligibility can end the sequence. Capacity holds defer a step. If acceptance is uncertain, check provider history before considering any new outreach. There is no automatic retry after an uncertain submission.
5. Check results for each step. Accepted means the provider returned a message ID. Delivery requires a recorded delivery or read status. Replies and opt-outs are observations following the latest accepted step. They do not prove which message prompted a response. Counts belong to the current revision.

Back up the workspace database before applying migration 20261230000000_sequence_delivery. Existing manual entries keep a null delivery configuration. To roll back, stop scheduled entries and disable the opt-in. Keep the additive column and index when reverting the app. If schema reversal is necessary, take another backup and reconcile provider history before restoring any database to avoid replaying sends.
