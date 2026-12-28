import { createHmac } from 'node:crypto';
import { revenueEnabled } from './revenueTools.js';

export function proof(lead, env) {
  const secret = env.OUTBOUNDOS_UNSUBSCRIBE_SECRET;
  if (!secret || secret.length < 32) return null;
  const identity = ['email-opt-out-v1', env.OUTBOUNDOS_WORKSPACE_ID, lead.id, lead.email.trim().toLowerCase()];
  return createHmac('sha256', secret).update(JSON.stringify(identity)).digest('hex');
}

export function oneClickHeaders(lead, fallback, env = process.env) {
  const headers = { 'List-Unsubscribe': fallback };
  if (!revenueEnabled(env)) return headers;
  const origin = env.OUTBOUNDOS_UNSUBSCRIBE_ORIGIN;
  const token = proof(lead, env);
  if (!token || !URL.canParse(origin) || !origin.startsWith('https://') || new URL(origin).origin !== origin)
    return headers;
  return {
    'List-Unsubscribe': '<' + origin + '/api/public/email-opt-out/' + lead.id + '/' + token + '>, ' + fallback,
    'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
  };
}
