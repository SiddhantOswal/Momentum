# Deck QA report

Deck: `Momentum_AI_Builder_Cup_Deck.pptx` and its PDF export. Built 29 Nov 2026 by `tools/pitch/build_deck.py` from the organisers' template. Facts come from `origin/v3` at `b226e15` (28 Nov 2026). Status: BUILD COMPLETE, NOT SUBMISSION-READY (see "Open before submission").

## Structure

24 slides: cover, 21 content slides, closing and end. Every template slide is present in template order with its exact title as the small label: Team Details, Brief about the idea, Opportunities, List of features, Process flow, Wireframes/Mock diagrams, Architecture, Technologies, Estimated implementation cost, Snapshots, Prototype Performance report, Additional Details, Provide links. Template slide 2 (the "download this template" note) is an instruction, not content, and is dropped. Nine slides are added between template slides; none changes the template order. Canvas 13.333 x 7.5 in (the template is 10 x 5.625 in, same 16:9 ratio).

| Added slide | Sits after | Purpose |
|---|---|---|
| The problem | Brief | The situation, with the one modeled lot figure |
| Why Gemini | Opportunities | The objection "is Gemini needed?" |
| Live demo | Process flow | Hand-over to the live product |
| Arc in the product | Live demo | Arc answering a data question |
| Compare and approve | Wireframes | The two steps that matter, at readable size |
| How the numbers are produced | Architecture | Settings and risk tables |
| A proof story | Snapshots | Lot PKBX0041 end to end |
| Safety checks | Benchmark | 215 offline checks by suite |
| Where the evidence stops | Safety checks | Five limits and what removes each |

## The 10-minute path

