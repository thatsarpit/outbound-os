import { withDefaultCountryCode } from '../utils/phoneDefaults.js';
import prisma from '../utils/prismaClient.js';
import logger from '../utils/logger.js';
import { parse } from 'csv-parse/sync';
import { createHash } from 'node:crypto';
import { Prisma } from '@prisma/client';
import isEmail from 'validator/lib/isEmail.js';
import { emailIdentity } from '../utils/emailVerification.js';

/**
 * CSV Import Engine
 * Parses CSV data, deduplicates by mobile number, and creates leads.
 */
export class CSVImporter {
  constructor({ db = prisma } = {}) {
    this.db = db;
  }

  /**
   * Column names recognised in common CRM and marketplace exports
   */
  static COLUMN_MAP = {
    // Name columns
    name: ['name', 'buyer_name', 'contact_name', 'sender_name', 'buyer name', 'contact name', 'contact person name'],
    company: ['company', 'company_name', 'sender_company', 'company name'],
    mobile: ['mobile', 'phone', 'mobile_no', 'sender_mobile', 'mobile number', 'phone number', 'mob', 'mob_no', 'sender_mobile_alt'],
    email: ['email', 'email_id', 'sender_email', 'email id'],
    product: ['product', 'product_name', 'subject', 'product name', 'query subject', 'product interest'],
    country: ['country', 'country_name', 'sender_country', 'country name'],
    quantity: ['quantity', 'qty', 'requirement_qty'],
    externalId: ['external_id', 'external id', 'query_id', 'unique_query_id', 'query id', 'lead_id'],
    // Extended columns found in richer CRM exports
    consumedAt: ['consumed on date', 'consumed_at', 'lead date'],
    dealValue: ['estimated value', 'estimated value ($ usd)', 'order value', 'deal value'],
    source: ['source'],
    status: ['status'],
    notes: ['notes', 'note'],
    memberSince: ['member since'],
    assignedTo: ['assigned to'],
    remarks: ['conversation remarks', 'remarks'],
    sentiment: ['sentiment'],
    followup1Remarks: ['1st follow-up remarks'],
    followup1Sentiment: ['1st follow-up sentiment'],
    followup2Remarks: ['2nd follow-up remarks'],
    followup2Sentiment: ['2nd follow-up sentiment'],
    orderId: ['order id'],
    orderDate: ['order date'],
    orderDetails: ['order details'],
    orderValue: ['order value ($ usd)'],
  };

  /**
   * Parse CSV text into rows
   */
  parseCSV(csvText) {
    if (typeof csvText !== 'string') throw new TypeError('CSV input must be text');
    let records;
    try {
      records = parse(csvText, { bom: true, skip_empty_lines: true, trim: true });
    } catch (error) {
      const location = Number.isInteger(error.lines) ? ` at line ${error.lines}` : '';
      const field = typeof error.column === 'string' || Number.isInteger(error.column)
        ? `, column ${error.column}` : '';
      throw new Error(`Invalid CSV${location}${field}: ${error.message}`, { cause: error });
    }
    records = records.filter((record) => record.some((value) => value.trim()));
    if (!records.length) return { headers: [], rows: [] };
    const headers = records[0].map((header) => header.trim().toLowerCase());
    if (headers.some((header) => !header)) throw new Error('CSV headers must not be empty');
    if (new Set(headers).size !== headers.length) throw new Error('CSV headers must be unique (ignoring case and whitespace)');
    const rows = records.slice(1).map((values) => {
      const row = Object.create(null);
      headers.forEach((header, index) => { row[header] = values[index].trim(); });
      return row;
    });
    return { headers, rows };
  }

  /**
   * Map CSV columns to our Lead fields
   */
  _mapColumns(headers) {
    const mapping = {};

    for (const [field, aliases] of Object.entries(CSVImporter.COLUMN_MAP)) {
      // Prefer recognized headers before trying partial matches like "name".
      const exact = aliases.find(alias => headers.includes(alias));
      if (exact) {
        mapping[field] = exact;
        continue;
      }
      for (const alias of aliases) {
        const match = headers.find(header => header.includes(alias));
        if (match) {
          mapping[field] = match;
          break;
        }
      }
    }

    return mapping;
  }

