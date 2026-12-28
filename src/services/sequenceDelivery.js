import { channelPreference } from './workspaceChannels.js';
import { senderPaused } from './senderCenter.js';
import { createHmac, randomBytes } from 'node:crypto';
import prisma from '../utils/prismaClient.js';
import { revenueEnabled } from '../utils/revenueTools.js';
import { isBusinessHours } from '../utils/delay.js';
import { secretsMatch } from '../utils/secretsMatch.js';
import { normalizeEmailSubject } from '../utils/email-subject.js';
import { contactIssue, emailPolicy } from './campaignPreflight.js';
import { loadDraft, loadAudience, evaluate, audit, fingerprint, current } from './sequenceQueue.js';
import { nextDue } from './sequencePlan.js';
import {
  campaignContactKeys,
  approvedCampaignTemplate,
  campaignSenderFingerprint,
  templateRecipient,
} from './campaignWhatsAppTemplate.js';
import { isOutreachPaused, OUTREACH_PAUSED } from './outreachPause.js';
import { credentialState } from './whatsappProviders.js';
import { whatsappQuotaMessage } from './whatsappDispatch.js';
import { reconcileMetaReceipts } from './whatsappDelivery.js';
import whatsappCloudApi from './whatsappCloudApi.js';
import whatsappManager from './whatsapp.js';
import emailService from './emailService.js';

const key = randomBytes(32);
const reject = (message, statusCode = 409) => {
  throw Object.assign(new Error(message), { statusCode });
};
const valid = (id) => Number.isInteger(id) && id > 0 && id <= 2147483647;
const active = ['scheduled', 'submitting'];
const gate = () => {
  if (!revenueEnabled()) reject('Automated delivery is off for this workspace.', 403);
};
const workspace = () => process.env.OUTBOUNDOS_WORKSPACE_ID;
// Ordinary sending changes status and emailStatus. Eligibility is evaluated
// separately on every attempt. Never approve a different destination or copy.
function identity(lead) {
  return fingerprint([
    lead.id,
    lead.name,
    lead.email,
    lead.mobile,
    lead.waUserId,
    lead.country,
    lead.company,
    lead.product,
    campaignContactKeys(lead),
    lead.emailMarketingConsentAt,
    lead.emailMarketingConsentSource,
    lead.tags,
  ]);
}

// Reviews cover all steps. A disabled step must not be silently skipped or
// rerouted through another channel, even if it comes later in the sequence.
async function channelsAvailable(db, draft) {
  const enabled = await channelPreference(db);
  return !enabled || draft.steps.every(step => enabled.includes(step.channel));
}

async function senderDetails(db, draft, input) {
  const uses = (channel) => draft.steps.some((step) => step.channel === channel);
  const config = { workspace: workspace(), variant: input.variant };
  if (!['A', 'B'].includes(input.variant)) reject('Choose subject A or B.', 400);
  if (uses('email')) {
    if (!valid(input.emailId)) reject('Choose an email sender.', 400);
    const account = await db.emailAccount.findUnique({ where: { id: input.emailId } });
    const policy = emailPolicy(account);
    if (policy.error) reject(policy.error);
    Object.assign(config, {
      emailId: account.id,
      email: account.email,
      from: account.senderName || account.name,
      signature: account.signature,
      provider: account.provider,
      ...policy,
    });
  }
  if (uses('whatsapp')) {
    if (!valid(input.whatsappId)) reject('Choose a WhatsApp sender.', 400);
    const account = await db.whatsAppAccount.findUnique({ where: { id: input.whatsappId } });
    if (!account?.enabled || account.role !== 'outreach' || !credentialState(account).ready)
      reject('Select a connected WhatsApp outreach account.');
    Object.assign(config, {
      whatsappId: account.id,
      whatsapp: campaignSenderFingerprint(account),
      sender: account.name,
    });
  }
  return config;
}

async function approvedTemplates(provider, draft, config) {
  const templates = [];
  const cache = new Map();
  for (const step of draft.steps) {
    if (step.channel !== 'whatsapp') {
      templates.push(null);
      continue;
    }
    const name = step.templateName;
    const id = name + ':' + step.language;
    if (!cache.has(id)) {
      try {
        cache.set(
          id,
          await approvedCampaignTemplate(provider, config.whatsappId, { name, language: step.language }),
        );
      } catch {
        reject('Refresh WhatsApp templates and choose an approved, numbered text template.');
      }
    }
    const template = cache.get(id);
    const parameters = [];
    const numbered = step.body.replace(/{{\s*(\w+)\s*}}/g, (_, field) => {
      parameters.push({ field });
      return '{{' + parameters.length + '}}';
    });
    if (
      numbered !== template.body.replace(/{{\s*(\d+)\s*}}/g, '{{$1}}') ||
      parameters.length !== template.bodyVariables.length
    ) {
      reject(
        'Match the exact approved WhatsApp body and replace each numbered variable with a lead field in order.',
      );
    }
    templates.push({ template, parameters });
  }
  return templates;
}

