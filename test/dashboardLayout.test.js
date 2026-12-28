import { test } from 'node:test';
import assert from 'node:assert/strict';
import { defaultDashboardLayout, validateDashboardLayout, moveDashboardWidget } from '../shared/dashboardLayout.js';
import { analyticsWindow } from '../src/utils/analyticsWindow.js';

test('channel totals follow server coverage and prioritize configured issues', async () => {
  const { channelSummary } = await import('../web/src/lib/channel-summary.ts');
  const order = ['whatsapp', 'email', 'imessage', 'telegram', 'webchat'];
  const health = {
    whatsapp: { status: 'ready', total: 1 },
    email: { status: 'limited', total: 2 },
    imessage: { status: 'offline', total: 0 },
    telegram: { status: 'offline', total: 1 },
  };
  const first = channelSummary(health, order);
  assert.equal(first.ready, 1);
  assert.deepEqual(first.rows.map(row => row.state), ['offline', 'limited', 'ready', 'unused']);
  const all = channelSummary(Object.fromEntries(order.map(id => [id, { status: 'ready', total: 1 }])), order);
  assert.equal(all.ready, 5);
  assert.equal(all.rows.length, 5);
});

test('layout validation rejects corrupt, duplicate and unknown widgets', () => {
  const layout = defaultDashboardLayout('analytics');
  assert.deepEqual(validateDashboardLayout('analytics', layout), layout);
  for (const change of [
    { ...layout, version: 2 },
    { ...layout, widgets: layout.widgets.slice(1) },
    { ...layout, widgets: layout.widgets.map((w, i) => i === 1 ? layout.widgets[0] : w) },
    { ...layout, widgets: layout.widgets.map((w, i) => i === 0 ? { ...w, id: 'evil' } : w) },
    { ...layout, widgets: layout.widgets.map((w, i) => i === 0 ? { ...w, width: 99 } : w) },
    { ...layout, widgets: layout.widgets.map((w, i) => i === 0 ? { ...w, visible: 'false' } : w) },
  ]) assert.throws(() => validateDashboardLayout('analytics', change));
  assert.throws(() => defaultDashboardLayout('__proto__'));
});
test('moving widgets preserves visibility and size without mutating the source', () => {
  const layout = defaultDashboardLayout('analytics');
  layout.widgets[0].visible = false;
  layout.widgets[0].width = 1;
  const moved = moveDashboardWidget(layout, 'outreach', 'team');
  assert.equal(moved.widgets.at(-1).id, 'outreach');
  assert.equal(moved.widgets.at(-1).width, 1);
  assert.equal(moved.widgets.at(-1).visible, false);
  assert.equal(layout.widgets[0].id, 'outreach');
  assert.equal(moveDashboardWidget(layout, 'missing', 'team'), layout);
  assert.equal(moveDashboardWidget(layout, 'team', 'team'), layout);
});
test('analytics periods include today and distinguish 14 days from 30', () => {
  const now = new Date('2026-10-03T00:30:00Z');
  const window = analyticsWindow({ range: '14d', tzOffset: '-330' }, 30, now);
  assert.equal(window.start.toISOString(), '2026-09-19T18:30:00.000Z');
  assert.equal(window.end.toISOString(), '2026-10-03T18:30:00.000Z');
  assert.equal(analyticsWindow({ range: 'all' }, 30, now).start, null);
  assert.equal(analyticsWindow({}, null, now).start, null);
  assert.equal(analyticsWindow({ days: 'garbage' }, 30, now).days, 30);
});

test('the first campaign checklist links to setup, import, drafting and review without a launch action', async () => {
  const { firstCampaign } = await import('../web/src/lib/first-campaign.ts');
  const input = { profile: false, emailVerified: 0, whatsappConfigured: 0, leads: 0 };
  function target(snapshot) {
    const plan = firstCampaign(snapshot);
    return plan.steps[plan.next].to;
  }
  assert.equal(target(input), '/setup?step=business');
  input.profile = true;
  assert.equal(target(input), '/setup?step=channels');
  input.emailVerified = 1;
  assert.equal(target(input), '/import?setup=sources');
  input.leads = 4;
  assert.equal(target(input), '/campaigns?create=1');
  assert.equal(target({ ...input, emailVerified: 0, whatsappConfigured: 1 }), '/campaigns?create=1');
  input.latest = { id: 7, status: 'draft' };
  assert.equal(target(input), '/campaigns?id=7');
  assert.equal(firstCampaign(input).count, 4);
  assert.equal(target({ ...input, emailVerified: 0 }), '/setup?step=channels');
  for (const status of ['scheduled', 'running', 'paused', 'completed']) {
    assert.equal(firstCampaign({ ...input, latest: { id: 7, status } }), null);
  }
});

test('country defaults are explicit, editable and include the local reporting options', async () => {
  const { regionalDefaults, regionalOptions } = await import('../web/src/lib/workspace-region.ts');
  assert.deepEqual(regionalDefaults(' canada '), {
    BUSINESS_COUNTRY: 'Canada', BUSINESS_TIMEZONE: 'America/Toronto',
    BUSINESS_CURRENCY: 'CAD', DEFAULT_COUNTRY_CODE: '1',
  });
  assert.equal(regionalDefaults('India').DEFAULT_COUNTRY_CODE, '91');
  assert.equal(regionalDefaults(''), undefined);
  assert.ok(regionalOptions('BUSINESS_TIMEZONE', 'UTC').includes('Asia/Kolkata'));
  assert.ok(regionalOptions('BUSINESS_CURRENCY', 'CAD').includes('CAD'));
  const { firstCampaign } = await import('../web/src/lib/first-campaign.ts');
  assert.equal(firstCampaign({ leads: 1200, leadSource: false }).steps[2].done, false);
});
