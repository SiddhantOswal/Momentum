import { NotConnected } from "../../components/m";

/** The card check reports no page count or size yet, so this shows what is missing instead of the design's figures (ARC-M6-14). */
export function ApprovedJobCard() {
  return <NotConnected title="Approved job card" missing="The card check does not return a page count or file size yet." />;
}
