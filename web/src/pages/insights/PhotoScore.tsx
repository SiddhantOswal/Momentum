import { NotConnected } from "../../components/m";

/** No stored photo accuracy run yet, so this shows what is missing instead of the design's figures (ARC-M6-14). */
export function PhotoScore() {
  return <NotConnected title="Photo diagnosis" missing="No stored accuracy run over the ten approved photos yet, so no match count is shown." />;
}