  /**
   * Import CSV data
   * @param {string} csvText - Raw CSV content
   * @param {string} filename - Original filename for batch tracking
   * @returns {object} Import results
   */
  async importCSV(csvText, filename, { poolId = null, tags = [], preview = false, reviewToken } = {}) {
    let headers, rows;
    try { ({ headers, rows } = this.parseCSV(csvText)); }
    catch (error) { return { success: false, error: error.message, errors: [error.message] }; }

    if (rows.length === 0) {
      return { success: false, error: 'No data rows found in CSV', errors: ['No data rows found in CSV'] };
    }

    const columnMapping = this._mapColumns(headers);

    if (!columnMapping.mobile && !columnMapping.email) {
      return {
        success: false,
        error: 'Could not identify a phone or email column. Found headers: ' + headers.join(', '),
        errors: ['Could not identify a phone or email column. Found headers: ' + headers.join(', ')],
        detectedHeaders: headers,
      };
    }

    const options = { poolId, tags, preview, reviewToken, allowEmailOnly: true };
    if (!preview && reviewToken !== undefined) {
      try {
        return await this.db.$transaction(tx =>
          new CSVImporter({ db: tx })._runImport(rows, columnMapping, filename, options), { timeout: 20_000 });
      } catch (error) {
        logger.warn(`Reviewed CSV import failed: ${error.message}`);
        return { success: false, error: 'Could not apply the reviewed import. Preview the file again and retry.' };
      }
    }
    return this._runImport(rows, columnMapping, filename, options);
  }

  /**
   * Import rows that are already objects with canonical field names.
   *
   * Same path as a CSV import — dedupe, backfill, batch tracking — without
   * requiring a file. This is what lets a caller that already holds structured
   * leads (the MCP server, another service) use the tested importer instead of
   * writing its own inserts, which is how the CRM ends up with leads that have
   * no pool and no batch to roll back.
   */
  async importRows(rows, filename, { poolId = null, tags = [] } = {}) {
    if (!Array.isArray(rows) || rows.length === 0) {
      return { success: false, error: 'No rows supplied' };
    }
    // The shared body addresses fields through a mapping; for canonical input
    // that mapping is the identity.
    const identity = Object.fromEntries(Object.keys(CSVImporter.COLUMN_MAP).map((k) => [k, k]));
    if (!rows.some((r) => r[identity.mobile])) {
      return { success: false, error: 'No row carried a mobile number' };
    }
    return this._runImport(rows, identity, filename, { poolId, tags });
  }

