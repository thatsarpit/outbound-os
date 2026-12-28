import { Router } from 'express';
import prisma from '../utils/prismaClient.js';
import { requireRole } from '../auth/index.js';

const research = Router({ mergeParams: true });
const limits = {
  researchNotes: 5000, decisionMaker: 160, decisionMakerRole: 160,
  website: 1024, instagram: 1024, linkedIn: 1024,
  angle: 600, competitor: 160, competitorGap: 600,
};
function validField(key, value) {
  if (value === null) return true;
  if (key === 'googleRating') return Number.isFinite(value) && value >= 1 && value <= 5;
  if (key === 'googleReviewCount') return Number.isInteger(value) && value >= 0 && value <= 2147483647;
  if (typeof value !== 'string' || value.length > limits[key]) return false;
  if (['website', 'instagram', 'linkedIn'].includes(key) && value.trim()) {
    try {
      const url = new URL(value);
      return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password;
    } catch { return false; }
  }
  return true;
}

research.use(requireRole('manager'), (req, res, next) => {
  res.set('Cache-Control', 'private, no-store');
  next();
});
research.get('/', async (req, res) => {
  try {
    const row = await prisma.lead.findUnique({ where: { id: Number(req.params.id) }, select: { research: true } });
    if (!row) return res.status(404).json({ error: 'Lead not found' });
    res.json(row.research ?? { version: 0 });
  } catch { res.status(500).json({ error: 'Could not load research' }); }
});

research.patch('/', async (req, res) => {
  const leadId = Number(req.params.id);
  const { version, ...input } = req.body ?? {};
  if (!Number.isSafeInteger(version) || version < 0 || version >= 2147483647 || !Object.keys(input).length)
    return res.status(400).json({ error: 'Research fields and current version required' });
  const fields = [...Object.keys(limits), 'googleRating', 'googleReviewCount'];
  if (Object.keys(input).some(key => !fields.includes(key)))
    return res.status(400).json({ error: 'Unknown research field' });
  const changes = {};
  for (const key of fields) {
    if (!Object.hasOwn(input, key)) continue;
    const value = input[key];
    if (!validField(key, value)) return res.status(400).json({ error: 'Invalid research field', field: key });
    changes[key] = typeof value === 'string' ? value.trim() || null : value;
  }
  try {
    const result = version === 0
      ? await prisma.leadResearch.create({ data: { leadId, ...changes } })
      : await prisma.leadResearch.update({ where: { leadId, version }, data: { ...changes, version: { increment: 1 } } });
    res.json(result);
  } catch (error) {
    if (error.code === 'P2003') return res.status(404).json({ error: 'Lead not found' });
    if (['P2002', 'P2025'].includes(error.code))
      return res.status(409).json({ error: 'Research changed. Reload the latest version before editing.' });
    res.status(500).json({ error: 'Could not save research' });
  }
});
export default research;
