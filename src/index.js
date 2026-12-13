import api, { route } from '@forge/api';
import Resolver from '@forge/resolver';
import { assess, isBlocker, isDone } from './scoring.js';

const resolver = new Resolver();

const MAX_ISSUES = 500;
const PAGE_SIZE = 100;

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
