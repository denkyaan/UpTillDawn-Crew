# Main-only ordinary cash-drawer release

This runbook covers Tokens and Merch, not Bar, EventPay or Production. It is not a migration runner. The existing Main checkout works before, during and after a drawer release. Keep all existing receipts and cash counts.

## Order and decision points

1. Confirm exact CI and the disposable browser/SQL proof for the release revision. Verify the destination is the existing Main Worker, `uptilldawn-main`, and its database is `npbjrtiolqperdgljnhi`. Do not reuse the Production connection, or treat a database name or a preview URL as proof of identity.
   - Separately verify the forward ACL candidate `supabase/upgrades/candidates/20261210223300_restrict_artist_signature_cancellation_execute.sql` on Main: anonymous execution denied, authenticated execution retained. It changes only routine permissions, not artist or agreement data.
2. Keep the GitHub variable `MAIN_ORDINARY_DRAWER_CLOSEOUT` unset or `0`. Live read-only Main inspection found the ordinary staff migration and receipt ledger present, no drawer tables, and `btree_gist` available but not installed. Confirm those facts again immediately before applying migrations. Do not retry a partial install blindly.
3. At a quiet moment with no active own-register checkout, review and apply the following exact candidate files as one coordinated batch on **Main only**, using a transaction with an appropriate lock timeout. If a lock or migration fails, roll back and leave the UI off. Do not put these in automatic Production migration discovery.
   - `20261210203200_ordinary_cash_drawer_windows.sql`: prospective receipt attribution and nonoverlapping physical periods.
   - `20261210203600_ordinary_cash_drawer_confirmation.sql`: signed preview and one immutable count.
   - `20261210205000_ordinary_cash_drawer_listing.sql`: signed listing and planning.
   - `20261210212000_ordinary_cash_drawer_activation.sql`: execute permissions on the four signed commands, no private table privileges, and a metadata-only readiness boolean. Refreshes PostgREST schema.
4. With only the Main publishable key, verify `GET /rest/v1/rpc/upt_ordinary_drawer_closeout_ready` returns the JSON boolean `true`. Confirm restricted roles cannot use admin drawer commands. No real sale or physical count is required for verification. If the check fails, keep the UI off and inspect grants, constraints, triggers and database target.
5. Turn on `MAIN_ORDINARY_DRAWER_CLOSEOUT=1` for the canonical Main release. The normal publisher checks the readiness boolean before building and before changing traffic. It binds the chosen state into the exact revision/version receipt. Neither preview, fixture nor Production builds use this switch. Verify the authenticated, read-only view within each portal on deployed Main and retain the prior Worker version.

## Operating boundaries and rollback

- Plan a separate physical period for each Tokens/Merch workplace, not each employee shift. Use Brussels dates and times, including selecting the second date for work past midnight. If a time occurs twice on the autumn clock change, select the intended occurrence.
- A sale outside a planned period still settles through the ordinary cashier. It remains unassigned and is listed as such rather than guessed or added to the closest count. Previously booked receipts are never silently moved. If the chosen period itself contains unassigned cash receipts, a definitive count is blocked.
- A planned period is not a tender restriction or an automatic cash count. Starting cash, physically counted closing cash and the declaration of no other movements require an authorized human. An admin can explicitly cancel an unused future window or replace it atomically. The original schedule remains in the audit history; a failed replacement leaves it unchanged. A started, booked or counted window cannot be changed.
- Emergency disable: revoke the four authenticated execute grants shown in the activation candidate, refresh the API schema, and return the Main release variable to `0` or restore the last verified compatible Main version. Do not drop the receipt column, drawer tables, triggers, or recorded counts. The readiness check then returns false and no further closeouts can be written until deliberately reactivated.
