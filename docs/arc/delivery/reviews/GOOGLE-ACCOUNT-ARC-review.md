# Arc Google-account review

Review dated 29 November 2026 for `arc/google-account-access`.

- Independent review checked the verified principal at the Arc route, tool and storage boundaries, and the account namespace for lot IDs and job IDs. Demo documents remain readable under their existing namespace. Firebase account renewal preserves the account's references.
- The review found two gaps. Legacy photo flags could expose the approved photo set under Firebase, and a retained Firestore row could replay after expiry. The reviewer rechecked both fixes. They ran 132 targeted tests with zero failures.
- The sample workflow test runs through the Arc routes and turn runner, checks that Arc stops for human approval, then calls the same approval and PDF routes the app uses. It covers missing confirmation, denial for another account, attribution to the approving UID and private PDF response headers. It uses simulated Firebase identity, fake Firestore and recorded model responses. The test renders a PDF through the application renderer.
- The budget tests verify reserve access for a designated Google account during the window. They cover an unlisted account with identical app access, a forged principal, and a request after the window.
- Release approval requires a live Firebase and cloud persistence check on an approved no-traffic candidate, plus an updated cost check for the pitch. The [change record](../changes/2026-11-29-google-account-arc.md) lists the settings and the shared-data features that remain restricted.
