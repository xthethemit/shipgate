import api, { route } from '@forge/api';
import Resolver from '@forge/resolver';

const resolver = new Resolver();

const MAX_ISSUES = 500;
const PAGE_SIZE = 100;
const STALE_DAYS = 14;

function jqlForVersion(version, projectKey) {
  const parts = [`fixVersion = "${String(version).replace(/"/g, '')}"`];
  if (projectKey) {
    parts.push(`project = ${String(projectKey).replace(/[^A-Za-z0-9]/g, '')}`);
  }
  return parts.join(' AND ');
}

async function searchAllIssues(jql) {
  const fields = [
    'summary',
    'status',
    'priority',
    'issuetype',
    'labels',
    'assignee',
    'updated',
    'duedate',
  ];
  const issues = [];
  let nextPageToken;
  // The /rest/api/3/search/jql endpoint paginates with nextPageToken.
  for (let page = 0; page < MAX_ISSUES / PAGE_SIZE; page += 1) {
    const body = { jql, fields, maxResults: PAGE_SIZE };
    if (nextPageToken) body.nextPageToken = nextPageToken;
    const res = await api.asApp().requestJira(route`/rest/api/3/search/jql`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      const text = await res.text();
      throw new Error(`Jira search failed (${res.status}): ${text.slice(0, 300)}`);
    }
    const data = await res.json();
    issues.push(...(data.issues || []));
    if (data.isLast || !data.nextPageToken || (data.issues || []).length === 0) break;
    nextPageToken = data.nextPageToken;
  }
  return issues;
}

function isDone(issue) {
  return issue.fields?.status?.statusCategory?.key === 'done';
}

function isInProgress(issue) {
  return issue.fields?.status?.statusCategory?.key === 'indeterminate';
}

function isBug(issue) {
  return (issue.fields?.issuetype?.name || '').toLowerCase() === 'bug';
}

function isBlocker(issue) {
  const priority = issue.fields?.priority?.name || '';
  const labels = (issue.fields?.labels || []).map((l) => String(l).toLowerCase());
  return priority === 'Highest' || labels.includes('blocker') || labels.includes('blocking');
}

function isStale(issue, now) {
  const updated = issue.fields?.updated ? Date.parse(issue.fields.updated) : NaN;
  if (Number.isNaN(updated)) return false;
  return now - updated > STALE_DAYS * 24 * 60 * 60 * 1000;
}

async function versionInfo(version, projectKey) {
  if (!projectKey) return null;
  try {
    const res = await api
      .asApp()
      .requestJira(route`/rest/api/3/project/${projectKey}/versions`);
    if (!res.ok) return null;
    const versions = await res.json();
    const match = (versions || []).find((v) => v.name === version);
    if (!match) return null;
    const now = Date.now();
    return {
      released: !!match.released,
      archived: !!match.archived,
      releaseDate: match.releaseDate || null,
      overdue: !!match.releaseDate && !match.released && Date.parse(match.releaseDate) < now,
    };
  } catch {
    return null;
  }
}

function assess(issues, vInfo) {
  const now = Date.now();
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

function explain(version, a) {
  if (a.verdict === 'GO') {
    return `GO — version ${version} scores ${a.score}/100. ${a.reasons[0] || ''}`;
  }
  if (a.verdict === 'NO-GO') {
    return `NO-GO — version ${version} scores ${a.score}/100. ${a.reasons.join(' ')}`;
  }
  return `CONDITIONAL — version ${version} scores ${a.score}/100. ${a.reasons.join(' ')}`;
}

async function assessVersion(version, projectKey) {
  const [issues, vInfo] = await Promise.all([
    searchAllIssues(jqlForVersion(version, projectKey)),
    versionInfo(version, projectKey),
  ]);
  const a = assess(issues, vInfo);
  return { version, projectKey: projectKey || null, ...a, explanation: explain(version, a) };
}

export async function assessRelease(payload) {
  const { version, projectKey } = payload || {};
  if (!version) throw new Error('A fix version is required.');
  return assessVersion(version, projectKey);
}

export async function listBlockers(payload) {
  const { version, projectKey } = payload || {};
  if (!version) throw new Error('A fix version is required.');
  const issues = await searchAllIssues(jqlForVersion(version, projectKey));
  return {
    version,
    blockers: issues
      .filter((i) => !isDone(i) && isBlocker(i))
      .map((i) => ({
        key: i.key,
        summary: i.fields?.summary,
        status: i.fields?.status?.name,
        priority: i.fields?.priority?.name,
        type: i.fields?.issuetype?.name,
      })),
  };
}

resolver.define('getRelease', async ({ context }) => {
  const issueKey = context?.extension?.issue?.key || null;
  if (!issueKey) {
    return { issueKey: null, note: 'Open this panel from a Jira issue to see its release verdict.' };
  }
  const res = await api
    .asApp()
    .requestJira(route`/rest/api/3/issue/${issueKey}?fields=fixVersions,summary,status,project`);
  if (!res.ok) {
    return { issueKey, error: `Could not read issue (${res.status}).` };
  }
  const issue = await res.json();
  const versions = (issue.fields?.fixVersions || []).map((v) => v.name);
  const projectKey = issue.fields?.project?.key || issueKey.split('-')[0];
  const assessments = [];
  for (const v of versions.slice(0, 3)) {
    try {
      assessments.push(await assessVersion(v, projectKey));
    } catch (e) {
      assessments.push({ version: v, error: String(e).slice(0, 200) });
    }
  }
  return {
    issueKey,
    summary: issue.fields?.summary,
    status: issue.fields?.status?.name,
    versions,
    assessments,
  };
});

export const handler = resolver.getDefinitions();
