import { createHash } from 'node:crypto';
import { formatPhoneForWA } from '../utils/delay.js';
import { isBsuid, whatsappAddress } from '../utils/whatsappAddress.js';
import { hasAllLeadTags } from '../utils/campaignAudience.js';
import { WHATSAPP_OPT_IN_TAG } from '../utils/whatsappConsent.js';
import { hasWhatsAppOptOutTag } from './whatsappSuppression.js';
import { metaCredentialPair, providerOf } from './whatsappProviders.js';

export const campaignDigest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const fields = new Set(['firstName', 'name', 'company', 'country', 'product', 'quantity']);
const fail = (message, statusCode = 400) => Object.assign(new Error(message), { statusCode });

export function campaignSenderFingerprint(account) {
  if (!account?.enabled) return null;
  const provider = providerOf(account);
  const identity = provider === 'ycloud'
    ? [account.ycloudPhoneNumber, account.ycloudWabaId]
    : [metaCredentialPair(account)?.phoneNumberId, account.metaWabaId];
  return campaignDigest([provider, ...identity]);
}

export function campaignTemplateSource(approved) {
  return {
    name: approved.name,
    language: approved.language,
    category: approved.category,
    body: approved.body,
    footer: approved.footer || '',
    bodyVariables: approved.bodyVariables,
  };
}

export async function approvedCampaignTemplate(provider, accountId, input) {
  if (!input || typeof input.name !== 'string' || !input.name || typeof input.language !== 'string' || !input.language) {
    throw fail('Choose an approved WhatsApp template.');
  }
  const result = await provider.listApprovedTemplates(accountId);
  if (!result.ok) throw fail(result.message || 'Could not load approved WhatsApp templates.', 502);
  const template = result.templates.find(row => row.name === input.name && row.language === input.language);
  if (!template || !template.manualSupported || !template.body || !['MARKETING', 'UTILITY'].includes(template.category) ||
      template.bodyVariables.some((name, index) => name !== String(index + 1))) {
    throw fail('Choose an approved text template with numbered body variables.');
  }
  return campaignTemplateSource(template);
}

export function templateMappings(input, template) {
  if (!Array.isArray(input) || input.length !== template.bodyVariables.length) {
    throw fail('Map every template variable before reviewing the audience.');
  }
  return input.map(parameter => {
    if (parameter && Object.keys(parameter).length === 1 && fields.has(parameter.field)) return { field: parameter.field };
    if (parameter && Object.keys(parameter).length === 1 && typeof parameter.text === 'string' &&
        parameter.text.trim() && parameter.text.length <= 1000) return { text: parameter.text.trim() };
    throw fail('Choose a lead field or provide text for each template variable.');
  });
}

export function campaignContactKeys(lead) {
  const address = whatsappAddress(lead);
  const destination = isBsuid(address) ? address : formatPhoneForWA(address);
  return [...new Set([destination, isBsuid(lead?.waUserId) ? lead.waUserId.trim() : null].filter(Boolean))];
}

export function templateRecipient(config, lead) {
  const parameters = config.parameters.map(({ field, text }) => {
    if (!field) return text;
    if (field === 'firstName') return String(lead.name || '').trim().split(/\s+/)[0];
    return String(lead[field] ?? '').trim();
  });
  if (parameters.some(value => !value || value.length > 1000)) return null;
  const body = config.template.body.replace(/\{\{\s*(\d+)\s*\}\}/g, (_match, index) => parameters[Number(index) - 1]);
  const previewBody = [body, config.template.footer].filter(Boolean).join('\n\n');
  return { parameters, previewBody, hash: campaignDigest([
    campaignContactKeys(lead), parameters, lead.lastMessageAt, lead.lastEmailAt, lead.lastImessageAt,
  ]) };
}

export function guidedWhatsAppConsentReason(config, lead) {
  if (hasWhatsAppOptOutTag(lead)) return 'whatsapp_marketing_opted_out';
  if (config.template.category === 'MARKETING' && !hasAllLeadTags(lead.tags, WHATSAPP_OPT_IN_TAG)) return 'whatsapp_opt_in_unrecorded';
  return null;
}
