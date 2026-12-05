import React, { useCallback, useEffect, useState } from 'react';
import ForgeReconciler, { Button, Lozenge, SectionMessage, Stack, Text } from '@forge/react';
import { invoke } from '@forge/bridge';

const APPEARANCE = { GO: 'success', 'NO-GO': 'error', CONDITIONAL: 'warning' };
const LOZENGE = { GO: 'success', 'NO-GO': 'removed', CONDITIONAL: 'inprogress' };

const Assessment = ({ a }) => {
  if (a.error) {
    return (
      <SectionMessage title={`Version ${a.version}`} appearance="warning">
        <Text>Could not assess this version: {a.error}</Text>
      </SectionMessage>
    );
  }
  return (
    <SectionMessage
      title={`Version ${a.version} — ${a.verdict} · score ${a.score}/100`}
      appearance={APPEARANCE[a.verdict] || 'information'}
    >
      <Stack space="space.100">
        <Text>
          {a.done}/{a.total} done · {a.open} open ({a.inProgress} in progress) · {a.blockers}{' '}
          blocker(s) · {a.openBugs} open bug(s)
          {a.versionInfo?.releaseDate ? ` · release date ${a.versionInfo.releaseDate}` : ''}
          {a.versionInfo?.overdue ? ' · OVERDUE' : ''}
        </Text>
        {(a.reasons || []).map((r, idx) => (
          <Text key={idx}>• {r}</Text>
        ))}
        {(a.topBlockers || []).length > 0 ? (
          <Text>
            Blocking: {a.topBlockers.map((b) => `${b.key} (${b.status})`).join(', ')}
          </Text>
        ) : null}
      </Stack>
    </SectionMessage>
  );
};

const App = () => {
  const [release, setRelease] = useState(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(() => {
    setLoading(true);
    invoke('getRelease')
      .then(setRelease)
      .catch((e) => setRelease({ error: String(e) }))
      .finally(() => setLoading(false));
  }, []);

  useEffect(load, [load]);

  if (loading) {
    return <Text>Loading release verdict…</Text>;
  }

  if (release?.error) {
    return (
      <SectionMessage title="ShipGate" appearance="warning">
        <Text>{release.error}</Text>
      </SectionMessage>
    );
  }

  if (!release?.issueKey) {
    return (
      <SectionMessage title="ShipGate" appearance="information">
        <Text>{release?.note || 'Open this panel from a Jira issue.'}</Text>
      </SectionMessage>
    );
  }

  const assessments = release.assessments || [];
  return (
    <Stack space="space.200">
      <Text>
        {release.issueKey} — {release.summary || ''}{' '}
        <Lozenge appearance="default">{release.status || ''}</Lozenge>
      </Text>
      {assessments.length === 0 ? (
        <SectionMessage title="No fix version" appearance="information">
          <Text>
            This issue has no fix version yet. Assign one and ShipGate will score the release.
          </Text>
        </SectionMessage>
      ) : (
        assessments.map((a) => <Assessment key={a.version} a={a} />)
      )}
      <Text>
        Deeper dive: ask the ShipGate agent in Rovo Chat — “Is version X ready to ship?”
      </Text>
      <Button onClick={load}>Refresh verdict</Button>
    </Stack>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
