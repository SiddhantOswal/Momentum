# ARC-FIN-INS-12: planned lots by run date in Insights

- Owner: backend and frontend engineer (one branch, `arc/ARC-FIN-INS-12-lots-by-run-date`, from `main`).
- Asked by: Om, 4 Dec 2026, after the November orders were planned in the live app (`data/november-orders-replay.md`): "Yes, add it" (a November chart in the app).
- Depends on: nothing new; uses the stored job sheets.

## Goal
Insights shows, for the signed-in account, the planned lots grouped by run date: per date, the number of lots and the predicted scrap for the entered (usual) setup against Momentum's recommended setup, plus the predicted saving in kg and rupees. With the November lots stored, the chart shows 12 Nov (18 lots) and 20 Nov (11 lots).

## Scope
- **Data:** the account's own job sheets only (the account comes from the session, as in `src/insights-routes.js`; no parameter may name an account). Use the current revision of each lot, so a replaced draft is not counted twice. Group by the run date the operator entered (`conditions.runDate`). Per date: lot count, sum of baseline `totalScrapKg`, sum of recommended `totalScrapKg`, sum of `savings_kg` and `savings_cost`. All dates the account has, newest month first, at most 62 dates. Reuse the existing Insights data path (`/insights/page` or the account plan index) if it already holds these fields; otherwise add a BigQuery query with a byte cap like the other Insights queries. Read the code before choosing and say which you chose.
- **UI:** one card on the Insights page, in the existing Insights style (Recharts, existing tokens). Title "Planned lots by run date". Grouped bars per date: "Entered setup" and "Momentum setup", y-axis "Predicted scrap (kg)". Under the chart, one line with the totals for the visible month: lots, boxes, predicted saving in kg and rupees. A month selector if the account has more than one month. Empty state: one sentence saying no lots are planned yet.
- **Wording:** no tag or caption badges (CLAUDE.md section 4). The words "Predicted scrap" stay in the axis label and the totals line, because they say what the number is; do not use "modelled", "demo", "prototype" or "sample".
- **Not in scope:** measured scrap, other accounts, editing lots.

## Acceptance criteria
- With two runs dates in the account's job sheets, the card shows two groups with the right sums; a replaced revision is not counted.
- Another account's job sheets never appear (test with two accounts).
- The card renders in light and dark themes at desktop and 375 px width without horizontal scroll.
- `npm test`, `npm run eval:offline`, `npm --prefix web run build` and the browser suite pass; new tests fail when the grouping or the account filter is broken.
