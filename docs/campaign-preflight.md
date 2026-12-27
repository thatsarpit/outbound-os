# Check a campaign before launch

Enable the [secondary workspace tools](email-warmup.md) first. In **Campaigns**, open a populated draft and review **Campaign preflight**. Resolve every issue, use **Check again**, review the audience and confirm the launch or schedule. A successful check does not reserve capacity. Scheduled launches are checked again when due.

- For email, select a verified and enabled sender. Confirm domain authentication with the provider and add the exact domain to the comma-separated OUTBOUNDOS_VERIFIED_EMAIL_DOMAINS setting. This is an operator declaration. The checklist does not verify DNS.
- Configure OUTBOUNDOS_POSTAL_ADDRESS and OUTBOUNDOS_UNSUBSCRIBE_URL. Use a working HTTPS page for opt-outs. Include the configured address and full URL in each email body variant. Validate the page separately.
- Record consent, source and time. Enable EMAIL_VERIFICATION_ENABLED, run email verification and exclude any address without a current ready result. Remove duplicate destinations and suppressed or ineligible leads.
- For WhatsApp, use a connected outreach sender and attested opt-in. Outside the sender’s 24-hour reply window, select an approved template and review the audience. A saved template is compared to its provider version at launch.
- Reduce the batch or wait when account limits, Brevo shared capacity or warmup block the current audience. Checks use current capacity even when scheduling for a later date. A paused workspace cannot launch.

These checks cover email and WhatsApp campaigns. Providers can still reject a submission. Check any paused campaign before resuming.
