// Unit tests for the ShipGate scoring engine. Run: npm test
// Fixtures mirror the shape of Jira REST issue objects the engine reads.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { assess, isBlocker } from '../src/scoring.js';

const NOW = Date.parse('2026-12-13T00:00:00Z');
const fresh = new Date(NOW - 60_000).toISOString();
const staleDate = new Date(NOW - 15 * 24 * 60 * 60 * 1000).toISOString();

let seq = 0;
function issue(over = {}) {
  seq += 1;
  return {
    key: `SHIP-${seq}`,
    fields: {
      summary: `issue ${seq}`,
      status: { name: 'To Do', statusCategory: { key: 'new' } },
      priority: { name: 'Medium' },
      issuetype: { name: 'Task' },
      labels: [],
      assignee: { displayName: 'Dev' },
      updated: fresh,
      ...over,
    },
  };
}
const done = (over = {}) =>
  issue({ status: { name: 'Done', statusCategory: { key: 'done' } }, ...over });
const blocker = (over = {}) => issue({ priority: { name: 'Highest' }, ...over });

test('all issues done -> GO 100 (the v1.0 demo case)', () => {
  const a = assess([done(), done(), done()], null, NOW);
  assert.equal(a.verdict, 'GO');
  assert.equal(a.score, 100);
  assert.equal(a.open, 0);
});

test('empty version -> CONDITIONAL, never GO', () => {
  const a = assess([], null, NOW);
  assert.equal(a.verdict, 'CONDITIONAL');
  assert.equal(a.score, 100);
  assert.match(a.reasons[0], /No issues carry this fix version/);
});

test('one open blocker -> NO-GO, -25', () => {
  const a = assess([blocker(), done()], null, NOW);
  assert.equal(a.verdict, 'NO-GO');
  assert.equal(a.score, 75);
  assert.equal(a.blockers, 1);
});

test('blocker label counts even at Medium priority', () => {
  assert.equal(isBlocker(issue({ labels: ['Blocker'] })), true);
  assert.equal(isBlocker(issue({ labels: ['blocking'] })), true);
  assert.equal(isBlocker(issue()), false);
});

test('done blocker does not block', () => {
  const a = assess([done({ priority: { name: 'Highest' } })], null, NOW);
  assert.equal(a.verdict, 'GO');
  assert.equal(a.blockers, 0);
});

test('deduction caps: blockers -50, high -24, bugs -16, stale -12, unassigned -8', () => {
  const issues = [
    blocker(), blocker(), blocker(), // 3 x 25 -> capped 50
    ...Array.from({ length: 5 }, () => issue({ priority: { name: 'High' } })), // capped 24
    ...Array.from({ length: 6 }, () => issue({ issuetype: { name: 'Bug' } })), // capped 16
    ...Array.from({ length: 6 }, () => issue({ updated: staleDate })), // capped 12
    ...Array.from({ length: 6 }, () => issue({ assignee: null })), // capped 8
  ];
  const a = assess(issues, null, NOW);
  assert.equal(a.score, 0); // 100 - 50 - 24 - 16 - 12 - 8 = -10, clamped
  assert.equal(a.verdict, 'NO-GO');
});

test('score under 50 without blockers -> NO-GO', () => {
  const issues = [
    ...Array.from({ length: 3 }, () => issue({ priority: { name: 'High' } })), // -24
    ...Array.from({ length: 4 }, () => issue({ issuetype: { name: 'Bug' } })), // -16
    ...Array.from({ length: 4 }, () => issue({ updated: staleDate })), // -12
  ];
  const a = assess(issues, null, NOW);
  assert.equal(a.score, 48);
  assert.equal(a.blockers, 0);
  assert.equal(a.verdict, 'NO-GO');
});

test('open non-blocking work -> CONDITIONAL with exact score', () => {
  const a = assess(
    [issue({ priority: { name: 'High' } }), issue({ issuetype: { name: 'Bug' } }), done()],
    null,
    NOW,
  );
  assert.equal(a.score, 100 - 8 - 4);
  assert.equal(a.verdict, 'CONDITIONAL');
});

test('overdue unreleased version -> -15, only when version info is known', () => {
  const issues = [issue()];
  const withInfo = assess(issues, { overdue: true, releaseDate: '2026-12-01' }, NOW);
  const withoutInfo = assess(issues, null, NOW);
  assert.equal(withoutInfo.score - withInfo.score, 15);
  assert.match(withInfo.reasons.join(' '), /Release date 2026-12-01 has passed/);
});

test('stale boundary: 14 days exactly is not stale, 14 days + 1ms is', () => {
  const at = (ms) => new Date(NOW - ms).toISOString();
  const day = 24 * 60 * 60 * 1000;
  assert.equal(assess([issue({ updated: at(14 * day) })], null, NOW).stale, 0);
  assert.equal(assess([issue({ updated: at(14 * day + 1) })], null, NOW).stale, 1);
});

test('high-priority blocker is not double-counted as high', () => {
  const a = assess([issue({ priority: { name: 'High' }, labels: ['blocker'] })], null, NOW);
  assert.equal(a.blockers, 1);
  assert.equal(a.highPriorityOpen, 0);
  assert.equal(a.score, 75);
});

test('counts and top lists are reported for the surfaces', () => {
  const a = assess([blocker(), issue({ assignee: null }), done()], null, NOW);
  assert.equal(a.total, 3);
  assert.equal(a.done, 1);
  assert.equal(a.open, 2);
  assert.equal(a.unassigned, 1);
  assert.equal(a.topBlockers.length, 1);
  assert.ok(a.reasons.length <= 4);
});
