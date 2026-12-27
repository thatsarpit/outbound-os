import test from 'node:test';
import assert from 'node:assert/strict';
import { pipelineDealCoverage, inboxStageOptions, stalePipelineDays, pipelinePage, loadedPipelineLeads, nextPipelinePage } from '../web/src/lib/pipeline-data.ts';
import { pendingTaskDueFilter, taskDateInput, taskDueLabel, taskDuePreset } from '../web/src/lib/task-date.ts';
import { workspaceWallTimeToUtc } from '../web/src/lib/mobile-workspace-time.ts';
import { resolveCapabilityForPath, ROLE_PAGE_CAPABILITIES } from '../web/src/lib/role-shell.ts';

test('pipeline retains server totals and reaches every page beyond the loaded sample', () => {
  const first = pipelinePage({ leads: [{ id: 1 }], total: 125, page: 1, pages: 3 });
  assert.equal(first.total, 125);
  assert.equal(nextPipelinePage(first), 2);
  assert.equal(nextPipelinePage({ ...first, page: 2 }), 3);
  assert.equal(nextPipelinePage({ ...first, page: 3 }), undefined);
  assert.deepEqual(pipelinePage({ leads: [], total: 0, page: 1, pages: 0 }), { leads: [], total: 0, page: 1, pages: 0 });
  for (const value of [undefined, {}, { ...first, total: '125' }, { ...first, leads: null }, { ...first, page: -1 }, { ...first, pages: -1 }, { ...first, total: NaN }]) assert.throws(() => pipelinePage(value), /unavailable|verified/);
});

test('overlapping pipeline pages do not render a customer twice after a concurrent stage update', () => {
  const first = pipelinePage({ leads: [{ id: 1, name: 'One' }, { id: 2, name: 'Old name' }], total: 3, page: 1, pages: 2 });
  const second = pipelinePage({ leads: [{ id: 2, name: 'Updated name' }, { id: 3, name: 'Three' }], total: 3, page: 2, pages: 2 });
  assert.deepEqual(loadedPipelineLeads([first, second]), [{ id: 1, name: 'One' }, { id: 2, name: 'Updated name' }, { id: 3, name: 'Three' }]);
  assert.equal(first.leads[1].name, 'Old name', 'merging does not mutate the query response');
});

test('task date editing round-trips workspace time across date boundaries and DST offsets', () => {
  for (const [time, zone, expected] of [
    ['2026-10-23T20:30:00.000Z', 'Asia/Kolkata', '2026-10-24T02:00'],
    ['2026-07-14T10:30:00.000Z', 'Europe/London', '2026-07-14T11:30'],
    ['2026-12-14T10:30:00.000Z', 'Europe/London', '2026-12-14T10:30'],
    ['2026-10-23T10:00:00.000Z', 'Australia/Adelaide', '2026-10-23T20:30'],
  ]) {
    assert.equal(taskDateInput(time, zone), expected);
    assert.equal(workspaceWallTimeToUtc(taskDateInput(time, zone), zone), time);
  }
  assert.equal(taskDateInput(null, 'UTC'), '');
  assert.equal(taskDueLabel(null, 'UTC'), 'No due date');
  assert.throws(() => taskDateInput('not-a-date', 'UTC'), /invalid due date/);
});

test('desktop and mobile tasks share readable lead access without opening settings permissions', () => {
  assert.equal(resolveCapabilityForPath('/tasks'), 'page.leads');
  assert.equal(resolveCapabilityForPath('/m/tasks'), 'page.leads');
  const deliveryAccess = resolveCapabilityForPath('/delivery');
  assert.equal(deliveryAccess, 'page.campaigns');
  assert.equal(resolveCapabilityForPath('/m/delivery'), deliveryAccess);
  assert.ok(!ROLE_PAGE_CAPABILITIES.agent.includes(deliveryAccess));
  for (const role of ['viewer', 'agent', 'manager', 'admin']) assert.ok(ROLE_PAGE_CAPABILITIES[role].includes(resolveCapabilityForPath('/tasks')));
  assert.ok(!ROLE_PAGE_CAPABILITIES.viewer.includes('page.settings'));
  assert.ok(!ROLE_PAGE_CAPABILITIES.agent.includes('page.team'));
});

