# Mobile sales workspace

The web dashboard includes a focused phone workspace at `/m/inbox`. Phone visits
to Overview, Inbox and Leads open it automatically. The profile menu links to
the full dashboard, account preferences and Home Screen instructions.
For accounts with several workspaces, tap the workspace name in the header
to open the mobile picker. The switch keeps the main tab and opens it in the
selected workspace. Conversation IDs, filters and search terms stay scoped to
their original workspace.

The four mobile tabs are:

- **Inbox:** shared workspace conversations, Needs reply / All, channel filters,
  and search. The Filters sheet shows channel and assignment. Delivery review opens inside the phone shell and appends more results. A conversation opens full-screen. Email sender,
  subject, CC/BCC, templates and attachments are behind Options. Lead details,
  notes, follow-ups and private chat invitations are available from the conversation header.
- **Tasks:** pending/all follow-ups, workspace and assigned-lead filters, overdue counts, completion/reopening and links
  to their leads. Under **Pending**, filter by **Overdue**, **Today**, **Upcoming**
  or **No due date**. Today uses the workspace calendar and can include overdue
  tasks. Upcoming starts tomorrow. Switching to **All follow-ups** clears the
  due date filter. Open a lead to add another follow-up.
- **Leads:** searchable contacts, contact details, conversation access, phone
  calls, notes and follow-ups.
- **Account:** a list of profile, security, device notification, appearance,
  workspace access and version screens. Each section has a direct link.

Campaign creation, mass sends, integration setup, reporting and administration
are available in the full dashboard. When private Sales mode is enabled,
restricted agents see their assigned conversations and claim eligible new
inbounds. “Needs reply” is a queue status and the unread indicator represents
the signed-in person’s own reading position.

Floating tabs leave room for the iPhone home indicator. The bar stays visible
on the main screens and yields to the composer on a full-screen conversation.
The bar uses a solid surface when the browser reports reduced transparency or
increased contrast.

## Drafts and connectivity

Reply drafts are saved locally on each edit, scoped to the signed-in person,
workspace, lead, channel and sender account. They expire after seven days and
are cleared on explicit sign-out. Sending clears only the submitted revision,
so a slow result cannot delete a newer draft. Storage failures are visible.
Provider rejections preserve the draft. Shared query caches are discarded on account/workspace changes and role changes, and the protected shell remounts to clear in-memory editor state. Files must be reattached after reopening
a conversation; this version does not store files or confidential API responses
for offline use. Pending uploads block Send and sender/channel changes.

An internet connection is required. Writes fail immediately when disconnected;
there is no offline send queue or background transmission. Visible queries
refresh on foreground/reconnect, with periodic inbox refresh while the app is
open.

Inbox, Leads and Tasks show their last successful sync. If a refresh fails
after rows have loaded, the list stays visible and offers Retry refresh. Inbox
filters, lead search and follow-up filters are stored in their URLs.
Use Load more to append results on any of the three lists. Opening a lead or
conversation and returning keeps the loaded results and restores the scroll
position. An older link to a specific page starts from that page when it exists.
Long conversations provide a Latest messages shortcut without pulling you away
from older messages. The mobile header uses the same brand mark as desktop.

Follow-up dates use the workspace time zone returned by `/api/config/brand`.
The picker labels that zone and converts its wall-clock time to UTC for the API.
Missing or repeated times during a daylight-saving clock change require the
user to choose another time.

## iPhone installation and release checks

Open the HTTPS app in Safari, choose Share → Add to Home Screen, leave Open as
Web App enabled when shown, and open the new icon. The manifest starts at
`/m/inbox`; normal sign-in and permissions still apply. No service worker caches
authenticated CRM data. Pinch zoom is available in the installed app.

If an older Home Screen shortcut displays a generic letter, remove that shortcut,
reload the deployed app in Safari and add it again. The release checks validate
the Apple icon and both manifest PNG sizes, including their actual bytes, so a
missing file served as dashboard HTML cannot pass as a working icon.

Before a production rollout, deploy the inbox/task API fixes and then the
frontend bundle with the production authentication configuration. Verify on an
actual iPhone 13 in Safari and from its Home Screen icon:

1. Sign-in, sign-out and reauthentication, including returning from another app.
2. Email/WhatsApp reply, sender switching and draft restoration after backgrounding.
3. Keyboard opening, rotation, safe areas and expanded email options.
4. Photos/Files attachment selection, upload failure, removal and authenticated downloads.
5. Workspace due dates, note creation and follow-up completion.
6. Offline failure, reconnect refresh and provider errors without duplicate sends.

The browser preview uses sample data only. Sample replies, notes and tasks stay
in memory; template rendering uses the same response contract as the API. A
reply containing `[demo-fail]` simulates a provider rejection for draft testing.
