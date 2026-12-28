# Manage opt-outs and permanent delivery failures

These features require the secondary workspace opt-in described in [Email warmup](email-warmup.md).

In **Integrations → Email → Suppression center**, admins can filter bounced, complained, unsubscribed and suppressed addresses, email opt-outs and recorded WhatsApp opt-out tags. The WhatsApp filter shows lead tags. Provider refusals are still checked separately at dispatch.

To record a request, choose **All contacts**, search by name, select the address, check the number of affected contacts and confirm the email opt-out. Matching ignores case and surrounding spaces. A change to the matches requires another review. This cancels queued email for all matches, preserves complaint records and creates an audit entry. The panel cannot restore consent.

## Incoming SMTP reports

Automatic processing requires complete reports received over the sending account’s secure IMAP mailbox. The verified account, receiving host, local authentication result, signing domain, report sender, reporting server, original Message-ID, original sender and recipient must agree. Only a single recipient and a single original message can match.

Supported permanent address failures are 5.1.1, 5.1.2, 5.1.3 and 5.1.6. A structured abuse feedback report with a verifiable original recipient records a complaint. Temporary errors, forwarded mail, free-text claims and ambiguous or redacted reports cannot suppress contacts this way. Many providers use different formats or separate feedback loops. Check your provider console and record confirmed requests manually when necessary.

## Recipient unsubscribe

These settings apply to individual outreach email in opted-in secondary workspaces. The primary workspace keeps its existing delivery behavior. System email and provider-managed marketing batches have separate delivery paths.

1. Set `OUTBOUNDOS_POSTAL_ADDRESS` to the business mailing address.
2. Set `OUTBOUNDOS_UNSUBSCRIBE_ORIGIN` to a dedicated HTTPS origin without a path or trailing slash. Route only the public opt-out endpoint to the intended workspace. The trusted proxy must replace any incoming `x-outboundos-workspace` header with that workspace’s own ID. Never log the signed path or send it to analytics.
3. Set `OUTBOUNDOS_UNSUBSCRIBE_SECRET` to a unique random secret of at least 32 characters. Keep it outside source control. Changing the key, workspace ID or contact address invalidates earlier links.
4. For a static alternative, configure a working HTTPS opt-out page in `OUTBOUNDOS_UNSUBSCRIBE_URL`. Confirm that it records requests for the correct workspace. Messages with copied recipients use this page. Without a static fallback, send separately so a copied recipient cannot opt out another person.
5. Review **Integrations → Email → Sender defaults** and the **Email preview** in campaign creation. The preview shows the address and link type. Each recipient’s signed URL is generated at delivery. Existing matching footer links can be used in either email variant. For a custom HTML template, use `{{ unsubscribe }}` as an unsubscribe anchor’s destination.

Opening a signed link shows a confirmation page. Only a confirmed form submission or a mail client's one-click POST updates matching contacts and cancels queued outreach. Repeating a successful request does not add another opt-out record. Normal link previews leave consent unchanged.

Before launch, deliver to a controlled test inbox and check the actual footer and reply path. Confirm that the provider preserves and signs both `List-Unsubscribe` and `List-Unsubscribe-Post`. Test the mail client action and the browser confirmation separately, then verify that suppression blocks further email to that address. A successful local test cannot establish public routing or mailbox support.
