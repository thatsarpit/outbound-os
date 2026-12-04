import { tokenizeLeadTags } from './campaignAudience.js';

export const WHATSAPP_OPT_IN_TAG = 'whatsapp_opt_in_attested';
export const WHATSAPP_OPT_OUT_TAG = 'whatsapp_opted_out';
const optOutAliases = ['optout', 'opt_out', 'opted_out', 'unsubscribed', 'do_not_contact', 'dnc'];
const channelOptOut = new Set(optOutAliases.map(tag => `whatsapp_${tag}`));
const allChannelOptOut = new Set(optOutAliases);

export function hasWhatsAppOptOutTag(lead) {
  return tokenizeLeadTags(lead?.tags).some(tag => channelOptOut.has(tag) || allChannelOptOut.has(tag));
}

export function protectsWhatsAppConsent(tag) {
  return tag === WHATSAPP_OPT_IN_TAG || channelOptOut.has(tag) || allChannelOptOut.has(tag);
}

export function hasGlobalOptOut(tags) {
  return tokenizeLeadTags(tags).some(tag => allChannelOptOut.has(tag));
}

export function whatsappConsentStatus(tags) {
  if (hasWhatsAppOptOutTag({ tags })) return 'opted_out';
  return tokenizeLeadTags(tags).includes(WHATSAPP_OPT_IN_TAG) ? 'attested' : 'unrecorded';
}

export function editWhatsAppConsentTags(tags, status) {
  const kept = String(tags ?? '').split(',').map(tag => tag.trim()).filter(tag => {
    const key = tag.toLowerCase();
    return key && key !== WHATSAPP_OPT_IN_TAG && (status !== 'attested' || !channelOptOut.has(key));
  });
  const mark = status === 'attested' ? WHATSAPP_OPT_IN_TAG : WHATSAPP_OPT_OUT_TAG;
  if (status !== 'unrecorded' && !kept.some(tag => tag.toLowerCase() === mark)) kept.push(mark);
  return kept.join(', ') || null;
}
