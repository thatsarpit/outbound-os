import { Router } from 'express';
import { requireRole } from '../auth/index.js';
import { leadListOrder } from '../services/leadListFilters.js';
import { inputSelection, leadSelectionWhere } from '../services/leadSelection.js';
import csvExporter from '../services/csvExporter.js';
import prisma from '../utils/prismaClient.js';

const router = Router();

async function exportLeads(req, res, selection) {
  try {
    const input = inputSelection(selection);
    const where = await leadSelectionWhere(prisma, req, input);
    const orderBy = leadListOrder({ sortBy: 'score', ...input.filters });
    const csv = await csvExporter.exportLeads({ where, orderBy });
    res.set('Cache-Control', 'private, no-store');
    res.attachment('outbound-os-leads.csv').type('text/csv').send(csv);
  } catch (error) {
    res.status(error.statusCode || 500).json({ error: error.statusCode ? error.message : 'Could not export leads.' });
  }
}

router.get('/export/csv', requireRole('manager'), (req, res) => exportLeads(req, res, { filters: req.query }));
router.post('/leads/export', requireRole('manager'), (req, res) => exportLeads(req, res, req.body?.selection));

export default router;