function render(draft, lead, at, config, templates) {
  const plan = evaluate(draft, lead, at);
  for (const channel of new Set(draft.steps.map((s) => s.channel))) {
    const problem = contactIssue(lead, channel);
    if (problem) plan.reasons.push(problem);
  }
  if (plan.reasons.length) reject(plan.reasons[0]);
  return plan.steps.map((step, index) => {
    if (step.channel === 'email') {
      const subject = config.variant === 'B' && step.subjectB ? step.subjectB : step.subject;
      return {
        channel: step.channel,
        subject: normalizeEmailSubject(subject, { lead }),
        dueAt: step.dueAt,
        destination: lead.email,
        body: [step.body, config.postal, 'Unsubscribe · ' + (config.oneClickOrigin ? '{{ unsubscribe }}' : config.link)].join('\n\n'),
      };
    }
    const details = templateRecipient(templates[index], lead);
    if (!details || details.parameters.some((value) => /[\r\n\t]/.test(value)))
      reject('Check WhatsApp personalization fields.');
    return {
      ...step,
      destination: campaignContactKeys(lead)[0],
      body: details.previewBody,
      parameters: details.parameters,
    };
  });
}

async function stepOutcomes(db, draft, rows) {
  const stats = draft.steps.map(({ channel }, stepIndex) => ({
    channel,
    stepIndex,
    accepted: 0,
    delivered: 0,
    replied: 0,
    optedOut: 0,
  }));
  const ids = rows.flatMap((row) => JSON.parse(row.deliveryConfig).accepted || []);
  const messages = new Map();
  for (let offset = 0; offset < ids.length; offset += 400) {
    const batch = await db.message.findMany({
      where: { id: { in: ids.slice(offset, offset + 400) }, direction: 'outbound' },
      select: { id: true, status: true, providerDeliveryStatus: true, sentAt: true, providerErrorCode: true },
    });
    for (const item of batch) messages.set(item.id, item);
  }
  for (const { deliveryConfig, lead } of rows) {
    const accepted = JSON.parse(deliveryConfig).accepted || [];
    accepted.forEach((id, index) => {
      const message = messages.get(id);
      const step = stats[index];
      step.accepted++;
      if (!message) return;
      if (
        [message.status, message.providerDeliveryStatus].some((status) => ['delivered', 'read'].includes(status))
      )
        step.delivered++;
      if (index !== accepted.length - 1 || !message.sentAt) return;
      if (lead.repliedAt && lead.repliedAt >= message.sentAt) step.replied++;
      if ((lead.emailOptOutAt && lead.emailOptOutAt >= message.sentAt) || message.providerErrorCode === '131050')
        step.optedOut++;
    });
  }
  return stats;
}

export class SequenceDelivery {
  constructor({
    db = prisma,
    email = emailService,
    whatsapp = whatsappManager,
    provider = whatsappCloudApi,
    now = () => new Date(),
    businessHours = () => isBusinessHours(),
    reconcile = reconcileMetaReceipts,
  } = {}) {
    Object.assign(this, { db, email, whatsapp, provider, now, businessHours, reconcile });
  }

