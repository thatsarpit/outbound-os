# Review a first campaign without launching it

An administrator can reopen **Settings → Setup guide → First campaign** at any time. The guide uses the current workspace’s saved settings. **Refresh checks** reads local evidence without contacting the providers. Demo data resets on reload.

1. **Your business** saves the sender name and workspace identity. Confirm the sending timezone before scheduling any future outreach.
2. **Channels** links to email and WhatsApp configuration. For email, verify the sending account. Set up receiving separately if you want replies in Inbox. For WhatsApp, use an enabled outreach number with provider credentials. A support number alone does not count.
3. **Lead sources** accepts a CSV or a connection to an incoming source. Use opted-in contacts. Preview imports, check duplicates and failed rows, and review the consent source and time. A mapping test alone creates no lead. The first campaign page shows the latest completed CSV counts and current workspace contact total.
4. **First campaign** shows both channels, any recorded inbound activity, contact counts and the latest email, WhatsApp or combined draft. You can use one channel. The score counts both so you can see what remains to connect. A campaign still needs approval and can fail live sender or provider checks.
5. Choose **Create draft** if there is no draft, or **Prepare audience** to add eligible contacts to an empty draft. Click **Review draft**. Check the message, senders, consent and each recipient page. Confirm and choose **Record review only**. This records an administrator checkpoint while leaving the campaign in draft. No test, schedule or launch runs. The setup drawer omits launch and test-send actions.
6. Choose **Back to setup checks**. A change to the draft or its reviewed audience can invalidate the checkpoint. Reopen the latest version and review again. To consider launching later, open Campaigns directly and use its separate preflight and approval controls.
7. **Team** is optional. If someone hid the overview checklist before the first campaign, use **Restore checklist** in the guide. The checklist retires after a recorded review or when a campaign has moved beyond draft. The setup guide remains available.

## Confirm real delivery separately

The displayed inbound dates show the most recent matching records for each channel, aggregated across configured accounts. They cannot establish that a particular sender works now. With authorization, test email to an inbox you control and verify the reply in Inbox. For WhatsApp, check an approved template on an owned number and confirm a reply is received on the intended sender. Check consent, quiet hours, suppression and provider requirements before any live launch.

The review stores a one-way digest of the campaign review token, the draft ID and a timestamp in workspace settings. An audit event includes the reviewer ID, campaign ID and recipient count. No recipient list or launch token is stored in this checkpoint. Removing the guide leaves campaigns and consent records unchanged.
