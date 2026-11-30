import { useEffect, useState } from "react";
import { Button, Card } from "../../components/m";
import { getJson, type Defect, type Result } from "../../lib/api";
import { DEFECT_NAME, DEFECT_ORDER } from "../home/data";
import { LotState, retryOnCard } from "./LotState";
import type { LatestLot } from "./page";

type AttributionRow = { defect: Defect; driverRank: number; driver: string; attributionPts: number; lowConfidence: boolean };
type AttributionResponse = { jobId: string; rows: AttributionRow[] };

// Plain names for the model features, from the driver aliases in risk-evidence-service.js.
const DRIVER_NAME: Record<string, string> = {
  ambient_rh_pct: "Humidity", ambient_temp_c: "Ambient temperature", paper_moisture_pct: "Paper moisture",
  gum_application: "Gum application", gum_viscosity_sec: "Gum viscosity", pasting_pressure: "Pasting pressure",
  drying_hours: "Drying time", roll_temp_c: "Roll temperature", sf_speed_mpm: "Single facer speed",
  print_speed_spm: "Print speed", ink_colors: "Ink colours", ink_coverage_pct: "Ink coverage",
  flute_profile: "Flute profile", paper_type: "Paper type", paper_supplier: "Paper supplier", box_style: "Box style",
  height_mm: "Height", width_mm: "Width", length_mm: "Length", top_liner_gsm: "Top liner", flute_gsm: "Flute paper",
  inner_liner_gsm: "Inner liner", liner_bf: "Liner bursting factor", ply: "Ply", quantity: "Quantity", shift: "Shift",
  sheet_area_m2: "Sheet area", box_weight_kg: "Box weight", rh_band: "Humidity band",
  rh_x_paper_moisture: "Humidity and paper moisture", dew_point_c: "Dew point", recycled_paper_flag: "Recycled paper",
  board_gsm_per_m2: "Board weight", gum_visc_x_roll_temp: "Gum viscosity and roll temperature",
};

/** Signed value exactly as returned, with a true minus sign. */
const signed = (value: number) => `${value > 0 ? "+" : value < 0 ? "−" : ""}${Math.abs(value)}`;

function Rows({ rows }: { rows: AttributionRow[] }) {
  const defects = DEFECT_ORDER.filter((defect) => rows.some((row) => row.defect === defect));
  const [chosen, setChosen] = useState<Defect>(defects[0]);
  const defect = defects.includes(chosen) ? chosen : defects[0];
  const shown = rows.filter((row) => row.defect === defect).sort((a, b) => a.driverRank - b.driverRank);
  const largest = Math.max(...shown.map((row) => Math.abs(row.attributionPts)), Number.EPSILON);
  return (
    <>
      <div className="in-chips" role="group" aria-label="Defect" style={{ marginBottom: 10 }}>
        {defects.map((key) => (
          <button key={key} type="button" className="in-chip" aria-pressed={key === defect} onClick={() => setChosen(key)}>{DEFECT_NAME[key]}</button>
        ))}
      </div>
      <h3 className="sr-only">What moved the {DEFECT_NAME[defect]} estimate</h3>
      <ul style={{ listStyle: "none", margin: 0, padding: 0 }} aria-label={`Attribution for ${DEFECT_NAME[defect]}, percentage points`}>
        {shown.map((row) => {
          const share = (Math.abs(row.attributionPts) / largest) * 45;
          const raises = row.attributionPts > 0;
          return (
            <li key={row.driverRank} className="in-attr">
              <span className="in-driver">
                {DRIVER_NAME[row.driver] ?? row.driver.replaceAll("_", " ")}
                {row.lowConfidence && <small>Low confidence</small>}
              </span>
              <div className="in-axis" aria-hidden="true">
                <i />
                <b style={{ left: raises ? "50%" : `${50 - share}%`, width: `${share}%`, background: raises ? "var(--ac)" : "var(--ok)" }} />
              </div>
              <span className="n" data-testid="attribution-value">{signed(row.attributionPts)}</span>
              <span className="lb" style={{ fontSize: 13 }}>pts</span>
            </li>
          );
        })}
      </ul>
      <div className="lb" style={{ marginTop: 10, fontSize: 13.5 }}>Bars to the right raise {DEFECT_NAME[defect]} risk. Bars to the left lower it.</div>
    </>
  );
}

/** The drivers for one stored job. Keyed by the job, so another lot's rows are never carried over. */
function JobDrivers({ jobId }: { jobId: string }) {
  const [request, setRequest] = useState(0);
  const [answer, setAnswer] = useState<{ request: number; result: Result<AttributionResponse> }>();
  useEffect(() => {
    const controller = new AbortController();
    getJson<AttributionResponse>(`/insights/attribution?jobId=${encodeURIComponent(jobId)}`, controller.signal).then((result) => {
      if (!controller.signal.aborted) setAnswer({ request, result });
    });
    return () => controller.abort();
  }, [jobId, request]);

  const result = answer?.request === request ? answer.result : undefined;
  if (!result) return <p className="lb" role="status" style={{ margin: 0 }}>Reading attribution…</p>;
  if (result.ok && result.data.jobId === jobId && result.data.rows?.length) return <Rows rows={result.data.rows} />;
  // A stored currency does not change on a second read, so a conflict offers no Retry.
  const conflict = !result.ok && result.status === 409;
  return (
    <div className="in-state" role="alert">
      <p className="lb">{conflict ? result.error : `Attribution could not be read.${result.ok ? "" : ` ${result.error}`}`}</p>
      {!conflict && <Button variant="secondary" small onClick={(event) => retryOnCard(event.currentTarget, () => setRequest((n) => n + 1))} aria-label="Retry, attribution">Retry</Button>}
    </div>
  );
}

/** "What moved the estimate" for the latest planned lot, read from BigQuery ML without Gemini. */
export function Attribution({ lot }: { lot: LatestLot }) {
  return (
    <Card title="What moved the estimate" meta={lot.status === "ready" ? `Latest lot ${lot.data.itemCode}, percentage points` : undefined} span={8}>
      {lot.status === "ready" ? <JobDrivers key={lot.data.jobId} jobId={lot.data.jobId} /> : <LotState lot={lot} card="attribution" />}
    </Card>
  );
}
