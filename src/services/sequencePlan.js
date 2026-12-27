import isEmail from 'validator/lib/isEmail.js';
import { campaignChannelEligibility } from '../utils/campaignAudience.js';
import { normalizeCountry, normalizeRecipientEmail } from '../utils/emailBatchPolicy.js';
import { getCountryOffset, getOptimalSendTime } from '../utils/timezone.js';
import { whatsappConsentStatus } from '../utils/whatsappConsent.js';

const hour = 3_600_000;

// Review times are estimates. The shared country table uses a representative
// fixed offset (UTC fallback), with no daylight-saving or weekend adjustment.
// Keep times from 09:30 through 17:59, otherwise use the next local opening.
export function nextDue(startAt, delayHours, country) {
  if (!(startAt instanceof Date) || !Number.isFinite(startAt.getTime()) ||
      !Number.isInteger(delayHours) || delayHours < 0 || delayHours > 2160) {
    throw new RangeError('Choose a valid start time and a delay of 0 to 2160 whole hours.');
  }
  const place = normalizeCountry(country);
  const due = new Date(startAt.getTime() + delayHours * hour);
  const local = new Date(due.getTime() + getCountryOffset(place) * hour);
  const minutes = local.getUTCHours() * 60 + local.getUTCMinutes();
  return minutes >= 9 * 60 + 30 && minutes < 18 * 60 ? due : getOptimalSendTime(place, due);
}

const stops = {
  lead_paused: 'Outreach is paused.',
  lead_closed: 'This lead is closed.',
  lead_engaged: 'This lead is already engaged.',
  lead_replied: 'This lead has replied.',
  customer_replied: 'This lead has replied.',
  lead_wa_unavailable: 'WhatsApp is unavailable for this lead.',
  lead_wa_undelivered: 'Previous WhatsApp delivery failed.',
  whatsapp_unavailable: 'WhatsApp is unavailable for this lead.',
  no_whatsapp_address: 'No WhatsApp destination is available.',
  whatsapp_invalid_number: 'The WhatsApp number is invalid.',
  no_email_address: 'A valid email address is required.',
  email_opted_out: 'This lead opted out of email.',
  email_bounced: 'Email to this lead bounced.',
  email_complained: 'This lead reported email as spam.',
  email_unsubscribed: 'This lead unsubscribed from email.',
  email_suppressed: 'Email is suppressed for this lead.',
};

function checkLead(lead, channels, reasons) {
  const consent = whatsappConsentStatus(lead.tags);
  if (lead.hasInbound || lead.repliedAt || [lead.emailStatus, lead.imessageStatus, lead.telegramStatus].includes('replied')) {
    reasons.add(stops.customer_replied);
  }
  if (lead.convertedAt) reasons.add(stops.lead_closed);
  if (lead.emailOptOut || lead.emailOptOutAt) reasons.add(stops.email_opted_out);
  if (['bounced', 'complained', 'unsubscribed', 'suppressed'].includes(lead.emailStatus)) {
    reasons.add(stops['email_' + lead.emailStatus]);
  }
  if (consent === 'opted_out') reasons.add('This lead opted out of WhatsApp or all outreach.');

  for (const channel of channels) {
    const result = campaignChannelEligibility(lead, channel);
    if (!result.eligible) reasons.add(stops[result.reason] || 'This lead is unavailable for outreach.');
    if (channel === 'email') {
      if (lead.emailMarketingConsent !== true) reasons.add('Email marketing consent is missing.');
      const email = normalizeRecipientEmail(lead.email);
      if (!isEmail(email) || /[\r\n]/.test(lead.email)) reasons.add(stops.no_email_address);
    } else if (channel === 'whatsapp' && consent === 'unrecorded') {
      reasons.add('WhatsApp consent has not been attested.');
    }
  }
}

const fields = { firstName: 'first name', name: 'name', country: 'country', company: 'company', product: 'product' };
const unsafeSubject = /[\x00-\x1f\x7f\u0085\u2028\u2029]/;

function render(text, lead, reasons, subject = false) {
  if (subject && unsafeSubject.test(text)) reasons.add('Keep each subject on one line without control characters.');
  if (/{{{|}}}/.test(text)) reasons.add('Check for unsupported or incomplete personalization fields.');
  const copy = text.replace(/{{\s*(firstName|name|country|company|product)\s*}}/g, (_, key) => {
    const raw = key === 'firstName' ? lead.name : lead[key];
    if (subject && unsafeSubject.test(raw)) reasons.add('Keep each subject on one line without control characters.');
    const value = raw?.trim() || '';
    if (!value) reasons.add(`The lead’s ${fields[key]} is missing.`);
    return key === 'firstName' ? value.split(/\s+/)[0] : value;
  });
  if (/{{|}}/.test(copy)) reasons.add('Check for unsupported or incomplete personalization fields.');
  if (subject && copy.length > 200) reasons.add('A personalized subject exceeds 200 characters.');
  return copy;
}

// A later step can invalidate the entire sequence. Never offer a partial plan.
export function planSequence(steps, lead, startAt) {
  if (!lead) return { reasons: ['This lead is unavailable.'], steps: [] };
  if (!Array.isArray(steps) || !steps.length || steps.length > 12) {
    return { reasons: ['Choose between 1 and 12 steps.'], steps: [] };
  }
  const reasons = new Set();
  checkLead(lead, new Set(steps.map(step => step.channel)), reasons);
  let due = startAt;
  const planned = steps.map(step => {
    const { channel, delayHours } = step;
    const email = channel === 'email';
    const subject = email ? render(step.subject || '', lead, reasons, true) : '';
    const subjectB = email ? render(step.subjectB || '', lead, reasons, true) : '';
    const body = render(step.body || '', lead, reasons);
    if (email && step.subjectB && !subjectB.trim()) reasons.add('Enter a second subject or clear it.');
    if (email && !subject.trim()) reasons.add('An email subject is required.');
    if (!body.trim() || body.length > 4000) reasons.add('Keep personalized messages between 1 and 4,000 characters.');
    if (!email && (!/^[a-z0-9_]{1,128}$/.test(step.templateName || '') || !/^[a-z]{2,3}(?:_[A-Z]{2})?$/.test(step.language || ''))) {
      reasons.add('Check the WhatsApp template name and language.');
    }
    due = nextDue(due, delayHours, lead.country);
    return {
      channel, subject, subjectB, body, templateName: email ? '' : step.templateName,
      language: email ? '' : step.language, dueAt: due.toISOString(),
    };
  });
  return { reasons: [...reasons], steps: reasons.size ? [] : planned };
}
