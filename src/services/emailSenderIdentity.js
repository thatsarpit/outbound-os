// A legacy assignment carries a specific brand. Never silently replace a
// missing brand with another sender or a process-wide product default.
export async function resolveEmailSenderIdentity({ db, emailAccountId, lead, channels, workspace, automated }) {
  if (!Number.isSafeInteger(emailAccountId) || emailAccountId <= 0) return null;
  if (channels && !channels.includes('email')) return null;

  const tenantId = lead?.tenantId ?? null;
  const account = await db.emailAccount.findFirst({
    where: { id: emailAccountId, tenantId, enabled: true, status: 'verified' },
    select: { senderName: true, signature: true, whatsappAccountId: true },
  });
  if (!account) return null;

  if (!channels || channels.includes('whatsapp')) {
    const id = lead?.assignedAccount > 0 ? lead.assignedAccount : account.whatsappAccountId;
    if (id) {
      const legacy = await db.whatsAppAccount.findFirst({
        where: { id, tenantId },
        select: {
          personaName: true, personaGender: true, personaTitle: true, companyName: true,
          companyCity: true, companyIndustry: true, companyCerts: true, companyUSP: true,
        },
      });
      if (!legacy?.personaName?.trim() || !legacy.companyName?.trim()) return null;
      return { ...legacy, _sourceAccountId: id };
    }
    // Do not start previously suppressed automatic outreach in an existing
    // multi-brand installation until the operator selects their channels.
    if (!channels && automated && await db.whatsAppAccount.findFirst({ where: { tenantId }, select: { id: true } })) {
      return null;
    }
  }

  // Settings belong to the current workspace database. Reserved tenant rows
  // cannot inherit these values until workspace profiles are tenant-scoped.
  if (tenantId !== null) return null;
  const personaName = account.senderName?.trim() || workspace.EMAIL_SIGNATURE_NAME?.trim();
  const companyName = workspace.BUSINESS_NAME?.trim();
  if (!personaName || !companyName) return null;
  return { personaName, companyName, _emailIdentity: true, _hasSignature: Boolean(account.signature?.trim()) };
}
