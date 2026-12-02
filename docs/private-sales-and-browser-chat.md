# Private Sales access and Browser chat

## Prepare the Sales desk

1. Deploy the matching dashboard and API release. Back up the workspace first.
2. Set `OUTBOUNDOS_AGENT_INBOUND_SINCE` in the workspace runtime to the UTC
   timestamp chosen for the new inbound queue. Restart that workspace. With
   this setting, the Sales Agent role is scoped to owned leads. An invalid
   timestamp keeps private access active and closes the claim queue.
3. As the personal admin who owns first touch, open **Team** and choose
   **Use my account** under **Live outreach owner**. Check the stored owner
   and assign the existing conversation leads before inviting a Sales Agent.
4. Invite the teammate as **Agent** using their exact sign-in email. Verify
   their initial Inbox and direct conversation access with a sample account.

Admins keep their existing sales actions and workspace-wide views. Agents
can see their Inbox, Leads and Tasks, and record a closed deal in mobile
Lead details. The server also scopes lead-specific actions. **Unclaimed
inbounds** shows the channel and arrival time of eligible new contacts. Claiming
takes an atomic ownership update before the transcript becomes available.
Eligibility requires a new lead created by WhatsApp inbound or Website chat, no owner,
an inbound message and an open conversation with no prior outbound.

Set `OUTBOUNDOS_AGENT_REPLY_CLAIMS=true` to share recent actionable WhatsApp,
email, and Website chat replies from unassigned leads. The queue can also
offer `indiamart_live` threads held by the configured live outreach owner
after a customer replies to automatic first touch. A manual outbound in
that thread keeps it with its owner. The cutoff applies to reply time in this
mode. Until a successful claim, the queue exposes only source, channel and
time. Other assigned leads and already answered threads stay out of it.

The live owner handles new first-touch leads when enabled. New live
IndiaMART imports already carry that owner at capture. Assigned teammates
retain any other contact routed to them, and those contacts stay out of the
default owner's automated first-touch queue. Use **Integrations → Webhooks →
Lead routing** for new website contacts. Existing lead ownership survives
repeat submissions.

## Pilot a storefront source

Use a separate storefront workspace when enquiries and contact histories
must stay separate from the IndiaMART workspace. The workspace deployment
guide describes the separate Clerk organization, runtime, database and
attachments volume. [Workspace setup](workspaces.md)

Start with one storefront and a single quote or contact form. Vendure
keeps order, payment and catalogue state. The server derives the storefront
from the Vendure channel and forwards a stable enquiry ID, submission time,
name, preferred contact and product reference or enquiry text. With consent,
include only the contact preference relevant to the requested follow-up.
Keep the source key server-side and track forwarding and retry state in the
Vendure outbox. Keep banking, invoices and order history in Vendure.

Use the webhook's `test: true` request to inspect mapping and default owner,
then verify a synthetic capture with outreach paused. Compare time to
first response and repeat handling with using Vendure alone before adding
another store.

## Pilot Browser chat on the primary workspace

Set `OUTBOUNDOS_BROWSER_CHAT=true` to expose **Browser chat** in the Inbox
reply selector. Create an invite and send it through WhatsApp, email,
iMessage or Telegram. Use a channel available to the signed-in agent and
the customer. WhatsApp uses the normal free-text reply window. You can
also copy the link for private sharing. Anyone with the link can join
for 24 hours. Revoke it from the same Inbox conversation to close access sooner.

The CRM stores a hash of the invitation secret. The fragment is stripped
from the browser address and the guest API receives the token through the
Authorization header. The guest sees only plain-text messages from that
invitation. The team sees Browser chat messages in the lead's existing
timeline and replies from the Browser chat composer. A replacement
invitation opens a fresh guest conversation. Use HTTPS for a hosted pilot.

Staff invitations and website conversations support text and periodic refresh.
See [Website chat](website-chat.md) to enable visitor-initiated conversations.
The same lead assignment boundary applies to the staff chat API.

### Storage encryption

New Browser chat text and attachments are encrypted at rest with
AES-256-GCM and purpose-specific keys derived from `LEAD_SYNC_ENCRYPTION_KEY`.
The server decrypts content for authorized staff and guests. Metadata such
as timestamps stays available for routing and conversation order.
Preserve the original instance key alongside the recovery material for your
database. Serve guest and staff traffic over HTTPS.

After applying the chat message encryption migration and updating the API,
run `node scripts/encrypt-browser-chat.mjs` with the instance's configured
`DATABASE_URL` and encryption key to encrypt older Browser chat text. The
command commits in batches and can be rerun. Existing snapshots, WAL files
and older alert snippets may retain copies under their original retention
policies. Use an encrypted backup and keep the key separate from the copy.
