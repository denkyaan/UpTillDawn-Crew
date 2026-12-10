# Own-register shift evidence

An open personnel work session can span consecutive scheduled shifts at the
same event and workplace. Its existing total deliberately remains compatible
and is not a definitive cash closeout.

In the candidate migration, new own-register settlements store the scheduled shift selected by the
server under the existing event, session, workplace and shift locks. The
checkout contract does not accept a shift choice from the device. Retries
recover the original receipt and cannot relabel its shift. Scheduling changes
or deletion do not rewrite a recorded receipt.

Historical receipts without a verified shift remain unknown. They still
count in existing event, workplace and session reports. There is no
timestamp-based backfill, refund, register activation or physical count
persistence in this migration.

The disposable register suite books real fixture receipts across two
consecutive roster shifts within one work session and proves that a retry,
roster change or removal cannot change appended evidence. It also checks
that anonymous, authenticated and service roles have no direct execution
access to the new private guard.

A future cash closeout needs a separate exact-shift read and an authorized
manual count tied to a confirmed receipt set, not just matching totals.

## Release status

The SQL is a disposable candidate under `supabase/upgrades/candidates/`,
not a released migration. Keeping it outside the automatic migration path
preserves the verified hosted Main database baseline. At a coordinated
database release, promote the tested bytes to the versioned migration
directory, update the expected baseline and migration-history marker, and
verify the exact migration and receipt checks before any feature activation.
Neither merging the test candidate nor running its CI applies it to Main or
Production. The read-only audit recognizes both the existing schema and
the fully installed candidate shape, but rejects half-installed or exposed
versions.
