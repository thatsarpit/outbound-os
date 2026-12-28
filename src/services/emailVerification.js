import { Resolver } from 'node:dns/promises';
import { randomUUID } from 'node:crypto';
import prisma from '../utils/prismaClient.js';
import logger from '../utils/logger.js';
import webhooks from './webhookDispatcher.js';
import { checkEmailAddress, emailIdentity, historyVerdict } from '../utils/emailVerification.js';
import { cancelQueuedEmail } from '../utils/emailUnsubscribe.js';
import { addressHistory, cachedVerdict, DAY, permitted, uniqueAddresses, verificationSettings, verificationSummary } from './verificationEvidence.js';

const invalidBatch = message => Object.assign(new Error(message), { statusCode: 400 });
const resolver = () => new Resolver({ timeout: 2500, tries: 1 });
async function lookupAddress(domain) {
  const dns = resolver();
  const answers = await Promise.allSettled([dns.resolve4(domain), dns.resolve6(domain)]);
  if (answers.some(a => a.value?.length)) return true;
  const failure = answers.find(a => a.reason && !['ENOTFOUND','ENODATA'].includes(a.reason.code));
  if (failure) throw failure.reason;
  return false;
}

export class EmailVerificationService {
  constructor({ db = prisma, lookupMx, lookupTxt, lookupAddress: addresses, dispatcher = webhooks } = {}) {
    this.db = db;
    this.dispatcher = dispatcher;
    this.lookupMx = lookupMx || (domain => resolver().resolveMx(domain));
    this.lookupTxt = lookupTxt || (domain => resolver().resolveTxt(domain));
    this.lookupAddress = addresses || lookupAddress;
    this.domains = new Map();
    this.active = 0;
    this.waiters = [];
    this.running = false;
  }
  async dns(kind, domain) {
    const key = kind + ':' + domain;
    const cached = this.domains.get(key);
    if (cached && cached.until > Date.now()) return cached.promise;
    if (this.domains.size >= 5000) this.domains.delete(this.domains.keys().next().value);
    const promise = (async () => {
      if (this.active >= 8) await new Promise(resolve => this.waiters.push(resolve));
      else this.active++;
      try { return await this[kind](domain); }
      finally { const next = this.waiters.shift(); if (next) next(); else this.active--; }
    })();
    const entry = { until: Date.now() + 3600_000, promise };
    promise.catch(() => { entry.until = Date.now() + 60_000; });
    this.domains.set(key, entry);
    return promise;
  }
  async inspect(addresses, { refresh = false, force = false, refreshStale = false } = {}) {
    const output = new Map();
    const { catchAllDomains } = await verificationSettings(this.db);
    const emails = uniqueAddresses(addresses);
    for (let start = 0; start < emails.length; start += 400) {
      const batch = emails.slice(start, start + 400);
      const history = await addressHistory(this.db, batch);
      const saved = new Map((await this.db.emailVerification.findMany({ where: { email: { in: batch } } })).map(row => [row.email, row]));
      for (let at = 0; at < batch.length; at += 8) {
        await Promise.all(batch.slice(at, at + 8).map(async email => {
          const evidence = history.get(email) || {};
          evidence.catchAll = catchAllDomains.includes(email.slice(email.lastIndexOf('@') + 1));
          const prior = saved.get(email);
          if (prior?.reason === 'hard_bounce') evidence.hardBounce = true;
          const result = historyVerdict(email, evidence) || (!force && cachedVerdict(prior, evidence));
          if (!force && result?.version === 2) { output.set(email, result); return; }
          if (!refresh && !(refreshStale && prior && +prior.checkedAt < Date.now() - 30 * DAY)) {
            output.set(email, result || null);
            return;
          }
          const check = result || await checkEmailAddress(email, domain => this.dns('lookupMx', domain), {
            history: evidence, lookupAddress: domain => this.dns('lookupAddress', domain),
            lookupTxt: domain => this.dns('lookupTxt', domain),
          });
          const checkedAt = new Date();
          const final = { ...check, version: 2, evidenceAt: evidence.time || null, checkedAt: checkedAt.toISOString() };
          const lifetime = check.status === 'unknown' ? 15 * 60_000 : DAY;
          const data = { status: final.status, reason: final.reason, result: JSON.stringify(final),
            checkedAt, expiresAt: new Date(+checkedAt + lifetime) };
          await this.db.emailVerification.upsert({ where: { email }, create: { email, ...data }, update: data });
          output.set(email, final);
        }));
      }
    }
    return output;
  }
  async verify(input, { force = false } = {}) {
    const email = emailIdentity(input);
    if (!email) throw new Error('Choose a non-empty address.');
    return (await this.inspect([email], { refresh: true, force })).get(email);
  }
  async assertRecipients(addresses) {
    const settings = await verificationSettings(this.db);
    if (!settings.enabled) return;
    const unique = [...new Set(addresses.map(emailIdentity))];
    if (!unique.length || unique.includes('') || unique.length > 1000) throw new Error('Choose between 1 and 1,000 email recipients per send.');
    const results = await this.inspect(unique, { refresh: true });
    const failed = [...results.values()].find(result => !permitted(result, settings));
    if (failed) {
      const error = new Error('Email verification blocked delivery. ' + failed.reasonText + ' Review the address in Email verification.');
      error.code = 'email_verification_required'; error.statusCode = 422;
      throw error;
    }
  }
  async audience(addresses, { mandatory = false, refreshStale = false } = {}) {
    const settings = await verificationSettings(this.db);
    if (!mandatory && !settings.enabled) return null;
    const results = await this.inspect(addresses, { refreshStale });
    const ready = new Set([...results].filter(([, item]) => permitted(item, settings)).map(([email]) => email));
    return { ready, summary: { ...verificationSummary([...results.values()]), unknownPolicy: settings.unknownPolicy } };
  }
  async readyEmails(addresses) {
    return (await this.audience(addresses, { refreshStale: true }))?.ready ?? null;
  }
  async afterImport(batchId) {
    try {
      if (!batchId || !(await verificationSettings(this.db)).autoImport) return;
      const leads = await this.db.lead.findMany({ where: { importBatchId: batchId, email: { not: null } }, select: { email: true } });
      const emails = uniqueAddresses(leads.map(row => row.email));
      if (emails.length) return await this.createJob(emails);
    } catch {
      return { status: 'not_queued', error: 'Import saved. Start verification from Email integrations.' };
    }
  }
  async holdInvalid(results) {
    const invalid = results.filter(r => ['invalid','disposable'].includes(r.status) && !['suppressed','hard_bounce'].includes(r.reason));
    if (!invalid.length || !(await verificationSettings(this.db)).enabled) return;
    // A verification hold belongs to this exact address. Never invent an
    // opt-out, mark a contact bounced or affect the contact's other channels.
    const emails = JSON.stringify(invalid.map(r => r.email));
    const ids = await this.db.$queryRaw`SELECT id FROM Lead WHERE lower(trim(email)) IN (SELECT value FROM json_each(${emails}))`;
    for (let i = 0; i < ids.length; i += 400)
      await cancelQueuedEmail(this.db, ids.slice(i, i + 400).map(row => Number(row.id)), 'email_verification_invalid');
  }
  async createJob(emails, { force = false } = {}) {
    const unique = [...new Set(emails.map(emailIdentity).filter(Boolean))];
    if (!unique.length || unique.length > 20000 || unique.some(email => email.length > 320)) throw invalidBatch('Choose 1–20,000 email addresses, each at most 320 characters.');
    const members = await addressHistory(this.db, unique, new Date(), { contactsOnly: true });
    if (unique.some(email => !members.get(email)?.inWorkspace))
      throw invalidBatch('Only addresses already on workspace leads can be verified. Import missing contacts first.');
    const job = await this.db.$transaction(async tx => {
      if (await tx.emailVerificationJob.count({ where: { status: { in: ['queued', 'running'] } } }) >= 5) {
        throw invalidBatch('Five verification batches are already waiting. Let one finish first.');
      }
      return tx.emailVerificationJob.create({ data: { id: randomUUID(), counts: JSON.stringify({ force, version: 2 }), emails: JSON.stringify(unique), total: unique.length } });
    });
    this.kick();
    return this.publicJob(job);
  }
  publicJob({ emails, ...job }) {
    const { force, version, ...counts } = JSON.parse(job.counts || '{}');
    return { ...job, counts, checks: version === 2 ? 'syntax_disposable_dns_history' : 'syntax_disposable_mx', mailboxVerified: false };
  }
  async resume() {
    await this.db.emailVerificationJob.updateMany({ where: { status: 'running' }, data: { status: 'queued' } });
    this.kick();
  }
  kick() { void this.drain().catch(() => logger.error('Email verification queue is unavailable; retained batches will resume after restart.')); }
  async drain() {
    if (this.running) return;
    this.running = true;
    try {
      for (;;) {
        const job = await this.db.emailVerificationJob.findFirst({ where: { status: 'queued' }, orderBy: { createdAt: 'asc' } });
        if (!job) break;
        const claimed = await this.db.emailVerificationJob.updateMany({ where: { id: job.id, status: 'queued' }, data: { status: 'running', error: null } });
        if (!claimed.count) continue;
        try {
          const emails = JSON.parse(job.emails), counts = { ready: 0, invalid: 0, unknown: 0 };
          const { force } = JSON.parse(job.counts);
          for (let at = 0; at < emails.length; at += 80) {
            const slice = emails.slice(at, at + 80);
            const data = await this.inspect(slice, { refresh: true, force });
            const results = slice.map(email => data.get(email));
            await this.holdInvalid(results);
            await this.db.$transaction(results.map(result => this.db.emailVerificationJobResult.upsert({
              where: { jobId_email: { jobId: job.id, email: result.email } },
              create: { jobId: job.id, email: result.email, result: JSON.stringify(result) },
              update: { result: JSON.stringify(result), checkedAt: new Date() },
            })));
            for (const result of results) counts[result.status] = (counts[result.status] || 0) + 1;
            await this.db.emailVerificationJob.update({ where: { id: job.id }, data: { checked: at + results.length, counts: JSON.stringify({ ...counts, force, version: 2 }) } });
          }
          await this.db.emailVerificationJob.update({ where: { id: job.id }, data: { status: 'completed', counts: JSON.stringify({ ...counts, version: 2 }), completedAt: new Date() } });
          void this.dispatcher.dispatch('email_verification.completed', { id: job.id, total: emails.length, counts });
        } catch {
          await this.db.emailVerificationJob.update({ where: { id: job.id }, data: { status: 'failed', error: 'Verification paused after a storage or resolver failure. Start another batch to reuse completed checks.' } });
        }
      }
    } finally {
      this.running = false;
      // A request can append a job between the last empty read and releasing
      // this worker. Check once after releasing it so that job cannot be lost.
      if (await this.db.emailVerificationJob.count({ where: { status: 'queued' } })) this.kick();
    }
  }
}
export default new EmailVerificationService();
