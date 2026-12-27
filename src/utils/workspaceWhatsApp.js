// Authorize the entire Meta batch before the first receipt or reply is processed.
// A signed Meta event can include several phone numbers from the same app.
export async function scopedMetaAccounts(payload, db) {
  if (!Array.isArray(payload?.entry)) return null;
  const targets = [];
  for (const entry of payload.entry) {
    if (!Array.isArray(entry?.changes)) return null;
    for (const change of entry.changes) {
      if (change?.field !== 'messages') continue;
      const phone = change.value?.metadata?.phone_number_id;
      if (typeof phone !== 'string' || !/^\d{1,32}$/.test(phone)) return null;
      targets.push({ phone, waba: String(entry.id || '') });
    }
  }
  const phones = [...new Set(targets.map(target => target.phone))];
  if (!phones.length || phones.length > 100) return null;
  const rows = await db.whatsAppAccount.findMany({
    where: { provider: 'meta', cloudApiPhoneId: { in: phones } },
    select: { id: true, provider: true, cloudApiPhoneId: true, metaWabaId: true },
  });
  const accounts = new Map(rows.map(row => [row.cloudApiPhoneId, row]));
  if (accounts.size !== rows.length || accounts.size !== phones.length) return null;
  for (const { phone, waba } of targets) {
    const account = accounts.get(phone);
    if (!account || (account.metaWabaId && account.metaWabaId !== waba)) return null;
  }
  return accounts;
}

export function callbackTarget(req, path) {
  if (path === '/webhooks/whatsapp/meta' && req.method === 'GET') {
    const query = new URLSearchParams();
    for (const name of ['hub.mode', 'hub.verify_token', 'hub.challenge']) {
      if (typeof req.query[name] !== 'string' || req.query[name].length > 512) return null;
      query.set(name, req.query[name]);
    }
    return { path: '/webhook/meta?' + query };
  }
  if (req.method !== 'POST' || req.url.includes('?')) return null;
  if (path === '/webhooks/whatsapp/meta') return { path: '/webhook/meta', signature: 'x-hub-signature-256' };
  const id = /^\/webhooks\/whatsapp\/ycloud\/([1-9]\d{0,9})$/.exec(path)?.[1];
  return id ? { path: '/webhook/ycloud/' + id, signature: 'ycloud-signature' } : null;
}
