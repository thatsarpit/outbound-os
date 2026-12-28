import sequenceDelivery from '../services/sequenceDelivery.js';
import { editableDraft, readQueue, reviewAudience, updateQueue } from '../services/sequenceQueue.js';
import { Router } from 'express';
import prisma from '../utils/prismaClient.js';

const router = Router();
const stepKeys = ['channel', 'delayHours', 'subject', 'subjectB', 'body', 'templateName', 'language'];
const mergeToken = /{{\s*(?:firstName|name|company|country|product)\s*}}/g;

function check(condition, message) {
  if (!condition) throw Object.assign(new Error(message), { statusCode: 400 });
}

function exactKeys(value, keys) {
  return value && typeof value === 'object' && !Array.isArray(value) &&
    Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));
}

function draftData(input, editing = false) {
  check(exactKeys(input, editing ? ['name', 'steps', 'version'] : ['name', 'steps']), 'Provide the draft name and steps only, plus version when editing.');
  const { name, steps } = input;
  check(typeof name === 'string' && name.trim() && name.length <= 120, 'Enter a name of 1 to 120 characters.');
  check(Array.isArray(steps) && steps.length >= 1 && steps.length <= 12, 'Add between 1 and 12 steps.');
  for (const [index, step] of steps.entries()) {
    const prefix = 'Step ' + (index + 1) + ' — ';
    check(exactKeys(step, stepKeys) && stepKeys.every(key => key === 'delayHours' || typeof step[key] === 'string'),
      prefix + 'Provide exactly the supported step fields.');
    const { channel, delayHours, subject, subjectB, body, templateName, language } = step;
    check(channel === 'email' || channel === 'whatsapp', prefix + 'Choose email or WhatsApp.');
    check(Number.isInteger(delayHours) && delayHours >= 0 && delayHours <= 2160, prefix + 'Choose a whole number of hours from 0 to 2160.');
    check(body.trim() && body.length <= 4000, prefix + 'Enter a message of 1 to 4000 characters.');
    check(subject.length <= 200 && subjectB.length <= 200 && !/[\r\n]/.test(subject + subjectB) && (channel !== 'email' || subject.trim()),
      prefix + 'Email requires a subject. Keep each subject on one line within 200 characters.');
    check((!templateName && channel === 'email') || /^[a-z0-9_]{1,128}$/.test(templateName),
      prefix + 'Use a WhatsApp template name with up to 128 lowercase letters, digits or underscores.');
    check((!language && channel === 'email') || /^[a-z]{2,3}(?:_[A-Z]{2})?$/.test(language),
      prefix + 'Use a WhatsApp language code such as en_US.');
    check([subject, subjectB, body].every(text => !/{{|}}/.test(text.replace(mergeToken, ''))),
      prefix + 'Use double braces around firstName, name, company, country or product.');
  }
  return { name: name.trim(), steps: JSON.stringify(steps) };
}

function revision(req) {
  const id = Number(req.params.id);
  const version = req.body?.version;
  check(/^[1-9]\d*$/.test(req.params.id) && id <= 2147483647, 'Choose a valid draft.');
  check(Number.isInteger(version) && version > 0 && version <= 2147483647, 'Provide a valid draft version.');
  return { id, version };
}

const present = row => ({ ...row, steps: JSON.parse(row.steps) });

function handle(action) {
  return async (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    try {
      await action(req, res);
    } catch (error) {
      if ([400, 403, 404, 409].includes(error.statusCode)) return res.status(error.statusCode).json({ error: error.message, code: error.code });
      if (['P2025', 'P2002', 'P2034'].includes(error.code)) {
        return res.status(409).json({ error: 'This draft changed or was removed. Reload the sequence list before continuing.' });
      }
      res.status(500).json({ error: 'Could not access sequence drafts.' });
    }
  };
}

router.get('/', handle(async (_req, res) => {
  const rows = await prisma.sequenceDraft.findMany({ orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }] });
  res.json({ drafts: rows.map(present) });
}));

