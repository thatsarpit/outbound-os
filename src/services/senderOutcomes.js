// A callback can be received through a different sender in a shared Brevo
// account. Only the matched message identifies the sender who submitted it.
export async function senderOutcomes(db, days, now = new Date()) {
  if (![7, 30].includes(days)) throw new RangeError('Choose 7 or 30 days.');
  const from = new Date(now.getTime() - days * 86400000);
  const start = BigInt(from.getTime());
  const end = BigInt(now.getTime());
  // Keep one row per message before summing. A retried receipt or a second
  // event of the same kind must not increase the numerator or denominator.
  const queries = [
    db.$queryRaw`
      WITH facts AS (
        SELECT m.id, m.emailAccountId,
          MAX(CASE WHEN m.status IN ('delivered','read') OR e.event = 'delivered' THEN 1 ELSE 0 END) delivered,
          MAX(CASE WHEN m.status = 'bounced' OR m.providerDeliveryStatus IN ('hard_bounce','invalid')
            OR e.event IN ('hard_bounce','invalid') THEN 1 ELSE 0 END) bounced,
          MAX(CASE WHEN m.providerDeliveryStatus = 'complaint' OR e.event = 'complaint' THEN 1 ELSE 0 END) complaints,
          MAX(CASE WHEN e.event = 'unsubscribe' THEN 1 ELSE 0 END) unsubscribed
        FROM Message m
        LEFT JOIN EmailDeliveryEvent e ON e.messageId = m.id AND e.outcome IN ('applied','recorded')
        WHERE m.direction = 'outbound' AND m.channel = 'email'
          AND m.sentAt >= ${start} AND m.sentAt < ${end}
        GROUP BY m.id
      )
      SELECT a.id, a.email, COUNT(f.id) accepted, SUM(f.delivered) delivered,
        SUM(f.bounced) bounced, SUM(f.complaints) complaints, SUM(f.unsubscribed) unsubscribed
      FROM EmailAccount a LEFT JOIN facts f ON a.id = f.emailAccountId
      GROUP BY a.id ORDER BY a.email, a.id`,
    db.emailDeliveryEvent.count({ where: {
      receivedAt: { gte: from, lt: now },
      OR: [{ outcome: 'unmatched' }, { messageId: null, outcome: { in: ['applied', 'recorded'] } }],
    } }),
  ];
  const [rows, unmatched] = db.$transaction ? await db.$transaction(queries) : await Promise.all(queries);
  const senders = rows.map(row => ({
    id: Number(row.id), email: row.email,
    domain: row.email.split('@')[1]?.trim().toLowerCase() || 'Unknown domain',
    accepted: Number(row.accepted), delivered: Number(row.delivered), bounced: Number(row.bounced),
    complaints: Number(row.complaints), unsubscribed: Number(row.unsubscribed),
  }));
  return { days, from: from.toISOString(), to: now.toISOString(), senders, unmatched };
}
