import { ACTIVATION_REQUIRED, isEmailActivationError } from '../utils/emailActivation.js';
import { senderPaused, senderOrder } from './senderCenter.js';
import { revenueEnabled } from '../utils/revenueTools.js';
import { outreachEmail, recipientPolicy } from './outreachEmail.js';
import { loadWarmup, warmupCapacity } from './emailWarmup.js';
import { encrypt, decrypt } from '../utils/mailPassword.js';
import { openBrevo, sealBrevo } from '../utils/brevoCredential.js';
import { isOutreachPaused, OUTREACH_PAUSED } from './outreachPause.js';
import { recordQueueScan } from './queueHealth.js';
import { createTransport } from 'nodemailer';
import { ImapFlow } from 'imapflow';
import { simpleParser } from 'mailparser';
import fetch from 'node-fetch';
import crypto from 'crypto';
import { Prisma } from '@prisma/client';
import prisma from '../utils/prismaClient.js';
import logger from '../utils/logger.js';
import activityLog, { EVENT_TYPES } from '../utils/activityLog.js';
import { chooseSystemSenderAccount, resolveSystemEmailPreference } from '../utils/systemEmailPreference.js';
import { normalizeEmailSubject } from '../utils/email-subject.js';
import { redactBrowserChatLinks } from '../utils/browserChatLinks.js';
import { resolveEmailSenderIdentity } from './emailSenderIdentity.js';
import { getWorkspaceProfile } from './workspaceProfile.js';
import { channelPreference, isChannelEnabled } from './workspaceChannels.js';
import leadStateService, { LEAD_STATUS } from '../domain/leadStateService.js';
import leadScorer from './leadScorer.js';
import { isSameZonedDay } from '../utils/workspaceTime.js';
import inboundEmailIngestion from './inboundEmailIngestion.js';
import { EMAIL_INGRESS_MAX_BYTES } from '../utils/emailIngressSignature.js';
import { usesCloudflareReceiving, emailReceivingStatus, loadEmailReceiptEvidence } from '../utils/emailReceiving.js';
import emailVerification from './emailVerification.js';
import { emailIdentity, recipientAddresses } from '../utils/emailVerification.js';
import { HUMAN_REPLY_WHERE } from '../utils/emailInbound.js';
import { EmailAttachmentError, emailAttachmentIds, resolveEmailAttachments } from './emailAttachments.js';

export const SCHEDULED_EMAIL_KEY_PREFIX = 'scheduled-email:';
export const SCHEDULED_EMAIL_SUBMITTING = 'scheduled_email_submitting';
const SCHEDULED_EMAIL_PREPARING = 'scheduled_email_preparing';
const SCHEDULED_EMAIL_STOP_STATUSES = [LEAD_STATUS.PAUSED, LEAD_STATUS.CLOSED];

// Lazily imported to avoid a circular dep with api.js (api.js imports this
// service via /api/email/* routes). Same pattern as src/services/followup.js.
try {
} catch(e) {}

/**
 * Email Service
 * Manages SMTP outbound email + IMAP inbound reply detection.
 * Supports multiple email accounts with AES-256-GCM credential encryption.
 *
 * Provider presets: Gmail, Outlook, Zoho, Resend, Amazon SES and Brevo
 */

// ── Provider Presets ──
const PROVIDER_PRESETS = {
  gmail: {
    smtpHost: 'smtp.gmail.com', smtpPort: 587, smtpSecure: false,
    imapHost: 'imap.gmail.com', imapPort: 993, imapSecure: true,
  },
  outlook: {
    smtpHost: 'smtp-mail.outlook.com', smtpPort: 587, smtpSecure: false,
    imapHost: 'outlook.office365.com', imapPort: 993, imapSecure: true,
  },
  zoho: {
    smtpHost: 'smtp.zoho.com', smtpPort: 587, smtpSecure: false,
    imapHost: 'imap.zoho.com', imapPort: 993, imapSecure: true,
  },
  ses: {
    smtpHost: 'email-smtp.us-east-1.amazonaws.com', smtpPort: 465, smtpSecure: true,
    imapHost: '', imapPort: 993, imapSecure: true,
  },
  resend: {
    smtpHost: 'smtp.resend.com', smtpPort: 465, smtpSecure: true,
    imapHost: '', imapPort: 993, imapSecure: true,
  },
  brevo: {
    smtpHost: 'api.brevo.com', smtpPort: 443, smtpSecure: true,
    imapHost: '', imapPort: 993, imapSecure: true,
  },
};

const BREVO_API_BASE = 'https://api.brevo.com/v3';
const BREVO_FREE_DAILY_LIMIT = 300;
const MARKETING_TEMPLATE_PREFIXES = ['daily-whatsapp-cta-'];

function isMarketingQueueMessage(message) {
  const variant = String(message?.templateVariant || '');
  return MARKETING_TEMPLATE_PREFIXES.some((prefix) => variant.startsWith(prefix));
}

function stableBrevoIdempotencyKey(value) {
  const bytes = crypto.createHash('sha256').update(String(value)).digest().subarray(0, 16);
  // RFC 4122-shaped deterministic UUID. Brevo requires a UUID and deduplicates
  // repeated requests carrying the same value within its idempotency window.
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytes.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function nextIstCapacityReset(now = new Date()) {
  const istOffsetMs = 5.5 * 60 * 60 * 1000;
  const ist = new Date(now.getTime() + istOffsetMs);
  const next = Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate() + 1, 0, 5, 0);
  return new Date(next - istOffsetMs);
}

async function requireEmailOutreach() {
  if (!(await isChannelEnabled('email'))) {
    throw Object.assign(new Error('Email outreach is disabled in Workspace settings.'), { statusCode: 409, reason: 'channel_disabled' });
  }
}

async function emitDashboardEvent(type, data = {}) {
  try {
    const { broadcastEvent } = await import('../api.js');
    broadcastEvent(type, data);
  } catch {
    // The API server may not be loaded in isolated service contexts.
  }
}

class EmailService {
  constructor() {
    this._transportCache = new Map(); // accountId → nodemailer transport
    this._capacityTail = Promise.resolve();
    this._inboxSyncs = new Map();
  }

  async _withCapacityLock(operation) {
    const previous = this._capacityTail;
    let release;
    this._capacityTail = new Promise((resolve) => { release = resolve; });
    await previous;
    try {
      return await operation();
    } finally {
      release();
    }
  }

  async _reserveSendCapacity(accountId, { excludeMessageId = null, automated = false } = {}) {
    return this._withCapacityLock(async () => {
      let account = await prisma.emailAccount.findUnique({ where: { id: accountId } });
      if (account?.provider === 'builtin-mail') {
        return { ok: false, reason: 'sender_paused', error: 'Built-in mail is limited to setup checks.' };
      }
      if (!account?.enabled) return { ok: false, error: 'Email account is disabled' };
      account = await this._resetAccountCounterIfNeeded(account);
      let limit = account.dailyLimit;
      if (automated) {
        try {
          if (await senderPaused(prisma, 'email', account.id)) return { ok: false, reason: 'sender_paused', error: 'Sender automation is paused.' };
          const capacity = await warmupCapacity(prisma, account);
          if (capacity.reason) return { ok: false, reason: 'email_warmup_hold', error: capacity.reason };
          limit = capacity.limit;
        } catch {
          return { ok: false, reason: 'email_warmup_hold', error: 'Could not verify sender warmup.' };
        }
      }
      if (account.sentToday >= account.dailyLimit) {
        return { ok: false, error: 'Daily email limit reached' };
      }
      if (!(await this._checkHourlyCapacity(account, { excludeMessageId, automated }))) {
        return { ok: false, error: 'Hourly email limit reached' };
      }
      if (account.provider === 'brevo' && !(await this._checkBrevoSharedCapacity(account))) {
        return { ok: false, error: 'Brevo shared daily limit reached' };
      }
      const claimed = await prisma.emailAccount.updateMany({
        where: { id: account.id, enabled: true, sentToday: { lt: limit } },
        data: { sentToday: { increment: 1 } },
      });
      if (claimed.count !== 1 && limit < account.dailyLimit) {
        return { ok: false, reason: 'email_warmup_hold', error: 'Warmup capacity changed.' };
      }
      if (claimed.count !== 1) return { ok: false, error: 'Daily email limit reached' };
      return { ok: true, account: { ...account, sentToday: account.sentToday + 1 } };
    });
  }

  async _releaseSendCapacity(accountId) {
    await this._withCapacityLock(async () => {
      await prisma.emailAccount.updateMany({
        where: { id: accountId, sentToday: { gt: 0 } },
        data: { sentToday: { decrement: 1 } },
      });
    });
  }

  // ── Account Management ──

