import { NotConnected } from "../../components/m";

/** No stored test-run summary yet, so this shows what is missing instead of the design's figures (ARC-M6-14). */
export function SoftwareChecks() {
  return <NotConnected title="Software checks" missing="No stored test-run summary yet, so no count is shown." />;
}
