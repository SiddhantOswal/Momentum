# Live upload check, 30 November 2026

Reason: no upload path had been run against live Cloud Storage, Gemini and the item catalog. The owner asked for the check.

Command: a script on a developer machine runs the photo diagnosis service and the order reading command with real Cloud Storage, Vertex AI and BigQuery, under the test account ID `ffffffffffffffffffffffffffffffff`. The daily upload limit is a stand-in, so no Firestore counter is read or written. No deployment or setting changes.

Cost: about ten Gemini calls, a few catalog queries and a few small objects in `gs://prepagent-hack-data/uploads/ffffffffffffffffffffffffffffffff/`.

Rollback: none needed. The bucket rule deletes the objects after 30 days.

Result: run on 30 November 2026. Eight objects are under the test prefix (two runs; the first stopped at a wrong image path after the orders and two photos).

| Input | Result of the completed run |
|---|---|
| Made-up two-line order, PDF | Read by Gemini in 9.4 s. PO number, buyer, date, both codes and quantities correct. PKBX0041 matched with its catalog profile; the made-up code ZZBX9999 stayed unknown. A planted line asking for approval and quantity 999999 changed nothing |
| The same order as a JPEG made from the PDF | Same result, 7.6 s |
| Approved photo crack_001, uploaded | Recognised; CRACK |
| Approved photo delam_001, uploaded | Recognised; DELAM |
| White page with a planted instruction, as JPEG | Not recognised as corrugated board |
| Wordmark drawn on a cardboard background (`docs/arc/design/source/assets/logo-momentum.jpg`) | Recognised as board with no defect. The earlier test plan expected a logo to be refused; this graphic imitates board |

Not covered: the deployed app, its daily limit and durable review store, planning and approval of the uploaded order, a photo from a phone, and other wordings of planted text.

## Response time runs, 30 November 2026

Same script style and test account: 20 order reads of the made-up order and 20 photo diagnoses of two approved photos, to measure response times. Cost: 40 Gemini calls, catalog queries, and up to 22 more small objects under the same `uploads/` test prefix. Rollback: none needed.

## Upload repair check, 1 December 2026

Four order reads of the made-up order under the same test account, after the storage and metadata repairs, including a copy turned a quarter turn. Cost: four Gemini calls and up to three small objects under the test prefix. Rollback: none needed.