Ten slides, timed in the speaker notes: cover 0:20, brief 1:00, problem 0:40, process 0:40, live demo and run 3:50, architecture 0:50, proof story 1:00, benchmark 0:30, limits 0:25, future and ask 0:45. Total 10:00 (the notes' timings were totalled by script). The other 14 slides are backup for the jury-table round and for questions, marked "Backup" in the notes. The organisers give 10 minutes including the demo, then 5 for questions.

## Knowledge-bank principles

| Principle | How the deck applies it | Result |
|---|---|---|
| Answer first, then the case | The ask is on slide 2 (banner) and repeated on slide 21 | Applied |
| Pyramid and MECE | Three reasons (the problem is real, the route is sound, the evidence is honest) map to three runs of slides: problem (3, 4), route (5 to 15), evidence (17 to 20) | Applied, labels not printed |
| Situation, complication, answer | Slide 3 is the situation and gap, slide 2 the answer; no framework words on any slide | Applied, labels not printed |
| STAR proof story and memorable moment | Slide 17 (lot, choice, change, result) and the live run on slide 8 | Applied |
| What is versus what could be | Slides 3 and 7 show today against Momentum; slide 21 ends on the better future | Applied |
| Action titles, one message, at most 90 characters | Checked by script | Pass |
| Every figure has a source | A source line on every content slide | Pass |
| Charts: right chart, declutter, focus, header above | Two charts, grey plus the one accent series, header above | Pass |
| Likely objections answered | Slides 5 (Gemini), 15 (cost), 20 (limits) | Applied |
| Who, what, why, how, where | Covered. Where: asia-south1 on slides 12 and 14. | Applied |
| When | The roadmap has no dates, because none are evidenced | Not applied, on purpose |
| Client-first language | Slide text counts 3 "you" against 5 "we" after adding jury-facing wording; the plant staff are the hero of most slides | Weak, the count is not run to target |
| Titles-only read | The 21 headlines read in order as one argument | Done |
| Mix of slide types | Cards, diagram, tables, charts, screens, a document | Done |
| 10-second test, read aloud by a person | Needs a person | NOT RUN |

## Checks

| Check | Result |
|---|---|
| `tools/pitch/check_deck.py` (the kit's checker, extended to allow added slides) | 1 error, 0 warnings. The error is "links slide needs three URLs": the video link is not recorded yet. Left visible on purpose. |
| Template order, exact labels, cover fields, three Opportunities questions, three link items | Pass |
| Render review | Done in LibreOffice, every slide viewed. Fixed in this build: eight orphaned headline words, overflow on slides 2 and 8, crops that cut headings, captions colliding with source lines, mixed table alignment, a focus highlight in a capture. |
| Contrast | Pass. Lowest text pair 6.38. Chart grey bar against the page 3.12. |
| AI-sounding wording scan on slide text and notes | No banned words, no em dashes, no emoji, no tool or model names |
| File metadata | Title and author are the team's. No generator string in any XML part. |
| Opened in PowerPoint and Google Slides | NOT RUN. Only LibreOffice was available. |
| Links open, QR codes scanned | NOT RUN. The sandbox cannot reach `momentum-ai.cloud.run`. |

## Where the images come from

The interface images on slides 8 to 11 are renders of the real v3 web application, made by `tools/pitch/capture-ui.cjs`. The server runs locally with every cloud switch off. API answers are mocked using the same response shapes as the repository's browser tests, filled with the PKBX0041 reference run in `docs/arc/delivery/data/PKBX0041-m2-rerun.md`. So the layout, wording and styling are the product's own, and the numbers are the documented reference values. They are not captures of the live service, and each slide's source line says so. The purchase order on slide 8 is the approved sample file as it stands, including its own "synthetic" footer. Real captures belong on slide 16, which still shows four empty frames.

## Numbers and their sources

| Number | Slides | Source |
|---|---|---|
| 62.9 to 55.1 kg, ₹3,355 to ₹2,934, 7.8 kg, ₹421, the settings and the five defect rates | 2, 3, 11, 13, 17 | `docs/arc/delivery/data/PKBX0041-m2-rerun.md` |
| 219 lots, the five R² pairs, 0.60 threshold | 2, 18 | `config/model-acceptance.json`, evaluation `D4-2026-11-20-OM` |
| 215 checks and the per-suite counts | 5, 19, 20 | `npm run eval:offline`, `b226e15`, 29 Nov 2026, offline |
| 90 MiB (94,371,840 bytes) | 15 | The reference run's BigQuery job billing |
| 300 a day, 40 a session, 120 an address, ₹600 | 15 | STATUS 27 Nov 2026 (the live release record) |
| $1.65, $9.90, $0.33, $2.75 per 1M tokens | 15 | `config/gemini-prices.json`, read 22 Nov 2026 |
| 117 catalog items, 7 of 10 photos | 2 to 6 | `README.md` |
| 17 tools, at most 2 model calls a turn | 12 | `src/arc/tools/`, `config/arc.json` |

## Claims to confirm before submission

- **The PKBX0041 figures are marked "awaiting Om sign-off"** in the data record, due 26 Nov. I cannot see whether the sign-off happened. If it did not, slides 2, 3, 11, 13 and 17 carry an unsigned reference run. This is the most important item.
- The reference run is a model estimate. The deck says "modeled" wherever it uses it, and slide 13 says the delamination gain is inside model error.
- Slide 12: "Request size, session owner and same-origin writes" comes from the README safety list and was not traced to code.
- Slide 14, "Why chosen", is my wording of the design rationale, not quoted from an ADR.
- Slide 15 limits are the 27 Nov live settings. Check them against the revision you deploy.
- Slides 22 and the cover say judges sign in with a Google account, based on the founder's Gmail test on 29 Nov. Whether a new judge account can approve a job card is not verified.
- Slide 5 says only a person can approve. The offline evals back it (40 of 40, guard code with enforcement on). STATUS says production keeps the approve guard off until ARC-M8-05, so check it on the live revision.

## Open before submission

1. Slide 16: four live captures from the deployed product, light theme, from the frozen revision.
2. Slide 22: the demo video link and its QR code, after recording.
3. Om's sign-off on the PKBX0041 reference run, or its removal.
4. Open the file in PowerPoint and Google Slides; install Inter on the presenting laptop or use the PDF.
5. Open every link; scan the QR codes.
6. No real plant figure is in the deck. The problem is stated from the founders' problem statement and one modeled lot.
7. The stage cut as a separate file and `submission_description.md` are not written.
8. Re-run the offline evals and the interface capture on the frozen revision, and re-check the numbers table above.
