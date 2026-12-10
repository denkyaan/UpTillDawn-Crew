# Deploy main: standalone only

After a successful push CI for the exact current Main commit, Deploy main
checks the canonical standalone marker, builds and publishes the existing Main
Worker and checks its public routes. The publisher preserves and verifies the
previous version as rollback. No legacy app, temporary Worker or production
target is published. A missing marker fails closed, not back to the old setup.

The optional read-only live check remains: a leading `[main-audit-standalone]`
commit subject checks seven test-account roles after publication;
`[main-audit-standalone-readonly]` checks the existing Main without publishing.
The signed audit clicks Administration categories, Banking, Events, Contracts
and the return link under the four Administration-capable test roles. It
checks real navigation, reads the draft forms without submitting them, and
keeps the existing Main-only read-only transport restrictions. It does not
test the Maker account or external provider transactions.
The explicit manual action to manage Main test accounts also remains separate.

The CI main isolated acceptance, not the deploy, retains the browser/locale,
signed-action/persistence, QR, offline, rollback and concurrency suites. The
older dual-Worker deploy and temporary QA jobs are retired. Existing workflow
runs show the job graph they originally ran and are not rewritten.

## Geïsoleerde kassaproef
Een PR op een branch met voorvoegsel `qa/main-register-` in dezelfde
repository start naast de gewone snelle CI de verpakte kassaproef. De job
test Tokens, Drank en Merch in Chromium en Workerd met wegwerpgegevens.
Hij gebruikt uitsluitend een lokale databasefixture, publiceert geen Worker
en activeert op Main geen kassa. Gewone pushes naar Main voeren deze proef
niet uit.