  async _runImport(rows, columnMapping, filename, { poolId = null, tags: extraTags = [], preview = false, reviewToken, allowEmailOnly = false } = {}) {
    let batch;
    let imported = 0;
    let duplicates = 0;
    let failed = 0;

    const validRows = [];
    const allMobiles = [];
    const rowIssues = [];
    const emailOnly = new Set();
    const emailsWithPhone = new Set();

    // 1. Clean and validate row data
    for (const [index, row] of rows.entries()) {
      let mobile = row[columnMapping.mobile] || '';
      const email = emailIdentity(row[columnMapping.email]);
      if (allowEmailOnly && !mobile.trim() && email.length <= 254 && isEmail(email, { allow_ip_domain: false })) {
        // A missing phone identifies an email-only lead. An invalid supplied
        // phone remains an error for the operator to correct in the file.
        const identity = 'no-phone:csv:' + createHash('sha256').update(email).digest('hex');
        row._cleanMobile = identity;
        row._emailOnly = email;
        emailOnly.add(email);
        validRows.push(row);
        allMobiles.push(identity);
        continue;
      }
      // Handle +(CC)-number format: +(61)-491570157 → 61491570157
      mobile = mobile.replace(/[^0-9+]/g, '');
      if (!mobile || mobile.length < 7) {
        failed++;
        if (rowIssues.length < 20) rowIssues.push({ record: index + 1,
          reason: allowEmailOnly && !mobile ? 'Add a valid email or phone number' : 'Invalid phone number' });
        continue;
      }

      if (mobile.startsWith('+')) mobile = mobile.substring(1);
      mobile = withDefaultCountryCode(mobile);
      if (mobile.startsWith('0')) mobile = mobile.replace(/^0+/, '');
      // Fix double country code: if starts with country code repeated (e.g. 117... for US)
      // US numbers: if starts with '1' and is 12+ digits, likely doubled — strip leading '1'
      if (mobile.startsWith('1') && mobile.length >= 12) {
        const withoutFirst = mobile.substring(1);
        if (withoutFirst.length === 11 && withoutFirst.startsWith('1')) {
          mobile = withoutFirst; // was 1-1XXXXXXXXXX, now 1XXXXXXXXXX
        }
      }

      row._cleanMobile = mobile;
      if (email) emailsWithPhone.add(email);
      validRows.push(row);
      allMobiles.push(mobile);
    }

    try {
      // 2. Batch fetch existing leads
      const existingLeads = await this.db.lead.findMany({
        where: { mobile: { in: allMobiles } },
        select: { id: true, mobile: true, company: true, email: true, product: true, country: true, quantity: true }
      });

      const existingMap = new Map();
      for (const lead of existingLeads) existingMap.set(lead.mobile, lead);
      const matchingEmailLeads = [];
      const addresses = [...emailOnly];
      for (let offset = 0; offset < addresses.length; offset += 200) {
        matchingEmailLeads.push(...await this.db.$queryRaw`
          SELECT id, lower(trim(email)) AS email FROM Lead
          WHERE lower(trim(email)) IN (${Prisma.join(addresses.slice(offset, offset + 200))})
        `);
      }
      // An email can be shared by many people. An email-only match should
      // skip safely and leave all existing records and suppression alone.
      const existingEmails = new Set([...emailsWithPhone, ...matchingEmailLeads.map(lead => lead.email)]);
      const skipEmail = row => row._emailOnly && existingEmails.has(row._emailOnly);

      if (preview || reviewToken !== undefined) {
        const token = createHash('sha256').update(JSON.stringify([
          filename, poolId, columnMapping, rows,
          existingLeads.sort((a, b) => a.id - b.id),
          matchingEmailLeads.sort((a, b) => a.id - b.id),
        ])).digest('hex');
        if (preview) {
          const newMobiles = new Set(validRows.filter(row => !skipEmail(row) && !existingMap.has(row._cleanMobile)).map(row => row._cleanMobile));
          return {
            success: true, preview: true, reviewToken: token, columnMapping, totalRows: rows.length,
            imported: newMobiles.size, skipped: validRows.length - newMobiles.size, failed, rowIssues,
          };
        }
        if (token !== reviewToken) {
          return { success: false, statusCode: 409, error: 'The file or matching leads changed. Preview the import again.' };
        }
      }

      batch = await this.db.importBatch.create({
        data: { filename, totalRows: rows.length, status: 'processing' },
      });
      const newLeadsData = [];
      const updatePromises = [];

      // 3. Separate logic for new inserts and updates
      for (const row of validRows) {
        if (skipEmail(row)) {
          duplicates++;
          continue;
        }
        const mobile = row._cleanMobile;
        const existing = existingMap.get(mobile);

        if (existing) {
          // A row whose number is already queued for creation earlier in this
          // same file. There is no database row to patch yet — the marker
          // carries no id — so count it as a duplicate and move on. Falling
          // through built an update against the literal id "pending", which
          // Prisma rejects, and that aborted the whole import after the
          // inserts had already been written.
          if (existing.queuedInThisBatch) {
            duplicates++;
            continue;
          }

          const updates = {};
          if (!existing.company && row[columnMapping.company]) updates.company = row[columnMapping.company];
          if (!existing.email && row[columnMapping.email]) updates.email = row[columnMapping.email];
          if (!existing.product && row[columnMapping.product]) updates.product = row[columnMapping.product];
          if (!existing.country && row[columnMapping.country]) updates.country = row[columnMapping.country];
          if (!existing.quantity && row[columnMapping.quantity]) updates.quantity = row[columnMapping.quantity];

          if (Object.keys(updates).length > 0) {
            updatePromises.push(this.db.lead.update({ where: { id: existing.id }, data: updates }));
          }
          duplicates++;
        } else {
          // Build tags from extended CSV fields
          const tags = [];
          const csvSource = row[columnMapping.source];
          if (csvSource) tags.push(`source:${csvSource.toLowerCase().replace(/\s+/g, '-')}`);
          const memberSince = row[columnMapping.memberSince];
          if (memberSince) tags.push(`member-since:${memberSince}`);

          // Parse consumed date
          let consumedAt = null;
          const consumedRaw = row[columnMapping.consumedAt];
          if (consumedRaw) {
            const parsed = new Date(consumedRaw);
            if (!isNaN(parsed)) consumedAt = parsed;
          }

          // Parse deal value
          let dealValue = null;
          const dealRaw = row[columnMapping.dealValue] || row[columnMapping.orderValue];
          if (dealRaw) {
            const parsed = parseFloat(String(dealRaw).replace(/[^0-9.]/g, ''));
            if (!isNaN(parsed) && parsed > 0) dealValue = parsed;
          }

          // Map CSV status to our status
          const csvStatus = (row[columnMapping.status] || '').toLowerCase().trim();
          const statusMap = { new: 'new', contacted: 'contacted', replied: 'replied', engaged: 'engaged', closed: 'closed' };
          const mappedStatus = statusMap[csvStatus] || 'new';

          // Notes from assigned-to and remarks
          const noteParts = [];
          if (row[columnMapping.notes]) noteParts.push(row[columnMapping.notes]);
          const assignedTo = row[columnMapping.assignedTo];
          if (assignedTo) noteParts.push(`Originally assigned to: ${assignedTo}`);

          newLeadsData.push({
            name: row[columnMapping.name] || 'Unknown',
            mobile,
            company: row[columnMapping.company] || null,
            email: row._emailOnly || row[columnMapping.email] || null,
            product: row[columnMapping.product] || null,
            country: row[columnMapping.country] || null,
            quantity: row[columnMapping.quantity] || null,
            externalId: row[columnMapping.externalId] || null,
            source: 'csv_import',
            importBatchId: batch.id,
            status: mappedStatus,
            poolId: poolId || null,
            tags: [...new Set([...tags, ...extraTags])].join(', ') || null,
            consumedAt,
            dealValue,
            notes: noteParts.length > 0 ? noteParts.join('\n') : null,
          });

          // Collect LeadNote data for post-create (remarks, follow-ups, orders)
          const noteContents = [];
          const remarks = row[columnMapping.remarks];
          const remarksSentiment = row[columnMapping.sentiment];
          if (remarks) noteContents.push({ content: `Conversation: ${remarks}${remarksSentiment ? ` (${remarksSentiment})` : ''}`, type: 'note' });
          const fu1 = row[columnMapping.followup1Remarks];
          const fu1s = row[columnMapping.followup1Sentiment];
          if (fu1) noteContents.push({ content: `Follow-up 1: ${fu1}${fu1s ? ` (${fu1s})` : ''}`, type: 'note' });
          const fu2 = row[columnMapping.followup2Remarks];
          const fu2s = row[columnMapping.followup2Sentiment];
          if (fu2) noteContents.push({ content: `Follow-up 2: ${fu2}${fu2s ? ` (${fu2s})` : ''}`, type: 'note' });
          const orderId = row[columnMapping.orderId];
          const orderDate = row[columnMapping.orderDate];
          const orderDetails = row[columnMapping.orderDetails];
          if (orderId || orderDetails) {
            noteContents.push({ content: `Order: ${orderId || 'N/A'} — ${orderDate || ''} — ${orderDetails || ''}`.trim(), type: 'note' });
          }
          if (noteContents.length > 0) {
            row._pendingNotes = noteContents;
          }
          // Add to map to prevent duplicate creates in the same batch. Flagged
          // rather than given a fake id, so the branch above can tell it apart
          // from a real row.
          existingMap.set(mobile, { queuedInThisBatch: true });
        }
      }

      // 4. Execute inserts in bulk
      if (newLeadsData.length > 0) {
        // Two rows in one file can carry the same number — the same buyer
        // enquiring twice. The existing-lead check above only compares against
        // what is already in the database, so without this the file's own
        // repeats would each become a separate lead.
        const seenInBatch = new Set();
        const uniqueNewLeads = [];
        for (const lead of newLeadsData) {
          if (seenInBatch.has(lead.mobile)) {
            duplicates++;
            continue;
          }
          seenInBatch.add(lead.mobile);
          uniqueNewLeads.push(lead);
        }

        // No `skipDuplicates`: Prisma only supports it on PostgreSQL and
        // CockroachDB, and this deployment is SQLite — passing it makes the
        // whole call throw, which took the entire import down with it. The
        // de-duplication it was standing in for is done explicitly above.
        const res = await this.db.lead.createMany({ data: uniqueNewLeads });
        imported += res.count;
        failed += (uniqueNewLeads.length - res.count);
      }

      // 4b. Create LeadNote records for imported leads with remarks/follow-ups/orders
      const rowsWithNotes = validRows.filter(r => r._pendingNotes && r._pendingNotes.length > 0);
      if (rowsWithNotes.length > 0) {
        // Look up the newly created leads by mobile to get their IDs
        const noteMobiles = rowsWithNotes.map(r => r._cleanMobile);
        const noteLeads = await this.db.lead.findMany({
          where: { mobile: { in: noteMobiles } },
          select: { id: true, mobile: true },
        });
        const mobileToId = new Map(noteLeads.map(l => [l.mobile, l.id]));
        const noteData = [];
        for (const row of rowsWithNotes) {
          const leadId = mobileToId.get(row._cleanMobile);
          if (!leadId) continue;
          for (const note of row._pendingNotes) {
            noteData.push({ leadId, content: note.content, type: note.type });
          }
        }
        if (noteData.length > 0) {
          await this.db.leadNote.createMany({ data: noteData });
          logger.info(`📝 Created ${noteData.length} LeadNotes from CSV import`);
        }
      }

      // 5. Execute sparse updates
      if (updatePromises.length > 0) {
        for (let i = 0; i < updatePromises.length; i += 50) {
          await Promise.all(updatePromises.slice(i, i + 50));
        }
      }

      await this.db.importBatch.update({
        where: { id: batch.id },
        data: { imported, duplicates, failed, status: 'completed' },
      });

      logger.info(`📥 CSV Import complete: ${imported} imported, ${duplicates} duplicates, ${failed} failed`);
    } catch (e) {
      if (reviewToken !== undefined || !batch) throw e;
      logger.error(`CSV Import Batch failed: ${e.message}`);
      await this.db.importBatch.update({
        where: { id: batch.id },
        data: { imported, duplicates, failed, status: 'failed' },
      });
      return { success: false, batchId: batch.id, imported, duplicates, skipped: duplicates, failed, error: e.message, errors: [e.message] };
    }

    return {
      success: true,
      batchId: batch.id,
      totalRows: rows.length,
      imported,
      duplicates,
      skipped: duplicates,
      failed,
      errors: [],
      columnMapping,
    };
  }

  async getBatches() {
    return this.db.importBatch.findMany({
      orderBy: { createdAt: 'desc' },
      take: 20,
    });
  }
}

const csvImporter = new CSVImporter();
export default csvImporter;
