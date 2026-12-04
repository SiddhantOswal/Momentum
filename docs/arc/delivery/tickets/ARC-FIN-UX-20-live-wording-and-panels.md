# ARC-FIN-UX-20: product wording, filled panels and no mic

- Asked by: Om, 4 Dec 2026 (pitch day), with four screenshots of the live app.
- Two engineers in parallel, each on its own branch from `main`:
  - **UX-20A (frontend):** `arc/ARC-FIN-UX-20A-panels-and-wording`, files under `web/src/` and `test/browser/`.
  - **UX-20B (backend):** `arc/ARC-FIN-UX-20B-server-wording`, files under `src/`, `config/`, `prompts/`, `site/`, `evals/`, `public/` and `test/*.js`.
  - Neither touches the other's folders. If one needs a string from the other, say so in the report.

## Founder decision (Om, 4 Dec)
The app is presented as a live product. No user-facing text says "modeled", "modelled", "model estimate", "prototype", "simulated", "synthetic", "demo", "hackathon", "sample data" or "illustrative". Use these words instead:

| Meaning | Word to use | Examples |
|---|---|---|
| A number a model produced (scrap, risk, cost, saving) | **predicted** | "Predicted scrap", "predicted saving 2.1 kg, ₹114" |
| Momentum's recommended setup and what it gains | **advised** | "Advised setup", "Advised saving", "2.1 kg and ₹114 lower, advised" |
| The 219 September lots used to check the models | **test lots** | "219 test lots, September 2026", "Scored on 219 test lots" |
| The lot history used to train the models | **lot history** or **reference lots** | never "historical plant data", never "actual" |
| The crack model's weakness | keep "low confidence" | it is a fact about the model, written professionally |

Hard limit, from CLAUDE.md section 3: never call a prediction "measured" or "actual", and never call generated lots "historical", "real" or "plant" data. Where a sentence only existed to say "this is modeled", remove it or rewrite it in the words above.

## UX-20A (frontend)
1. **Catalog match (New Lot, Order step).** Before an order is read, the card says "Read the order to match each line against the catalog." After Gemini reads the order, the card lists every line at once: line number, item code, quantity, match status (matched, needs a choice, not in catalog), and for matched lines the catalog box (style, ply, flute, board, size) from the data already returned. The chosen line stays highlighted. No new backend call unless the read response lacks a field; then say so and ask UX-20B.
2. **Constraints for this comparison (Settings and risk).** List the constraints the search actually applied to this lot, from the plan response or from known server rules: at most 3 of 7 settings change; each setting stays within its allowed range (show the ranges); the planned setup is always a candidate; Crack is advisory and not counted in totals; no counted defect risk may rise (the trade-off result). Keep one short line that typed constraints, such as keeping a setting as entered, are not available yet. No badges.
3. **Insights "Reading this chart" and "Reading attribution".** Fill them with three or four short, useful lines each (what the score means, what the bars mean, how to read negative and positive values, which lot and defect is shown), laid out tightly with no large empty gaps, at desktop and 375 px.
4. **Insights card "Measured savings are not on this page".** Replace with a card titled "Advised savings" saying that savings on this page are predicted for each lot before production and that plant records confirm results after the run. Rename "What a plant trial needs" to "To confirm results at the plant". Same checklist.
5. **Arc mic.** Remove the microphone button from the Arc composer and anywhere else it appears. Only the text box and the send arrow remain. Remove the now-unused code and tests that asserted the disabled mic; keep any test that the composer still sends.
6. **Wording sweep in `web/src/`** with the table above: every heading, label, axis, legend, tooltip, toast, aria-label and empty state.

## UX-20B (backend)
1. **Arc answers:** `src/arc/answer-labels.js` sentences and chips, the answer writer and summary prompts (`prompts/`), templates and refusal texts. Example: the R² answer reads "R² on 219 test lots (September 2026). A fit score, not an accuracy percentage."
2. **Public `/api/status` and model acceptance text:** replace "supervised prototype" wording in `config/model-acceptance.json` notes and `src/model-acceptance.js` text. Keep JSON field names unchanged unless renaming is safe; if a field name such as `prototypeThresholdsMet` stays, report it.
3. **Job-card PDF** (`src/job-sheet-pdf.js`): headings such as "Model estimate: scrap reduction against the entered plan" become "Predicted scrap reduction against the entered plan".
4. **Landing page and login** (`site/`): remove "Demo", "Watch demo" and "Play demo"; use "How it works" or "Product tour" for the video section; fix the empty video link by hiding the button when no video URL is set.
5. **Error and status messages** in `src/` and `index.mjs`.
6. **Evals and tests:** where an eval or test checks the old wording, change it to the new wording and keep it able to fail. The provenance eval still checks that predictions and measured values are never mixed; only the words change.

## Acceptance criteria
- A text scan of every `/app` route, the Arc panel (lot flow and a data question), the issued PDF, `/`, `/login` and public `/api/status` finds none of the banned words. Identifiers in code and JSON keys are allowed.
- Catalog match lists every read line; Constraints lists the applied constraints; the two Insights side panels are filled and tight; no mic in Arc.
- `npm test`, `npm run eval:offline`, the web build and the full browser suite pass, and changed assertions still fail when the change is reverted.
