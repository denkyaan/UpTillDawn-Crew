# Main staff register: a scoped trial, not an ordinary release

The ordinary Main profile still builds with the register UI disabled, and
its publisher rejects all staff-register pilot bindings. The disposable
package uses a fake publishable key, cannot be published by that publisher,
and never uses the hosted database in its tests.

A scoped Main release needs all of these conditions independently:

- The browser is on the canonical Main origin, the signed Staff can see an
  active card for the exact marked test event, and it has the label
  `UPT-QA-REGISTER-<its own event UUID>`. Ordinary event cards do not
  mount the register or request its API, even in the candidate build.
- The Worker checks the actual Main runtime, exact configured test Staff
  identity and event, explicit write switch, and a UTC end time no more than
  eight hours in the future. Missing, invalid and expired configuration
  stops before authentication. The Worker rechecks before each signed
  backend operation. It does not derive authority from the event name alone.
- The database independently checks the signed actor, event, assignment and
  short-lived private test scope. The server and database must use the same
  end time. This is not a permanent public grant. Never substitute a live
  event, payment provider, or ordinary Staff account.
- Pin the last healthy Main version before considering any hosted trial.
  Close the synthetic database scope first when stopping the trial, remove
  its temporary privileges, and keep booked receipt evidence. Restore the
  previous Worker only if there was a deliberate trial rollout. Production
  is not part of this test.

Use the current disposable package to verify all three stations from the
normal Personnel Workplaces route. An ordinary event card must cause zero
register requests; missing, expired and mismatched scope must not make
a new booking. Existing signed DB itinerary and rollback checks remain
required. Neither merging this source nor its CI activates the trial.

## Staff-only artifact rehearsal

Use the exact checked-out SHA with
`node modern/scripts/build-main-writable-release.mjs --staff-pilot-dry-run`.
It writes only `test-results/main-staff-trial-dry-run`, not normal Main assets.
The separate Worker is unrouted with an invalid fixture key. Only the Staff
UI is bundled; the Admin cash-closeout UI stays off. An exact manifest and
Worker digest prove what the tests ran. The ordinary publisher explicitly
rejects this receipt type, independently of its Worker name and bindings.
A protected hosted activation still needs verified Main credentials, a
run-bound synthetic Staff/event, retained active version, approved short
window, and a way to confirm closure. Do not copy fixture credentials into
the hosted environment or change the normal publisher to accept this bundle.

## Stage a bounded version at zero traffic

The owner-only `stage_scoped_staff_trial` input in **Deploy main** uses one
reviewed current Main SHA. It cannot run alongside account provisioning and
never takes the production or normal Main publishing path. Supply just the
synthetic event, Staff UUID, exact three desks, matching run-bound QA tag,
and a UTC window no longer than 30 minutes. Build subprocesses receive no
production, database or Cloudflare credentials. The separate upload step
only calls version upload after confirming the prior active Worker, exact
artifact bytes and the closed isolated fixture; it confirms the existing
traffic state afterward and never assigns traffic or opens the database.
Any unconfirmed upload is reported as unconfirmed, never retried automatically.

The Main-only `upt_main_trial_readonly` login, trusted database root certificate,
and private fixture boolean reader must be provisioned independently before
the workflow can stage a hosted candidate. The reader migration is deliberately
outside automatic migrations. It must not be copied to Production and should
not get direct access to account, fixture or other private tables. All queries
are in a read-only transaction and return only eight booleans. At this point
there is no live test account/event, published pilot, grant or claimed
checkout proof. A successful zero-traffic stage is not a live cashier;
separately controlled opening, acceptance and closing are still required.