  /**
   * Create a new email account with encrypted credentials.
   */
  async createAccount({ name, email, provider, smtpHost, smtpPort, smtpSecure, smtpUser, smtpPass,
    imapHost, imapPort, imapSecure, imapUser, imapPass, senderName, signature, dailyLimit, hourlyLimit,
    whatsappAccountId }) {

    const secondary = Boolean(process.env.OUTBOUNDOS_WORKSPACE_ID);
    if (provider === 'builtin-mail' || (provider != null && typeof provider !== 'string')) {
      throw new Error('Use built-in mail setup to connect a mailbox.');
    }
    if (secondary && provider === 'brevo') throw new Error('Use verified Brevo sender discovery');
    const preset = PROVIDER_PRESETS[provider] || {};
    const waId = whatsappAccountId != null && Number.isFinite(Number(whatsappAccountId)) && Number(whatsappAccountId) > 0
      ? Number(whatsappAccountId)
      : null;

    const account = await prisma.emailAccount.create({
      data: {
        name: name || email,
        email,
        provider: provider || 'custom',
        smtpHost: smtpHost || preset.smtpHost || '',
        smtpPort: provider === 'brevo' ? preset.smtpPort : Number(smtpPort || preset.smtpPort || 587),
        smtpSecure: smtpSecure ?? preset.smtpSecure ?? false,
        smtpUser: smtpUser || (provider === 'resend' ? 'resend' : email),
        smtpPass: encrypt(smtpPass),
        imapHost: imapHost || preset.imapHost || '',
        imapPort: Number(imapPort || preset.imapPort || 993),
        imapSecure: imapSecure ?? preset.imapSecure ?? true,
        imapUser: imapUser || smtpUser || email,
        imapPass: encrypt(imapPass || (['resend', 'ses'].includes(provider) ? '' : smtpPass)),
        senderName: senderName || '',
        signature: signature || '',
        dailyLimit: dailyLimit || (secondary ? 25 : 200),
        hourlyLimit: hourlyLimit || 30,
        whatsappAccountId: waId,
        status: 'pending',
      },
    });

    logger.info(`📧 Email account "${name || email}" created (ID: ${account.id})`);
    return this._sanitizeAccount(account);
  }

  /**
   * List all email accounts (passwords stripped).
   */
  async listAccounts() {
    const accounts = await prisma.emailAccount.findMany({ orderBy: { id: 'asc' } });
    const evidence = await loadEmailReceiptEvidence(prisma, accounts.map(account => account.id));
    return accounts.map(account => ({ ...this._sanitizeAccount(account), ...evidence.get(account.id) }));
  }

  /**
   * Get a single account by ID (passwords stripped).
   */
  async getAccount(id) {
    const account = await prisma.emailAccount.findUnique({ where: { id } });
    if (!account) return null;
    const evidence = await loadEmailReceiptEvidence(prisma, [id]);
    return { ...this._sanitizeAccount(account), ...evidence.get(id) };
  }

  /**
   * Update an email account.
   */
  async updateAccount(id, updates) {
    const data = {};
    if (updates.provider === 'builtin-mail' || (updates.provider != null && typeof updates.provider !== 'string')) {
      throw new Error('Use built-in mail setup to connect a mailbox.');
    }
    if (process.env.OUTBOUNDOS_WORKSPACE_ID && (updates.provider !== undefined || updates.smtpPass)) {
      const current = await prisma.emailAccount.findUnique({ where: { id } });
      if (current?.provider === 'brevo' && updates.smtpPass) throw new Error('Use Brevo setup to change credentials');
      if (updates.provider !== undefined && current?.provider !== updates.provider) throw new Error('Connect a new sender to change providers');
    }
    const allowed = ['name', 'email', 'provider', 'smtpHost', 'smtpPort', 'smtpSecure', 'smtpUser',
      'imapHost', 'imapPort', 'imapSecure', 'imapUser', 'senderName', 'signature',
      'dailyLimit', 'hourlyLimit', 'enabled', 'whatsappAccountId'];

    for (const key of allowed) {
      if (updates[key] !== undefined) data[key] = updates[key];
    }
    // whatsappAccountId may be explicitly set to null to unlink
    if (data.whatsappAccountId !== undefined && data.whatsappAccountId !== null) {
      const n = Number(data.whatsappAccountId);
      data.whatsappAccountId = Number.isFinite(n) && n > 0 ? n : null;
    }
    // Encrypt passwords if provided
    if (updates.smtpPass) data.smtpPass = encrypt(updates.smtpPass);
    if (updates.imapPass) data.imapPass = encrypt(updates.imapPass);

    if (Object.keys(data).length === 0) return null;
    if (Object.keys(data).some(key => key.startsWith('imap'))) {
      data.lastSyncAt = null;
      data.lastReceivingError = null;
    }

    // Invalidate transport cache on config change
    this._transportCache.delete(id);

    const account = await prisma.emailAccount.update({ where: { id }, data });
    return this._sanitizeAccount(account);
  }

  /**
   * Delete an email account.
   */
  async deleteAccount(id) {
    this._transportCache.delete(id);
    await prisma.emailAccount.delete({ where: { id } });
    logger.info(`📧 Email account ${id} deleted`);
  }

  async setSystemSenderAccount({ accountId = null, email = '' } = {}) {
    const accounts = await prisma.emailAccount.findMany({
      orderBy: [
        { sentToday: 'asc' },
        { createdAt: 'asc' },
      ],
    });

    let account = null;
    if (accountId) {
      account = accounts.find((item) => Number(item.id) === Number(accountId)) || null;
    }
    if (!account && email) {
      const normalizedEmail = String(email).trim().toLowerCase();
      account = accounts.find((item) => String(item.email || '').trim().toLowerCase() === normalizedEmail) || null;
    }

    if (!account) throw new Error('Email account not found');

    await prisma.$transaction([
      prisma.systemConfig.upsert({
        where: { key: 'email.system_account_id' },
        update: { value: String(account.id) },
        create: { key: 'email.system_account_id', value: String(account.id) },
      }),
      prisma.systemConfig.upsert({
        where: { key: 'email.system_sender_email' },
        update: { value: account.email },
        create: { key: 'email.system_sender_email', value: account.email },
      }),
      prisma.systemConfig.upsert({
        where: { key: 'reports.sender_account_id' },
        update: { value: String(account.id) },
        create: { key: 'reports.sender_account_id', value: String(account.id) },
      }),
      prisma.systemConfig.upsert({
        where: { key: 'reports.sender_email' },
        update: { value: account.email },
        create: { key: 'reports.sender_email', value: account.email },
      }),
    ]);

    logger.info(`📨 System sender account set to ${account.email} (ID: ${account.id})`);
    return this._sanitizeAccount(account);
  }

  async clearSystemSenderAccount() {
    await prisma.systemConfig.deleteMany({
      where: {
        key: {
          in: [
            'email.system_account_id',
            'email.system_sender_email',
            'reports.sender_account_id',
            'reports.sender_email',
          ],
        },
      },
    });
    logger.info('📨 Cleared preferred system sender account');
  }

  async getSystemSenderAccount() {
    return this._resolveSystemSenderAccount();
  }

  /**
   * Strip sensitive fields from account for API responses.
   */
  _sanitizeAccount(account) {
    if (!account) return null;
    const { smtpPass, imapPass, brevoCredential, ...safe } = account;
    return { ...safe, ...emailReceivingStatus(account), hasSmtpPass: !!smtpPass || account.provider === 'brevo', hasImapPass: !!imapPass };
  }

  // ── SMTP Transport ──

  /**
   * Get or create a nodemailer transport for an account.
   */
  _getTransport(account) {
    if (this._transportCache.has(account.id)) {
      return this._transportCache.get(account.id);
    }

    const transport = createTransport({
      host: account.smtpHost,
      port: account.smtpPort,
      secure: account.smtpSecure,
      auth: {
        user: account.smtpUser,
        pass: decrypt(account.smtpPass),
      },
      connectionTimeout: 10000,
      greetingTimeout: 10000,
      socketTimeout: 15000,
    });

    this._transportCache.set(account.id, transport);
    return transport;
  }

  async _brevoKey(account, db = prisma) {
    if (account.smtpPass) return decrypt(account.smtpPass);
    const record = await db.brevoCredential.findUnique({ where: { senderId: account.id } });
    return openBrevo(account.id, record?.sealedKey);
  }

