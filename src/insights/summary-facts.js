// Turns the insights snapshot into the facts behind the Arc page summary (ADR-0017).
// Each phrase binds a label, its value and its unit in code. Gemini sees only the id,
// group and description of a fact, so it can order phrases but never write a figure.
import { LevelSchema } from "../schemas.js";
import { DEFECT_NAMES } from "../arc/answer-labels.js";

export const SUMMARY_MAX_TEXT = 1200;

// One sentence per group in the code-written summary, in this order.
const GROUP_LEADS = Object.freeze({
  plan: "Latest plan",
  settings: "Recommended settings",
  models: "Models",
  history: "History",
  schedule: "Delivery and planning",
  capacity: "Capacity",
  checks: "Release checks",
  card: "Job card",
});

const STATES = Object.freeze({
  no_plan: "no plan yet",
  no_approved_plan: "no approved plan yet",
  no_history: "no history yet",
  no_hours_entered: "no hours entered",
  source_failed: "could not be read",
  not_configured: "not configured",
  not_connected: "not connected",
});
// A section that has data but no phrases written for it yet must still not be described as missing.
const SHOWN_ONLY = "shown on the page";

// Approval is simulated for now, and the label travels with the word.
const PLAN_NAMES = Object.freeze({
  draft: "a draft plan",
  approving: "a plan being approved",
  approved: "an approved plan",
});

const LEVERS = Object.freeze({
  sfSpeedMpm: ["line speed", " m/min"],
  rollTempC: ["roll temperature", " °C"],
  gumApplication: ["gum level", ""],
  gumViscositySec: ["gum viscosity", " s"],
  pastingPressure: ["pasting pressure", ""],
  dryingHours: ["drying time", " h"],
  printSpeedSpm: ["print speed", " spm"],
});

// An item code comes from an order. Anything but a plain code is left out of the sentence.
const ITEM_CODE = /^[A-Za-z0-9][A-Za-z0-9-]{0,23}$/;
const itemName = (code) => (ITEM_CODE.test(code) ? code : "the planned item");

const number = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 2 });
const shown = (value) => number.format(value);
const counted = (count, one, many = `${one}s`) => `${shown(count)} ${count === 1 ? one : many}`;
const listed = (parts) => (parts.length < 2 ? parts.join("") : `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}`);
const fact = (id, about, phrase) => ({ id, about, phrase });

// A positive saving means less scrap with the recommended settings. The phrase names both sides,
// and a figure that is written as zero gets no direction.
function difference({ kg, amount, currency }) {
  const [weight, money] = [kg, amount].map((value) => ({ size: shown(Math.abs(value)), way: value > 0 ? "lower" : "higher" }));
  const moved = ({ size }) => size !== shown(0);
  const compared = (subject, way) => `modeled recommended ${subject} ${way} than entered by`;
  if (moved(weight) && moved(money)) {
    const joined = weight.way === money.way ? " and " : `, cost ${money.way} by `;
    return `${compared("scrap", weight.way)} ${weight.size} kg${joined}${currency} ${money.size}`;
  }
  if (moved(weight)) return `${compared("scrap", weight.way)} ${weight.size} kg, zero difference in ${currency}`;
  if (moved(money)) return `${compared("scrap cost", money.way)} ${currency} ${money.size}, zero difference in kg`;
  return "a modeled difference of zero between recommended and entered scrap";
}

function planFacts({ status, quantity, itemCode, baseline, recommended, savings }) {
  const risk = ({ scrapPct, scrapKg, scrapCost, currency }) => {
    const amounts = `${shown(scrapKg)} kg, ${currency} ${shown(scrapCost)}`;
    return scrapPct === null ? amounts : `${shown(scrapPct)}% (${amounts})`;
  };
  return [
    fact("plan_order", "the newest plan: its status, quantity, item and main modeled defect",
      `${PLAN_NAMES[status]} for ${counted(quantity, "box", "boxes")} of ${itemName(itemCode)}, main modeled defect, recommended: ${DEFECT_NAMES[recommended.risk.primaryDefect]}`),
    fact("plan_entered", "modeled scrap of the newest plan with the entered settings",
      `modeled entered scrap ${risk(baseline.risk)}`),
    fact("plan_recommended", "modeled scrap of the newest plan with the recommended settings",
      `modeled recommended scrap ${risk(recommended.risk)}`),
    fact("plan_difference", "the modeled scrap difference between the two sets of settings", difference(savings)),
  ];
}

function settingFacts({ changes }) {
  // A level is one of three words; any other text in its place is not repeated.
  const valid = (value) => typeof value === "number" || LevelSchema.safeParse(value).success;
  const written = (value) => (typeof value === "number" ? shown(value) : value);
  const parts = changes.map(({ lever, from, to }) => {
    const [name, unit] = LEVERS[lever];
    return valid(from) && valid(to) ? `${name} ${written(from)} to ${written(to)}${unit}` : name;
  });
  return [fact("setting_changes", "the setting changes the newest plan recommends",
    parts.length ? `recommended changes: ${listed(parts)}`
      : "an empty list of recommended setting changes")];
}

