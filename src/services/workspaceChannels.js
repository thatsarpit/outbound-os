import prisma from '../utils/prismaClient.js';
import { credentialState } from './whatsappProviders.js';

// Each workspace process has a dedicated database. Do not use a process-wide
// preference or reuse another workspace's connection credentials.
export const CHANNEL_KEY = 'workspace.enabled_channels_v1';
const supported = ['email', 'whatsapp', 'sms', 'telegram', 'imessage'];

export function validateChannels(value) {
  if (!Array.isArray(value) || !value.length || new Set(value).size !== value.length ||
      value.some(channel => !supported.includes(channel))) {
    throw Object.assign(new Error('Choose one or more distinct workspace channels.'), { statusCode: 400 });
  }
  return value;
}

export async function channelPreference(db = prisma) {
  const row = await db.systemConfig.findUnique({ where: { key: CHANNEL_KEY } });
  if (!row) return null; // Existing installations keep their original routing.
  try { return validateChannels(JSON.parse(row.value)); }
  catch { throw new Error('Channel choices could not be read. Review Workspace settings.'); }
}

export async function isChannelEnabled(channel, db = prisma) {
  const preference = await channelPreference(db);
  return preference ? preference.includes(channel) : channel !== 'sms';
}

export async function getWorkspaceChannels(db = prisma) {
  const [saved, email, phones, telegram, imessage] = await Promise.all([
    channelPreference(db),
    db.emailAccount.count({ where: { enabled: true, status: 'verified' } }),
    db.whatsAppAccount.findMany({
      where: { enabled: true },
      select: { provider: true, cloudApiPhoneId: true, cloudApiToken: true, ycloudApiKey: true, ycloudPhoneNumber: true, ycloudWabaId: true },
    }),
    db.telegramAccount.count({ where: { enabled: true, status: 'connected' } }),
    db.iMessageAccount.count({ where: { enabled: true, status: 'online' } }),
  ]);
  const connected = [
    ...(phones.some(phone => credentialState(phone).ready) ? ['whatsapp'] : []),
    ...(email ? ['email'] : []),
    ...(telegram ? ['telegram'] : []),
    ...(imessage ? ['imessage'] : []),
  ];
  const enabled = saved ?? [...new Set([...connected, 'email', 'whatsapp'])];
  return { enabled, connected: enabled.filter(id => connected.includes(id)), configured: saved !== null };
}

export async function saveWorkspaceChannels(enabled, db = prisma) {
  const value = JSON.stringify(validateChannels(enabled));
  await db.systemConfig.upsert({ where: { key: CHANNEL_KEY }, create: { key: CHANNEL_KEY, value }, update: { value } });
  return getWorkspaceChannels(db);
}
