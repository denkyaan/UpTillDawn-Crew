# UpTillDawn: app-wide review and acceptance evidence

This is a way to find regressions across the whole app, not an assertion that
the app has no defects. Keep the distinction between source inventory, isolated
checks and live acceptance.

## What every round inspects

- Source-derived inventory: every page template, API route and declared HTTP
  method; all registered Main action IDs. The audit compares source declarations
  with the generated list and the actual standalone Worker registrations. The
  separate original QA-session endpoint is intentionally not exposed on the
  standalone Worker.
- Whole-project lint and TypeScript checks, including a standalone build with
  the original project's dependencies unavailable. Budget checks measure the
  gzip closure including static dependencies and CSS.
- Complete existing local unit and native API suites. The portal switch suite
  additionally checks all 18,432 combinations in its finite matrix (permanent
  role, preview role, approval, blocked status, Maker, delegation statuses for
  each portal and destination). It tests the real native handler with synthetic
  data; it is not an end-to-end browser or live database test.
- The one isolated end test exercises actual signed identities, loopback
  PostgreSQL, persistence, browser comparisons, generated QR, offline replay,
  rollback and cleanup. Action transport rejection and positive persistence
  are attributed separately. No live external providers are contacted.

The final CI artifact **app-wide-coverage.json** records each structural API
registration, page cases observed, positive action evidence and remaining gaps.
It only reads evidence with the same commit, run, attempt and expected scope.
A matching denial, alias, or login redirect does not count as a successful
authorized business journey. A native route registration does not prove its
runtime result; this is intentionally listed separately.

## Cross-module review checklist

| Journey | Conditions to vary |
| --- | --- |
| Sign-up → approval → role(s) → portal → relaunch | Pending, blocked, expired and revoked; single and double assignments; Maker choice and preview; locale; desktop and mobile |
| Event → availability → staffing → briefing → tasks | Draft/published/cancelled, assigned/unassigned, availability changed, overlapping or full shifts, notification retry |
| Check-in/QR → hours → pause → timesheets → payroll | Valid/expired or repeated code, session change, overlap, missing timestamps, DST, totals/export without automatic approval |
| Driver → Backstage → totals | Missing, zero and measured GPS; stop/retry; ownership; arrival deduplication |
| Promotion and crew → chat and notifications → offline/reconnect | Membership loss or change, duplicate/replayed writes, untranslated text, failed delivery, account switching, archive/read |
| Administration → documents/artists/finance/inventory | Draft vs approved, ordinary staff vs Admin boundaries, data missing or beyond pagination limits, consistency and rollback |
| Maker → Error AI → unauthorized or failed review | Owner vs preview, provider disabled/fails, stale or concurrent workers, no automatic closure, stop polling after timeout |
| Operational release | Exact built source, dependency isolation, deployment and rollback guards, Main vs production; no effect on production until its independent checks pass |

Treat these as coverage goals, not as completed scenarios. A synthetic browser
cannot prove physical camera/device behavior or deliverability, and isolated
results cannot prove live deployment, production schema parity, or excluded
external providers. For each confirmed bug, keep a regression case, re-run on
the fixed code and repeat until two consecutive reviewed rounds find no new
defect in the tested scope. This is a stopping criterion, not a guarantee about
unbounded input values, action sequences or real networks.

## Repeatable line-coverage baseline

