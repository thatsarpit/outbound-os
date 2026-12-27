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
      if (error.statusCode === 400) return res.status(400).json({ error: error.message });
      if (error.code === 'P2025') {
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
  // Match the version in the write itself so two editors cannot both win.
  const row = await prisma.sequenceDraft.update({
    where: revision(req),
    data: { ...draftData(req.body, true), version: { increment: 1 } },
  });
  res.json(present(row));
}));

router.delete('/:id', handle(async (req, res) => {
  check(exactKeys(req.body, ['version']), 'Provide only the draft version.');
  await prisma.sequenceDraft.delete({ where: revision(req) });
  res.json({ ok: true });
}));

export default router;
