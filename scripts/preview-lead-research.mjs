// Inspect an operator-selected SQLite snapshot only. Never use runtime DATABASE_URL.
import { DatabaseSync } from 'node:sqlite';
import { pathToFileURL } from 'node:url';

const labels = new Map([
  ['decision maker', 'decisionMaker'], ['decision maker role', 'decisionMakerRole'],
  ['role', 'decisionMakerRole'], ['website', 'website'], ['instagram', 'instagram'],
  ['linkedin', 'linkedIn'], ['google rating', 'googleRating'], ['review count', 'googleReviewCount'],
  ['google reviews', 'googleReviewCount'], ['google review count', 'googleReviewCount'],
  ['competitor', 'competitor'], ['competitor gap', 'competitorGap'], ['angle', 'angle'],
  ['hook', 'angle'], ['research notes', 'researchNotes'],
]);

export function previewResearch(snapshot) {
  const db = new DatabaseSync(snapshot, { readOnly: true });
  try {
    const migrated = db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='LeadResearch'").get();
    const rows = db.prepare(`SELECT l.id, l.product, ${migrated ? 'r.leadId' : 'NULL'} AS existing
      FROM Lead l ${migrated ? 'LEFT JOIN LeadResearch r ON r.leadId=l.id' : ''} ORDER BY l.id`);
    const report = { scanned: 0, blank: 0, alreadyRecorded: 0, noLabels: 0, candidates: [] };
    for (const row of rows.iterate()) {
      report.scanned++;
      if (row.existing !== null) { report.alreadyRecorded++; continue; }
      if (!row.product?.trim()) { report.blank++; continue; }
      const fields = new Set();
      let duplicate = false;
      let otherText = false;
      for (const line of row.product.split(/[\n|;]/)) {
        if (!line.trim()) continue;
        const match = line.match(/^\s*([^:]{1,40}):\s*(\S.*)$/);
        const field = match && labels.get(match[1].trim().toLowerCase());
        if (!field) { otherText = true; continue; }
        if (fields.has(field)) duplicate = true;
        fields.add(field);
      }
      if (!fields.size) { report.noLabels++; continue; }
      report.candidates.push({ id: row.id, fields: [...fields], duplicate, otherText });
    }
    return report;
  } finally { db.close(); }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv.length !== 3 || process.argv[2].startsWith('-')) {
    console.error('Usage: node scripts/preview-lead-research.mjs <snapshot.db>');
    process.exitCode = 1;
  } else {
    try { console.log(JSON.stringify(previewResearch(process.argv[2]), null, 2)); }
    catch { console.error('Cannot inspect snapshot. Supply a readable SQLite copy with a Lead table.'); process.exitCode = 1; }
  }
}
