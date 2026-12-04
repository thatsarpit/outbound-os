export const whatsappConsentAuditType = 'whatsapp_consent_updated';

export function consentAudit(leadId, user, previous, status, reason) {
  return {
    leadId, type: whatsappConsentAuditType, message: 'WhatsApp consent updated',
    meta: JSON.stringify({ actorId: user.id, from: previous, to: status, reason }),
  };
}

export async function cancelQueuedWhatsApp(tx, leadIds) {
  await tx.message.updateMany({
    where: { leadId: { in: leadIds }, direction: 'outbound', channel: 'whatsapp', OR: [
      { status: { in: ['pending', 'queued'] } },
      { status: 'sending', providerStatusReason: 'whatsapp_preparing' },
    ] },
    data: { status: 'cancelled', providerStatusReason: 'whatsapp_marketing_opted_out' },
  });
}
