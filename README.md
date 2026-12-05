# ShipGate

**A go / no-go release verdict for every Jira fix version — in the issue panel, in Rovo Chat, and in any MCP client.**

ShipGate is an Atlassian Forge app that replaces the "are we ready to ship?"
meeting with a computed, evidence-backed verdict. Release readiness is decided
from data that already lives in Jira — open blockers, stale issues, slipped
release dates — assembled at the moment of decision.

## Three surfaces, one engine

1. **Jira issue panel** — open any issue and see the verdict for its fix
   version: GO, NO-GO, or CONDITIONAL, with a 0–100 readiness score and the
   reasons behind it.
2. **Rovo agent** — ask "Is version v1.1 ready to ship?" in Rovo Chat and get
   the same verdict, score, and blocking issues in plain language.
3. **Rovo MCP server** — the tools `assess-release` and
   `list-release-blockers` are exposed through a `rovo:mcp` module, so any
   MCP-compatible AI client can ask the same question and get the same answer.

All three surfaces read one assessment object: one verdict, computed once, from the same evidence.

## How the score works

Start at 100. Subtract, with caps: open blockers −25 each (max −50) ·
high-priority open issues −8 each (max −24) · open bugs −4 each (max −16) ·
stale issues, untouched 14+ days, −3 each (max −12) · unassigned open issues
−2 each (max −8) · overdue unreleased version −15. Any open blocker, or a
score under 50, means NO-GO; zero open issues means GO; anything else is
CONDITIONAL. Every verdict lists its top reasons — a score you cannot
interrogate is just another gut feeling.

## Install

Judges and testers can install the production build on their own Jira site
from the link in the project's Devpost page (Atlassian Developer Console
sharing link, Jira product).

## Tech

Forge (Node 24) · `jira:issuePanel` (UI Kit, `render: native`) ·
`rovo:agent` · `rovo:mcp` with `app.rovo` discovery metadata · Jira Cloud
REST API (JQL, paginated) · single read-only scope `read:jira-work`.
The app stores no data — see [PRIVACY.md](PRIVACY.md).

## Support & legal

- Support: [SUPPORT.md](SUPPORT.md) · issues welcome
- Privacy: [PRIVACY.md](PRIVACY.md)
- Terms: [TERMS.md](TERMS.md)

Built for Atlassian Codegeist 2026 (Software Teams).
