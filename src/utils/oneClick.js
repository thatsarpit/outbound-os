import { createHmac } from 'node:crypto';
import { revenueEnabled } from './revenueTools.js';

export function proof(lead, env) {
  const secret = env.OUTBOUNDOS_UNSUBSCRIBE_SECRET;
  if (!secret || secret.length < 32) return null;
  const identity = ['email-opt-out-v1', env.OUTBOUNDOS_WORKSPACE_ID, lead.id, lead.email.trim().toLowerCase()];
  return createHmac('sha256', secret).update(JSON.stringify(identity)).digest('hex');
}

export function isOneClickConfigured(env = process.env) {
  const origin = env.OUTBOUNDOS_UNSUBSCRIBE_ORIGIN;
  return revenueEnabled(env) && !!env.OUTBOUNDOS_UNSUBSCRIBE_SECRET &&
    env.OUTBOUNDOS_UNSUBSCRIBE_SECRET.length >= 32 && URL.canParse(origin) &&
    origin.startsWith('https://') && new URL(origin).origin === origin;
}

export function oneClickUrl(lead, env = process.env) {
  if (!isOneClickConfigured(env)) return null;
  return env.OUTBOUNDOS_UNSUBSCRIBE_ORIGIN + '/api/public/email-opt-out/' + lead.id + '/' + proof(lead, env);
}

export function oneClickHeaders(lead, fallback, env = process.env) {
  const link = oneClickUrl(lead, env);
  if (!link) return { 'List-Unsubscribe': fallback };
  return {
    'List-Unsubscribe': '<' + link + '>, ' + fallback,
    'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
  };
}