function modelFacts({ rows }) {
  const scored = rows.filter((row) => row.useClass !== "abstain" && row.r2 !== null);
  const counts = new Set(scored.map((row) => row.sampleCount));
  const [count] = counts;
  const lots = counts.size === 1 && count !== null ? ` on ${shown(count)} modeled lots` : " on modeled lots";
  const named = (useClass) => listed(rows.filter((row) => row.useClass === useClass).map((row) => DEFECT_NAMES[row.defect]));
  const uses = [
    named("advisory") && `low confidence for ${named("advisory")}`,
    named("abstain") && `an unused model for ${named("abstain")}`,
  ].filter(Boolean);
  return [
    fact("model_scores", "the holdout score of each defect model",
      scored.length ? `holdout R2${lots}: ${scored.map((row) => `${DEFECT_NAMES[row.defect]} ${row.r2.toFixed(2)}`).join(", ")}`
        : "an empty list of model scores"),
    fact("model_use", "which models carry a warning about their use",
      uses.length ? listed(uses) : "all models in use by the optimizer"),
    fact("model_drivers", "where the drivers behind an estimate are shown", "attribution on request"),
  ];
}

function deliveryFacts({ dueDate, dueDateSource, daysRemaining }) {
  const missing = {
    not_on_order: "the order gives none",
    review_unavailable: "the order review is unavailable",
    no_review: "the plan has no order review",
  };
  let phrase = `a missing delivery date because ${missing[dueDateSource]}`;
  if (dueDate !== null) {
    const days = counted(Math.abs(daysRemaining), "day");
    const timing = daysRemaining < 0 ? `${days} past` : daysRemaining === 0 ? "due today" : `${days} away`;
    phrase = `delivery date ${dueDate}, ${timing}`;
  }
  return [
    fact("delivery_date", "the delivery date of the newest plan and its timing", phrase),
    fact("delivery_dispatch", "the state of dispatch records", "dispatch not connected"),
  ];
}

function planningFacts({ rows }) {
  const late = rows.filter((row) => row.late === true).length;
  const undated = rows.filter((row) => row.dueDate === null).length;
  return [fact("planning_counts", "how many plans the planning list holds, with late and undated counts",
    `planned lots: ${shown(rows.length)}, late: ${shown(late)}, undated: ${shown(undated)}`)];
}

// The latest month that has lots. Tied defects are counted, not listed, to keep the phrase short.
function historyFacts({ months }) {
  const filled = months.filter((month) => month.lots > 0);
  const latest = filled.at(-1);
  const total = (field) => filled.reduce((sum, month) => sum + month[field], 0);
  const range = filled.length > 1 ? `${filled[0].month} to ${latest.month}` : latest.month;
  const groups = Object.entries(latest.mainDefect);
  const most = Math.max(...groups.map(([, group]) => group.lots));
  const top = groups.filter(([, group]) => group.lots === most);
  const share = `${shown(top[0][1].sharePct)}%`;
  const main = top.length === 1 ? `top main defect ${DEFECT_NAMES[top[0][0]]}, ${share} of lots`
    : `${top.length} main defects tied at ${share} of lots each`;
  return [fact("history_months", "the modeled lot history and the latest main defect",
    `modeled ${range}: ${counted(total("lots"), "lot")}, ${counted(total("boxes"), "box", "boxes")}; ${latest.month} ${main}`)];
}

function jobCardFacts({ itemCode, pages, bytes }) {
  return [fact("card_file", "the size of the latest approved job card",
    `latest approved card, ${itemName(itemCode)}: ${counted(pages, "page")}, ${counted(bytes, "byte")}`)];
}

// To cover a section once the snapshot serves its data, give its entry a `ready` builder.
export const SUMMARY_PARTS = Object.freeze([
  { section: "latestPlan", group: "plan", id: "plan", noun: "latest plan", ready: planFacts },
  { section: "latestPlan", group: "settings", id: "setting", noun: "recommended settings", ready: settingFacts },
  { section: "models", group: "models", id: "model", noun: "model fit", ready: modelFacts },
  { section: "history", group: "history", id: "history", noun: "defect history", ready: historyFacts },
  { section: "delivery", group: "schedule", id: "delivery", noun: "delivery", ready: deliveryFacts },
  { section: "planning", group: "schedule", id: "planning", noun: "planning list", ready: planningFacts },
  { section: "capacity", group: "capacity", id: "capacity", noun: "capacity" },
  { section: "softwareChecks", group: "checks", id: "software", noun: "software checks" },
  { section: "photoAccuracy", group: "checks", id: "photo", noun: "photo score" },
  { section: "jobCard", group: "card", id: "card", noun: "job card", ready: jobCardFacts },
]);

/** The facts for one snapshot. Every part yields at least one, whatever state its section is in. */
export function summaryFacts(snapshot) {
  return SUMMARY_PARTS.flatMap(({ section, group, id, noun, ready }) => {
    const read = snapshot.sections[section];
    const facts = read.status === "ready" && ready ? ready(read.data)
      : [fact(`${id}_state`, `the state of ${noun}`,
        `${noun} (${read.status === "ready" ? SHOWN_ONLY : STATES[read.reason]})`)];
    return facts.map((entry) => ({ ...entry, group }));
  });
}

/** The summary code writes when no checked Gemini text can be shown: one sentence per group. */
export function codeSummary(facts) {
  const sentences = Object.entries(GROUP_LEADS).map(([group, lead]) => ({
    lead,
    text: `${lead}: ${facts.filter((entry) => entry.group === group).map(({ phrase }) => phrase).join("; ")}.`,
  }));
  const joined = () => sentences.map(({ text }) => text).join(" ");
  // Stored answers are limited in length. The longest sentence gives way first, and says so.
  while (joined().length > SUMMARY_MAX_TEXT) {
    const longest = sentences.reduce((a, b) => (b.text.length > a.text.length ? b : a));
    longest.text = `${longest.lead}: see this card on the page.`;
  }
  return joined();
}
