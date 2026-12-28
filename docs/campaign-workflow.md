# Review the campaign list

Open **Campaigns** and select **Draft**, **Scheduled**, **Live**, **Paused** or **Completed**. Type part of a campaign name to narrow the list further. Name and status filters apply before pagination. **All** removes only the status filter. **Clear filters** removes both. A link such as `/campaigns?status=paused` reopens that status. The name search stays in the current view.

Use **Paused** to find campaigns that need a decision. A schedule warning points to an interrupted launch. Open the campaign to check the reason and review recipients before resuming. Scheduled rows show the saved time zone when available. The failure count beside a campaign name flags recorded failures even when the campaign completed.

## Read the totals

The summary covers matching campaigns across pages. If an older server omits totals across pages, the summary marks the current page. Each contact can count once per campaign and may appear in multiple campaigns.

- **Audience** counts campaign memberships.
- **Accepted** counts contacts with evidence of provider acceptance. Delivery requires separate evidence.
- **Replies** shows credited replies and their rate against accepted contacts. The rate stays blank until there is an acceptance.
- **Failed** counts contacts with a recorded failure. A bounce can follow acceptance, so these counts can overlap.

Open a row and expand **Campaign analytics** to compare groups and download a CSV. Drafts also provide launch review and any enabled preflight checks. Searching and opening a campaign do not submit a send.

Use **Sequences** for multi-step follow-ups. Admins with access to Integrations can open **Channel health** to check connections and, in opted-in workspaces, manage sender priority and pauses. **Select leads for WhatsApp** opens Leads for users with lead access.
