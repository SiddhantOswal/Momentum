# November 2026 purchase orders, planned in Momentum on 4 December 2026

## What this is
Om supplied five real November purchase orders from the plant (orders A to E, dated 12, 12, 20, 20 and 23 November 2026; PO numbers and the buyer are kept out of this public repository). Om reports that Momentum was used during those production runs and that the runs were not saved. Cloud logs support part of that: on 20 November 2026 the live service read 5 orders and ran 5 setting searches between about 16:00 and 20:30 IST, and 4 of 5 job-card saves failed with 503 (Cloud Logging, service `momentum`, revision `momentum-v2be-7`). No request was logged on 12 November, and the logs do not show which orders were read.

On 4 December 2026 the plannable lines of these orders were planned again in the live app (`momentum-ai.cloud.run`, revision `momentum-finals-prod2`) from Om's signed-in account, so that they are stored. The job records carry their real creation time (4 December); each lot's run date is the PO date.

## Which lines
- 62 order lines across the five POs; 29 lines are boxes in the 117-item catalog and were planned. The other lines are boxes made on a separate machine (Om, 4 Dec) and were skipped. 
- Order A (12 Nov): 18 lines. Order C (20 Nov): 3 lines. Order D (20 Nov): 8 lines. Orders B and E have no catalog boxes.

## Inputs and their sources
- **Order file:** a client-free copy of each PO (PO number, PO date, line number, item code, quantity, unit; buyer withheld at Om's request). Each PO was split into one part per paper group because Gemini's order-reading output limit truncated the 36-line order. Order IDs carry the `TEST-` prefix that the live service requires for uploaded orders.
- **Run date and shift:** the PO date; day shift.
- **Humidity and temperature:** public weather record for Pune (18.5204, 73.8567), Open-Meteo historical archive, mean of 09:00 to 17:00 IST: 12 Nov 32.3%, 28.6 °C; 20 Nov 24.3%, 27.1 °C. The app accepts 25 to 98% humidity, so 20 Nov was entered as 25.0%.
- **Paper moisture:** the most recent value for that box in `prepagent.lots` (generated plant history), limited to 5 to 12%.
- **Planned settings, paper type and supplier:** each box's usual setup in `prepagent.lots` since 1 March 2026: median of the numeric settings, most common gum application, pasting pressure, paper type and supplier.
- No production log exists for these runs (Om, 4 Dec), so no actual settings, conditions or scrap were recorded. The app stores these entered values as operator entries from Om's account; this file is the record of where each value came from.

## What the numbers are
Scrap and cost figures for these lots are model predictions (the five `m2_*` BigQuery ML models and the setting search), not measured plant results. They compare the box's usual setup with Momentum's recommendation under the November conditions above.

## Results (BigQuery `prepagent.job_sheets`, read 4 Dec)
29 job cards, all DRAFT, no duplicates: 18 with run date 12 Nov, 11 with run date 20 Nov. Predicted scrap for the box's usual setup against Momentum's recommended setup:

| Run date | Lots | Boxes | Usual setup | Momentum setup | Predicted saving |
|---|---|---|---|---|---|
| 12 Nov | 18 | 15,874 | 90.5 kg | 89.1 kg | 1.4 kg (1.5%), INR 61 |
| 20 Nov | 11 | 15,100 | 67.6 kg | 64.7 kg | 2.9 kg (4.3%), INR 160 |
| Total | 29 | 30,974 | 158.1 kg | 153.8 kg | 4.3 kg (2.7%), INR 221 |

22 of 29 lots had at least one setting change. The largest predicted saving was the 3,000-box lot of PKBX0044 (11.5 to 9.6 kg). The low humidity in November (25 to 32%) keeps predicted defect risk low, so the predicted gain is small.

## Run notes
- Six of the 14 order reads failed on the first pass (three Vertex AI failures or unavailability, three extraction replies that failed the app's format check); all six passed on a retry. One plan call returned 502 to the browser but was stored, as BigQuery shows.
- About 50 seconds per plan; most of it is the BigQuery setting search.
