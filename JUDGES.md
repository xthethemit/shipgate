# ShipGate — Judge instructions (Codegeist 2026)

Everything below is checkable in ~10 minutes. No paid plan needed.

## 1. Install

Install the production build on your own Jira site from the sharing link in
the project's Devpost page (Atlassian Developer Console sharing link, Jira
product). The app requests a single read-only scope, `read:jira-work`, and
stores no data (see [PRIVACY.md](PRIVACY.md)).

## 2. Verify the scoring engine from code (2 minutes, no Jira needed)

The verdict math is a pure module, `src/scoring.js`, with no Forge or Jira
imports. Its unit tests pin every rule:

```bash
npm ci
npm test
```

Expected: **12 tests, 12 pass.** The cases cover: all-done → GO 100;
empty version → CONDITIONAL (never GO); open blocker → NO-GO −25;
blocker by label; done blocker ignored; every deduction cap
(blockers −50, high −24, bugs −16, stale −12, unassigned −8); score < 50
without blockers → NO-GO; overdue unreleased version −15; the exact
14-day stale boundary; no double-counting a high-priority blocker.

Dependencies are pinned to exact versions in `package.json` with a
committed `package-lock.json`, so `npm ci` reproduces the build tree.

## 3. Verify live in Jira (5 minutes)

1. In any Jira project, create a fix version (e.g. `2.4.0`) and put a few
   issues in it.
2. Open one of those issues: the **ShipGate — Go / No-Go** panel shows the
   verdict, the 0–100 score, and the top reasons for that version.
3. Expected numbers you can force:
   - Mark every issue in the version Done → **GO, 100/100**.
   - Reopen one issue and set its priority to Highest (or add the label
     `blocker`) → **NO-GO**, score drops by 25 for that blocker.
   - A version with no issues at all → **CONDITIONAL**, with the reason
     "No issues carry this fix version" — an empty version is never GO.
   - Set the version's release date in the past without marking it
     released → a further **−15** and an overdue reason line.
4. Ask Rovo Chat "Is version 2.4.0 ready to ship?" — the ShipGate agent
   answers with the same verdict and score, computed by the same engine.
5. The same two tools (`assess-release`, `list-release-blockers`) are
   exposed through the `rovo:mcp` module in `manifest.yml` for any
   MCP-compatible client.

## 4. Scoring rules, exactly as implemented

Start at 100. Subtract, with caps: open blockers −25 each (max −50) ·
high-priority open issues −8 each (max −24) · open bugs −4 each
(max −16) · stale issues, untouched 14+ days, −3 each (max −12) ·
unassigned open issues −2 each (max −8) · overdue unreleased version
−15. Any open blocker, or a score under 50, means NO-GO. A version whose
issues are all done means GO; an empty version and every other state
mean CONDITIONAL.

Two precision notes:

- **GO requires evidence.** "Zero open issues" only yields GO when the
  version actually contains issues and all of them are done. An empty
  version is CONDITIONAL, so a typo'd version name can never read as GO.
- **The overdue −15 needs the project.** It applies when the project key
  is known, so the version's release date can be looked up. The issue
  panel always knows the project. The Rovo agent and MCP tools accept an
  optional `projectKey`; without it they assess the same issues but skip
  the overdue deduction, so pass `projectKey` for a like-for-like score.

## 5. Where things live

- `manifest.yml` — three surfaces: `jira:issuePanel` (UI Kit,
  `render: native`), `rovo:agent` (2 actions), `rovo:mcp` (2 tools).
- `src/scoring.js` — the pure verdict engine (single source of truth).
- `src/index.js` — Jira REST reads (JQL, paginated, max 500 issues) and
  the Forge handlers for all three surfaces.
- `test/scoring.test.mjs` — the 12 engine tests above.
