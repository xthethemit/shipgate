# ShipGate — Privacy Policy

_Last updated: 5 December 2026_

ShipGate is a Forge app for Jira Cloud that scores the readiness of a fix
version and shows a GO / NO-GO / CONDITIONAL verdict in an issue panel, in a
Rovo agent, and through a Rovo MCP server.

## What ShipGate accesses
ShipGate reads, at request time only, the Jira issues that belong to the fix
version being assessed: summary, status, priority, issue type, labels,
assignee presence, last-updated time, and due date — plus the version's
release date and released state. It uses a single read-only scope:
`read:jira-work`.

## What ShipGate stores
**Nothing.** ShipGate has no database, no app storage, and no external
servers. Every assessment is computed in memory inside Atlassian's Forge
runtime (Runs on Atlassian) and discarded when the request finishes.

## Personal data
ShipGate does not collect, store, transmit, sell, or share personal data. It
does not run analytics or tracking. Issue content is processed only to compute
the readiness score and is never sent outside the Atlassian site where the
app is installed, except when a user of that site explicitly invokes the
ShipGate agent or MCP tools, in which case the computed verdict (counts,
score, reasons, and blocking issue keys/summaries from that same site) is
returned to that user.

## Data removal
Because ShipGate stores nothing, there is nothing to delete. Uninstalling the
app ends all access immediately.

## Contact
Questions about this policy: open an issue at
https://github.com/xthethemit/shipgate/issues or email xthethemit@gmail.com.
