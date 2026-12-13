// Pure scoring engine for ShipGate — no Forge or Jira imports, so the
// verdict math can be unit-tested directly (see test/scoring.test.mjs).
// src/index.js feeds it live Jira issues; the rules here are the single
// source of truth for all three surfaces (panel, Rovo agent, MCP).

export const STALE_DAYS = 14;

export function isDone(issue) {
  return issue.fields?.status?.statusCategory?.key === 'done';
}

function isInProgress(issue) {
  return issue.fields?.status?.statusCategory?.key === 'indeterminate';
}

function isBug(issue) {
  return (issue.fields?.issuetype?.name || '').toLowerCase() === 'bug';
}

export function isBlocker(issue) {
  const priority = issue.fields?.priority?.name || '';
  const labels = (issue.fields?.labels || []).map((l) => String(l).toLowerCase());
  return priority === 'Highest' || labels.includes('blocker') || labels.includes('blocking');
}

function isStale(issue, now) {
  const updated = issue.fields?.updated ? Date.parse(issue.fields.updated) : NaN;
  if (Number.isNaN(updated)) return false;
  return now - updated > STALE_DAYS * 24 * 60 * 60 * 1000;
}

// issues: raw Jira issue objects (fields: status, priority, issuetype,
// labels, assignee, updated). vInfo: { overdue, releaseDate } or null —
// null when no projectKey was supplied, in which case the overdue
// deduction cannot apply. now: injectable clock for tests.
export function assess(issues, vInfo, now = Date.now()) {
  const open = issues.filter((i) => !isDone(i));
  const blockers = open.filter(isBlocker);
  const highOpen = open.filter(
    (i) => (i.fields?.priority?.name || '') === 'High' && !isBlocker(i),
  );
  const openBugs = open.filter(isBug);
  const stale = open.filter((i) => isStale(i, now));
  const unassigned = open.filter((i) => !i.fields?.assignee);
  const inProgress = open.filter(isInProgress);

  let score = 100;
  score -= Math.min(50, blockers.length * 25);
  score -= Math.min(24, highOpen.length * 8);
  score -= Math.min(16, openBugs.length * 4);
  score -= Math.min(12, stale.length * 3);
  score -= Math.min(8, unassigned.length * 2);
  if (vInfo?.overdue) score -= 15;
  score = Math.max(0, Math.min(100, score));

  let verdict;
  if (issues.length === 0) verdict = 'CONDITIONAL';
  else if (blockers.length > 0 || score < 50) verdict = 'NO-GO';
  else if (open.length === 0) verdict = 'GO';
  else verdict = 'CONDITIONAL';

  const reasons = [];
  if (issues.length === 0) {
    reasons.push('No issues carry this fix version. Check the version name before trusting this verdict.');
  }
  if (blockers.length > 0) {
    reasons.push(
      `${blockers.length} blocker(s) still open — top: ${blockers[0].key} (${blockers[0].fields?.status?.name || 'open'}).`,
    );
  }
  if (highOpen.length > 0) {
    reasons.push(`${highOpen.length} high-priority issue(s) still open.`);
  }
  if (openBugs.length > 0) {
    reasons.push(`${openBugs.length} open bug(s) in this version.`);
  }
  if (vInfo?.overdue) {
    reasons.push(`Release date ${vInfo.releaseDate} has passed and the version is not marked released.`);
  }
  if (stale.length > 0) {
    reasons.push(`${stale.length} open issue(s) untouched for ${STALE_DAYS}+ days.`);
  }
  if (unassigned.length > 0) {
    reasons.push(`${unassigned.length} open issue(s) have no assignee.`);
  }
  if (verdict === 'GO') {
    reasons.push(`All ${issues.length} issue(s) in this version are done.`);
  }

  const brief = (i) => ({
    key: i.key,
    summary: i.fields?.summary,
    status: i.fields?.status?.name,
    priority: i.fields?.priority?.name,
    type: i.fields?.issuetype?.name,
  });

  return {
    verdict,
    score,
    total: issues.length,
    done: issues.length - open.length,
    open: open.length,
    inProgress: inProgress.length,
    blockers: blockers.length,
    highPriorityOpen: highOpen.length,
    openBugs: openBugs.length,
    stale: stale.length,
    unassigned: unassigned.length,
    versionInfo: vInfo,
    reasons: reasons.slice(0, 4),
    topBlockers: blockers.slice(0, 5).map(brief),
    topOpen: open.slice(0, 5).map(brief),
  };
}
