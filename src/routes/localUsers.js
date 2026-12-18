import { Router } from 'express';
import prisma from '../utils/prismaClient.js';
import { hashPassword } from '../auth/rbac.js';
import phoneOtp from '../services/phoneOtp.js';
import { localPasswordError } from '../../shared/localPassword.js';

const CLERK_USERS_ERROR = 'This workspace uses Clerk. Manage members through Team invitations and the Clerk dashboard.';
const VALID_ROLES = ['admin', 'manager', 'agent', 'viewer'];

export function createLocalUsersRouter({
  db = prisma,
  requireRole,
  authProvider = 'local',
  hashPasswordFn = hashPassword,
  normalizePhoneFn = (phone) => phoneOtp.normalizePhone(phone),
  passwordErrorFn = localPasswordError,
} = {}) {
  const router = Router();
  const guardClerk = (req, res, next) => {
    if (authProvider === 'clerk') {
      return res.status(409).json({ error: CLERK_USERS_ERROR, code: 'CLERK_MANAGED_USERS' });
    }
    return next();
  };

  router.get('/', requireRole('admin'), guardClerk, async (req, res) => {
    try {
      const users = await db.user.findMany({
        orderBy: { createdAt: 'asc' },
        select: { id: true, name: true, email: true, role: true, phone: true, enabled: true, lastLoginAt: true, createdAt: true },
      });
      res.json(users);
    } catch (e) { res.status(500).json({ error: e.message }); }
  });

  router.post('/', requireRole('admin'), guardClerk, async (req, res) => {
    try {
      const { name, email, password, role = 'agent', phone } = req.body;
      if (!name || !email) return res.status(400).json({ error: 'Name and email are required.' });
      const passwordError = passwordErrorFn(password);
      if (passwordError) return res.status(400).json({ error: passwordError });
      if (!VALID_ROLES.includes(role)) return res.status(400).json({ error: `role must be one of: ${VALID_ROLES.join(', ')}` });

      // Store bare digits so "+44 7700 900123" and "447700900123" are one number.
      // Without this the login lookup would miss on formatting alone.
      const normalizedPhone = phone ? normalizePhoneFn(phone) : null;
      if (phone && !normalizedPhone) return res.status(400).json({ error: 'phone is not a valid number' });

      const user = await db.user.create({
        data: {
          name,
          email: email.toLowerCase(),
          passwordHash: hashPasswordFn(password),
          role,
          ...(normalizedPhone ? { phone: normalizedPhone } : {}),
        },
        select: { id: true, name: true, email: true, role: true, phone: true, enabled: true, createdAt: true },
      });
      res.json(user);
    } catch (e) {
      if (e.code === 'P2002') {
        const field = e.meta?.target?.includes?.('phone') ? 'Phone number' : 'Email';
        return res.status(409).json({ error: `${field} already in use` });
      }
      res.status(500).json({ error: e.message });
    }
  });

  router.patch('/:id', requireRole('admin'), guardClerk, async (req, res) => {
    try {
      const { name, role, enabled, password, phone } = req.body;
      const data = {};
      if (name !== undefined) data.name = name;
      if (role !== undefined) data.role = role;
      if (enabled !== undefined) data.enabled = Boolean(enabled);
      if (password !== undefined && password !== '') {
        const passwordError = passwordErrorFn(password);
        if (passwordError) return res.status(400).json({ error: passwordError });
        data.passwordHash = hashPasswordFn(password);
      }
      if (phone !== undefined) {
        // Empty string clears the number (disabling phone login for this user);
        // anything else must normalize to real digits.
        if (!phone) {
          data.phone = null;
        } else {
          const normalizedPhone = normalizePhoneFn(phone);
          if (!normalizedPhone) return res.status(400).json({ error: 'phone is not a valid number' });
          data.phone = normalizedPhone;
        }
      }
      const user = await db.user.update({
        where: { id: parseInt(req.params.id) },
        data,
        select: { id: true, name: true, email: true, role: true, phone: true, enabled: true },
      });
      res.json(user);
    } catch (e) {
      if (e.code === 'P2025') return res.status(404).json({ error: 'User not found' });
      // phone is unique now, so a clash here is a user error, not a server fault.
      if (e.code === 'P2002') {
        const field = e.meta?.target?.includes?.('phone') ? 'Phone number' : 'Email';
        return res.status(409).json({ error: `${field} is already assigned to another user` });
      }
      res.status(500).json({ error: e.message });
    }
  });

  router.delete('/:id', requireRole('admin'), guardClerk, async (req, res) => {
    try {
      const id = parseInt(req.params.id);
      if (req.user?.sub === id) return res.status(400).json({ error: 'Cannot delete your own account' });
      await db.user.delete({ where: { id } });
      res.json({ ok: true });
    } catch (e) {
      if (e.code === 'P2025') return res.status(404).json({ error: 'User not found' });
      res.status(500).json({ error: e.message });
    }
  });

  return router;
}
