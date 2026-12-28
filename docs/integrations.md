# Integration contracts

Integrations should enter through a service in `src/services/` and expose a
small API binding rather than adding provider-specific behavior throughout the
application.

For every lead source:

- retain the stable provider ID and original event time (`consumedAt`);
- make repeated delivery idempotent;
- normalize contact data without destroying the original identity;
- assign a source and visible failure reason;
- never classify a historical import as a new lead today.

For every outbound channel:

- write the durable message row before sending;
- use a stable idempotency/automation key;
- retain provider message IDs and timestamps;
- advance delivery state monotonically;
- stop automation on reply, opt-out, pause, or close;
- expose authentication and delivery health without leaking credentials.

Add owned-recipient tests and webhook replay tests before enabling a channel in
production. Secrets belong in the environment or encrypted integration rows,
never source control.

## Outbound event subscriptions

Use a public HTTPS endpoint. Delivery resolves and connects to a vetted public
address, and the receiver must accept the POST at the configured URL directly.
If you intentionally run a private receiver, set
`OUTBOUND_WEBHOOK_TRUSTED_ORIGINS` in the server environment to a comma-separated
list of exact origins, such as `https://events.example.test:8443`. This is a
server operator setting. Include the port for nonstandard ports.

The test action sends a synthetic event to the selected subscription and
reports the delivery result. Routine delivery can include lead information.
Subscribe only the receivers you trust with that information.

## YCloud WhatsApp

YCloud is an alternative official WhatsApp API provider. In WhatsApp settings,
select YCloud on the existing sending account to retain its conversation history.
Use the sender's international number (including `+`), its YCloud WABA ID and a
YCloud API key. Direct Meta credentials are retained for rollback but are never
used by the YCloud transport. The connection check only reads the selected phone
number; it does not send a test message or prove that a message was delivered.

Register `https://<public-api-host>/webhook/ycloud/<account-id>` in YCloud with
`whatsapp.inbound_message.received` and `whatsapp.message.updated`, then save
that endpoint's signing secret in the account settings. The API verifies the
`YCloud-Signature` HMAC over the original request bytes and rejects missing,
invalid or stale signatures. Keep the endpoint and API key secrets out of Git.

Outbound rows retain YCloud's synchronous message ID for receipt reconciliation.
Inbound rows retain the WhatsApp message ID where available, so migration from
Meta does not duplicate the same inbound event. Original inbound timestamps set
the customer service window; replays do not reopen it. Replies cancel pending
outreach before any attachment download. Permanently unavailable attachments
retain a visible placeholder; transient failures retry the file independently
of the already stored reply. Replay recovery only cancels work that preceded
the original inbound row, preserving later manual or out-of-office follow-ups.
Media requests use the configured YCloud API origin, one encoded media ID and
only the signed query fields. Redirects are rejected. Downloads are intentionally
untrusted attachments: size/checksum checks, generated filenames, allowlisted
extensions and mode-0600 files keep them private and separate from application
code. An API key is sent only to that configured provider origin, permitting
recovery after the short signed-link lifetime. Estimated sent prices do not count
as confirmed free delivery.

Before cutover, check for pending messages and running campaigns. After saving,
check the connection, list approved templates and exchange an owned-recipient
test with a reviewed spending limit. Confirm the incoming reply and delivery
receipt in Outbound OS before starting a campaign. For rollback, select Meta
again; the existing account ID, encrypted Meta credentials and history remain.

References: [YCloud API](https://nndocs.ycloud.com/reference/whatsapp_message-send-directly),
[webhooks](https://nndocs.ycloud.com/reference/webhook-integration-guide).

## Free email checks

In **Integrations → Email**, an administrator can verify up to 20,000 existing lead addresses per job. A pasted list must match workspace leads. The job checks syntax, known disposable domains, mail routing and recent delivery records. No mail is sent. The [verification guide](verification-signals.md) explains verdicts, data sources, limitations and MCP tools.

Enable protection to check sales email, including copied recipients. The default policy holds unconfirmed mailboxes. An administrator can permit personal addresses with a working domain and no recent delivery evidence, unless the installation requires strict protection with `EMAIL_VERIFICATION_ENABLED=true`. Invalid, disposable, shared, risky, known catch-all and unresolved DNS results stay on hold under protection. Consent and opt-outs are independent. Password and sign-in emails are unaffected.

The optional import setting queues new contacts after a successful CSV or API row import. Check progress in Email verification. If the queue is full the import is preserved and the response includes `verification.status = not_queued`. Start another batch for those contacts.

The admin API uses `POST /api/email/verification/jobs`, `GET /api/email/verification/jobs`, `GET /api/email/verification/jobs/:id?page=1` and `PUT /api/email/verification/settings`. Settings accept `enabled`, `autoImport`, `unknownPolicy` (hold or send) and `catchAllDomains`. To receive `email_verification.completed`, configure an HTTPS webhook subscription with a signing secret. The payload includes the job ID, total and counts only. Poll the job for authoritative status if a notification is missed.

The local resolver allows eight concurrent lookups. Successful DNS answers can be reused for an hour. Address results can be reused for a day, or 15 minutes for unknown. Current suppression and delivery evidence override cached decisions. Historical batch results remain available. Protected campaign audiences refresh checks older than 30 days and exclude unchecked or expired entries until rechecked. Run a batch before selecting the audience. Invalid or disposable addresses trigger an address-specific hold and cancel queued email under protection. A verification hold does not change consent or another channel.
