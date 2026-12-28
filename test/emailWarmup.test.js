import test from 'node:test';
import assert from 'node:assert/strict';
import { validateWarmup, warmupState, warmupReport, loadWarmup, saveWarmup } from '../src/services/emailWarmup.js';

const settings = {
  enabled: true,
  initial: 5,
  increment: 3,
  ceiling: 25,
  startHour: 9,
  endHour: 17,
  restDays: [0, 6],
};
const plan = { ...settings, startedAt: '2026-03-06T15:00:00Z' }; // Friday before DST in New York.
const account = { dailyLimit: 40, sentToday: 0 };
const outcomes = { accepted: 1000, bounced: 0, complaints: 0 };
const state = (time, sender = {}, facts = {}, changes = {}) =>
  warmupState(
    { ...plan, ...changes },
    { ...account, ...sender },
    { ...outcomes, ...facts },
    new Date(time),
    'America/New_York',
  );

test('warmup rejects malformed limits, rest days, windows and caller-controlled start dates', () => {
  assert.deepEqual(validateWarmup(settings), settings);
  for (const change of [
    { enabled: 'true' },
    { initial: 0 },
    { initial: 26 },
    { increment: 0.5 },
    { ceiling: 10001 },
    { startHour: -1 },
    { endHour: 25 },
    { startHour: 17 },
    { endHour: 9.5 },
    { restDays: [1, 1] },
    { restDays: [7] },
    { restDays: [0, 1, 2, 3, 4, 5, 6] },
    { startedAt: '2020-01-01' },
  ])
    assert.throws(() => validateWarmup({ ...settings, ...change }), { statusCode: 400 });
});

test('warmup advances only on active local days across DST and never raises daily limits', () => {
  assert.equal(state('2026-03-06T15:00:00Z').limit, 5);
  assert.match(state('2026-03-08T15:00:00Z').reason, /rest/i);
  assert.match(state('2026-03-09T12:59:59Z').reason, /hours/i);
  assert.deepEqual(state('2026-03-09T13:00:00Z'), { limit: 8, sentToday: 0, reason: null });
  assert.match(state('2026-03-09T21:00:00Z').reason, /hours/i);
  assert.equal(state('2026-03-13T14:00:00Z').limit, 20);
  assert.equal(state('2026-04-01T14:00:00Z').limit, 25);
  assert.equal(state('2026-04-01T14:00:00Z', { dailyLimit: 9 }).limit, 9);
  assert.match(state('2026-03-09T15:00:00Z', { sentToday: 8 }).reason, /limit/i);
  const previousDay = { sentToday: 8, lastResetAt: new Date('2026-03-09T03:59:59Z') };
  assert.deepEqual(state('2026-03-09T15:00:00Z', previousDay), { limit: 8, sentToday: 0, reason: null });
});

test('warmup holds above 2% bounces, at 0.3% complaints, and without sender outcomes', () => {
  const time = '2026-03-09T15:00:00Z';
  assert.equal(state(time, {}, { accepted: 0 }).reason, null);
  assert.equal(state(time, {}, { bounced: 20, complaints: 2 }).reason, null);
  assert.match(state(time, {}, { bounced: 21 }).reason, /bounce/i);
  assert.match(state(time, {}, { complaints: 3 }).reason, /complaint/i);
  assert.match(warmupState(plan, account, undefined, new Date(time), 'UTC').reason, /unavailable/i);
  assert.equal(state(time, {}, { complaints: 100 }, { enabled: false }).limit, account.dailyLimit);
});

test('warmup is inert without explicit secondary workspace opt-in', async () => {
  const original = process.env;
  try {
    for (const [flag, workspace] of [
      ['false', 'sales'],
      ['true', ''],
      ['true', ' Primary '],
    ]) {
      process.env = { ...original, OUTBOUNDOS_REVENUE_TOOLS: flag, OUTBOUNDOS_WORKSPACE_ID: workspace };
      assert.equal(await loadWarmup(null, 1), null);
      assert.deepEqual(await warmupReport(null), { available: false });
      await assert.rejects(saveWarmup(null, 1, settings), { statusCode: 404 });
    }
  } finally {
    process.env = original;
  }
});
