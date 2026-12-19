import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import {
  isSameZonedDay,
  workspaceTzOffsetMinutes,
  zonedDateKey,
  zonedParts,
  zonedTimeToUtc,
} from '../src/utils/workspaceTime.js';

describe('workspace time zone helpers', () => {
  test('reads calendar fields in the given zone', () => {
    const instant = new Date('2026-09-20T18:45:00.000Z');
    assert.deepEqual(
      { ...zonedParts(instant, 'Asia/Kolkata'), seconds: undefined },
      { year: 2026, month: 8, day: 21, hours: 0, minutes: 15, seconds: undefined, weekday: 1 },
    );
    assert.equal(zonedDateKey(instant, 'UTC'), '2026-09-20');
    assert.equal(zonedDateKey(instant, 'Asia/Kolkata'), '2026-09-21');
  });

  test('finds the instant a wall-clock time happens, including fractional offsets', () => {
    assert.equal(
      zonedTimeToUtc(2026, 8, 21, 0, 0, 'Asia/Kolkata').toISOString(),
      '2026-09-20T18:30:00.000Z',
    );
    assert.equal(
      zonedTimeToUtc(2026, 0, 1, 0, 0, 'America/New_York').toISOString(),
      '2026-01-01T05:00:00.000Z',
    );
  });

  test('stays exact across a daylight-saving change', () => {
    // New York moves from EST (-5) to EDT (-4) on 8 March 2026.
    assert.equal(
      zonedTimeToUtc(2026, 2, 7, 0, 0, 'America/New_York').toISOString(),
      '2026-03-07T05:00:00.000Z',
    );
    assert.equal(
      zonedTimeToUtc(2026, 2, 9, 0, 0, 'America/New_York').toISOString(),
      '2026-03-09T04:00:00.000Z',
    );
  });

  test('rolls over out-of-range fields like Date.UTC', () => {
    // Month -1 of 2026 is December 2025.
    assert.equal(
      zonedTimeToUtc(2026, -1, 1, 0, 0, 'UTC').toISOString(),
      '2025-12-01T00:00:00.000Z',
    );
  });

  test('moves midnight forward when a daylight-saving change skips it', () => {
    const midnight = zonedTimeToUtc(2026, 8, 6, 0, 0, 'America/Santiago');
    assert.equal(midnight.toISOString(), '2026-09-06T04:00:00.000Z');
    assert.equal(zonedDateKey(midnight, 'America/Santiago'), '2026-09-06');
  });

  test('compares days in the zone, not in UTC', () => {
    const a = new Date('2026-09-20T18:29:59.000Z');
    const b = new Date('2026-09-20T18:30:01.000Z');
    assert.equal(isSameZonedDay(a, b, 'Asia/Kolkata'), false);
    assert.equal(isSameZonedDay(a, b, 'UTC'), true);
  });

  test('reports offsets in the browser convention', () => {
    assert.equal(workspaceTzOffsetMinutes(new Date('2026-09-20T00:00:00Z'), 'Asia/Kolkata'), -330);
    assert.equal(workspaceTzOffsetMinutes(new Date('2026-09-20T00:00:00Z'), 'UTC'), 0);
  });
});

describe('lead-local send time', () => {
  test('schedules 09:30 in the lead\'s country, today if still ahead', async () => {
    const { getOptimalSendTime } = await import('../src/utils/timezone.js');
    // 07:00 UTC is 12:30 in India, so India's 09:30 has passed: tomorrow.
    const now = new Date('2026-09-20T07:00:00.000Z');
    assert.equal(getOptimalSendTime('India', now).toISOString(), '2026-09-21T04:00:00.000Z');
    // 07:00 UTC is 08:00 in the UK (offset table uses +0), so 09:30 is today.
    assert.equal(getOptimalSendTime('United Kingdom', now).toISOString(), '2026-09-20T09:30:00.000Z');
    // US uses -6: 07:00 UTC is 01:00 there, so 09:30 local is 15:30 UTC today.
    assert.equal(getOptimalSendTime('USA', now).toISOString(), '2026-09-20T15:30:00.000Z');
  });

  test('treats an unknown country as UTC', async () => {
    const { getOptimalSendTime } = await import('../src/utils/timezone.js');
    const now = new Date('2026-09-20T10:00:00.000Z');
    assert.equal(getOptimalSendTime('Atlantis', now).toISOString(), '2026-09-21T09:30:00.000Z');
  });
});
