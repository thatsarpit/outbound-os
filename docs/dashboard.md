# Dashboard layouts and reporting periods

Overview and Analytics have layouts saved to your account in this server's database. Each page has its own layout. Signing into the same account on another device restores it. Clerk layouts are also scoped to the active organization. The public demo saves its sample layouts in the current browser only.

Choose **Customize layout** below the headline metrics. Drag a widget's handle onto another widget body to reorder it, or use its up/down buttons with a keyboard or on a touch screen. Choose **Half width** or **Full width** for each widget; mobile screens always use one column. Use the visibility checkboxes to hide or show widgets.

Choose **Save layout** to apply the changes to your account, **Cancel** to discard edits, or **Restore default layout** followed by Save to return to the default arrangement. Hiding all widgets leaves the customization controls available. If another session saved a newer layout, the page retains your unsaved edits and offers **Reload saved layout**. Reloading discards those edits and loads the newer saved layout.

Analytics offers 7-, 14- and 30-day reporting periods, including today. The date boundaries follow the browser's reporting time-zone offset, with the configured workspace zone as the API fallback. Changing periods refreshes the activity totals, daily charts, lead distributions, funnel, campaign cohort and team cohort.

- Lead activity uses the original source timestamp when supplied. Undated historical imports do not count as new leads just because they were ingested recently.
- Country and tier distributions, the funnel and team figures show current attributes/outcomes for leads received in the selected period. They are not a historical snapshot of earlier lead statuses.
- Campaign ROI shows closed revenue and conversion for campaigns created in that period, rather than a ledger of sales booked during it.
- Overview's pipeline remains the current pipeline across all time; its activity charts have their own selected period.

Widget options include table view, CSV download and expansion. Layout backups are part of the normal SQLite database backup. This release adds a migration; normal Docker startup applies it, and source installs should run `npx prisma migrate deploy` before starting the API.

## Review older pipeline cards

Pipeline highlights open leads once seven full 24-hour periods have passed since the last record update. An automated edit can reset the age. Check the lead’s history for the last customer conversation.

Select **Only open leads with no update for 7+ days** to narrow the loaded cards. Each column keeps its full stage total and shows how many loaded cards match. Use **Load more leads** in a stage to check older pages, even if the current page has no matches. Closed leads stay hidden while the filter is on. Filtering leaves stages and outreach unchanged.

## Review pipeline deal values

Each stage counts recorded and missing deal values across its loaded cards before filtering. Select **Deal value → Missing** to find gaps or **Recorded** to inspect the saved amounts. The age filter can narrow either view. Use **Load more leads** to expand the review. Stage totals still cover all leads in that stage.

A recorded zero counts as a value. Empty, negative and invalid amounts appear as missing. Imported leads can carry amounts in different currencies and the lead record has no currency field. Pipeline displays each amount as saved, without converting or adding values. Check the original source for the currency.