  async _brevoRequest(account, path, { method = 'GET', body } = {}) {
    const apiKey = await this._brevoKey(account);
    if (!apiKey) throw new Error('Brevo API key is missing');
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 20000);
    try {
      const response = await fetch(`${BREVO_API_BASE}${path}`, {
        method,
        headers: {
          'api-key': apiKey,
          accept: 'application/json',
          ...(body ? { 'content-type': 'application/json' } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
        signal: controller.signal,
      });
      const text = await response.text();
      let data = {};
      try { data = text ? JSON.parse(text) : {}; } catch { data = { message: text }; }
      if (!response.ok) {
        const retryAfter = response.headers.get('retry-after');
        const error = new Error(data?.message || `Brevo API HTTP ${response.status}`);
        error.status = response.status;
        error.retryAfter = retryAfter ? Number(retryAfter) : null;
        throw error;
      }
      return data;
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * Make a Brevo API request for one configured sender without exposing its
   * credential to higher-level automation code.  Marketing campaigns use this
   * adapter rather than the transactional SMTP endpoint.
   */
  async brevoRequestForAccount(accountId, path, options = {}) {
    if (options.method === 'POST') await requireEmailOutreach();
    const account = await prisma.emailAccount.findUnique({ where: { id: Number(accountId) } });
    if (!account) throw new Error('Brevo email account not found');
    if (account.provider !== 'brevo') throw new Error('Selected email account is not a Brevo sender');
    if (!account.enabled) throw new Error('Brevo email account is disabled');
    // Marketing batches bypass per-message reservations. Block their writes
    // while this sender has a ramp, including a previously prepared sendNow.
    if (options.method === 'POST' && await senderPaused(prisma, 'email', account.id)) {
      throw new Error('Sender automation is paused.');
    }
    if (options.method === 'POST' && await loadWarmup(prisma, account.id)) {
      throw new Error('Brevo marketing batches are unavailable during sender warmup.');
    }
    return this._brevoRequest(account, path, options);
  }

  async _resetAccountCounterIfNeeded(account) {
    if (isSameZonedDay(account.lastResetAt || new Date(0), new Date())) return account;
    return prisma.emailAccount.update({
      where: { id: account.id },
      data: { sentToday: 0, lastResetAt: new Date() },
    });
  }

  async _checkHourlyCapacity(account, { excludeMessageId = null, automated = false } = {}) {
    const used = await prisma.message.count({
      where: {
        ...(excludeMessageId ? { id: { not: Number(excludeMessageId) } } : {}),
        channel: 'email', direction: 'outbound', emailAccountId: account.id,
        status: { in: ['sending', 'sent', 'delivered', 'read'] },
        OR: [
          { sentAt: { gte: new Date(Date.now() - 60 * 60 * 1000) } },
          ...(automated && revenueEnabled() ? [{ status: 'sending' }] : []),
        ],
      },
    });
    return used < account.hourlyLimit;
  }

  async _rememberBrevoIdentity(account, verifiedProfile, db = prisma) {
    const profile = verifiedProfile ?? await this._brevoRequest(account, '/account');
    const email = String(profile?.email || '').trim().toLowerCase();
    if (!email) throw new Error('Brevo account identity is unavailable');
    // API keys can rotate or differ between senders in the same Brevo account.
    // Bind the verified account identity to the credential that was tested.
    const value = JSON.stringify({
      identity: crypto.createHash('sha256').update(email).digest('hex'),
      credential: crypto.createHash('sha256').update(await this._brevoKey(account, db)).digest('hex'),
    });
    const key = `email.brevo.identity.${account.id}`;
    await db.systemConfig.upsert({ where: { key }, update: { value }, create: { key, value } });
  }

  async getBrevoAccountGroups(accountIds, db = prisma) {
    const accounts = await db.emailAccount.findMany({
      where: { provider: 'brevo', id: { in: accountIds.map(Number) } },
    });
    const rows = await db.systemConfig.findMany({
      where: { key: { in: accounts.map(account => `email.brevo.identity.${account.id}`) } },
    });
    const config = new Map(rows.map(row => [row.key, row.value]));
    const ids = accounts.filter(a => !a.smtpPass).map(a => a.id);
    const keys = ids.length ? await db.brevoCredential.findMany({ where: { senderId: { in: ids } } }) : [];
    const sealed = new Map(keys.map(row => [row.senderId, row.sealedKey]));
    return new Map(accounts.map(account => {
      let identity = null;
      try {
        const saved = JSON.parse(config.get(`email.brevo.identity.${account.id}`));
        const credential = crypto.createHash('sha256').update(account.smtpPass ? decrypt(account.smtpPass) : openBrevo(account.id, sealed.get(account.id))).digest('hex');
        if (saved.credential === credential && /^[a-f0-9]{64}$/.test(saved.identity)) identity = saved.identity;
      } catch { /* Unverified or changed credentials share the conservative fallback. */ }
      return [account.id, identity];
    }));
  }

  async getBrevoDailyCapacity({ readOnly = false, db = prisma } = {}) {
    const accounts = await db.emailAccount.findMany({ where: { provider: 'brevo' } });
    const reset = readOnly
      ? accounts.map(account => isSameZonedDay(account.lastResetAt || new Date(0)) ? account : { ...account, sentToday: 0 })
      : await Promise.all(accounts.map(account => this._resetAccountCounterIfNeeded(account)));
    const groups = await this.getBrevoAccountGroups(accounts.map(account => account.id), db);
    return new Map(reset.map(account => {
      const group = groups.get(account.id);
      const used = reset.filter(other => !group || !groups.get(other.id) || groups.get(other.id) === group)
        .reduce((sum, other) => sum + (other.sentToday || 0), 0);
      return [account.id, { group: group || 'unverified', remaining: Math.max(0, BREVO_FREE_DAILY_LIMIT - used) }];
    }));
  }

  async _checkBrevoSharedCapacity(account) {
    return ((await this.getBrevoDailyCapacity()).get(account.id)?.remaining || 0) > 0;
  }

  async importBrevo(rows, key, actor) {
    const profile = await this._brevoRequest({ smtpPass: key }, '/account');
    if (!profile?.email) throw new Error('Missing account identity');
    await prisma.$transaction(async tx => {
      const existing = await tx.emailAccount.findMany({ select: { email: true } });
      const used = new Set(existing.map(row => row.email.toLowerCase()));
      for (const { email, name, dailyLimit } of rows) {
        if (used.has(email)) throw new Error('Sender already exists');
        const account = await tx.emailAccount.create({ data: {
          name: name || email, email, senderName: name, provider: 'brevo',
          smtpUser: email, smtpPass: '', ...PROVIDER_PRESETS.brevo,
          dailyLimit, hourlyLimit: Math.min(30, dailyLimit), status: 'verified',
        } });
        await tx.brevoCredential.create({ data: { senderId: account.id, sealedKey: sealBrevo(account.id, key) } });
        await this._rememberBrevoIdentity(account, profile, tx);
        await tx.activityLog.create({ data: { type: 'account', message: 'Brevo sender connected',
          meta: JSON.stringify({ actor, senderId: account.id }) } });
      }
    });
  }

  async testBrevoConfig(email, apiKey) {
    const data = await this._brevoRequest({ smtpPass: apiKey }, '/senders');
    const sender = (data?.senders || []).find(item =>
      String(item.email || '').toLowerCase() === String(email).trim().toLowerCase());
    if (!sender || sender.active === false) throw new Error('Add and verify this sender in the Brevo account first');
    return { success: true };
  }

  /**
   * Test the sending provider for an account.
   */
  async testConnection(accountId) {
    const account = await prisma.emailAccount.findUnique({ where: { id: accountId } });
    if (!account) throw new Error('Email account not found');
    if (account.provider === 'builtin-mail') return { success: false, error: 'Use built-in mail setup.' };

    try {
      if (account.provider === 'brevo') {
        const data = await this._brevoRequest(account, '/senders');
        const sender = (data?.senders || []).find((item) =>
          String(item.email || '').toLowerCase() === String(account.email).toLowerCase());
        if (!sender) throw new Error(`Brevo sender ${account.email} is not configured`);
        if (sender.active === false) throw new Error(`Brevo sender ${account.email} is not active`);
        await this._rememberBrevoIdentity(account);
      } else {
        const transport = this._getTransport(account);
        await transport.verify();
      }
      await prisma.emailAccount.update({
        where: { id: accountId },
        data: { status: 'verified', lastError: null },
      });
      return { success: true };
    } catch (error) {
      await prisma.emailAccount.update({
        where: { id: accountId },
        data: { status: 'error', lastError: error.message },
      });
      this._transportCache.delete(accountId);
      return { success: false, error: error.message };
    }
  }

  // ── Send Email ──

  /**
   * Send an email to a lead.
   * @param {object} options - { leadId, accountId, subject, body, htmlBody, inReplyTo, existingMessageId }
   * @returns {{ success: boolean, messageId?: string, error?: string }}
   */
  async sendEmail({ leadId, accountId, subject, body, htmlBody, inReplyTo, existingMessageId, attachments, cc, bcc, scheduledQueue = false, automated = false, beforeSubmit }) {
    await requireEmailOutreach();
    const lead = await prisma.lead.findUnique({ where: { id: leadId } });
    if (!lead) throw new Error('Lead not found');
    if (!lead.email) throw new Error('Lead has no email address');

    let account = await prisma.emailAccount.findUnique({ where: { id: accountId } });
    if (!account) throw new Error('Email account not found');
    if (!account.enabled) throw new Error('Email account is disabled');

    const recipients = [...new Set(recipientAddresses([lead.email, cc, bcc]).map(emailIdentity).filter(Boolean))];
    if (!recipients.length || recipients.length > 1000) {
      throw Object.assign(new Error('Choose between 1 and 1,000 email recipients.'), { statusCode: 400 });
    }
    await emailVerification.assertRecipients(recipients);

    const shared = !!cc || !!bcc || recipients.length > 1;
    const policy = recipientPolicy(shared);
    const capacity = await this._reserveSendCapacity(account.id, { excludeMessageId: existingMessageId, automated });
    if (!capacity.ok) return { success: false, error: capacity.error, ...(capacity.reason && { reason: capacity.reason }) };
    account = capacity.account;

    const fromName = account.senderName || account.name || account.email;

    // Build email body with signature
    let fullHtml = htmlBody || this._textToHtml(body);
    if (account.signature) {
      fullHtml += `<br><br>${account.signature}`;
    }

    // Normalize subject — clamps length, strips spam tokens, falls back gracefully.
    // For replies (inReplyTo present) we force the "Re: " thread prefix.
    const normalizedSubject = normalizeEmailSubject(subject, {
      lead,
      isFollowup: !!inReplyTo,
      previousSubject: inReplyTo ? subject : null,
    });

    let delivery;
    try {
      const text = policy.automatic && (!body || body === htmlBody) ? this._htmlToText(fullHtml) : body;
      delivery = outreachEmail({ lead, sender: account.email, shared, policy, text, html: fullHtml });
    } catch (error) {
      await this._releaseSendCapacity(account.id).catch(() => {});
      throw error;
    }
    const mailOptions = {
      from: `"${fromName}" <${account.email}>`,
      to: lead.email,
      subject: normalizedSubject,
      ...delivery,
    };

    if (cc) mailOptions.cc = cc;
    if (bcc) mailOptions.bcc = bcc;

    // Attachments (array of { filename, path, contentType })
    if (attachments && attachments.length > 0) {
      mailOptions.attachments = attachments.map((a) => ({
        filename: a.filename,
        path: a.path,
        contentType: a.contentType,
      }));
    }

    // Threading headers
    if (inReplyTo) {
      mailOptions.headers['In-Reply-To'] = inReplyTo;
      mailOptions.headers['References'] = inReplyTo;
    }

    // Release reserved capacity if a pause arrived during local preparation.
    // Failure to read the flag also leaves capacity available for later work.
    if (automated) {
      let paused;
      try {
        paused = await isOutreachPaused();
      } catch (error) {
        await this._releaseSendCapacity(account.id).catch(() => {});
        throw error;
      }
      if (paused) {
        await this._releaseSendCapacity(account.id).catch(() => {});
        return { success: false, reason: OUTREACH_PAUSED };
      }
    }

    // Check after preparation so an opt-out received while fetching recipient
    // readiness applies to both manual and queued sales email.
    let suppressed;
    try {
      suppressed = await prisma.$queryRaw`
        SELECT id FROM Lead
        WHERE lower(trim(email)) IN (${Prisma.join(recipients)})
          AND (emailOptOut = 1 OR lower(COALESCE(emailStatus, '')) IN ('bounced', 'complained', 'suppressed', 'unsubscribed'))
        LIMIT 1
      `;
    } catch (error) {
      await this._releaseSendCapacity(account.id).catch(() => {});
      throw error;
    }
    if (suppressed.length) {
      await this._releaseSendCapacity(account.id).catch(() => {});
      if (existingMessageId) {
        await prisma.message.updateMany({
          where: { id: existingMessageId, status: 'sending' },
          data: { status: 'cancelled', providerStatusReason: 'recipient_suppressed' },
        });
        return { skipped: true, reason: 'recipient_suppressed' };
      }
      throw Object.assign(new Error('A recipient opted out or is blocked for email.'), { statusCode: 409, reason: 'recipient_suppressed' });
    }

    // Recipient checks may outlive a workspace channel change. Recheck while
    // the scheduled message is still in preparation, before submission begins.
    try {
      await requireEmailOutreach();
    } catch (error) {
      await this._releaseSendCapacity(account.id).catch(() => {});
      throw error;
    }

    if (scheduledQueue) {
      const preparing = { id: existingMessageId, status: 'sending', providerStatusReason: SCHEDULED_EMAIL_PREPARING };
      const ready = await prisma.message.updateMany({
        where: {
          ...preparing,
          lead: {
            status: { notIn: SCHEDULED_EMAIL_STOP_STATUSES },
            messages: { none: { id: { gt: existingMessageId }, ...HUMAN_REPLY_WHERE } },
          },
        },
        data: { providerStatusReason: SCHEDULED_EMAIL_SUBMITTING },
      });
      if (!ready.count) {
        await this._releaseSendCapacity(account.id).catch(() => {});
        await prisma.message.updateMany({
          where: preparing,
          data: { status: 'cancelled', providerStatusReason: 'scheduled_email_conversation_changed' },
        });
        return { skipped: true };
      }
    }

    if (automated && revenueEnabled()) {
      let held = true;
      try { held = await senderPaused(prisma, 'email', account.id); }
      finally { if (held) await this._releaseSendCapacity(account.id).catch(() => {}); }
      if (held) return { success: false, reason: 'sender_paused' };
    }

    // A sequence may have stopped while DNS and capacity checks were running.
    if (beforeSubmit) {
      let approved = false;
      try { approved = await beforeSubmit(account, lead); }
      finally {
        if (!approved) await this._releaseSendCapacity(account.id).catch(() => {});
      }
      if (!approved) return { skipped: true, reason: 'dispatch_cancelled' };
    }

    let messageId;
    try {
      if (account.provider === 'brevo') {
        if (attachments?.length) throw new Error('Brevo API attachments are not configured yet');
        const headers = {
          'X-Mailin-custom': `lead_id:${lead.id}|outboundos_message_id:${existingMessageId || ''}`,
          'Idempotency-Key': stableBrevoIdempotencyKey(`outboundos:email:${existingMessageId || `${lead.id}:${normalizedSubject}`}`),
          ...delivery.headers,
        };
        const result = await this._brevoRequest(account, '/smtp/email', {
          method: 'POST',
          body: {
            sender: { name: fromName, email: account.email },
            to: [{ name: lead.name || undefined, email: lead.email }],
            ...(cc ? { cc: String(cc).split(',').map((email) => ({ email: email.trim() })).filter((item) => item.email) } : {}),
            ...(bcc ? { bcc: String(bcc).split(',').map((email) => ({ email: email.trim() })).filter((item) => item.email) } : {}),
            replyTo: { name: fromName, email: account.email },
            subject: normalizedSubject,
            htmlContent: delivery.html,
            textContent: delivery.text || this._htmlToText(fullHtml),
            headers,
            tags: ['outboundos'],
          },
        });
        messageId = result.messageId;
      } else {
        const transport = this._getTransport(account);
        const info = await transport.sendMail(mailOptions);
        messageId = info.messageId;
      }
    } catch (error) {
      await this._releaseSendCapacity(account.id).catch(() => {});
      logger.error(`📧 Email send failed to ${lead.email}: ${error.message}`);

      const activation = isEmailActivationError(error.message);
      if (activation && existingMessageId) {
        await prisma.message.updateMany({
          where: { id: existingMessageId, leadId: lead.id, channel: 'email', status: { in: ['sending', 'queued'] } },
          data: { providerErrorCode: ACTIVATION_REQUIRED, emailAccountId: account.id },
        }).catch(() => {});
      }
      if (!existingMessageId) {
        await prisma.message.create({
          data: {
            leadId: lead.id,
            direction: 'outbound',
            channel: 'email',
            content: redactBrowserChatLinks(body || ''),
            waAccount: 0,
            emailAccountId: account.id,
            status: 'failed',
            ...(activation ? { providerErrorCode: ACTIVATION_REQUIRED } : {}),
            emailSubject: normalizedSubject,
          },
        });
      }

      activityLog.add(EVENT_TYPES.MESSAGE_FAILED, `Email failed to ${lead.name}: ${error.message}`, {
        leadId: lead.id, channel: 'email',
      });

      return {
        success: false,
        error: error.message,
        ...(activation ? { errorCode: ACTIVATION_REQUIRED } : {}),
        providerStatus: error.status || null,
        retryAfter: error.retryAfter || null,
      };
    }

    // From this point onward the provider has accepted the message. Local
    // bookkeeping must never turn that accepted external side effect into a
    // retry, otherwise the recipient can receive a duplicate email.
    const acceptedAt = new Date();
    const messageData = {
      leadId: lead.id,
      direction: 'outbound',
      channel: 'email',
      content: redactBrowserChatLinks(body || this._htmlToText(fullHtml)),
      waAccount: 0,
      emailAccountId: account.id,
      status: 'sent',
      sentAt: acceptedAt,
      emailSubject: normalizedSubject,
      emailHtmlBody: redactBrowserChatLinks(fullHtml),
      emailMessageId: messageId,
      emailRecipient: String(lead.email).trim().toLowerCase(),
      emailInReplyTo: inReplyTo || null,
      emailCc: cc || null,
      emailBcc: bcc || null,
      providerStatusReason: 'provider_accepted',
      providerDeliveryStatus: account.provider === 'brevo' ? 'sent' : null,
      providerDeliveryAt: null,
    };

    let msg = null;
    try {
      msg = existingMessageId
        ? await prisma.message.update({ where: { id: existingMessageId }, data: messageData })
        : await prisma.message.create({ data: messageData });

      await Promise.all([
        prisma.emailAccount.update({
          where: { id: account.id },
          data: { lastError: null },
        }),
        prisma.lead.updateMany({
          where: { id: lead.id, ...(beforeSubmit && { emailStatus: lead.emailStatus, emailOptOut: false, email: lead.email }) },
          data: {
            lastEmailAt: acceptedAt,
            emailStatus: 'sent',
            assignedEmailAccountId: account.id,
            lastMessageAt: acceptedAt,
          },
        }),
      ]);
    } catch (persistenceError) {
      logger.error(`📧 Provider accepted email ${messageId}, but local bookkeeping needs repair: ${persistenceError.message}`);
      if (existingMessageId) {
        await prisma.message.updateMany({
          where: { id: existingMessageId, status: 'sending' },
          data: {
            status: 'sent',
            sentAt: acceptedAt,
            emailMessageId: messageId,
            emailRecipient: String(lead.email).trim().toLowerCase(),
            providerStatusReason: 'provider_accepted_persistence_repair_needed',
            providerDeliveryStatus: account.provider === 'brevo' ? 'sent' : null,
            providerDeliveryAt: null,
          },
        }).catch(() => {});
      }
      return { success: true, messageId, message: msg, persistenceWarning: persistenceError.message };
    }

    activityLog.add(EVENT_TYPES.MESSAGE_SENT, `Email sent to ${lead.name} (${lead.email})`, {
      leadId: lead.id, emailAccountId: account.id, channel: 'email',
    });
    logger.info(`📧 Email sent to ${lead.email} via ${account.email} [${messageId}]`);
    return { success: true, messageId, message: msg };
  }

  /**
   * Send a non-lead system email, such as an executive report.
   * Uses the same sender accounts and daily limits as campaign email.
   */
  async sendSystemEmail({ to, subject, textBody, htmlBody, accountId = null, tag = 'system' }) {
    if (!to) throw new Error('Recipient email is required');
    if (!subject) throw new Error('Email subject is required');

    let account = await this._resolveSystemSenderAccount({ accountId });

    if (!account) throw new Error('No email account available for system delivery');
    if (!account.enabled) throw new Error('Selected email account is disabled');
    let capacity = await this._reserveSendCapacity(account.id);
    if (!capacity.ok && !accountId) {
      account = await this._resolveSystemSenderAccount({ excludeAccountIds: [account.id] });
      if (account) capacity = await this._reserveSendCapacity(account.id);
    }
    if (!account) throw new Error('No email account available for system delivery');
    if (!account.enabled) throw new Error('Selected email account is disabled');
    if (!capacity.ok) throw new Error(capacity.error || 'Selected email account has no send capacity');
    account = capacity.account;

    const fromName = account.senderName || account.name || account.email;
    let fullHtml = htmlBody || this._textToHtml(textBody || '');
    if (account.signature) {
      fullHtml += `<br><br>${account.signature}`;
    }

    const mailOptions = {
      from: `"${fromName}" <${account.email}>`,
      to,
      subject,
      text: textBody || this._htmlToText(fullHtml),
      html: fullHtml,
      headers: {
        'X-OutboundOS-Tag': tag,
      },
    };

    let messageId;
    try {
      if (account.provider === 'brevo') {
        const result = await this._brevoRequest(account, '/smtp/email', {
          method: 'POST',
          body: {
            sender: { name: fromName, email: account.email },
            to: [{ email: String(to).trim() }],
            replyTo: { name: fromName, email: account.email },
            subject,
            htmlContent: fullHtml,
            textContent: textBody || this._htmlToText(fullHtml),
            headers: {
              'X-OutboundOS-Tag': tag,
              'Idempotency-Key': stableBrevoIdempotencyKey(`outboundos:system:${tag}:${to}:${subject}`),
            },
            tags: [String(tag || 'system').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 50)],
          },
        });
        messageId = result.messageId;
      } else {
        const transport = this._getTransport(account);
        const info = await transport.sendMail(mailOptions);
        messageId = info.messageId;
      }
    } catch (error) {
      await this._releaseSendCapacity(account.id).catch(() => {});
      if (tag === 'workspace-test') throw new Error('Provider could not confirm the test');
      await prisma.emailAccount.update({
        where: { id: account.id },
        data: { lastError: error.message, status: 'error' },
      }).catch(() => {});
      this._transportCache.delete(account.id);
      logger.error(`📨 System email send failed to ${to}: ${error.message}`);
      throw error;
    }

    try {
      await prisma.emailAccount.update({
        where: { id: account.id },
        data: { lastError: null },
      });
    } catch (persistenceError) {
      // The provider already accepted this email. Surface a warning but do not
      // throw into a caller that may retry and deliver a duplicate.
      logger.error(`📨 Provider accepted system email ${messageId}, but its counter needs repair: ${persistenceError.message}`);
    }

    if (tag === 'workspace-test') return { success: true, accountId: account.id };
    activityLog.add(EVENT_TYPES.EMAIL_SENT, `System email sent to ${to}`, {
      channel: 'email',
      emailAccountId: account.id,
      recipient: to,
      tag,
    });

    logger.info(`📨 System email sent to ${to} via ${account.email} [${messageId}]`);
    return { success: true, messageId, accountId: account.id };
  }

  // ── IMAP Reply Polling ──

  _createImapClient(account) {
    if (['resend', 'ses'].includes(account.provider) && !account.imapPass) {
      throw new Error('Connect a separate reply mailbox for this sender.');
    }
    const client = new ImapFlow({
      host: account.imapHost,
      port: account.imapPort,
      secure: account.imapSecure,
      auth: { user: account.imapUser || account.smtpUser, pass: decrypt(account.imapPass || (process.env.OUTBOUNDOS_WORKSPACE_ID && account.provider === 'brevo' ? '' : account.smtpPass)) },
      logger: false,
      connectionTimeout: 15_000,
      socketTimeout: 60_000,
      greetingTimeout: 15_000,
    });
    client.on('error', () => {});
    return client;
  }

  async connectGmailInbox(accountIds, user, password) {
    const accounts = await prisma.emailAccount.findMany({ where: { id: { in: accountIds } } });
    if (accounts.length !== accountIds.length) throw new Error('Email account not found');
    const encrypted = encrypt(password);
    const client = this._createImapClient({ imapHost: 'imap.gmail.com', imapPort: 993,
      imapSecure: true, imapUser: user, imapPass: encrypted });
    try {
      await client.connect();
      const lock = await client.getMailboxLock('INBOX', { readOnly: true });
      lock.release();
    } finally {
      await client.logout().catch(() => {});
    }
    // Validate first, then save every selected sender atomically. Brevo sending
    // credentials and provider settings are independent of the shared inbox.
    await prisma.$transaction(accounts.map(account => prisma.emailAccount.update({
      where: { id: account.id },
      data: { imapHost: 'imap.gmail.com', imapPort: 993, imapSecure: true,
        imapUser: user, imapPass: encrypted, lastSyncAt: null, lastReceivingError: null },
    })));
    return { success: true, accounts: await this.listAccounts() };
  }

  async syncInbox(id) {
    const account = await prisma.emailAccount.findUnique({ where: { id } });
    if (!account) throw new Error('Email account not found');
    if (usesCloudflareReceiving(account)) throw new Error('This address receives directly through Cloudflare; IMAP sync is not used.');
    if (!account.enabled || !account.imapHost) throw new Error('Connect an enabled inbox first');
    try {
      const replies = await this._syncRepliesForAccount(account);
      return { success: true, replies, account: await this.getAccount(id) };
    } catch (error) {
      await prisma.emailAccount.update({ where: { id }, data: { lastReceivingError: 'Inbox sync failed. Check the mailbox credentials and try again.' } });
      throw error;
    }
  }

  async _syncRepliesForAccount(account) {
    if (usesCloudflareReceiving(account)) return 0;
    const key = `${account.imapHost}:${account.imapPort}:${account.imapUser || account.smtpUser}`.toLowerCase();
    const previous = this._inboxSyncs.get(key) || Promise.resolve();
    const operation = previous.catch(() => {}).then(async () => {
      const current = await prisma.emailAccount.findUnique({ where: { id: account.id } });
      return this._readRepliesForAccount(current);
    });
    this._inboxSyncs.set(key, operation);
    try { return await operation; }
    finally { if (this._inboxSyncs.get(key) === operation) this._inboxSyncs.delete(key); }
  }

  /**
   * Poll all enabled email accounts for new replies.
   * Called on a cron schedule (every 5 minutes).
   */
  async syncAllReplies() {
    const accounts = await prisma.emailAccount.findMany({
      where: { enabled: true, imapHost: { not: '' } },
    });

    let totalNew = 0;
    for (const account of accounts) {
      if (usesCloudflareReceiving(account)) continue;
      try {
        const count = await this._syncRepliesForAccount(account);
        totalNew += count;
      } catch (error) {
        // Detect the specific case where the stored credential can no longer be
        // decrypted — this happens when JWT_SECRET / LEAD_SYNC_ENCRYPTION_KEY
        // rotated after the password was saved. The raw Node crypto string
        // ("Unsupported state or unable to authenticate data") is meaningless to
        // an operator, so translate it into an actionable status and stop the
        // noisy every-5-minute error log + dashboard toast spam.
        const isDecryptFailure =
          /unable to authenticate data|Unsupported state|bad decrypt|Malformed encrypted value/i.test(error.message);

        if (isDecryptFailure) {
          const actionable = 'Saved password can no longer be decrypted (encryption key changed) — re-enter it in Settings → Email';
          await prisma.emailAccount.update({
            where: { id: account.id },
            data: { lastReceivingError: actionable },
          }).catch(() => {});
          // Log once at warn (not error) and skip the repeated dashboard event —
          // this state won't change until the operator re-enters the password.
          logger.warn(`📧 ${account.email}: ${actionable}`);
          continue;
        }

        logger.error(`📧 IMAP sync failed for ${account.email}: ${error.message}`);
        activityLog.add(EVENT_TYPES.EMAIL_SYNC_FAILED, `Mailbox sync failed for ${account.email}`, {
          accountId: account.id,
          channel: 'email',
          error: error.message,
        });
        await emitDashboardEvent('email_sync_failed', {
          accountId: account.id,
          channel: 'email',
          error: error.message,
        });
        await prisma.emailAccount.update({
          where: { id: account.id },
          data: { lastReceivingError: `IMAP: ${error.message}` },
        }).catch(() => {});
      }
    }

    if (totalNew > 0) {
      logger.info(`📧 IMAP sync complete: ${totalNew} new reply(s) across ${accounts.length} account(s)`);
    }
  }

  /**
   * Sync replies for a single email account via IMAP.
   */
  async _readRepliesForAccount(account) {
    const client = this._createImapClient(account);

    // CRITICAL: ImapFlow extends EventEmitter and emits 'error' on socket
    // failures (ETIMEOUT, ECONNRESET, etc). An unhandled 'error' event crashes
    // the Node process. Attach a listener so the socket failure is logged and
    // swallowed — the surrounding try/catch handles the cleanup path.
    client.on('error', (err) => {
      logger.warn(`📧 IMAP socket error on ${account.email}: ${err?.message || err}`);
    });
    client.on('close', () => {
      // No-op listener prevents 'close' events from bubbling unexpectedly.
    });

    let newReplies = 0;
    let failedMessages = 0;

    try {
      await client.connect();

      const lock = await client.getMailboxLock('INBOX', { readOnly: true });
      try {
        // Fetch emails since last sync (or last 24 hours)
        const since = account.lastSyncAt
          ? new Date(account.lastSyncAt.getTime() - 5 * 60 * 1000) // 5min overlap for safety
          : new Date(Date.now() - 24 * 60 * 60 * 1000);

        const uids = await client.search({ since }, { uid: true });
        if (!Array.isArray(uids)) throw new Error('Inbox search failed; sync will retry');
        for (let offset = 0; offset < uids.length; offset += 100) {
          // Finish each FETCH before downloading bodies: ImapFlow queues other
          // commands until a streaming FETCH finishes, so nesting can deadlock.
          const messages = await client.fetchAll(uids.slice(offset, offset + 100).join(','),
            { envelope: true, internalDate: true, headers: ['in-reply-to', 'references', 'message-id', 'from', 'to', 'subject', 'content-type', 'auto-submitted', 'x-autoreply', 'x-autorespond', 'x-auto-reply'] },
            { uid: true });
        for (const msg of messages) {
          try {
            const headers = await simpleParser(msg.headers || Buffer.alloc(0));
            const inReplyTo = headers.inReplyTo || '';
            const from = msg.envelope?.from?.[0]?.address || '';
            const subject = msg.envelope?.subject || '';
            const messageId = headers.messageId || msg.envelope?.messageId || '';
            const inboundKey = `imap-inbound:${crypto.createHash('sha256').update(JSON.stringify([
              account.imapHost.toLowerCase(), account.imapPort, (account.imapUser || account.smtpUser).toLowerCase(),
              String(client.mailbox?.uidValidity || ''), msg.uid,
              // The original date/header fingerprint also protects the fallback
              // when a server omits UIDVALIDITY in an incomplete mailbox state.
              msg.internalDate || msg.envelope?.date || null, String(msg.headers || ''),
            ])).digest('hex')}`;

            const receipt = await prisma.inboundEmailReceipt.findUnique({ where: { dedupeKey: inboundKey }, select: { state: true, messageId: true } });
            if (receipt && !['pending', 'partial'].includes(receipt.state)) {
              const linked = receipt.messageId ? await prisma.message.findUnique({ where: { id: receipt.messageId }, select: { status: true } }) : null;
              if (linked?.status !== 'partial') continue;
            }

            // Persist every receipt, including unknown senders, through the
            // same pipeline as the optional Cloudflare receiver. Transport
            // failure is distinct from a valid empty or attachment-only MIME.
            let rawMime = msg.headers?.length ? Buffer.from(msg.headers) : Buffer.from(`Subject: ${subject}\r\n`);
            let parsed = headers;
            let complete = false;
            try {
              const download = await client.download(msg.uid, undefined, { uid: true });
              if (!download?.content) throw new Error('The IMAP server returned no MIME stream');
              const chunks = [];
              let size = 0;
              for await (const chunk of download.content) {
                const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
                size += bytes.length;
                if (size > EMAIL_INGRESS_MAX_BYTES) throw new Error('Email exceeds the inbound MIME size limit');
                chunks.push(bytes);
              }
              const downloaded = Buffer.concat(chunks);
              if (!downloaded.length) throw new Error('The IMAP server returned an empty MIME stream');
              parsed = await simpleParser(downloaded, { skipTextToHtml: true });
              // Some servers omit selected envelope fields from downloaded
              // MIME. Keep header classifications and stable thread IDs.
              parsed.headers = new Map([...headers.headers, ...parsed.headers]);
              rawMime = downloaded;
              complete = true;
            } catch (error) {
              failedMessages++;
              logger.warn(`Could not download email body for message ${messageId || msg.uid}: ${error.message}`);
            }
            parsed.from ||= { value: [{ address: from }] };
            parsed.subject ||= subject;
            parsed.messageId ||= messageId;
            parsed.inReplyTo ||= inReplyTo;
            parsed.references ||= headers.references;
            const rawEventAt = msg.internalDate || msg.envelope?.date || parsed.date;
            const parsedEventAt = rawEventAt ? new Date(rawEventAt) : null;
            const eventAt = parsedEventAt && Number.isFinite(parsedEventAt.getTime()) ? parsedEventAt : new Date();
            const saved = await inboundEmailIngestion.ingest({
              provider: 'imap', dedupeKey: inboundKey, accountId: account.id,
              rawMime, parsed, complete, receivedAt: eventAt, envelopeFrom: from,
              envelopeTo: (msg.envelope?.to || []).map(address => address.address).filter(Boolean),
              subject,
            });
            if (saved.humanReply) {
              newReplies++;
              logger.info(`📧 New email reply matched to Lead ${saved.leadId}`);
            }

          } catch (msgErr) {
            failedMessages++;
            logger.warn('An IMAP receipt was not processed; inbox sync will retry.');
          }
        }
        }
      } finally {
        lock.release();
      }

      if (failedMessages) throw new Error(`${failedMessages} inbox message(s) could not be processed; sync will retry`);
      // Update last sync timestamp
      await prisma.emailAccount.update({
        where: { id: account.id },
        data: { lastSyncAt: new Date(), lastReceivingError: null },
      });

    } finally {
      await client.logout().catch(() => {});
    }

    return newReplies;
  }

  // ── Automated Email Queueing ──

  /**
   * Queue an email message for a lead (used by followup engine).
   *
   * Subject is normalized here so we never persist a 200-char unparsed
   * "SUBJECT: ..." line into the DB. If `inReplyTo` is set we treat this as
   * a follow-up and force the "Re: " thread prefix.
   *
   * @returns {object} Created message record
   */
  async queueEmail({ leadId, accountId, subject, body, htmlBody, scheduledAt, inReplyTo, campaignId, templateVariant, automationKey }) {
    await requireEmailOutreach();
    // Fetch lead minimally for the subject fallback path (product / country).
    const leadForSubject = await prisma.lead.findUnique({
      where: { id: leadId },
      select: { product: true, country: true, name: true },
    });
    const normalizedSubject = normalizeEmailSubject(subject, {
      lead: leadForSubject || {},
      isFollowup: !!inReplyTo,
      previousSubject: inReplyTo ? subject : null,
    });

    const data = {
        leadId,
        direction: 'outbound',
        channel: 'email',
        content: body || '',
        waAccount: 0,
        emailAccountId: accountId,
        status: 'queued',
        scheduledAt: scheduledAt || new Date(),
        emailSubject: normalizedSubject,
        emailHtmlBody: htmlBody || null,
        emailInReplyTo: inReplyTo || null,
        campaignId: campaignId || null,
        templateVariant: templateVariant || null,
        automationKey: automationKey || null,
    };

    if (automationKey) {
      // The unique index is the compound (tenantId, automationKey), so an
      // upsert keyed on automationKey alone is rejected by Prisma rather than
      // matching nothing — which threw out of the fresh-lead queue and left
      // the lead with no outreach on any channel. findFirst then create keeps
      // the idempotency this was written for without needing the compound
      // key, which cannot be relied on while tenantId is still nullable.
      const existing = await prisma.message.findFirst({ where: { automationKey } });
      if (existing) return existing;
      try {
        return await prisma.message.create({ data });
      } catch (error) {
        // Lost a race with a concurrent queue for the same key.
        if (error?.code === 'P2002') {
          const row = await prisma.message.findFirst({ where: { automationKey } });
          if (row) return row;
        }
        throw error;
      }
    }
    return prisma.message.create({ data });
  }

  /**
   * Process queued email messages (called by cron).
   * Similar to WhatsApp queue processing but for email channel.
   */
  async processEmailQueue({ messageIds = null } = {}) {
    if (!(await isChannelEnabled('email'))) return;
    const pending = await prisma.message.findMany({
      where: {
        ...(Array.isArray(messageIds) ? { id: { in: messageIds } } : {}),
        status: 'queued',
        channel: 'email',
        direction: 'outbound',
        scheduledAt: { lte: new Date() },
      },
      include: { lead: true },
      orderBy: { scheduledAt: 'asc' },
      take: Array.isArray(messageIds) ? Math.max(1, messageIds.length) : 20,
    });

    if (!Array.isArray(messageIds)) await recordQueueScan('email');
    if (pending.length === 0 || await isOutreachPaused()) return;
    logger.info(`📧 Processing ${pending.length} queued email(s)...`);

    for (const msg of pending) {
      if (await isOutreachPaused() || !(await isChannelEnabled('email'))) break;
      const isScheduledEmail = msg.manualSendKey?.startsWith(SCHEDULED_EMAIL_KEY_PREFIX);
      try {
        // Atomic claim
        const claimed = await prisma.message.updateMany({
          where: { id: msg.id, status: 'queued', updatedAt: msg.updatedAt, scheduledAt: msg.scheduledAt },
          data: {
            status: 'sending',
            ...(isScheduledEmail ? { providerStatusReason: SCHEDULED_EMAIL_PREPARING } : {}),
          },
        });
        if (claimed.count === 0) continue;

        // An accepted marketing campaign is owned by Brevo. Legacy/manual
        // requeues must never turn its delivery failure into an SMTP send.
        if (msg.providerCampaignId || String(msg.providerMessageId || '').startsWith('brevo-campaign:')) {
          await prisma.message.update({
            where: { id: msg.id },
            data: { status: 'permanently_failed', providerStatusReason: 'marketing_campaign_requires_review' },
          });
          continue;
        }

        // A manually scheduled reply can follow an existing conversation.
        // It still stops on pause, close, suppression or a newer human reply.
        const liveLead = await prisma.lead.findUnique({ where: { id: msg.leadId } });
        const leadBlocked = liveLead && (isScheduledEmail
          ? SCHEDULED_EMAIL_STOP_STATUSES.includes(liveLead.status.trim().toLowerCase())
          : leadStateService.shouldBlockAutomation(liveLead.status, { channel: 'email' }));
        if (!liveLead || leadBlocked) {
          logger.info(`⏭️ Email ${msg.id} cancelled — lead ${msg.leadId} is ${liveLead?.status || 'missing'}`);
          await prisma.message.updateMany({
            where: { id: msg.id, status: 'sending' },
            data: {
              status: 'cancelled',
              ...(isScheduledEmail ? { providerStatusReason: 'scheduled_email_conversation_changed' } : {}),
            },
          });
          continue;
        }

        if (!liveLead.email) {
          await prisma.message.update({
            where: { id: msg.id },
            data: { status: 'permanently_failed', providerStatusReason: 'recipient_email_missing' },
          });
          continue;
        }

        // Suppression belongs to the normalized recipient, not just one Lead
        // row. Imports often create duplicate lead records sharing an address;
        // an opt-out or bounce on any one of them must stop every later send.
        const normalizedRecipient = String(liveLead.email).trim().toLowerCase();
        const suppressedRows = await prisma.$queryRaw`
          SELECT id FROM Lead
          WHERE lower(trim(email)) = ${normalizedRecipient}
            AND (
              emailOptOut = 1 OR
              lower(COALESCE(emailStatus, '')) IN ('bounced', 'complained', 'suppressed', 'unsubscribed')
            )
          LIMIT 1
        `;
        if (suppressedRows.length > 0) {
          await prisma.message.update({
            where: { id: msg.id },
            data: { status: 'cancelled', providerStatusReason: 'recipient_suppressed' },
          });
          continue;
        }

        // Daily prospecting is a marketing purpose. Consent is rechecked at
        // the last possible moment so a same-day revocation cannot be ignored
        // just because the row was selected during the morning batch.
        if (isMarketingQueueMessage(msg) && !liveLead.emailMarketingConsent) {
          await prisma.message.update({
            where: { id: msg.id },
            data: { status: 'cancelled', providerStatusReason: 'marketing_consent_missing' },
          });
          continue;
        }

        const accountId = msg.emailAccountId || await this._getNextEmailAccount({ poolId: liveLead.poolId });
        if (!accountId) {
          await prisma.message.update({
            where: { id: msg.id },
            data: { status: 'queued' }, // re-queue, no accounts available
          });
          continue;
        }

        const selectedAccount = await prisma.emailAccount.findUnique({ where: { id: accountId } });
        if (!selectedAccount?.enabled || selectedAccount.status !== 'verified') {
          await prisma.message.update({
            where: { id: msg.id },
            data: {
              status: 'queued',
              scheduledAt: new Date(Date.now() + 6 * 60 * 60 * 1000),
              providerStatusReason: 'waiting_for_verified_email_sender',
            },
          });
          continue;
        }

        let attachments;
        if (msg.emailAttachmentIds !== null) {
          try {
            attachments = await resolveEmailAttachments(emailAttachmentIds(JSON.parse(msg.emailAttachmentIds)));
            if (selectedAccount.provider === 'brevo' && attachments.length) {
              throw new EmailAttachmentError('This Brevo sender cannot send attachments.', 400, 'email_attachments_unsupported');
            }
          } catch (error) {
            if (!(error instanceof EmailAttachmentError || error instanceof SyntaxError)) throw error;
            await prisma.message.update({
              where: { id: msg.id },
              data: {
                status: 'permanently_failed',
                providerStatusReason: error.reason || 'invalid_email_attachments',
              },
            });
            continue;
          }
        }

        const result = await this.sendEmail({
          leadId: msg.leadId,
          accountId,
          subject: msg.emailSubject || `Re: ${liveLead.product || 'Your inquiry'}`,
          body: msg.content,
          htmlBody: msg.emailHtmlBody || undefined,
          inReplyTo: msg.emailInReplyTo,
          existingMessageId: msg.id,
          scheduledQueue: isScheduledEmail,
          automated: true,
          attachments,
          cc: msg.emailCc || undefined,
          bcc: msg.emailBcc || undefined,
        });

        if (['email_warmup_hold', 'sender_paused'].includes(result.reason)) {
          await prisma.message.updateMany({
            where: { id: msg.id, status: 'sending' },
            data: { status: 'queued', scheduledAt: new Date(Date.now() + 15 * 60_000), providerStatusReason: result.reason },
          });
          continue;
        }
        if (result.reason === OUTREACH_PAUSED) {
          await prisma.message.updateMany({
            where: { id: msg.id, status: 'sending' },
            data: { status: 'queued', providerStatusReason: OUTREACH_PAUSED },
          });
          break;
        }
        if (result.success || result.skipped) {
          continue;
        } else {
          if (/daily email limit reached|brevo shared daily limit reached/i.test(result.error || '')) {
            await prisma.message.update({
              where: { id: msg.id },
              data: {
                status: 'queued',
                scheduledAt: nextIstCapacityReset(),
                providerStatusReason: 'waiting_for_daily_email_capacity',
              },
            });
            logger.info(`📧 Email ${msg.id} held until the next IST daily-limit reset`);
            continue;
          }
          if (/hourly email limit reached/i.test(result.error || '')) {
            await prisma.message.update({
              where: { id: msg.id },
              data: {
                status: 'queued',
                scheduledAt: new Date(Date.now() + 60 * 60 * 1000),
                providerStatusReason: 'waiting_for_hourly_email_capacity',
              },
            });
            logger.info(`📧 Email ${msg.id} held for the next hourly sender window`);
            continue;
          }
          if ([401, 403, 429].includes(Number(result.providerStatus))) {
            const retryDelayMs = Number(result.retryAfter) > 0
              ? Number(result.retryAfter) * 1000
              : (Number(result.providerStatus) === 429 ? 60 : 360) * 60 * 1000;
            await prisma.message.update({
              where: { id: msg.id },
              data: {
                status: 'queued',
                scheduledAt: new Date(Date.now() + retryDelayMs),
                providerStatusReason: `email_provider_${result.providerStatus}_hold`,
              },
            });
            if ([401, 403].includes(Number(result.providerStatus))) {
              await prisma.emailAccount.update({
                where: { id: accountId },
                data: { status: 'error', lastError: result.error || 'Provider authorization failed' },
              }).catch(() => {});
            }
            continue;
          }
          const retryCount = (msg.retryCount || 0) + 1;
          await prisma.message.update({
            where: { id: msg.id },
            data: {
              status: retryCount >= msg.maxRetries ? 'permanently_failed' : 'queued',
              retryCount,
              providerStatusReason: String(result.error || 'email_send_failed').slice(0, 500),
            },
          });
        }
      } catch (error) {
        if (error.reason === 'channel_disabled') {
          await prisma.message.updateMany({
            where: { id: msg.id, status: 'sending' },
            data: { status: 'queued', providerStatusReason: error.reason },
          });
          break;
        }
        logger.error(`Email queue processing error for msg ${msg.id}: ${error.message}`);
        const where = { id: msg.id, status: 'sending' };
        if (isScheduledEmail) {
          await prisma.message.updateMany({
            where: { ...where, providerStatusReason: SCHEDULED_EMAIL_SUBMITTING },
            data: { status: 'unconfirmed', providerStatusReason: 'confirmation_unknown' },
          }).catch(() => {});
          where.providerStatusReason = SCHEDULED_EMAIL_PREPARING;
        }
        await prisma.message.updateMany({
          where,
          data: { status: 'queued', retryCount: (msg.retryCount || 0) + 1 },
        }).catch(() => {});
      }
    }
  }

  async getPersonaProfileForEmail(emailAccountId, lead, { automated = false } = {}) {
    return resolveEmailSenderIdentity({
      db: prisma, emailAccountId, lead, automated,
      channels: await channelPreference(),
      workspace: getWorkspaceProfile(),
    });
  }

  /**
   * Get next available email account (round-robin, respects limits).
   */
  async _getNextEmailAccount({ poolId } = {}) {
    let accountFilter = { enabled: true, status: 'verified' };
    if (poolId) {
      const poolLinks = await prisma.leadPoolEmail.findMany({
        where: { poolId },
        select: { emailAccountId: true },
      });
      if (poolLinks.length > 0) {
        accountFilter.id = { in: poolLinks.map(l => l.emailAccountId) };
      }
    }
    const accounts = await prisma.emailAccount.findMany({
      where: accountFilter,
      orderBy: { sentToday: 'asc' }, // least-used first
    });

    if (revenueEnabled()) {
      const order = await senderOrder(prisma, 'email');
      const now = new Date();
      const used = account => isSameZonedDay(account.lastResetAt, now) ? account.sentToday : 0;
      const rank = account => order.includes(account.id) ? order.indexOf(account.id) : order.length;
      accounts.sort((a, b) => used(a) - used(b) || rank(a) - rank(b) || a.id - b.id);
      const shared = accounts.some(a => a.provider === 'brevo') ? await this.getBrevoDailyCapacity({ readOnly: true }) : null;
      for (const account of accounts) {
        if (await senderPaused(prisma, 'email', account.id)) continue;
        const capacity = await warmupCapacity(prisma, account, now);
        if (capacity.reason || used(account) >= capacity.limit || !await this._checkHourlyCapacity(account)) continue;
        if (account.provider === 'brevo' && !shared?.get(account.id)?.remaining) continue;
        return account.id;
      }
      return null;
    }
    for (const acct of accounts) {
      if (acct.sentToday < acct.dailyLimit) return acct.id;
    }
    return null;
  }

  /**
   * Reset daily email counters (called at midnight).
   */
  async resetDailyCounters() {
    await prisma.emailAccount.updateMany({
      data: { sentToday: 0, lastResetAt: new Date() },
    });
    logger.info('📧 Email daily counters reset');
  }

  // ── Helpers ──

  _textToHtml(text) {
    if (!text) return '';
    return text
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/\n/g, '<br>');
  }

  _htmlToText(html) {
    if (!html) return '';
    return html
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<[^>]+>/g, '')
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .trim();
  }

