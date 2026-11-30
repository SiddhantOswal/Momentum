# Cloud change: delete uploads after 30 days

Date: 30 November 2026. Reason: the founders' retention of 30 days for uploads (ARC-FIN-PHO-02). This rule covers everything under `uploads/`, which holds photo uploads and uploaded order files. Sample order files under `orders/` are not covered.

## State before (read with `gcloud storage buckets describe gs://prepagent-hack-data`)

- Location asia-south1, uniform bucket-level access, soft delete 604800 seconds (7 days).
- No lifecycle configuration.
- No object under `uploads/`.

## Command

```
gcloud storage buckets update gs://prepagent-hack-data --lifecycle-file=config/upload-lifecycle.json
```

The file holds one rule: delete objects whose name starts with `uploads/` at age 30 days. No other prefix is affected (`jobcards/`, `orders/`, `photos/`, `defects/`).

## Effect and limits

- A deleted object stays recoverable for 7 more days under soft delete.
- Lifecycle deletion is not instant; its timing on this bucket is not verified.
- Objects already under `defects/` are not covered.
- Cost: lifecycle rules carry no separate charge; stored bytes are charged until deletion and during soft delete. Prices not re-read.

## Rollback

```
gcloud storage buckets update gs://prepagent-hack-data --clear-lifecycle
```

The bucket had no lifecycle configuration before, so clearing it restores the earlier state. If another rule is added later, remove only this one.

## Result

Applied on 30 November 2026 at 16:31 IST. Read back: one rule, delete at age 30 for prefix `uploads/`; soft delete unchanged at 604800 seconds. Deletion of an aged object is not yet observed.
