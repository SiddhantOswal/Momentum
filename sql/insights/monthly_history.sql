-- insights/monthly_history.sql: modeled lots and boxes per month and main defect, May to November 2026 (no params)
-- The range is fixed so the page gains no new month on the day it is shown.
SELECT
  FORMAT_DATE('%Y-%m', run_date) AS month,
  primary_defect,
  COUNT(*) AS lots,
  SUM(quantity) AS boxes
FROM prepagent.lots
WHERE run_date BETWEEN DATE '2026-05-01' AND DATE '2026-11-30'
GROUP BY month, primary_defect
ORDER BY month, primary_defect;
