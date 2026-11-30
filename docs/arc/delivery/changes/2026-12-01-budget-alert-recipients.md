# Cloud change: recipients for the 20,000 INR budget alert

Date: 1 December 2026. Approved by: Siddhant, who supplied two recipient addresses. The addresses are held in Cloud Monitoring, not in this repository.

## State before (read on 1 December)

Budget `Momentum ceiling 20000 INR` (`17fba169-5653-466b-a1cb-0949bebe23fa`), thresholds 25, 50, 75 and 90 percent, no monitoring notification channel, so only the default billing-administrator recipients. One email channel exists in project `prepagent-hack`, used by the 5,000 INR budget; it is not changed.

## Change

1. Create one email notification channel per address in `prepagent-hack` (`gcloud beta monitoring channels create --type=email`).
2. Attach both to the 20,000 INR budget (`gcloud billing budgets update --notifications-rule-monitoring-notification-channels`).

Reason: the people who can act on an overspend receive the alert. Amount, thresholds and default recipients stay as they are.

Cost: none expected for budget alerts or email channels (not checked against a price page).

An alert only warns. It does not stop spending.

## Rollback

Run `gcloud billing budgets update <budget> --clear-notifications-rule-monitoring-notification-channels` (check the flag with `--help` first), then delete the two channels if they are no longer wanted.

## Result

Run on 1 December. Two email channels created (`15774664914004817491`, `15774664914004817326`) and attached to the budget. Read back from the update response: amount 20,000 INR, thresholds 25, 50, 75 and 90 percent, 2 channels, default recipients enabled. Delivery of an alert email: NOT TESTED.
