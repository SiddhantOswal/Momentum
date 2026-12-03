-- insights/planned_lots.sql: one account's stored job sheets on its 62 latest run dates (param: @job_prefix)
-- @job_prefix is JOB-USER-<session>- or JOB-HACK-<session>-, built on the server from the session.
-- One row per job: the caller drops replaced revisions, which only the lot store knows about.
WITH sheets AS (
  SELECT
    job_id,
    SAFE.PARSE_DATE('%Y-%m-%d', JSON_VALUE(conditions_json, '$.runDate')) AS run_date,
    SAFE_CAST(JSON_VALUE(order_json, '$.quantity') AS INT64) AS quantity,
    SAFE_CAST(JSON_VALUE(baseline_json, '$.risk.totalScrapKg') AS FLOAT64) AS entered_scrap_kg,
    SAFE_CAST(JSON_VALUE(recommended_json, '$.risk.totalScrapKg') AS FLOAT64) AS momentum_scrap_kg,
    savings_kg,
    savings_cost,
    currency
  FROM prepagent.job_sheets
  WHERE STARTS_WITH(job_id, @job_prefix)
),
latest_dates AS (
  SELECT DISTINCT run_date
  FROM sheets
  WHERE run_date IS NOT NULL
  ORDER BY run_date DESC
  LIMIT 62
)
SELECT
  job_id,
  FORMAT_DATE('%Y-%m-%d', run_date) AS run_date,
  quantity,
  entered_scrap_kg,
  momentum_scrap_kg,
  savings_kg,
  savings_cost,
  currency
FROM sheets
JOIN latest_dates USING (run_date)
ORDER BY run_date DESC, job_id
LIMIT 1001;
