# Existing Production register cutover

Main runs the standalone Worker; Production runs the OpenNext Worker. Do not copy the Main Worker or mark the existing Production register complete on the strength of the Main CI. The Production worker must continue to recognize the existing Production Supabase project and origin only.

## Source of truth

- Legacy sales and refunds remain in `public.sales_transactions`. Older refund actions must never accept or alter a private own-register receipt. Keep the existing source of the gross, net and refunded amounts visible.
- The own register writes its own immutable receipts and the associated inventory movements in one transaction. Its Admin totals, discrepancy evidence and Excel tab come from signed register RPCs. Do not also create a synthetic legacy sale for the same payment. A failed or unverified lookup is not a nonexistent receipt.
- Physical closeout is per cash drawer window for Tokens/Merch and excludes Bar vouchers, card proceeds, historical unassigned cash receipts, and any legacy cash ledger. Merely allowing both screens for the same active workplace is not a valid cutover. Scope any switch to an eligible workplace and shift, with previous sales/refunds and inventory preserved. No placeholders, real payments, external email or test sales on Production.

## Proof before enabling

1. Rehearse the reviewed historical alignment as one production-shaped disposable transaction, not a series of live experiments. Preserve contracts used by the currently deployed Worker. Verify the abort restores rows, ACLs, scheduler state and migration metadata. Do not treat this proof as a rollback for already committed changes.
2. Rehearse the ordinary register and drawer candidates separately from dormant Production alignment. Include concurrent mode selection, an in-flight legacy sale, rejected wrong-workplace access, original shift attribution after reconnect, and retries of a lost response. Verify one stock movement and one own receipt, no legacy duplicate, a surviving legacy refund, independent source reports and a physical closeout derived only from the selected cash window. Prove the write-disable/rollback process without losing receipts already recorded.
3. Test the **packaged OpenNext Worker** with its server-verified Staff identity and the fixed signed operational RPC, against disposable actors/data. Require exact Production host/project in the hosted path, default closed when either launch flag or required schema is absent, four languages, desktop/mobile, and a cross-origin refusal before any write. The public UI and server feature switches must not be enabled without the database, report, and rollback evidence.
4. Check every live metadata gate and the exact candidate CI before deployment, then check the Worker release marker and signed health without creating live test records. Preserve the previous Worker, recognize that Worker rollback does not revert database changes, and keep real email verification disabled. A release-only dormant schema or an isolated transport test is not full Production cashier parity.

## Local packed transport proof

Build a disposable OpenNext bundle with `NEXT_PUBLIC_ORDINARY_STAFF_REGISTER_UI=1`,
the canonical Production Supabase URL and the literal fake key
`sb_publishable_disposable_local_fixture`. Do not provide hosted keys. Use
`npm run build:cloudflare` in a clean checkout with local dependencies (not
symlinked from a different checkout), then
`WRANGLER_SEND_METRICS=false wrangler deploy --dry-run --outdir .open-next-local-package`.
Use a fresh writable Wrangler config directory. Run
`MINIFLARE_WORKERD_PATH=/path/to/local/workerd node scripts/qa-production-register-opennext.mjs`.
The harness intercepts all outbound fetches, verifies the exact signed RPC name
and rejects attempts to use Main or a concurrent pilot. A local fixture receipt
recovered after an uncertain checkout is transport evidence, not proof of
real stock, physical cash, live authentication, or full browser parity. The
deployed workflow does not set either opt-in switch.

## Production-specific migration exclusions

- As of the metadata check on 2026-12-11, Production PostgreSQL is 17.6.
  `btree_gist` is available but not installed, and neither the ordinary
  operator RPC nor the drawer readiness RPC exists. No database changes were
  made by that check.
- Do not apply or mark as applied the Main index-cleanup migration
  `20261210180749_deduplicate_workplace_event_name_index` on this Production
  baseline. The guard fails correctly: the `idx_upt_workplaces_event_name`
  index is the **only** unique index on `(event_id, name)` in Production.
  Preserve it; it is not referenced by a required Production preflight
  verdict. Do not infer the eligible migration set from the Git diff alone.

## Combined dormant database rehearsal

`QA_COMPLETE_DORMANT_PRODUCTION_ALIGNMENT=1 node scripts/qa-dormant-register-receipts.mjs <isolated-db-adapter>`
applies the eight reviewed alignment files, 21 reviewed follow-up files, and
the permission correction for artist signature cancellation inside one local
transaction. It checks exact SQL hashes, 29 scoped release verdicts, the
signed Administration paths, the unchanged sole unique workplace index and
the dormant checkout. It explicitly excludes activation migrations. The
database must be a disposable local fixture; at the end it rolls back to
check baseline definitions, grants, policies, jobs, migration history and
sample records. This does not substitute for the live metadata preflight or
recovery from a committed migration.

## Stage and validate ordinary activation

The separately reviewed ordinary activation is rehearsed by adding
`QA_COMPLETE_ORDINARY_PRODUCTION_CUTOVER=1` to the combined dormant run.
Its seven pinned changes are checked against 17 independent metadata
contracts. Ordinary mode preserves all common checks and requires the exact
legacy-sale/refund fingerprints, signed RPC grants, private cash ledgers,
drawer protections and the retained sole workplace uniqueness index.
Dormant mode is still the default, with its original checks unchanged.

The last candidate places ordinary configuration and new receipts on hold.
Install all seven ordinary changes in one transaction, never individually.
Hold mode does not delete or reassign a sale, disable existing receipt
lookups, or reenable the legacy writer on a desk already assigned to the own
register. The pending database migration still requires its live guarded
preflight. The ordinary deploy must pass exact CI, prove the signed boundary
on the existing public alias, and show both rollout markers and the exact
production-current tag before a separate guarded unlock for that release SHA.
If anything fails, leave the hold enabled; do not make test sales, move old
receipts or drop the existing unique index.
