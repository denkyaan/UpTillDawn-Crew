# Main completion checks

Working checklist for the existing Main Worker, not approval of a Production release. Do not equate public-page comparisons or direct route reads with successful user actions.

| Area | Evidence already available | Still to prove |
| --- | --- | --- |
| Access and navigation | Live Main run 48613761076: 199 read-only checks, 7 roles, 14 sessions | Inventory every interactive control by role and permissions; click through tabs, dialogs, forms, cancel/back, empty/error/retry paths; verify the originating portal is preserved except for intentional portal switching |
| Languages and input | Public layouts checked in NL, FR, EN and DE | Inspect signed routes, empty and validation states, visible help, labels and fallback messages in all four languages on desktop and mobile |
| Address search | A Belgian suggestion was checked on live Main | Find all relevant address forms; exercise typed input, positive and no-result searches, selection, editing and saving, and availability fallback |
| Error AI and God Mode | Main GitHub App read verified; read-only SQL diagnostics exercised; Main escalation schedule verified active | From signed portal report to Maker triage: acknowledge receipt, test transient model failure and full outage, priority/deduplication, delayed reports, and status text. Verify every Maker action separately and require deployment evidence before resolution |
| Cashier | Ordinary Tokens, Drank, Merch on Main; prior controlled exact-once checks | Cash count and closing by shift/workplace, discrepancy, inventory and receipt reconciliation through role UI; provider transactions only with authorized, non-financial test options |
| Providers | EventPay CSV path verified | Physical EventPay terminal synchronization and live PayPal QR/SumUp path not verified |
| App automation | Existing scheduled error escalation observed | Match each promised automation to its trigger, state transition, duplicate prevention, failure and retry behavior; preserve explicit approval for sensitive actions |

The Error AI fix in this bundle adds a bounded retry for one rejected model invocation and restores fenced-JSON parsing. If an analysis times out, it must not start a parallel call. Neither a suggested remedy nor AI output closes an incident or executes code. The running database schedule escalates stuck reports without asserting that repairs were performed.

First Error AI verification also covers localized report controls, dialog labels, and unresolved status in NL/FR/EN/DE with a local Chromium browser. It exercises a dropped submit response, saved-report polling, a failed analysis read, and rejection of access to another person's report. This uses synthetic reports and a local model fixture, not a live vendor call.

Follow-up evidence: the address-search browser checks passed 8/8 desktop/mobile combinations including focus recovery, malformed provider response and retry. The physical cash-count UI passed 8/8 in isolation. Signed local PostgreSQL plus Chromium showed exact-shift authorization, one persisted count and lost-response recovery. The normal Main flow still does not expose a count: the only UI mounts behind a rehearsal gate, and the supporting storage and shift attribution are in a candidate upgrade. Do not remove that gate as a fix. A normal release needs a dedicated authorization and operational drawer boundary first. Staff schedules are person-specific; a shared drawer cannot safely be counted once per overlapping employee shift. Existing unattributed receipts must stay unattributed, never backfilled by guessing.
