# WhatsApp callbacks for a secondary workspace

Use a dedicated Meta app or YCloud endpoint, number and credentials for each
workspace. Do not reuse a primary secret. The private service must be
reachable only from the gateway. Both sides must opt in.

1. Set whatsappCallbacks to the JSON boolean true on the child's existing
   OUTBOUNDOS_WORKSPACES entry at the gateway. Leave other entries unchanged.
2. On that child, set WORKSPACE_WHATSAPP_SETUP=true and preserve its unique
   LEAD_SYNC_ENCRYPTION_KEY of at least 32 characters. For Meta configure
   META_APP_SECRET and META_WEBHOOK_VERIFY_TOKEN there. Keep signing secrets
   and verify tokens out of access logs, including query strings.
3. Open Integrations → WhatsApp as the workspace admin. Add a disabled account.
   Under Delivery & credentials select the number and provider. Copy the path
   shown there and prepend the HTTPS gateway origin. For example, the paths
   for workspace studio and YCloud sender 2 are

       /api/workspaces/studio/webhooks/whatsapp/meta
       /api/workspaces/studio/webhooks/whatsapp/ycloud/2

4. Meta uses a phone number ID, access token and optional business account ID
   for templates. Register the callback with the child's verify token and
   subscribe to messages. For YCloud register the endpoint for inbound messages
   and status updates, then enter its signing secret, API key, business ID
   and international number. Save and run Test connection. This reads the
   provider identity without sending a message.
5. Refresh approved templates. Test an inbound message from a phone you own.
   Check the correct inbox, sender and reply stop before enabling the number.
   A saved credential alone does not prove callback delivery.

A missing gateway or runtime switch keeps setup gated. A 401 indicates a
missing or invalid signature. A 422 can indicate an unknown or ambiguous
phone ID or a business account mismatch. Meta batches containing another
workspace's number are rejected in full. YCloud status events must identify
both the business and sender. The primary routes remain separate.

To roll back, pause the secondary sender first, disable its provider callback,
then remove the child and gateway switches. Keep its records and reconcile
missed replies and opt-outs before resuming.