  async review(id, actor, input, launch = false) {
    gate();
    const { version, leadIds, reviewToken } = input || {};
    if (
      !valid(version) ||
      !Array.isArray(leadIds) ||
      !leadIds.length ||
      leadIds.length > 25 ||
      !leadIds.every(valid) ||
      new Set(leadIds).size !== leadIds.length
    )
      reject('Select 1 to 25 distinct leads and a saved revision.', 400);
    const now = +this.now();
    const start = launch ? Number(String(reviewToken).split('.')[0]) : now;
    if (!Number.isSafeInteger(start) || start > now || now - start > 900000)
      reject('Review the current delivery plan again.');
    const draft = await loadDraft(this.db, id, version);
    if (!(await channelsAvailable(this.db, draft))) reject('A sequence channel is disabled in Workspace settings.');
    const initial = await senderDetails(this.db, draft, input);
    for (const channel of ['email','whatsapp']) {
      if (initial[channel+'Id'] && await senderPaused(this.db, channel, initial[channel+'Id'])) reject('Sender automation is paused.');
    }
    const templates = await approvedTemplates(this.provider, draft, initial);
    return this.db.$transaction(async (tx) => {
      gate();
      await loadDraft(tx, id, version);
      if (await isOutreachPaused(tx)) reject('Workspace outreach is paused.');
      if (!(await channelsAvailable(tx, draft))) reject('A sequence channel is disabled in Workspace settings.');
      const config = await senderDetails(tx, draft, input);
      if (fingerprint(initial) !== fingerprint(config)) reject('Sender changed. Preview again.');
      const leads = await loadAudience(tx, leadIds);
      const previous = await tx.sequenceEnrollment.count({
        where: { leadId: { in: leadIds }, OR: [current(draft), { status: { in: active } }] },
      });
      if (previous) reject('Remove leads already enrolled in this revision or another automated sequence.');
      if ((await tx.sequenceEnrollment.count({ where: current(draft) })) + leadIds.length > 100)
        reject('Up to 100 enrollments per revision.');
      // A different contact row may point at an already approved destination.
      const enrolled = await tx.sequenceEnrollment.findMany({
        where: { OR: [current(draft), { status: { in: active } }], deliveryConfig: { not: null } },
        select: { deliveryConfig: true },
      });
      const destinations = new Set(enrolled.flatMap((row) => JSON.parse(row.deliveryConfig).destinations || []));
      const recipients = [];
      for (const leadId of leadIds) {
        const lead = leads.get(leadId);
        if (!lead) reject('A selected lead is no longer available.');
        const steps = render(draft, lead, new Date(start), config, templates);
        const keys = [
          ...new Set(
            steps.map((step) =>
              fingerprint([
                step.channel,
                step.channel === 'email' ? step.destination.trim().toLowerCase() : step.destination,
              ]),
            ),
          ),
        ];
        for (const address of keys) {
          if (destinations.has(address)) reject('Remove duplicate destinations before approving.');
          destinations.add(address);
        }
        recipients.push({ leadId, name: lead.name, steps, keys, identity: identity(lead) });
      }
      const hash = createHmac('sha256', key)
        .update(JSON.stringify([actor, start, draft, config, templates, recipients]))
        .digest('hex');
      const token = start + '.' + hash;
      if (!launch)
        return {
          reviewToken: token,
          recipients: recipients.map(({ identity, keys, ...row }) => row),
          sender: [config.from, config.email, config.sender].filter(Boolean).join(' · '),
          signature: config.signature,
        };
      if (+this.now() - start > 900000 || !secretsMatch(reviewToken, token))
        reject('Delivery details changed. Preview and approve the new plan.');
      const deliveryConfig = JSON.stringify({
        emailId: config.emailId,
        whatsappId: config.whatsappId,
        variant: config.variant,
        fingerprint: fingerprint([config, templates, draft]),
      });
      const result = await tx.sequenceEnrollment.createMany({
        data: recipients.map((item) => ({
          ...current(draft),
          leadId: item.leadId,
          status: 'scheduled',
          fingerprint: item.identity,
          dueAt: new Date(item.steps[0].dueAt),
          deliveryConfig: JSON.stringify({ ...JSON.parse(deliveryConfig), destinations: item.keys }),
        })),
      });
      await audit(tx, actor, id, 'Automated delivery approved', {
        version,
        leadIds,
        ...JSON.parse(deliveryConfig),
      });
      return { count: result.count };
    });
  }

  async list(id) {
    if (!revenueEnabled()) return { enabled: false };
    const draft = await loadDraft(this.db, id);
    const [email, whatsapp, entries] = await Promise.all([
      this.db.emailAccount.findMany({
        where: { enabled: true, status: 'verified' },
        select: { id: true, email: true },
      }),
      this.db.whatsAppAccount.findMany({
        where: { enabled: true, role: 'outreach' },
        select: { id: true, name: true },
      }),
      this.db.sequenceEnrollment.findMany({
        where: { ...current(draft), deliveryConfig: { not: null } },
        select: {
          id: true,
          version: true,
          stepIndex: true,
          dueAt: true,
          status: true,
          reason: true,
          deliveryConfig: true,
          lead: { select: { name: true, repliedAt: true, emailOptOutAt: true } },
        },
        orderBy: { dueAt: 'asc' },
      }),
    ]);
    const stats = await stepOutcomes(this.db, draft, entries);
    return {
      enabled: true,
      email,
      whatsapp,
      stats,
      entries: entries.map(({ deliveryConfig, lead, ...entry }) => ({ ...entry, lead: { name: lead.name } })),
    };
  }

