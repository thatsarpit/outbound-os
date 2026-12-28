import { revenueEnabled } from '../utils/revenueTools.js';
import { isOneClickConfigured } from '../utils/oneClick.js';

export function outreachFooter(env = process.env) {
  const active = revenueEnabled(env);
  const postal = active ? env.OUTBOUNDOS_POSTAL_ADDRESS?.trim() || null : null;
  const candidate = active && env.OUTBOUNDOS_UNSUBSCRIBE_URL?.trim();
  const url = candidate && URL.canParse(candidate) ? new URL(candidate) : null;
  const link = url && url.protocol === 'https:' && candidate.startsWith('https://') &&
    !url.username && !url.password && !/[\s<>"'\\]/.test(candidate) ? candidate : null;
  const oneClick = active && isOneClickConfigured(env);
  return { automatic: Boolean(postal && (oneClick || link)), oneClick, manualLink: Boolean(link), postal, link };
}

// This snapshot contains only workspace configuration. Signed links are created
// for individual recipients at submission and never become part of a draft.
export function footerSnapshot(env = process.env) {
  const { postal, link, oneClick, automatic } = outreachFooter(env);
  if (!automatic) return null;
  return { postal, link, ...(oneClick && { oneClickOrigin: env.OUTBOUNDOS_UNSUBSCRIBE_ORIGIN }) };
}

export function emailPolicy(account) {
  const domain = account?.email?.split('@')[1]?.toLowerCase();
  const domains = (process.env.OUTBOUNDOS_VERIFIED_EMAIL_DOMAINS || '')
    .toLowerCase()
    .split(',')
    .map((d) => d.trim());
  if (!account?.enabled || account.status !== 'verified')
    return { error: 'Choose a verified, enabled email sender.' };
  if (!domain || !domains.includes(domain))
    return { error: 'Verify the sender domain and add it to the workspace verified domains.' };
  return footerSnapshot() || { error: 'Configure a postal address and HTTPS unsubscribe page or one-click unsubscribe.' };
}
