/**
 * How urgent a lead is, from how recently it arrived.
 *
 * Kept on its own so scoring does not depend on any one lead source. It used to
 * live inside the external marketplaces poller, which meant the scorer imported a
 * marketplace scraper to get a three-line function.
 *
 * @param {Date|string|null} consumedAt  When the lead was acquired.
 * @param {number} [now] Reference time in milliseconds.
 * @returns {'HOT'|'WARM'|'COLD'}
 */
export function computeLeadTier(consumedAt, now = Date.now()) {
  if (!consumedAt) return 'WARM';
  const ageMs = now - new Date(consumedAt).getTime();
  const ageHours = ageMs / (1000 * 60 * 60);
  if (ageHours < 2) return 'HOT';
  if (ageHours < 168) return 'WARM'; // under 7 days
  return 'COLD';
}

// A tier can change follow-up timing. Keep the feature local to explicitly
// enabled secondary runtimes, even if a primary shares the same env file.
export function importTiersEnabled(env) {
  const id = env.OUTBOUNDOS_WORKSPACE_ID;
  return env.WORKSPACE_IMPORT_TIERS === 'true' && typeof id === 'string'
    && id !== 'primary' && /^[a-z][a-z0-9-]{0,39}$/.test(id);
}

export function withImportTier(data, now = new Date()) {
  // The connector's source label is operator-defined. Its supplier is mandatory.
  const imported = data.source === 'manual' || data.source === 'csv_import' || data.originSupplierId != null;
  if (!imported || data.leadTier != null) return data;
  const acquired = data.consumedAt ? new Date(data.consumedAt) : null;
  // Missing or future dates give no evidence of a fresh enquiry.
  const leadTier = computeLeadTier(acquired && acquired <= now ? acquired : null, now.getTime());
  return { ...data, leadTier, leadTierUpdatedAt: now };
}
