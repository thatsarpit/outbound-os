import prisma from '../utils/prismaClient.js';
import logger from '../utils/logger.js';
import { leadsToCsv } from '../utils/leadCsv.js';

/**
 * CSV Export Engine
 * Exports leads to CSV with filtering options.
 */
class CSVExporter {

  /**
   * Export leads as CSV string
   * @param {object} query - Scoped Prisma filters and result ordering
   */
  async exportLeads({ where, orderBy }) {
    const leads = await prisma.lead.findMany({ where, orderBy });
    const csv = leadsToCsv(leads);

    logger.info(`📤 Exported ${leads.length} leads to CSV`);
    return csv;
  }


}

const csvExporter = new CSVExporter();
export default csvExporter;
