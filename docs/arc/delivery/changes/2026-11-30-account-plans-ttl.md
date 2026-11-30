# Change: Firestore TTL policy for `account_plans` (ARC-FIN-INS-01)

- Date written: 2026-11-30
- Status: NOT RUN. To be run by the release manager before a revision that writes the collection takes requests.
- Database: Firestore `(default)`, project `prepagent-hack`

## Before

`data/finals-cloud-inventory.md` lists the active TTL policies; `account_plans` is not among them. Read again with `gcloud firestore fields ttls list` before running.

## Change

```sh
gcloud firestore fields ttls update expiresAt --collection-group=account_plans --enable-ttl --database='(default)' --async
```

## Reason

Each document holds one account's latest planned lots and sets `expiresAt` 180 days after its last write, the retention of `lot_revisions`. Without the policy the documents are never removed.

## Cost impact

The policy is free. Each document it removes is billed as one document delete. Planning adds one document read and one write per plan, and one read of the order review.

## Rollback

`gcloud firestore fields ttls update expiresAt --collection-group=account_plans --disable-ttl --database='(default)'`. Documents already removed are not restored; they hold only data derived from lot revisions.

## Verification

`gcloud firestore fields ttls list` shows the policy in state CREATING or ACTIVE.
