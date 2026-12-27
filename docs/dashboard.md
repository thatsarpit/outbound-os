# Dashboard layouts and reporting periods

## Sender identity

In Workspace setup → Your business, enter a business name and the name to use
in introductions. Both are required to complete that step. Edit the sender
later in Settings → Workspace → Default sender identity. Gender and job title
are optional. A saved workspace name for the sender overrides AI_PERSONA_NAME.

A sender name on an individual WhatsApp account takes priority. Templates
that introduce a person need a name on the account or workspace. For email
drafts that rely on a linked WhatsApp account, configure both the sender
name and company on that account. The email signature is a separate field.
Changing workspace setup does not rewrite any saved account or queued message.

Overview and Analytics have layouts saved to your account in this server's database. Each page has its own layout. Signing into the same account on another device restores it. Clerk layouts are also scoped to the active organization. The public demo saves its sample layouts in the current browser only.

Choose **Customize layout** below the headline metrics. Drag a widget's handle onto another widget body to reorder it, or use its up/down buttons with a keyboard or on a touch screen. Choose **Half width** or **Full width** for each widget; mobile screens always use one column. Use the visibility checkboxes to hide or show widgets.

Choose **Save layout** to apply the changes to your account, **Cancel** to discard edits, or **Restore default layout** followed by Save to return to the default arrangement. Hiding all widgets leaves the customization controls available. If another session saved a newer layout, the page retains your unsaved edits and offers **Reload saved layout**. Reloading discards those edits and loads the newer saved layout.

Analytics offers 7-, 14- and 30-day reporting periods, including today. The date boundaries follow the browser's reporting time-zone offset, with the configured workspace zone as the API fallback. Changing periods refreshes the activity totals, daily charts, lead distributions, funnel, campaign cohort and team cohort.

- Lead activity uses the original source timestamp when supplied. Undated historical imports do not count as new leads just because they were ingested recently.
- Country and tier distributions, the funnel and team figures show current attributes/outcomes for leads received in the selected period. They are not a historical snapshot of earlier lead statuses.
- Campaign ROI shows closed revenue and conversion for campaigns created in that period, rather than a ledger of sales booked during it.
- Overview's pipeline remains the current pipeline across all time; its activity charts have their own selected period.

Widget options include table view, CSV download and expansion. Layout backups are part of the normal SQLite database backup. This release adds a migration; normal Docker startup applies it, and source installs should run `npx prisma migrate deploy` before starting the API.

## Understanding a lead score

Managers and admins can open a lead and expand **How is this score calculated?**
to see the current calculation. Each line shows the points added or subtracted.
For example, a company adds five points and an email address adds three.
A range adjustment keeps the total between zero and 100. The tier separately
describes how recently the lead was acquired.

On mobile, open a lead in **Leads** or open **Lead details** in an Inbox
conversation. Online managers and admins can expand the explanation below
**Saved score**. The calculation loads only when you expand it.

The view uses GET /api/leads/{id}/score. It returns score, storedScore,
replySpeed, engagementLevel and the list of factors without message text or
contact details. Opening it leaves the saved score and campaign audience
unchanged. Scores can differ as time passes before the next recalculation.

## First campaign checklist

On Overview, administrators can continue after setup. The checklist uses
the saved business and sender identity, WhatsApp credential configuration
or a verified email sender, the number of leads and the newest campaign
draft. A connected form with no leads still needs an enquiry or a CSV import.

Choose **Create draft** to open the campaign form. After saving, **Review
draft** opens the newest draft in this workspace. Check the reply route,
consent, audience, exclusions and message before launching. These links
never start or schedule a campaign. Sender configuration does not prove
delivery. The checklist disappears after a campaign leaves draft status.
Use the close button to hide it earlier. Finish setup returns to Overview
without hiding the checklist.

## Review lead data quality

Online managers and admins can open **Data quality** on a nonempty Leads page. Counts cover only the current page after search and filters. Each lead counts once in **All gaps**, even when several fields are missing. Changing pages or filters starts a fresh review.

Choose **Missing email**, **No dialable phone** or **Missing company** to narrow the review list. This leaves the table, bulk selection and exports unchanged. Open a result and use **Edit lead** to add an email or company. A WhatsApp identifier alone does not supply a dialable number. These local checks cannot confirm delivery, consent or outreach eligibility.

On mobile, the count covers the loaded list. Load more leads to extend it. Choose a result to open the mobile lead panel. Use desktop view to edit contact fields.

## Find a WhatsApp campaign recipient

In the campaign audience review, search eligible recipients by name, country, phone digits or exact lead ID such as **#125**. The preview follows the first match on each page. Choose another row to inspect its personalized message.

Search runs in the browser. Approval still covers every eligible recipient, even when the search finds no matches. Clear the search to review the full list. Use **Remove** to change the audience and check the updated totals before approval.

## Review older pipeline cards

Pipeline highlights open leads once seven full 24-hour periods have passed since the last record update. An automated edit can reset the age. Check the lead’s history for the last customer conversation.

Select **Only open leads with no update for 7+ days** to narrow the loaded cards. Each column keeps its full stage total and shows how many loaded cards match. Use **Load more leads** in a stage to check older pages, even if the current page has no matches. Closed leads stay hidden while the filter is on. Filtering leaves stages and outreach unchanged.


## Edit a lead from Inbox

Open the conversation’s **Lead details** on desktop or mobile. Under **Pipeline and tags**, choose **Edit**, separate tags with commas and select **Save changes**. Agents, managers and admins can edit leads they can access while online. Viewers can read the stage and tags. Use the consent controls in Leads for protected WhatsApp tags.

From an active stage, you can move forward to **Replied**, **Engaged** or **Closed**. These stages stop automated follow-ups. Changing the stage leaves the conversation’s resolution and read state alone. Use the dedicated deal action to record revenue. Paused, closed and unavailable leads retain their stage in Inbox.

If someone else changes the stage or tags while you edit, cancel and reopen the editor to review the latest values before saving.


## Review pipeline deal values

Each stage counts recorded and missing deal values across its loaded cards before filtering. Select **Deal value → Missing** to find gaps or **Recorded** to inspect the saved amounts. The age filter can narrow either view. Use **Load more leads** to expand the review. Stage totals still cover all leads in that stage.

A recorded zero counts as a value. Empty, negative and invalid amounts appear as missing. Imported leads can carry amounts in different currencies and the lead record has no currency field. Pipeline displays each amount as saved, without converting or adding values. Check the original source for the currency.

## Add a quick reply

In a Telegram, iMessage or WhatsApp conversation, open **Quick replies** beside the channel picker. Choose a greeting or a question about quantity, delivery or a call. Inbox adds the wording below your existing draft. Edit it, review the recipient and send when ready. Selecting a phrase alone never sends a message.

The same four phrases are available on desktop and mobile to team members with reply access. WhatsApp requires an open free-text window. Outside that window, use an approved WhatsApp template. Email keeps its separate template picker.
