# Manage opt-outs and permanent delivery failures

These features require the secondary workspace opt-in described in [Email warmup](email-warmup.md).

In **Integrations → Email → Suppression center**, admins can filter bounced, complained, unsubscribed and suppressed addresses, email opt-outs and recorded WhatsApp opt-out tags. The WhatsApp filter shows lead tags. Provider refusals are still checked separately at dispatch.

To record a request, choose **All contacts**, search by name, select the address, check the number of affected contacts and confirm the email opt-out. Matching ignores case and surrounding spaces. A change to the matches requires another review. This cancels queued email for all matches, preserves complaint records and creates an audit entry. The panel cannot restore consent.

## Incoming SMTP reports

Automatic processing requires complete reports received over the sending account’s secure IMAP mailbox. The verified account, receiving host, local authentication result, signing domain, report sender, reporting server, original Message-ID, original sender and recipient must agree. Only a single recipient and a single original message can match.

Supported permanent address failures are 5.1.1, 5.1.2, 5.1.3 and 5.1.6. A structured abuse feedback report with a verifiable original recipient records a complaint. Temporary errors, forwarded mail, free-text claims and ambiguous or redacted reports cannot suppress contacts this way. Many providers use different formats or separate feedback loops. Check your provider console and record confirmed requests manually when necessary.

## Optional one-click headers

Use a dedicated HTTPS origin that routes directly to this workspace. Set OUTBOUNDOS_UNSUBSCRIBE_ORIGIN to the origin without a trailing slash. Set OUTBOUNDOS_UNSUBSCRIBE_SECRET to a unique random secret of at least 32 characters. Keep it outside source control and redact the opt-out path in proxy logs. Changing the key, workspace ID or address invalidates previous links.

The individual email path adds signed HTTPS and mailto options plus List-Unsubscribe-Post. Only a valid form POST can opt out. A link preview or GET has no effect. Without both settings, mailto remains available. Configure your provider to sign the headers and verify them in a delivered test before relying on mailbox buttons. This is separate from the visible unsubscribe page in the message footer.