  async stop(id, entryId, version, actor) {
    if (!valid(entryId) || !valid(version)) reject('Choose a valid delivery.', 400);
    return this.db.$transaction(async (tx) => {
      const result = await tx.sequenceEnrollment.updateMany({
        where: { id: entryId, draftId: id, version, status: 'scheduled', deliveryConfig: { not: null } },
        data: { status: 'stopped', reason: 'Stopped by operator.', version: { increment: 1 } },
      });
      if (!result.count) reject('Delivery changed or is already in progress. Refresh to check the result.');
      await audit(tx, actor, id, 'Automated delivery stopped', { entryId });
      return { ok: true };
    });
  }

  async tick() {
    if (!revenueEnabled() || this.busy) return;
    this.busy = true;
    try {
      // A lost worker cannot safely infer whether the provider received a submission.
      await this.db.sequenceEnrollment.updateMany({
        where: {
          status: 'submitting',
          deliveryConfig: { not: null },
          updatedAt: { lt: new Date(+this.now() - 1800000) },
        },
        data: {
          status: 'uncertain',
          reason: 'Interrupted. Check provider history before further outreach.',
          version: { increment: 1 },
        },
      });
      if (!this.businessHours() || (await isOutreachPaused(this.db))) return;
      const due = await this.db.sequenceEnrollment.findMany({
        where: { status: 'scheduled', deliveryConfig: { not: null }, dueAt: { lte: this.now() } },
        orderBy: [{ dueAt: 'asc' }, { id: 'asc' }],
        take: 25,
      });
      for (const row of due) {
        if (!revenueEnabled() || !this.businessHours() || (await isOutreachPaused(this.db))) break;
        try {
          await this.attempt(row);
        } catch {
          await this.db.sequenceEnrollment.updateMany({
            where: { id: row.id, status: 'submitting', version: row.version + 1 },
            data: {
              status: 'uncertain',
              reason: 'Submission unconfirmed. Check provider history.',
              version: { increment: 1 },
            },
          });
        }
      }
    } finally {
      this.busy = false;
    }
  }