With [Node.js 24.23.0](https://nodejs.org/en/blog/release/v24.23.0) or newer supporting `--test-coverage-include-all`, run `npm run test:coverage` with the root and Main Worker
dependencies installed. The command keeps both unit-test reports and LCOV inputs,
and writes `artifacts/main-source-coverage/summary.json` with the resolved commit,
checkout cleanliness (including tests, scripts, lockfiles and untracked source),
deduplicated covered lines, and files that produced no line records. It separates
pages, components, shared code, the standalone Worker and the app-owned offline
scripts in `public`. Canonical TypeScript and JavaScript sources are included;
generated auth output, copied Worker assets, declarations and vendored code are
not counted twice. The TypeScript-only baseline has a different denominator.
Use `-- --out=another-directory` to keep multiple revisions side by side.
On a busy machine, `-- --suite-timeout-ms=900000` extends the local budget per
measured suite. The default remains 300000 ms; suite contents, per-test timeouts,
and the coverage denominator do not change.

Use one full measurement per substantive, clean source/test bundle, not per
small edit. Run focused regressions while making changes; on a capable runner,
use `npm run test:coverage -- --parallel-suites` for the final measurement.
Do not start a copy while the same revision is running. Reuse an exact result
when the application and test inputs are unchanged. The summary records the
concurrency profile, worker preparation, individual suite times, and overall
local wall time. Compare that separately from GitHub Actions queue and job
times before optimizing. With parallel suites, individual times overlap; do
not add them. Report covered and uncovered counts and files without line
records, not just a rounded percentage. A browser build can be shared across
independent fixtures for the same source revision without dropping assertions.

Zero executions and missing instrumentation are different gaps. The percentage
uses reported lines only. It is not interactive coverage or proof that Main is
fault-free. For a strict **line inventory** check, `-- --require-complete-lines`
fails if there are missing tracked sources, missed reported lines, a changed checkout, or missing/failed test output. This opt-in check does not alter fast Main CI.
Continue to record browser actions, SQL outcomes and provider/real-device
verification in their own evidence reports.

### Chromium component evidence

The local address-keyboard, Staff capacity, Staff document, notification removal
offline queue removal, Error AI report and Weeztix camera fixtures can also record source-mapped Chromium execution. The evidence is opt-in and does not change
the default browser suite or publish anything. From the repository root:

```sh
UPT_BROWSER_SOURCE_EVIDENCE_DIR=artifacts/ui-evidence node modern/tests/qa-address-keyboard-submit-browser.mjs
UPT_BROWSER_SOURCE_EVIDENCE_DIR=artifacts/ui-evidence node modern/tests/qa-staff-event-capacity-browser.mjs
UPT_BROWSER_SOURCE_EVIDENCE_DIR=artifacts/ui-evidence node modern/tests/qa-staff-document-retry-browser.mjs
UPT_BROWSER_SOURCE_EVIDENCE_DIR=artifacts/ui-evidence node modern/tests/qa-local-error-report-browser.mjs
UPT_BROWSER_SOURCE_EVIDENCE_DIR=artifacts/ui-evidence node modern/tests/qa-notification-dismiss-keyboard-browser.mjs
UPT_BROWSER_SOURCE_EVIDENCE_DIR=artifacts/ui-evidence node modern/tests/qa-sync-discard-browser.mjs
UPT_BROWSER_SOURCE_EVIDENCE_DIR=artifacts/ui-evidence node modern/tests/qa-local-weeztix-camera.mjs
UPT_BROWSER_SOURCE_EVIDENCE_DIR=artifacts/ui-evidence node modern/tests/qa-operational-admin-ai-browser.mjs
```

The JSON reports bind observations to the checkout, the tested bundle and the
allowlisted source content. They distinguish executed generated-code mapping
points, original lines touched, and mapped lines without a hit. Keep these
observations separate from the Node line inventory: bundling can remove source
and multiple mapping points can refer to one line. These are isolated functional
fixtures with no live accounts, sales or external provider calls.

The offline language fixture also measures the exact inline scripts served
from the actual local service worker's public and signed-session fallbacks.
Its mapped lines point back to the original offline HTML source. The two
templates are explicitly inventoried for browser evidence only; they are not
JavaScript files in the Node denominator. HTML markup and browser-generated
inline event handlers are not counted as mapped script lines. No runtime
assets or service worker behavior are changed to collect these measurements.


The Weeztix fixture uses a real browser video element and QR decoder with
local canvas streams and generated codes. It includes denied camera permission,
a stream ending unexpectedly, manual fallback, camera restart, and withholding
old admissions. Provider responses are local fixtures, not a live Weeztix test.

The routed Administration contract fixture also supports an opt-in measurement
of `modern/src/original/runtime.tsx` from the real built browser chunk. Build
with `VITE_SUPABASE_URL=http://127.0.0.1:54321`,
`VITE_SUPABASE_ANON_KEY=sb_publishable_loopback_only`,
`VITE_MIGRATION_ALLOW_WRITES=false`, and
`npm --prefix modern run build -- --sourcemap hidden`, then run:

```sh
BOT_SUPABASE_URL=http://127.0.0.1:54321 UPT_BROWSER_SOURCE_EVIDENCE_DIR=artifacts/ui-evidence node modern/tests/qa-office-contract-roster-browser.mjs
```

By default this reports the shared route runtime only. To measure original
contract sources, set `UPT_LOCAL_ROUTE_SOURCE_MAP=1` for both the hidden-map
build and browser command. The opt-in rejects non-loopback, write-enabled, or
publicly referenced source-map builds. The allowlist includes the contract
entry page, shared Administration module page, contract roster, and new
artist/draft page. One Chromium coverage session checks all the chunks loaded
by a sample, verifying exact original sources and served JavaScript, and writes
one report per chunk. Only those routes and executed states are covered. Keep
the hidden maps and reports local; do not deploy them.
The fixture tests a verified event with a failed dossier-list read separately
from an unverifiable event. It also opens the actual draft form during a scoped
list outage, checks the preselected event, and returns to the same event without
creating a dossier.

The Driver transport form fixture tests the real form with an in-browser
submission stub. Across four locales on desktop and mobile, it verifies
accessible labels, separating an artist from a manually entered passenger,
retaining estimates when toggling route modes, and the exact submitted fields.
It does not create live trips or call a routing provider.

The shift-change form fixture exercises the actual controls for the requester,
the nominated colleague and the administrator in four languages on desktop and
mobile. It checks localized dates and labels, pending and stale restrictions,
open-shift approvals, and exact form submissions to a local action stub. It
does not change live shifts.

The Error AI fixture covers the report bridge and submit/status button: runtime
and background failures, a missing or invalid receipt, status timeout, retry,
manual reload, localized labels, unresolved analysis and listener cleanup. The
report store and AI response are fixtures. The result
does not verify a live model, the escalation schedule or Maker diagnostics.

The offline queue fixture uses actual local IndexedDB transactions on a fake
account in Chromium. It tests cancellation, aborted removal, a retry, and items
removed elsewhere without contacting production storage or a remote server.

### Chat route recovery fixture

`modern/tests/qa-chat-route-recovery-browser.mjs` opens the canonical Vite
`/chat` route as a responsible lead against loopback fixtures, in NL/FR/EN/DE
and mobile/desktop. It injects a channel-list failure, checks the translated
alert, retries on the same URL with the selected channel, then leaves private
avatar signing unresolved while the composer becomes usable. No real account,
messages, storage, or provider is used. This is a journey result, not a source
line, role-matrix, or live reliability percentage.

### Maker technical overview fixture

`modern/tests/qa-maker-overview-evidence-browser.mjs` mounts the original
overview component with local GET-only responses and tests all five navigation
callbacks in NL/FR/EN/DE on mobile and desktop. It distinguishes current and
older revisions, CI and report problems, partial data, retry, disconnected
results and an independently unverified Production revision. Main and
Production are only fixture labels: no live Maker account, service, production
database or deployment is contacted. Opt-in Chromium source evidence counts
mapped lines and points in the component; this does not prove live Maker
access, source branches, or an app-wide coverage percentage.

### Physical kassacount fixture

`tests/own-shift-closeout-browser.mjs`, already part of the disposable Main
register package, exercises the actual count component in four languages on
mobile and desktop. It covers unusable receipt history, a capped calculation,
a mismatched shift, invalid cash input, a stale receipt fingerprint, recovery
after an ambiguous save, and switching to a different shift while the old
read is still pending. More saved-state reads do not submit another count.
`UPT_BROWSER_SOURCE_EVIDENCE_DIR` optionally records precise mapped execution
for the count component, its response parser and cent arithmetic. All
transactions and amounts are local fixtures; this does not enable physical
cash closeout or confirm live sales, cashier access or provider integration.

### QR start and stop requests without location access

`modern/tests/qa-local-qr-attendance.mjs` now exercises the start and stop
request controls with a location-denied fixture in NL/FR/EN/DE on desktop
and mobile. It confirms the QR flow does not call geolocation or send
coordinates; the existing remote request goes to the configured reviewer.
If there is no shift lead, the fixture verifies the Admin message and that
the timer stays running until approval. The existing lost-response check
still requires a status read without automatically submitting again.
Opt-in Chromium source evidence tracks the original QR component and its
translation catalog across document navigations. The test simulates RPC
responses; it does not test a real scan, a geofence or payroll changes.

### Urgent incident reporting with unavailable location

`modern/tests/qa-incident-location-recovery-browser.mjs` mounts the original
urgent report form on desktop and mobile in four browser locales. It exercises
a location request with no callback, late coordinates, a device error, an
explicit denial, successful optional coordinates, an offline attachment and
a queue-write failure. It checks that an urgent submission is queued once
without location if necessary, with the selected event and no stale workplace.
Only local queue fixtures are used, not live incident creation or dispatch.
The timeout is accelerated in browser tests; the app uses a 2.5-second budget.

### Early start review after a rejected request

`modern/tests/qa-early-start-review-recovery-browser.mjs` uses the real
Operations panel with a local review transport. A thrown transport failure
must restore the controls, preserve the entered time, and request a status
refresh without resubmitting. A confirmed rejection and successful correction
are separate scenarios. Eight local Chromium cases check mobile and desktop,
the four feedback locales, and exact Brussels time conversion. It does not
approve a real timesheet. Source evidence supports the literal Next
`(app)` route group even when the map writes `%28app%29`.

### Large timesheet lists and incomplete reads

The routed timesheet fixture checks Crew and Administration on desktop and
mobile in all four languages. A confirmed work record beyond a capped response
must never be treated as Open. An incomplete team page must withhold review
controls and offer a retry for the same event. The rejection field label must
be visible. The same fixture verifies recovery after unconfirmed writes and
verifies the separate driving totals. No live sheet is submitted or reviewed.

The optional local hidden source-map run reports the original timesheet route
and controls separately from Node coverage. It does not imply live payroll
verification or complete branch coverage.

### Individual purchase receipts

The real receipt panel is checked inside both Admin and Administration against
loopback fixtures only. A partial receipt reduces the maximum that the form can
offer, a fully received or sub-unit line has an explanation instead of a dead
submit button, and a failed history read withholds forms. The retry stays on the
same portal and preserves the URL query. An inventory choice on the second
catalogue page remains selectable. No stock or financial records are written.
The optional hidden-map run covers the original receipt panel and its
quantity calculation separately from the other coverage totals.

### Roster catalogue and unavailable assignments

The real roster form is checked in Admin and Administration with a loopback
catalogue beyond one result page, including a failed read and same-page retry.
The test confirms that a draft with an unavailable staff member is not offered
for submission and that its valid controls return after the options recover.
It also preserves the existing synthetic roster and timesheet flow. The
localized suite carries these and the purchase receipt checks; no additional
remote workflow is required. No live proposals, shifts or reviews are written.

### Earlier cashier receipt recovery

The original previous-receipt widget is exercised in a local Chromium mount.
A blocked storage listing or unreadable local receipt is not presented as an
empty history. Recovering storage on retry or focus restores the visible,
verifiable references. Only the exact selected receipt is checked through a
fixture response; no payment, checkout, stock movement or local receipt edit
is performed. The fixture covers all four languages on desktop and mobile.

### Error report status without resubmission

Once the browser has a valid report ID, a status deadline offers a same-report
status retry, not another report. The Chromium fixture checks the four labels
and asserts that the retry only reads the saved ID, terminates each polling
subscription once, and does not issue another submission on manual reload.
The exercise uses only loopback report fixtures and no live model or data.

### Invoice lines in the finance workspace

A protected browser fixture supplies 500 older, unrelated lines to demonstrate
why an organization-wide cutoff must not be used to display the current invoices.
Both portals must show all the lines for the exact displayed invoices, hold back
line-dependent controls when a response is incomplete, and offer a retry
without changing portal. A temporary ledger-summary failure also offers a
same-page retry. The fixture writes no finance or invoice records.

### Payments, reminder drafts and attachments in Finance

The browser fixture loads the actual Admin and Administration finance pages.
Synthetic unrelated records exceed the old listing caps, but must not hide a
displayed invoice's payment, reminder draft or attachment. Each list must
retry independently on the same route; a partial payment or reminder list must
not invite another booking or draft, and an unavailable scan must not yield a
download link. The exact balance remains available from its own verified read.

Run `UPT_FINANCE_RELATED_ONLY=1 node modern/tests/qa-admin-finance-workspace-browser.mjs`
against the normal loopback build to exercise both portals on desktop and mobile
in the four languages. The larger scan fixture verifies that names remain visible
beyond the per-page scan budget and unverified attachments have no download
link. No real payment, email, attachment download or provider is involved.

### Original invoices for credit notes

The original-invoice selector has its own complete, stable catalogue of eligible
EUR sales and purchase invoices, independent of the recent-document list. An
incomplete read temporarily disables only the credit-note choice and provides
a retry on the same route; a confirmed empty catalogue has its own explanation.
The draft action uses the same eligibility rules as the selector and the
existing database constraint. The app already creates these drafts in EUR.

Run `UPT_FINANCE_ORIGINALS_ONLY=1 node modern/tests/qa-admin-finance-workspace-browser.mjs`
against the loopback build to check the 501st option, partial catalogue recovery
and usability of ordinary draft forms, without creating any financial documents.

### Older incident links and work scope

The real incident and Office Help routes recover a named incident beyond the
recent list by reading complete pages only inside the verified event and work
scope. The browser fixture checks the 501st report, preserving the visible
recent list during a retry and ignoring links outside a responsible assignment.
The notification ID is never passed to the database. Visible photos are signed
in short deduplicated batches, and hidden reports contribute no storage paths.
Test data and requests stay local; no incident is filed or updated. The same fixture checks localized
category/urgency labels and Brussels incident timestamps on a browser
configured for another time zone.

### Manager task links beyond the initial assignment list

The real task route for administrators and responsible leads can recover an
omitted assignment from a complete, verified event/workplace roster without
passing the notification's task ID to the database. A temporary scoped read
failure leaves the current list usable and offers a retry without switching
portals. The manager fixture checks the 501st scoped assignment, context
restrictions and retry; the existing Staff task view is exercised separately.

### Incident form labels and uncertain actions

The real incident form retains visible, localized labels for event, workplace,
people and description. The interface fixture tests their accessible names in
four languages on mobile and desktop. If an acknowledgement or resolution
cannot be confirmed within its deadline, both controls stop accepting requests.
The retry link reopens the existing report without replaying the action.
A late reply does not overwrite that warning or refresh the report.

### Browser request deadlines

The signed-in Admin and Administration dashboard fixtures remove only the
newer static AbortSignal timeout method. Both dashboards must still load in
all four languages on desktop and mobile, and the office retry must remain
read-only and in the same portal. Browser deadline fallbacks keep the existing
request limits; shell badge reads share a timer that is cleared after the read.
The fixture simulates a missing browser feature, not a physical Safari device.

### Push settings and sign-out recovery

A browser fixture mounts the original push controls and sign-out button.
If worker readiness never settles, settings must return to a retryable state
and sign-out must still complete. When the worker becomes available, settings
can retry without reloading. A stalled subscription-removal request still
permits local unsubscribe and sign-out. The fixture tests four languages and
two viewports, without real accounts, browser push endpoints or network writes.

### Private chat start and cancellation

Original Admin-office and Promotion chat starters are mounted with synthetic
users and a stubbed chat service. A rejected or stalled request unlocks the
control, an invalid reply does not navigate, and a late reply after timeout or
leaving the page cannot open a chat. A successful response opens the original
portal's verified channel. The shared Chat picker uses the same bounded request
and also cancels when the picker closes. No live conversations or messages are
created by these checks.

### Translation bundle and shell size

The standalone build shares repeated static translation row constants within
each catalog but still constructs independent entries for the original keys.
The source catalogs stay unchanged. A whole-catalog test compares every
lookup in NL, FR, EN and DE, including unexported maps, and checks row identity,
key order and exact punctuation. The standard build retains its existing shell
gzip budget. These checks do not replace the localized browser flows.

### Node branch inventory

The coverage report lists branch counts and missed `[line, block, branch]`
entries separately in `branchesBySuite`. An unreported branch population
has no percentage. The Original and Main Worker suite totals are not
combined: matching file paths do not guarantee that generated branch IDs
refer to the same decision. Files without branch records may have no reported
instrumentation or no branches in that suite; neither is proof of complete
coverage. Browser, role and live integration evidence remain separate.

### Finance export reconciliation

`modern/tests/native-finance-export-evidence.test.mjs` checks the existing
read-only CSV handler with synthetic documents, payments and credit notes.
It exercises signed delegation, row caps, unstable pagination, incomplete
results, invalid amounts, currency mismatches and overflow before a file
is returned. In particular, individually valid payment and credit totals
can exceed the exact-cent range when combined; both export handlers now
return a clear rejection instead of an unhandled error. No live finance
records, gateways or actual export downloads are involved.

### Local briefing import

`tests/offline-free-api-bundle.test.mjs` also exercises normal stored and
compressed Office entries, embedded image recognition, numeric entity text,
empty or invalid inputs, and inline spreadsheet strings. The separate
`modern/tests/qa-briefing-local-media-browser.mjs` runs in real Chromium
desktop and mobile viewports for all four languages. It uses actual browser
canvas/bitmap decoding and resizing for WebP, JPEG and PNG, checks that
PDF remains a local input, and that blank OCR output does not create a draft.
Only OCR text extraction is stubbed; no documents are shared with an external
provider. The browser evidence is separate from the Node branch count.

### Routed briefing assignment controls

The standard briefing scope browser suite can also capture the exact
`components/crew/assignment-scope-fields.tsx` code used by the Crew and
Administration briefing routes. Build the unchanged loopback fixture with
hidden maps and `UPT_LOCAL_ROUTE_SOURCE_MAP=1`, then use that flag and
`UPT_BROWSER_SOURCE_EVIDENCE_DIR` with
`modern/tests/qa-briefing-event-scope-browser.mjs`. The control and mapped
builds have byte-identical JavaScript. Only the assignment component is
measured here; mapping the entire route changed build output and is not
presented as coverage of the deployed route source. Failed or unauthorized
scopes never fall back to another event.

### Promotion, personnel and inventory receipt recovery

`modern/tests/native-mega-21-actions.test.mjs` now sends the real multipart
form-action envelope to the Worker handlers with a synthetic signed session
and database replies. It checks deduplicated promotion recipients, stale
edits and filtered return paths, protection of event-specific assignments,
approval focus within Administration, role-change feedback, and cases where
a receipt outcome is not known and must not be retried automatically.
Targeted Node line evidence for the people-action module increased from
227/248 to 241/248; this is not browser or app-wide coverage. No live staff,
tasks or inventory are changed.

### Guestlist import with quoted CSV and TXT fields

Both the Main Worker and Original signed upload paths use the same local
parser for comma, semicolon and tab-delimited text. Regression tests verify
quoted separators, escaped quotes, multiline notes and preserving the
uploaded record’s exact event and fields. Malformed files are rejected
without importing even valid prefix rows. Tests also cover spreadsheet
imports and unchanged strict comma-only invoice/ticket parsing. All test
records and database replies are synthetic; no provider or live events.

### Shared client error guidance

Functional tests import the real shared error handler and UI translation
runtime. The error-specific copy is shipped with that handler, not in the
initial application shell. They verify localized feedback for offline/timeout, conflicting
data, sign-in, permissions, duplicates, validation and inactive event or
shift paths in NL/FR/EN/DE. Safe domain guidance is preserved and known
technical database diagnostics are not surfaced directly. This checks
client feedback, not the live Error AI model or escalation scheduler.
The loopback guestlist browser suite runs the actual upload form and Worker
parser on desktop and mobile in all four languages. It cuts the first
request before it reaches the handler, checks the localized offline
message, blocks an invalid CSV without writing and then verifies the
exact corrected upload. Optional Chromium evidence measures only the
original import form, not the app-wide browser footprint.

### Error AI diagnosis transport and deadlines

`tests/error-ai-runtime-adversarial.test.mjs` now imports both original
TypeScript diagnosis handlers directly. It drives the real four-second
storage and eight-second model deadlines with a test clock, checks that
uncertain writes are not replayed, and verifies provider response wrappers
and fenced JSON with surrounding explanation. The legacy handler now
recognizes ordinary fenced JSON like the Worker handler. Diagnosis remains
unresolved until separately verified. Only synthetic reports, model replies
and storage calls are used; outbound network calls are forbidden.

### Combine measured Chromium source lines without hiding missing files

Store the existing Chromium JSON receipts for one commit in a fresh directory
using `UPT_BROWSER_SOURCE_EVIDENCE_DIR`. Then run:

```sh
node scripts/main-browser-source-coverage.mjs --from=/tmp/upt-browser-receipts --out=/tmp/upt-browser-union.json
```

The report accepts only receipts tied to that exact checkout revision and
original source hash. It unions mapped original line numbers, records which
fixtures observed each file and lists canonical app sources without browser
mappings. Optional verified-zero captures distinguish a loaded mapped source
with no execution from a lazy chunk the browser did not load. The default
fixture contract still requires a positive hit for each expected source. Captures of different bundles are not pooled into segment
or branch percentages. This is measured browser evidence separate from Node
coverage, not a claim about all lines, all workflows, or the live deployment.

### Routed Administration cash controls

`modern/tests/qa-register-event-scope-browser.mjs` can capture source maps
from the actual Administration sales route using the same loopback-only
hidden-map opt-in. It measures the paper-token form and dispute workspace
as one scope, and the live register catalog in separate phases so Chromium keeps
both the catalog/load-retry and photo-retry samples across reloads. The
existing scenarios exercise stale revision handling, draft preservation,
event and workplace isolation, and lost layout acknowledgements. Source
evidence covers only the three mapped components. All requests are
synthetic; no real checkout, money, or inventory is handled.

The same real token form also exercises adding, moving and removing amount
tiles, suppressing a save for duplicate amounts, and opening the form
again with the submitted tile order. The order is verified at the signed
RPC boundary and through the simulated storage round trip in four
languages on mobile and desktop. No real tariff is edited.

The catalog scenario also checks the two distinct actions: preparing an
in-house register without enabling sales, then explicitly enabling only
after the voucher tariff and first bar tile are present. It verifies
rejection, an acknowledged configuration followed by a failed refresh,
read-only recovery of the saved state without repeating the write, and
explicit deactivation. The same signed loopback fixture runs on mobile
and desktop in NL, EN, FR and DE; no real workplace is changed.

### Broad local browser source mapping

The selective mapped build remains the default when opting in with
`UPT_LOCAL_ROUTE_SOURCE_MAP=1`. For a wider local inventory, use mode `all`
with a hidden source map and an output subdirectory of the OS temporary
directory. Keep a standard build for comparison. The broad fixture refuses
to collect if any generated JavaScript or CSS filename or bytes differ
between those builds.

```sh
export VITE_SUPABASE_URL=http://127.0.0.1:54321
export VITE_SUPABASE_ANON_KEY=sb_publishable_loopback_only
export VITE_MIGRATION_ALLOW_WRITES=false
npm --prefix modern run build
MAPS_DIR="$(mktemp -d)"
UPT_LOCAL_ROUTE_SOURCE_MAP=all npm --prefix modern run build -- --sourcemap hidden --outDir "$MAPS_DIR"
BOT_SUPABASE_URL="$VITE_SUPABASE_URL" QA_OFFICE_STATIC_ROOT="$MAPS_DIR" \
UPT_REFERENCE_BROWSER_ASSETS="$PWD/modern/dist" UPT_LOCAL_ROUTE_SOURCE_MAP=1 UPT_BROWSER_EVIDENCE_ALL=1 \
UPT_BROWSER_SOURCE_EVIDENCE_DIR=artifacts/ui-evidence \
node modern/tests/qa-office-event-list-recovery-browser.mjs
```

The fixture uses the existing selective-map opt-in, with the extra
`UPT_BROWSER_EVIDENCE_ALL=1` flag selecting the verified broad collector.

Receipts include only app-owned original sources with exact matching map
content in chunks observed by the fixture, including verified zero-hit
sources. Unvisited bundles remain unmeasured, not covered. The broad maps
are local diagnostics, never release artifacts; the canonical source
inventory is also not a line- or branch-coverage result.

### Local document and inventory browser checks

The localized browser scheduler splits the existing document/inventory
scope suite by language and requires both desktop and mobile to finish in
each shard. A failed, missing, or repeated language cannot count as a
passing combined result. The Administration inventory fixture returns
the same exact catalogue count headers as PostgREST; omission or partial
catalogue responses remain errors in the application and are tested
separately. These checks use only disposable loopback browser fixtures.

### Earlier cashier receipt changing across tabs

`modern/tests/qa-register-earlier-receipt-race-browser.mjs` opens the actual
Workplaces register host with a finished shift and a locally stored receipt
reference. Bar, Tokens and Merch in all four languages on mobile and desktop
reject an outdated response if another tab changed the stored receipt during
the read, recover the current receipt after explicit retry, and clear old
results on a subsequent storage update. The fixture uses no sale, provider, or
database writes. Optional Chromium evidence measures only the selected
receipt components.

### Maker role preview after a lost change response

The role-preview browser fixture also covers a change that reaches the server
but loses its response. The unconfirmed preview is hidden, an explicit retry
only reads the active role, and the original role can then be restored
explicitly. The same fixture covers four languages on mobile and desktop.
Direct tests check exact signed-preview receipts and abort handling for the
original and Main Worker routes with synthetic RPC results.

### Administration keyboard navigation

`tests/administration-overview-link-browser.mjs` opens the Administration
navigation with Enter or Space, focuses its first subtab, and restores focus
to the category on Escape. Activating a subtab still navigates within
Administration and closes the panel. It also checks the Overview link and
history across four languages on desktop and mobile. Optional source evidence
covers the actual menu component and route helpers, not every destination's
contents.
