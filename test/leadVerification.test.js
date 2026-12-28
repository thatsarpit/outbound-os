import test from 'node:test';
import assert from 'node:assert/strict';
import {
  emailCheckSummary, verificationSelection, verdictLabels,
} from '../web/src/lib/lead-verification.ts';
import { sameFilters, viewFiltersFrom } from '../web/src/lib/saved-views.ts';

test('lead verification badges separate missing, unchecked, unknown and zero-score outcomes', () => {
  const lead = { email: 'buyer@example.test' };
  assert.equal(emailCheckSummary({ email: '  ' }), null);
  assert.equal(emailCheckSummary(lead).label, 'Unchecked');
  assert.equal(emailCheckSummary({ ...lead, emailVerification: { status: 'new_kind' } }).label, 'Unknown');
  assert.deepEqual(emailCheckSummary({ ...lead, emailVerification: {
    status: 'invalid', reasonText: 'Permanent delivery failure.', score: 0,
  } }), { label: 'Invalid', reason: 'Permanent delivery failure.', score: 0 });
  assert.equal(emailCheckSummary({ ...lead, emailVerification: { status: 'unknown', score: 101 } }).score, null);
});

test('the saved email filter survives a page change without conflating verdicts', () => {
  for (const emailVerdict of Object.keys(verdictLabels)) {
    const saved = viewFiltersFrom({ page: 4, emailVerdict });
    assert.deepEqual(saved, { emailVerdict });
    assert.equal(sameFilters(saved, viewFiltersFrom({ page: 1, emailVerdict })), true);
    assert.equal(sameFilters(saved, {}), false);
  }
});

test('verification uses explicit selected IDs and never passes exclusion IDs as a batch', () => {
  const page = [{ id: 1, email: 'a@example.test' }, { id: 2, email: 'b@example.test' }, { id: 3, email: null }];
  const matching = { all: true, ids: new Set([1]) };
  assert.equal(verificationSelection(matching, page, 100), null);
  assert.deepEqual(verificationSelection(matching, page, page.length), [2]);
  const explicit = { all: false, ids: new Set([2, 3, 41]) };
  assert.deepEqual(verificationSelection(explicit, page, 100), [2, 41]);
  assert.deepEqual([...explicit.ids], [2, 3, 41]);
});