  async attempt(row) {
    const db = this.db;
    const claim = await db.sequenceEnrollment.updateMany({
      where: { id: row.id, status: 'scheduled', version: row.version, dueAt: { lte: this.now() } },
      data: { status: 'submitting', version: { increment: 1 } },
    });
    if (!claim.count) return;
    const owner = { id: row.id, status: 'submitting', version: row.version + 1 };
    const finish = async (data, messageId, status) =>
      db.$transaction(async (tx) => {
        if (messageId && status)
          await tx.message.updateMany({
            where: { id: messageId, status: 'sending' },
            data: { status, providerStatusReason: 'sequence_' + data.status },
          });
        const result = await tx.sequenceEnrollment.updateMany({
          where: owner,
          data: { ...data, version: { increment: 1 } },
        });
        if (result.count)
          await audit(tx, 'worker', row.draftId, 'Delivery ' + data.status, {
            entryId: row.id,
            stepIndex: row.stepIndex,
            messageId,
          });
      });
    const defer = (reason, messageId, dueAt = new Date(+this.now() + 900000)) =>
      finish({ status: 'scheduled', reason, dueAt }, messageId, 'cancelled');
    const stop = (reason, messageId) => finish({ status: 'stopped', reason }, messageId, 'cancelled');
    const draft = await loadDraft(db, row.draftId, row.draftVersion);
    if (!(await channelsAvailable(db, draft))) return defer('A sequence channel is disabled in Workspace settings.');
    const input = JSON.parse(row.deliveryConfig);
    const lead = (await loadAudience(db, [row.leadId])).get(row.leadId);
    if (!lead || identity(lead) !== row.fingerprint) return stop('Lead details changed.');
    let config, templates, step;
    try {
      config = await senderDetails(db, draft, input);
      templates = await approvedTemplates(this.provider, draft, config);
      if (fingerprint([config, templates, draft]) !== input.fingerprint)
        return stop('Sender or approved content changed.');
      step = render(draft, lead, row.createdAt, config, templates)[row.stepIndex];
    } catch {
      return stop('Eligibility, sender or template check failed. Review before restarting.');
    }
    const now = this.now();
    const opening = nextDue(now, 0, lead.country);
    if (+opening > +now) return defer('Waiting for recipient hours.', null, opening);
    const email = step.channel === 'email';
    const senderId = email ? config.emailId : config.whatsappId;
    if (await senderPaused(db, step.channel, senderId)) return defer('Sender automation is paused.');
    const message = await db.message.create({
      data: {
        leadId: lead.id,
        channel: step.channel,
        direction: 'outbound',
        status: 'sending',
        content: step.body,
        providerStatusReason: 'sequence_preparing',
        templateVariant: config.variant,
        ...(email
          ? {
              emailSubject: step.subject,
              emailAccountId: config.emailId,
              emailRecipient: lead.email.trim().toLowerCase(),
            }
          : {
              waAccount: config.whatsappId,
              waCampaignName: step.templateName,
              waTemplateParams: JSON.stringify(step.parameters),
            }),
      },
    });
    let submitting = false, paused = false;
    const beforeSubmit = async (sender, destination) => {
      if (!revenueEnabled() || !this.businessHours() || (await isOutreachPaused(db))) return false;
      if (!(await channelsAvailable(db, draft))) {
        paused = true;
        return false;
      }
      paused = await senderPaused(db, step.channel, senderId);
      if (paused) return false;
      const at = this.now();
      if (+nextDue(at, 0, lead.country) > +at) return false;
      if (!(await db.sequenceEnrollment.count({ where: owner }))) return false;
      const live = (await loadAudience(db, [row.leadId])).get(row.leadId);
      if (
        !live ||
        identity(live) !== row.fingerprint ||
        evaluate(draft, live, this.now()).reasons.length ||
        contactIssue(live, step.channel)
      )
        return false;
      if (
        email
          ? sender.id !== config.emailId || sender.email !== config.email || destination.email !== lead.email
          : sender !== config.whatsappId
      )
        return false;
      if (
        email &&
        (sender.signature !== config.signature ||
          (sender.senderName || sender.name) !== config.from ||
          sender.provider !== config.provider)
      )
        return false;
      if (fingerprint(await senderDetails(db, draft, input)) !== fingerprint(config)) return false;
      const ready = await db.message.updateMany({
        where: { id: message.id, status: 'sending', providerStatusReason: 'sequence_preparing' },
        data: { providerStatusReason: 'sequence_submitting' },
      });
      submitting = ready.count === 1;
      return submitting;
    };
    let result;
    try {
      result = email
        ? await this.email.sendEmail({
            leadId: lead.id,
            accountId: config.emailId,
            body: step.body,
            subject: step.subject,
            existingMessageId: message.id,
            automated: true,
            beforeSubmit,
          })
        : await this.whatsapp.sendCampaignTemplate(
            step.destination,
            step.templateName,
            step.parameters,
            config.whatsappId,
            { source: 'sequence', language: step.language, beforeSubmit },
          );
    } catch (error) {
      result = { success: false, reason: error.reason === 'channel_disabled' ? error.reason : 'exception' };
    }
    if (
      !submitting &&
      (result.reason === OUTREACH_PAUSED || result.reason === 'channel_disabled' ||
        paused || result.reason === 'sender_paused' || result.reason === 'email_warmup_hold' ||
        whatsappQuotaMessage(result.reason) ||
        /(?:daily|hourly) (?:email )?limit reached/i.test(result.error || ''))
    ) {
      return defer('Waiting for sender capacity or workspace availability.', message.id);
    }
    const remote = email ? result.messageId : result.waMessageId;
    if (!result.success || !remote || !submitting) {
      if (!submitting) return stop('Final sender or contact checks blocked delivery.', message.id);
      return finish(
        { status: 'uncertain', reason: 'Acceptance unknown. Check provider history before sending again.' },
        message.id,
        'unconfirmed',
      );
    }
    const sentAt = this.now();
    await db.message.updateMany({
      where: { id: message.id, status: 'sending' },
      data: {
        status: 'sent',
        sentAt,
        providerStatusReason: 'provider_accepted',
        ...(email ? { emailMessageId: remote } : { waMessageId: remote }),
      },
    });
    if (!email) await this.reconcile(remote, config.whatsappId);
    await db.lead.updateMany({
      where: { id: lead.id, status: 'new' },
      data: { status: 'contacted', lastMessageAt: sentAt },
    });
    const next = draft.steps[row.stepIndex + 1];
    const deliveryConfig = JSON.stringify({ ...input, accepted: [...(input.accepted || []), message.id] });
    await finish(
      next
        ? {
            deliveryConfig,
            status: 'scheduled',
            reason: null,
            stepIndex: row.stepIndex + 1,
            dueAt: nextDue(sentAt, next.delayHours, lead.country),
          }
        : { deliveryConfig, status: 'completed', reason: null },
      message.id,
    );
  }
}

export default new SequenceDelivery();
