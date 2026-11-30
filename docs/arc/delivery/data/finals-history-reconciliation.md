# Monthly modeled history: reconciliation

Run on 30 November 2026 (IST), read-only, from `sql/insights/monthly_history.sql` as committed at `b8153b4`, in project `prepagent-hack`, location `asia-south1`, with a 50 MiB billing cap. Job `finals_history_reconcile_1796037961` was answered from cache (0 bytes billed) after an identical run minutes earlier. The data is modeled history, not plant records.

| Month | Crack | Delam | Print | Strength | Warp | Lots | Boxes |
|---|---|---|---|---|---|---|---|
| 2026-05 | 20 | 79 | 53 | 1 | 78 | 231 | 133050 |
| 2026-06 | 1 | 110 | 15 | 0 | 106 | 232 | 128450 |
| 2026-07 | 0 | 110 | 14 | 1 | 91 | 216 | 126900 |
| 2026-08 | 0 | 94 | 16 | 1 | 94 | 205 | 124650 |
| 2026-09 | 0 | 107 | 14 | 4 | 94 | 219 | 126650 |

Counts are lots by main defect (`primary_defect`). October and November 2026 return no rows. The September total of 219 lots matches the sample count recorded for the model scoring month.

The comparison of these figures with the cards on a deployed revision is NOT RUN.
