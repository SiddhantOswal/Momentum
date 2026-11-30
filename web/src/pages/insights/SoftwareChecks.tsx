import { Card, NotConnected } from "../../components/m";
import { formatNumber } from "../../lib/api";
import { SectionState } from "./LotState";
import { plantDay, type PageSection, type SoftwareChecksFigures, type SuiteResult } from "./page";

const SUITES: Record<SuiteResult["id"], string> = {
  unit: "Unit tests", evals_offline: "Offline evals", browser: "Browser tests", web_build: "Web build",
};

function result({ status, total, passed, failed, skipped }: SuiteResult) {
  if (status === "not_run") return "Not run";
  const outcome = status === "passed" ? "Passed" : "Failed";
  if (total === null || passed === null) return outcome;
  const parts = [`${formatNumber(passed)} of ${formatNumber(total)} passed`];
  if (failed) parts.push(`${formatNumber(failed)} failed`);
  if (skipped) parts.push(`${formatNumber(skipped)} skipped`);
  // A run can fail with every counted test passing, for example when the runner itself exits with an error.
  if (status === "failed" && !failed) parts.push("run failed");
  return parts.join(", ");
}

/** The test run recorded for the released commit (config/release-checks.json). */
export function SoftwareChecks({ checks }: { checks: PageSection<SoftwareChecksFigures> }) {
  if (checks.status === "unavailable" && checks.reason === "not_connected") {
    return <NotConnected title="Software checks" missing="No test run is recorded for this release, so no count is shown." />;
  }
  return (
    <Card title="Software checks">
      {checks.status === "ready"
        ? (
          <>
            <ul className="in-suites" aria-label="Test suites">
              {checks.data.suites.map((suite) => (
                <li key={suite.id}><span>{SUITES[suite.id]}</span><span>{result(suite)}</span></li>
              ))}
            </ul>
            <p className="lb in-note">Run {plantDay(checks.data.testedAt)} on commit {checks.data.testedCommit.slice(0, 7)}. Software tests, not plant validation.</p>
          </>
        )
        : <SectionState section={checks} card="software checks" reading="Reading the test run…"
          empty="No test run is recorded." unavailable="The test run could not be read." />}
    </Card>
  );
}
