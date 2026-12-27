# Brevo credential storage in secondary workspaces

New imports store a separate encrypted credential for each sender. Its
authenticated context includes the workspace and sender IDs. Keep the workspace
ID stable. The server uses BREVO_CREDENTIAL_KEY if configured, otherwise
LEAD_SYNC_ENCRYPTION_KEY. Use an independent random secret of at least 32
characters. Keep it in the runtime secret store. Never put a key on the
command line. Changing a storage key does not change the API key at Brevo.

## Existing installations

Stop all processes using the child database. Back up the SQLite database,
including any outstanding journal, and its original keys together. Rehearse
restore on a disposable copy. Apply the additive Prisma migration first.
The existing primary flow is unchanged. No startup job moves credentials.

Run the following from the app root with the intended DATABASE_URL,
OUTBOUNDOS_WORKSPACE_ID and current keys loaded from the private runtime.
Replace studio with that child's ID.

    node scripts/brevo-credentials.mjs --workspace studio
    node scripts/brevo-credentials.mjs --workspace studio --apply

Review counts between commands. Preview performs no writes. Apply moves legacy
Brevo keys and clears duplicate copies in unused IMAP password fields in one
transaction. If an active inbox shares the API key, configure its real mailbox
password first. SMTP accounts and separate IMAP credentials remain intact.
Repeat preview and expect zero migrations.

## Rotate the storage key

Keep the current keys loaded. Supply NEXT_BREVO_CREDENTIAL_KEY to the offline
process through a secret manager. Preview and verify counts first.

    node scripts/brevo-credentials.mjs --workspace studio --rotate
    node scripts/brevo-credentials.mjs --workspace studio --rotate --apply

Set BREVO_CREDENTIAL_KEY to the new value, remove NEXT_BREVO_CREDENTIAL_KEY
and rerun the ordinary preview before restart. Keep LEAD_SYNC_ENCRYPTION_KEY
unchanged for mailboxes and other encrypted data. Verify a sender without
sending. If the check fails, keep the service stopped and restore the
pre-operation backup and matching keys. Older app versions cannot read
migrated senders. For a full rollback restore the previous image, database
and keys together before resuming writes.
