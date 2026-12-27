import { openBrevo, sealBrevo } from '../utils/brevoCredential.js';
import { decrypt } from '../utils/mailPassword.js';

// Run offline. Validate every row even in preview so a wrong key fails before a write.
export async function maintainBrevoKeys(db, { workspace, apply = false, rotate = false }) {
  const env = process.env;
  if (!workspace || workspace === 'primary' || workspace !== env.OUTBOUNDOS_WORKSPACE_ID) {
    throw new Error('Specify the secondary workspace ID');
  }
  const next = rotate ? { ...env, BREVO_CREDENTIAL_KEY: env.NEXT_BREVO_CREDENTIAL_KEY } : env;
  if (rotate && (!next.BREVO_CREDENTIAL_KEY || next.BREVO_CREDENTIAL_KEY === (env.BREVO_CREDENTIAL_KEY || env.LEAD_SYNC_ENCRYPTION_KEY))) {
    throw new Error('Supply a distinct next key');
  }
  return db.$transaction(async tx => {
    const rows = await tx.emailAccount.findMany({ where: { provider: 'brevo' }, include: { brevoCredential: true } });
    const summary = { apply, migrated: 0, rotated: 0, unchanged: 0 };
    for (const row of rows) {
      const senderId = row.id;
      const saved = row.brevoCredential;
      if (saved && row.smtpPass) throw new Error('Conflicting credentials');
      const value = saved ? openBrevo(senderId, saved.sealedKey) : decrypt(row.smtpPass);
      if (saved && !rotate) { summary.unchanged++; continue; }
      const sealedKey = sealBrevo(senderId, value, next);
      if (openBrevo(senderId, sealedKey, next) !== value) throw new Error('Credential verification failed');
      const duplicate = !saved && row.imapPass && decrypt(row.imapPass) === value;
      if (duplicate && row.imapHost) throw new Error('Configure a separate inbox password before migration');
      summary[saved ? 'rotated' : 'migrated']++;
      if (!apply) continue;
      await tx.brevoCredential.upsert({ where: { senderId }, create: { senderId, sealedKey }, update: { sealedKey } });
      if (!saved) await tx.emailAccount.update({ where: { id: senderId },
        data: { smtpPass: '', ...(duplicate ? { imapPass: '' } : {}) } });
    }
    return summary;
  });
}