router.post('/', handle(async (req, res) => {
  const row = await prisma.sequenceDraft.create({ data: draftData(req.body) });
  res.status(201).json(present(row));
}));

router.patch('/:id', handle(async (req, res) => {
  const where = revision(req);
  const data = draftData(req.body, true);
  const row = await prisma.$transaction(async db => {
    await editableDraft(db, where.id);
    return db.sequenceDraft.update({ where, data: { ...data, version: { increment: 1 } } });
  });
  res.json(present(row));
}));

router.delete('/:id', handle(async (req, res) => {
  check(exactKeys(req.body, ['version']), 'Provide only the draft version.');
  const where = revision(req);
  await prisma.$transaction(async db => {
    await editableDraft(db, where.id);
    await db.sequenceDraft.delete({ where });
  });
  res.json({ ok: true });
}));

router.use('/:id', (req, res, next) => {
  if (!req.user?.id || req.user.id === 'mcp-service') {
    return res.status(403).json({ error: 'A signed-in manager must review the sequence.' });
  }
  next();
});

const validId = id => Number.isInteger(id) && id > 0 && id <= 2147483647;

for (const action of ['preview', 'enroll']) {
  router.post('/:id/' + action, handle(async (req, res) => {
    const { id } = revision(req);
    const enroll = action === 'enroll';
    const fields = ['version', 'leadIds'];
    if (enroll && Object.hasOwn(req.body, 'reviewToken')) fields.push('reviewToken');
    check(exactKeys(req.body, fields), 'Only the draft version, selected leads and applicable approval are accepted.');
    const { leadIds } = req.body;
    check(Array.isArray(leadIds) && leadIds.length > 0 && leadIds.length <= 25 &&
      leadIds.every(validId) && new Set(leadIds).size === leadIds.length, 'Choose 1 to 25 distinct leads.');
    const result = await prisma.$transaction(db => reviewAudience(db, req.user.id, id, req.body, enroll));
    res.status(enroll ? 201 : 200).json(result);
  }));
}

for (const sync of [true, false]) {
  router[sync ? 'post' : 'get']('/:id/queue' + (sync ? '/sync' : ''), handle(async (req, res) => {
    const id = Number(req.params.id);
    check(validId(id) && String(id) === req.params.id, 'Choose a valid draft.');
    res.json(await prisma.$transaction(db => readQueue(db, req.user.id, id, sync)));
  }));
}

router.post('/:id/queue/:entryId', handle(async (req, res) => {
  const { id } = revision(req);
  const entryId = Number(req.params.entryId);
  check(validId(entryId) && String(entryId) === req.params.entryId, 'Choose a valid queue entry.');
  check(exactKeys(req.body, ['version', 'action']) && ['review', 'stop'].includes(req.body.action), 'Choose review or stop.');
  const result = await prisma.$transaction(db => updateQueue(db, req.user.id, id, entryId, req.body));
  res.status(result.error ? 409 : 200).json(result);
}));

router.get('/:id/delivery', handle(async (req, res) => {
  const id = Number(req.params.id);
  check(validId(id) && String(id) === req.params.id, 'Choose a valid draft.');
  res.json(await sequenceDelivery.list(id));
}));

for (const action of ['preview', 'approve']) {
  router.post('/:id/delivery/' + action, handle(async (req, res) => {
    const { id } = revision(req);
    const approve = action === 'approve';
    const allowed = ['version', 'leadIds', 'variant', 'emailId', 'whatsappId', ...(approve ? ['reviewToken'] : [])];
    check(Object.keys(req.body).every(key => allowed.includes(key)), 'Unexpected delivery fields.');
    res.json(await sequenceDelivery.review(id, req.user.id, req.body, approve));
  }));
}

router.post('/:id/delivery/:entryId/stop', handle(async (req, res) => {
  const { id, version } = revision(req);
  const entryId = Number(req.params.entryId);
  check(exactKeys(req.body, ['version']) && String(entryId) === req.params.entryId, 'Choose a valid delivery.');
  res.json(await sequenceDelivery.stop(id, entryId, version, req.user.id));
}));

export default router;