test('task presets start from the workspace day across midnight and year boundaries', () => {
  const now = new Date('2026-12-30T20:15:00Z');
  assert.equal(taskDuePreset('tomorrow', 'Asia/Kolkata', now), '2027-01-01T09:00');
  assert.equal(taskDuePreset('tomorrow', 'America/New_York', now), '2026-12-31T09:00');
  assert.equal(taskDuePreset('monday', 'UTC', new Date('2026-11-01T23:45Z')), '2026-11-02T09:00');
  assert.equal(taskDuePreset('monday', 'UTC', new Date('2026-11-02T00:01Z')), '2026-11-09T09:00');
});

test('task presets respect DST transitions and keep the repeated-hour guard', () => {
  const zone = 'America/New_York';
  const spring = new Date('2026-03-08T06:30:00Z');
  assert.equal(taskDuePreset('hour', zone, spring), '2026-03-08T03:30');
  const tomorrow = taskDuePreset('tomorrow', zone, new Date('2026-03-08T04:30:00Z'));
  assert.equal(workspaceWallTimeToUtc(tomorrow, zone), '2026-03-08T13:00:00.000Z');
  const repeated = taskDuePreset('hour', zone, new Date('2026-11-01T04:30Z'));
  assert.throws(() => workspaceWallTimeToUtc(repeated, zone), /daylight-saving/);
});

test('pipeline highlights open records after seven full days without an update', () => {
  const now = Date.parse('2026-12-10T12:00:00Z');
  const age = (updatedAt, status = 'new') => stalePipelineDays({ updatedAt, status }, now);
  assert.equal(age('2026-12-03T12:00:00.001Z'), null);
  for (const status of ['new', 'contacted', 'replied', 'engaged']) {
    assert.equal(age('2026-12-03T17:30:00+05:30', status), 7);
  }
  assert.equal(age('2026-12-01T13:00:00Z'), 8);
  assert.equal(age('2026-11-01T00:00:00Z', 'closed'), null);
  for (const value of [null, undefined, '', 'bad', '2030-12-01T13:00:00Z']) {
    assert.equal(age(value), null);
  }
});

test('inbox can advance conversations without reopening paused, closed or unavailable leads', () => {
  const options = status => inboxStageOptions(status).map(stage => stage.key);
  for (const status of ['new', 'contacted']) assert.deepEqual(options(status), ['replied', 'engaged', 'closed']);
  assert.deepEqual(options('replied'), ['engaged', 'closed']);
  assert.deepEqual(options('engaged'), ['closed']);
  for (const status of ['paused', 'closed', 'wa_unavailable', 'wa_undelivered', 'unknown']) assert.deepEqual(options(status), []);
});

test('pending task links accept supported dates and ignore invalid or all-status filters', () => {
  for (const due of ['overdue', 'today', 'upcoming', 'unscheduled']) {
    const params = new URLSearchParams({ scope: 'mine', due, page: '3' });
    assert.equal(pendingTaskDueFilter(params), due);
    params.set('show', 'all');
    assert.equal(pendingTaskDueFilter(params), undefined);
  }
  for (const query of ['', 'due=', 'due=invalid', 'due=all']) {
    assert.equal(pendingTaskDueFilter(new URLSearchParams(query)), undefined);
  }
});

test('pipeline counts recorded deal values once per loaded lead without adding currencies', () => {
  const pages = [
    { leads: [{ id: 1, dealValue: 0 }, { id: 2, dealValue: null }], total: 600 },
    { leads: [{ id: 2, dealValue: 14.25 }, { id: 3, dealValue: 9200 }, { id: 4 }], total: 600 },
  ];
  const coverage = pipelineDealCoverage(loadedPipelineLeads(pages));
  assert.equal(coverage.recorded, 3);
  assert.equal(coverage.missing, 1);
  assert.deepEqual(coverage.rows.map(row => row.amount), [0, 14.25, 9200, null]);
  const invalid = [null, undefined, NaN, Infinity, -1, '0'].map(dealValue => ({ dealValue }));
  assert.equal(pipelineDealCoverage(invalid).missing, invalid.length);
  assert.deepEqual(pipelineDealCoverage([]), { rows: [], recorded: 0, missing: 0 });
});
