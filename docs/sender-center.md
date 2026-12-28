# Manage automated outreach senders

Admins can open **Integrations → Channel health → Sender center** in a named secondary workspace with OUTBOUNDOS_REVENUE_TOOLS=true. The primary workspace is excluded. Controls affect automated outreach only. Individual manual replies and system mail remain available.

## Read the sender list

Email and WhatsApp have separate lists. Each sender shows the configured provider, usage today in the workspace timezone, usage in the last hour and recorded outcomes for the previous seven days. For email, the daily cap reflects any active warmup plan. Shared Brevo sends left apply across senders in the same verified group. WhatsApp limits count attempts. Accepted messages require a recorded submission. Delivery requires a recorded delivery or read. Email also shows bounces and complaints. Missing provider events can understate outcomes.

**Ready** reflects local sender configuration and capacity. Allowance checks can change between refreshes. Provider access, consent, workspace pauses, template eligibility and launch checks can still prevent a send. Use **Manage Email** or **Manage WhatsApp** to review channel settings. **Refresh senders** updates the counts without contacting a provider.

## Set priority or pause outreach

- Use the up and down arrows in a channel, then choose **Save Email priority** or **Save WhatsApp priority**. Choose **Discard** to abandon a draft order. Until an order is saved, existing selection rules apply. Newly connected senders appear after the saved list. Deleted senders drop out.
- When the app automatically chooses among eligible pool senders, email starts with the least used today and uses saved priority to break ties. WhatsApp cycles through the saved list. A campaign with a separate rotation plan uses its own reviewed assignments. It cannot add a sender to a pool, override consent or move an approved message to another sender.
- Select **Pause**, verify the sender and choose **Pause automation**. Already submitted messages cannot be recalled. Use **Resume** only when pending outreach may proceed safely. Capacity limits, workspace pauses and other checks remain active.
- If another administrator changes a sender or its priority during review, refresh and check the current settings before trying again.

Saved controls and their audit records share a transaction. They never store provider secrets. The demo uses fictional senders and resets on reload.
