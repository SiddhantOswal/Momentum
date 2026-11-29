# Deck QA report

Deck: `Momentum_AI_Builder_Cup_Deck.pptx` and the PDF export. Built 29 Nov 2026 by `tools/pitch/build_deck.py` from the organisers' template. Facts come from `origin/v3` at `b226e15` (28 Nov 2026). Status: BUILD COMPLETE, NOT SUBMISSION-READY (see "Open before submission").

## Structure

14 slides: cover + 11 content slides (template slides 3 to 9 and 11 to 14, in template order) + closing + end. Template slide 2 (the download note) is dropped. Template slide 10 (cost, optional) is omitted: no measured cost per lot exists. Canvas 13.333 x 7.5 in (the template is 10 x 5.625 in, same 16:9 ratio).

## Checks

| Check | Result |
|---|---|
| `tools/check_deck.py` | 1 error, 0 warnings. The error is "links slide needs three URLs": the video link is not recorded yet. Expected, and left visible on purpose. |
| Template order and exact labels | PASS (checker). Cover fields, the three Opportunities questions and the three link items are present. |
| Headlines | PASS (checker): all at most 90 characters, regular weight, 24 pt, no banned words. |
| Titles-only read | DONE. The 11 headlines read in order as one argument. Slide 9's headline is unproven until its screenshots exist. |
| Render review | DONE in LibreOffice, every slide viewed. Defects found and fixed: two orphaned headline words, a hyphen break in the cover headline, two source lines colliding with the footer, a clipped table row with dark borders, a faint chart series, an empty box on the links slide, an overflow in the architecture slide's first render. |
| Contrast | PASS. Lowest text pair 6.38 (accent text on white). Chart grey bar against the page 3.12. Amber is never used as text. |
| Font sizes | PASS (checker): nothing under 12 pt. |
| Number cross-check | DONE, see below. |
| Opened in PowerPoint and Google Slides | NOT RUN. Only LibreOffice was available. Open it in both before submitting. |
| Links open | NOT RUN. The sandbox cannot reach `momentum-ai.cloud.run`, and the repo link was not opened. The QR codes were generated from the URLs and not scanned. |
| 10-second test on someone who has not seen the deck | NOT RUN. Needs a person. |

## Numbers and their sources

| Number | Where | Source |
|---|---|---|
| 117 (catalog items) | 2, 4, 5, 7 | `README.md` |
| 219 (holdout lots), the five R² pairs, 0.60 threshold | 2, 10 | `config/model-acceptance.json`, evaluation `D4-2026-11-20-OM` |
| 215 (offline checks) | 2 | `npm run eval:offline`, `b226e15`, 29 Nov 2026; offline, no Gemini calls |
| 17 tools, 2 model calls a turn | 7 | `src/arc/tools/` count; `config/arc.json` |
| 7 of 10 photos | 4 | `README.md` |
| Ten stages | 5 | `docs/arc/delivery/01-business-requirements.md` section 1 |
| gemini-3.5-flash, gemini-3.5-flash-lite | 7, 8 | `config/arc-models.json` |

## Claims to confirm before submission

- Slide 7 "Request size, session owner and same-origin writes" comes from the README safety list and was not traced to the code.
- Slide 8 "Why chosen" is my wording of the design rationale, not quoted from an ADR. The founders should confirm it.
- Slide 12 and the cover say judges sign in with a Google account. That rests on the founder's own Gmail test on 29 Nov. Whether a new judge account can approve a job card is not verified.
- Slide 5 says "only a person can approve it". It is backed by the approval-bypass evals (40 of 40, offline, guard code with enforcement on) and the role check. Production keeps the approve guard off until ARC-M8-05 per STATUS, so check this against the live revision.

## Open before submission

1. Slide 9: four real screenshots (placeholders in place), light theme, from the frozen revision.
2. Slide 12: demo video link and its QR code, after recording.
3. Slide 2 problem statement is qualitative. Om's plant figure is not in the deck, by design.
4. No Arc-versus-manual measurement (M1) was run, so no slide claims a time or click saving.
5. Slide 3 makes no claim about named competitors; the founders have not named any.
6. Inter must be installed on the presenting laptop, or the PDF used.
7. Stage cut (6 slides) and `submission_description.md` are not yet written.
8. Re-run the offline evals and re-check every line of "Facts" in `DECK-PLAN-v2.md` at the freeze.