  /**
   * Get provider presets for the dashboard.
   */
  getProviderPresets() {
    return PROVIDER_PRESETS;
  }

  async _getSystemSenderPreference() {
    const rows = await prisma.systemConfig.findMany({
      where: {
        key: {
          in: [
            'email.system_account_id',
            'email.system_sender_email',
            'reports.sender_account_id',
            'reports.sender_email',
          ],
        },
      },
    });

    return resolveSystemEmailPreference({
      env: process.env,
      configMap: Object.fromEntries(rows.map((row) => [row.key, row.value])),
    });
  }

  async _resolveSystemSenderAccount({ accountId = null, excludeAccountIds = [] } = {}) {
    if (accountId) {
      const account = await prisma.emailAccount.findUnique({ where: { id: accountId } });
      return account?.provider === 'builtin-mail' ? null : account;
    }

    const preference = await this._getSystemSenderPreference();
    const excluded = new Set(excludeAccountIds.map((id) => Number(id)));
    const enabledAccounts = (await prisma.emailAccount.findMany({
      where: { enabled: true },
      orderBy: [
        { sentToday: 'asc' },
        { createdAt: 'asc' },
      ],
    })).filter((account) => account.provider !== 'builtin-mail' && !excluded.has(Number(account.id)));

    const verifiedAccounts = enabledAccounts.filter((account) => account.status === 'verified');

    return chooseSystemSenderAccount(verifiedAccounts, preference)
      || chooseSystemSenderAccount(enabledAccounts, preference)
      || null;
  }

  /**
   * Send a transactional email (invitation, password reset, etc.) directly to an
   * arbitrary address without needing a Lead record.  Uses the first enabled email
   * account found.  Returns { ok: true } or throws.
   */
  async sendTransactionalEmail({ to, subject, html, text }) {
    const result = await this.sendSystemEmail({
      to,
      subject,
      textBody: text || subject,
      htmlBody: html,
      tag: 'transactional',
    });
    return { ok: true, messageId: result.messageId, accountId: result.accountId };
  }
}

const emailService = new EmailService();
export default emailService;
